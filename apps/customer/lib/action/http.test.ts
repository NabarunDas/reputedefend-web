import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), createUser: vi.fn(), listUsers: vi.fn(), updateUserById: vi.fn(), signInWithOtp: vi.fn(), verifyOtp: vi.fn(), signOut: vi.fn(),
  declaredLivemodeField: vi.fn(() => ({})),
  provider: {
    retrieveSubscription: vi.fn(),
    createSubscriptionSchedule: vi.fn(),
  },
}))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({
    rpc: mocks.rpc,
    identity: { auth: { signInWithOtp: mocks.signInWithOtp, verifyOtp: mocks.verifyOtp } },
    database: { auth: { admin: { createUser: mocks.createUser, listUsers: mocks.listUsers, updateUserById: mocks.updateUserById, signOut: mocks.signOut } } },
    revokeProviderSession: mocks.signOut,
  }),
  newToken: () => "c".repeat(64),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))
vi.mock("../../../../lib/payments", () => ({
  paymentProvider: () => mocks.provider,
  paymentProviderWithLane: () => mocks.provider,
}))
vi.mock("../../../../lib/payments/lane-agreement", async original => ({
  ...await original<typeof import("../../../../lib/payments/lane-agreement")>(),
  declaredLivemodeField: mocks.declaredLivemodeField,
}))
import { POST as exchangePost } from "@/app/api/action/exchange/route"
import { POST as otpPost } from "@/app/api/action/otp/route"
import { POST as verifyPost } from "@/app/api/action/verify/route"
import { POST as commandPost } from "@/app/api/action/command/route"
import { ACTION_CODE_INVALID, ACTION_RATE_LIMITED, ACTION_UNAVAILABLE } from "@/lib/access"
import { pendingCookie, sessionCookie } from "@/lib/config"

const origin = "https://customer.profilerelaunch.com"
const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
function req(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}${path}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
  mocks.declaredLivemodeField.mockReset().mockReturnValue({})
  mocks.createUser.mockReset().mockResolvedValue({
    data: { user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-28T12:00:00.000Z" } },
    error: null,
  })
  mocks.listUsers.mockReset()
  mocks.updateUserById.mockReset()
  mocks.signInWithOtp.mockReset().mockResolvedValue({ error: null })
  mocks.verifyOtp.mockReset()
  mocks.signOut.mockReset().mockResolvedValue({ error: null })
  mocks.provider.retrieveSubscription.mockReset()
  mocks.provider.createSubscriptionSchedule.mockReset()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("customer action HTTP", () => {
  it("fails guessed IDs generically and does not echo the secret", async () => {
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const response = await exchangePost(req("/api/action/exchange", { actionId, secret: "b".repeat(64) }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload.message).toMatch(/unavailable or has expired/)
    expect(JSON.stringify(payload)).not.toContain("b".repeat(64))
    expect((await exchangePost(req("/api/action/exchange", { actionId, secret: "b".repeat(64) }, { origin: "https://admin.profilerelaunch.com" }))).status).toBe(401)
  })
  it("sends OTP only to the expected email and never accepts an arbitrary destination", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", email: "alex@example.com", maskedEmail: "a***@example.com" })
    const response = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(response.status).toBe(200)
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({ email: "alex@example.com", options: { shouldCreateUser: false } })
    expect(mocks.createUser).toHaveBeenCalledWith({ email: "alex@example.com", email_confirm: true })
    expect(mocks.updateUserById).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "customer_action_begin_otp_v1",
      "customer_action_confirm_otp_sent_v1",
    ])
    expect(JSON.stringify(await response.json())).not.toContain("alex@example.com")
    expect(mocks.signInWithOtp.mock.calls[0][0]).not.toHaveProperty("shouldCreateUser", true)
  })
  it("does not confirm OTP_SENT when the provider rejects the send", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", email: "alex@example.com", maskedEmail: "a***@example.com" })
    mocks.signInWithOtp.mockResolvedValue({ error: { message: "provider exploded with secrets" } })
    const response = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(503)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_begin_otp_v1"])
    expect(JSON.stringify(payload)).not.toMatch(/provider exploded|secrets|alex@example.com/)
  })
  it("reuses a confirmed identity and confirms an unconfirmed one before sending OTP", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", email: "alex@example.com", maskedEmail: "a***@example.com" })
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { message: "User already registered" } })
    mocks.listUsers.mockResolvedValue({
      data: { users: [{ id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" }] },
      error: null,
    })
    const confirmed = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(confirmed.status).toBe(200)
    expect(mocks.updateUserById).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({ email: "alex@example.com", options: { shouldCreateUser: false } })
    mocks.signInWithOtp.mockClear()
    mocks.updateUserById.mockResolvedValue({
      data: { user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-28T12:00:00.000Z" } },
      error: null,
    })
    mocks.listUsers.mockResolvedValue({
      data: { users: [{ id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: null }] },
      error: null,
    })
    const recovered = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(recovered.status).toBe(200)
    expect(mocks.updateUserById).toHaveBeenCalledWith("66666666-6666-4666-8666-666666666666", { email_confirm: true })
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({ email: "alex@example.com", options: { shouldCreateUser: false } })
    expect(JSON.stringify(await recovered.json())).not.toContain("alex@example.com")
  })
  it("returns a generic 503 when identity provisioning fails and never leaks Auth details", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", email: "alex@example.com", maskedEmail: "a***@example.com" })
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { message: "create exploded with secrets" } })
    const created = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(created.status).toBe(503)
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_begin_otp_v1"])
    expect(JSON.stringify(await created.json())).not.toMatch(/create exploded|secrets|alex@example.com/)
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { message: "already exists" } })
    mocks.listUsers.mockResolvedValue({ data: null, error: { message: "list exploded" } })
    const listed = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(listed.status).toBe(503)
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    mocks.listUsers.mockResolvedValue({
      data: { users: [{ id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: null }] },
      error: null,
    })
    mocks.updateUserById.mockResolvedValue({ data: { user: null }, error: { message: "update exploded" } })
    const updated = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(updated.status).toBe(503)
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    expect(JSON.stringify(await updated.json())).not.toMatch(/update exploded|alex@example.com/)
  })
  it("does not provision an identity for the Admin email or an ineligible action", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", email: "admin@profilerelaunch.com", maskedEmail: "a***@profilerelaunch.com" })
    const admin = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(admin.status).toBe(401)
    expect(mocks.createUser).not.toHaveBeenCalled()
    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(mocks.updateUserById).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const denied = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(denied.status).toBe(401)
    expect(mocks.createUser).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
  })
  it("rejects extra OTP fields and never uses a caller-chosen email", async () => {
    const ignored = await otpPost(req("/api/action/otp", { email: "attacker@example.com" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(ignored.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    expect(mocks.createUser).not.toHaveBeenCalled()
    const noType = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}`, "content-type": "text/plain" }))
    expect(noType.status).toBe(401)
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
  })
  it("rejects extra command fields", async () => {
    const extra = await commandPost(req("/api/action/command", { operation: "accept", accepted: true, email: "attacker@example.com" }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(extra.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
    const declineExtra = await commandPost(req("/api/action/command", { operation: "decline", confirmed: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(declineExtra.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("returns a rate limit without sending a code", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "rate_limited" })
    const response = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(429)
    expect(payload).toEqual({ message: ACTION_RATE_LIMITED })
    expect(JSON.stringify(payload)).not.toMatch(/alex@example.com|rate_limited/)
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_begin_otp_v1"])
  })
  it("rejects extra verify fields", async () => {
    const response = await verifyPost(req("/api/action/verify", { code: "12345678", email: "attacker@example.com" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(response.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
  })
  it("reports an invalid code without opening an action session", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
    mocks.verifyOtp.mockResolvedValue({
      data: { session: null, user: null },
      error: { message: "Token has expired or is invalid alex@example.com" },
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload).toEqual({ message: ACTION_CODE_INVALID, reason: "invalid_code" })
    expect(JSON.stringify(payload)).not.toMatch(/alex@example.com|Token has expired/)
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
    expect(mocks.signOut).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_attempt_otp_v1"])
  })
  it("keeps an expired challenge distinct from an invalid code", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "unavailable" })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload).toEqual({ message: ACTION_UNAVAILABLE })
    expect(payload.reason).toBeUndefined()
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
  })
  it("does not describe an identity mismatch as an invalid code", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "other@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload).toEqual({ message: ACTION_UNAVAILABLE })
    expect(JSON.stringify(payload)).not.toMatch(/other@example.com|jwt-must-not-leak|invalid_code/)
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_attempt_otp_v1"])
  })
  it("discards provider tokens and sets only the opaque action cookie", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
      .mockResolvedValueOnce({ status: "ok" })
      .mockResolvedValueOnce({ actionId, kind: "AGREEMENT_ACCEPTANCE", maskedEmail: "a***@example.com" })
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak", refresh_token: "refresh-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(200)
    expect(mocks.signOut).toHaveBeenCalledWith("jwt-must-not-leak")
    expect(JSON.stringify(payload)).not.toMatch(/jwt-must-not-leak|refresh-must-not-leak/)
    expect(response.cookies.get(sessionCookie)?.value).toBe("c".repeat(64))
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "customer_action_attempt_otp_v1",
      "customer_action_finish_otp_v1",
      "customer_action_session_v1",
    ])
  })

  it("strips an untrusted hosted invoice from the verified session without marking it paid", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
      .mockResolvedValueOnce({ status: "ok" })
      .mockResolvedValueOnce({
        actionId,
        kind: "INVOICE_PAYMENT",
        payment: {
          obligationState: "DUE",
          hostedInvoiceUrl: "https://invoice.stripe.com.evil.example/i/x",
        },
      })
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak", refresh_token: "refresh-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json() as { session?: { payment?: { obligationState?: string; hostedInvoiceUrl?: string | null } } }
    expect(response.status).toBe(200)
    expect(payload.session?.payment?.hostedInvoiceUrl).toBeNull()
    expect(payload.session?.payment?.obligationState).toBe("DUE")
    expect(JSON.stringify(payload)).not.toContain("evil.example")
  })

  it.each([
    ["an error", { error: { message: "revoke failed jwt-must-not-leak alex@example.com" } }],
    ["a null result", null],
    ["an undefined result", undefined],
  ])("does not create an action session when provider revocation returns %s", async (_label, revoked) => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
    mocks.signOut.mockResolvedValue(revoked)
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak", refresh_token: "refresh-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload).toEqual({ message: "This secure action is unavailable or has expired. Contact ProfileRelaunch if you need a new link." })
    expect(JSON.stringify(payload)).not.toMatch(/jwt-must-not-leak|refresh-must-not-leak|alex@example.com|revoke failed/)
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_attempt_otp_v1"])
  })
  it("does not create an action session when provider revocation throws", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
    mocks.signOut.mockRejectedValue(new Error("revoke threw jwt-must-not-leak alex@example.com"))
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak", refresh_token: "refresh-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload.message).toMatch(/unavailable or has expired/)
    expect(JSON.stringify(payload)).not.toMatch(/jwt-must-not-leak|refresh-must-not-leak|alex@example.com|revoke threw/)
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_action_attempt_otp_v1"])
  })
  it("does not set the action cookie when the session projection is unexpectedly null", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ status: "ok", email: "alex@example.com" })
      .mockResolvedValueOnce({ status: "ok" })
      .mockResolvedValueOnce(null)
    mocks.verifyOtp.mockResolvedValue({
      data: {
        session: { access_token: "jwt-must-not-leak", refresh_token: "refresh-must-not-leak" },
        user: { id: "66666666-6666-4666-8666-666666666666", email: "alex@example.com", email_confirmed_at: "2026-09-18T12:00:00.000Z" },
      },
      error: null,
    })
    const response = await verifyPost(req("/api/action/verify", { code: "12345678" }, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    const payload = await response.json()
    expect(response.status).toBe(401)
    expect(payload.message).toMatch(/unavailable or has expired/)
    expect(payload.session).toBeUndefined()
    expect(JSON.stringify(payload)).not.toMatch(/jwt-must-not-leak|refresh-must-not-leak|alex@example.com/)
    expect(response.cookies.get(sessionCookie)?.value).toBeFalsy()
    expect(response.cookies.get(pendingCookie)?.value).toBe("")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "customer_action_attempt_otp_v1",
      "customer_action_finish_otp_v1",
      "customer_action_session_v1",
    ])
  })
  it("ignores an Admin cookie on customer commands", async () => {
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `pr-admin-dev=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("still sends action-link OTP when Customer Turnstile is enabled", async () => {
    vi.stubEnv("CUSTOMER_TURNSTILE_ENABLED", "true")
    vi.stubEnv("CUSTOMER_TURNSTILE_SITE_KEY", "site-customer-live")
    vi.stubEnv("CUSTOMER_TURNSTILE_SECRET_KEY", "secret-customer-live")
    vi.stubEnv("CUSTOMER_TURNSTILE_HOSTNAMES", "customer.profilerelaunch.com")
    const fetchImpl = vi.fn()
    vi.stubGlobal("fetch", fetchImpl)
    mocks.rpc.mockResolvedValue({ status: "ok", email: "alex@example.com", maskedEmail: "a***@example.com" })
    const response = await otpPost(req("/api/action/otp", {}, { cookie: `${pendingCookie}=${"c".repeat(64)}` }))
    expect(response.status).toBe(200)
    expect(mocks.signInWithOtp).toHaveBeenCalledOnce()
    expect(fetchImpl).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  const priceSuccess = {
    status: "success",
    providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    idempotencyKey: "33333333-3333-4333-8333-333333333333",
    stripeSubscriptionId: "sub_ok",
    stripeCustomerId: "cus_ok",
    subscriptionItemId: "si_ok",
    oldStripePriceId: "price_old",
    newStripePriceId: "price_new",
    periodEnd: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    providerOperationStatus: "PENDING",
  }

  it("does not retrieve or create a schedule from a stale OTP price receipt", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not record an unrelated existing Stripe schedule on OTP price acceptance", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: "sub_sched_other",
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    mocks.rpc.mockResolvedValue({ ...priceSuccess, scheduleId: "sub_sched_ours" })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(200)
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("does not retrieve or create when OTP current authority is gone before the first provider call", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_action_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(commands).toBeGreaterThan(1)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not retrieve when the OTP current binding no longer matches the original operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_action_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return { ...priceSuccess, providerOperationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }
      }
      return { status: "success" }
    })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not treat a mismatched SUCCEEDED OTP response as the original price operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_action_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return {
          ...priceSuccess,
          providerOperationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          providerOperationStatus: "SUCCEEDED",
        }
      }
      return { status: "success" }
    })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not create a schedule after retrieve when OTP current authority is gone", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_action_command_v1") {
        commands += 1
        if (commands <= 2) return priceSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(401)
    expect(mocks.provider.retrieveSubscription).toHaveBeenCalledWith("sub_ok")
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not create an OTP schedule after retrieve when period, item or key has changed", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    const changed = [
      { periodEnd: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString() },
      { subscriptionItemId: "si_other" },
      { idempotencyKey: "55555555-5555-4555-8555-555555555555" },
    ]
    for (const delta of changed) {
      mocks.provider.createSubscriptionSchedule.mockReset()
      mocks.rpc.mockReset()
      let commands = 0
      mocks.rpc.mockImplementation(async (name: string) => {
        if (name === "customer_action_command_v1") {
          commands += 1
          if (commands <= 2) return priceSuccess
          return { ...priceSuccess, ...delta }
        }
        return { status: "success" }
      })
      const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
        cookie: `${sessionCookie}=${"c".repeat(64)}`,
        "idempotency-key": "33333333-3333-4333-8333-333333333333",
      }))
      expect(response.status).toBe(401)
      expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
      expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
    }
    mocks.provider.createSubscriptionSchedule.mockReset()
    mocks.rpc.mockReset()
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_action_command_v1") {
        commands += 1
        if (commands <= 2) return priceSuccess
        return { status: "success", unapplied: true, reason: "cancel_at_period_end" }
      }
      return { status: "success" }
    })
    const cancelled = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(cancelled.status).toBe(200)
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("creates an OTP price schedule only after the scoped recheck authorizes the exact operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    mocks.provider.createSubscriptionSchedule.mockResolvedValue({
      id: "sub_sched_created", subscriptionId: "sub_ok", livemode: false,
    })
    mocks.rpc.mockResolvedValue(priceSuccess)
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(200)
    expect(mocks.provider.createSubscriptionSchedule).toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledWith("guard_record_price_schedule_v1", expect.objectContaining({
      p_operation: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      p_schedule_id: "sub_sched_created",
    }))
  })

  it("acknowledges an already-succeeded OTP price schedule without a provider call", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ ...priceSuccess, providerOperationStatus: "SUCCEEDED" })
    const response = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(response.status).toBe(200)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("declares the trusted live lane only on exact Guard price accept", async () => {
    mocks.declaredLivemodeField.mockReturnValue({ declaredLivemode: "true" })
    mocks.rpc.mockResolvedValue({ status: "success", actionStatus: "COMPLETED" })
    const price = await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(price.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("customer_action_command_v1", expect.objectContaining({
      p_data: { accepted: true, declaredLivemode: "true" },
    }))

    mocks.rpc.mockClear()
    mocks.rpc.mockResolvedValue({ status: "success", actionStatus: "COMPLETED" })
    const consent = await commandPost(req("/api/action/command", {
      operation: "accept", accepted: true, consentVersion: "GUARD_RECURRING_CONSENT_V1",
    }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "44444444-4444-4444-8444-444444444444",
    }))
    expect(consent.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("customer_action_command_v1", expect.objectContaining({
      p_data: { accepted: true, consentVersion: "GUARD_RECURRING_CONSENT_V1" },
    }))
  })

  it("does not invent a live declaration when the trusted lane is unset", async () => {
    mocks.declaredLivemodeField.mockReturnValue({})
    mocks.rpc.mockResolvedValue({ status: "success", actionStatus: "COMPLETED" })
    await commandPost(req("/api/action/command", { operation: "accept", accepted: true }, {
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    }))
    expect(mocks.rpc).toHaveBeenCalledWith("customer_action_command_v1", expect.objectContaining({
      p_data: { accepted: true },
    }))
  })
})
