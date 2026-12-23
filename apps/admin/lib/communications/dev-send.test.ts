import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { sessionCookie } from "@/lib/auth/config"
import { devSendEmailCommand, fenceDevSendRpc, settleDevSendEmailClaim, type DevSendClaim } from "./dev-send"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  attach: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "skipped"),
  sessionFromToken: vi.fn(),
}))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  sessionFromToken: (token: string | undefined) => mocks.sessionFromToken(token),
}))
vi.mock("./receptionist-review-mail", () => ({
  attachBrandedReceptionistReviewMail: (...args: unknown[]) => mocks.attach(...args),
}))

const origin = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const key = "33333333-3333-4333-8333-333333333333"
const communicationId = "55555555-5555-4555-8555-555555555555"
const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const lease = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const session = "a".repeat(64)
const linkSecret = "communication-link-secret-for-tests-32b"
const resendKey = "re_dev_placeholder"

const lane = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "develop",
  VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app",
  SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
  SUPABASE_SECRET_KEY: "test-secret",
  SUPABASE_PUBLISHABLE_KEY: "test-publishable",
  AWS_EVIDENCE_BUCKET: "profilerelaunch-evidence-dev-01",
  CUSTOMER_ORIGIN: portal,
  ADMIN_AUTH_ENABLED: "true",
  COMMUNICATIONS_SEND_ENABLED: "true",
  JOB_PROVIDER_MODE: "production",
  RESEND_API_KEY: resendKey,
  COMMUNICATIONS_FROM_EMAIL: "ops@example.com",
  COMMUNICATIONS_LINK_SECRET: linkSecret,
  JOB_WORKER_CADENCE_SECONDS: "86400",
}

function req(body: unknown, headers: Record<string, string> = {}, url = `${origin}/api/operations/dev-send-email`) {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      origin: new URL(url).origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${session}`,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

function loaded(customerOrigin: string, htmlOrigin = customerOrigin) {
  return {
    status: "success",
    lifecycle: "QUEUED",
    deliveryStatus: "NONE",
    contentLocked: true,
    contentVersion: 1,
    recipient: "alex@example.com",
    subject: "Evidence needed",
    bodyText: `Please upload at ${customerOrigin}/action/${actionId}`,
    bodyHtml: `<p>Please upload at ${htmlOrigin}/action/${actionId}</p>`,
    templateKey: "EVIDENCE_REQUEST",
    customerActionId: actionId,
    customerOrigin,
    senderAddress: "ops@example.com",
    linkKeyVersion: 1,
    firstProviderAttemptAt: null,
    suppressed: false,
  }
}

function claim(extra: Partial<DevSendClaim> = {}): DevSendClaim {
  return {
    status: "success",
    replay: false,
    jobId,
    jobType: "SEND_EMAIL",
    idempotencyKey: `send-email:${communicationId}:v1`,
    payload: { communicationId, contentVersion: 1 },
    leaseToken: lease,
    ...extra,
  }
}

function staffSession(extra: Record<string, unknown> = {}) {
  return {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    userId: "11111111-1111-4111-8111-111111111111",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString(),
    ...extra,
  }
}

beforeEach(() => {
  mocks.rpc.mockReset()
  mocks.attach.mockReset()
  mocks.attach.mockResolvedValue("skipped")
  mocks.sessionFromToken.mockReset()
  mocks.sessionFromToken.mockResolvedValue(staffSession())
  for (const [name, value] of Object.entries(lane)) vi.stubEnv(name, value)
})
afterEach(() => vi.unstubAllEnvs())

describe("DEV queued email command", () => {
  it("stays unavailable outside the develop DEV lane and does not claim a job", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    const hidden = await devSendEmailCommand(req({ communicationId, confirmed: true }))
    expect(hidden.status).toBe(404)
    expect(await hidden.json()).toEqual({ message: "Unavailable." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("requires a session and an exact confirmed body", async () => {
    const signedOut = await devSendEmailCommand(req({ communicationId, confirmed: true }, { cookie: "" }))
    expect(signedOut.status).toBe(401)
    expect(mocks.sessionFromToken).not.toHaveBeenCalled()
    expect(mocks.attach).not.toHaveBeenCalled()
    const extra = await devSendEmailCommand(req({ communicationId, confirmed: true, recipient: "alex@example.com" }))
    expect(extra.status).toBe(400)
    const unconfirmed = await devSendEmailCommand(req({ communicationId, confirmed: false }))
    expect(unconfirmed.status).toBe(400)
    expect(await unconfirmed.json()).toEqual({ message: "Confirm the queued email before sending." })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(JSON.stringify(await extra.json())).not.toMatch(/alex@example.com/)
  })

  it("refuses to claim when the development sender is not configured", async () => {
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "")
    const closed = await devSendEmailCommand(req({ communicationId, confirmed: true }))
    expect(closed.status).toBe(403)
    expect(await closed.json()).toEqual({
      message: "Outgoing customer email is not enabled on this development preview. Reviewed drafts are preserved until the development sender, customer portal, and evidence bucket are configured.",
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not call the provider when the stored upload host is the production portal", async () => {
    const calls: string[] = []
    const send = vi.fn()
    mocks.rpc.mockImplementation(async (name: string) => {
      calls.push(name)
      if (name === "admin_dev_send_email_claim_v1") return claim()
      if (name === "communication_load_send_v1") return loaded("https://customer.profilerelaunch.com")
      if (name === "job_fail_v1") return { status: "success" }
      throw new Error(`unexpected ${name}`)
    })
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: "The queued email was not accepted. It was not submitted again." })
    expect(send).not.toHaveBeenCalled()
    expect(calls).toEqual(["admin_dev_send_email_claim_v1", "communication_load_send_v1", "job_fail_v1"])
    expect(calls).not.toEqual(expect.arrayContaining(["job_promote_outbox_v1", "job_claim_batch_v1"]))
    const fail = mocks.rpc.mock.calls.find(call => call[0] === "job_fail_v1")
    expect(fail?.[1]).toMatchObject({ p_retryable: false, p_error: "Secure upload link cannot be materialised" })
  })

  it("submits one approved email through the durable job and hides credentials", async () => {
    const calls: string[] = []
    const send = vi.fn(async () => ({ ok: true as const, providerMessageId: "msg_test", replay: false }))
    mocks.rpc.mockImplementation(async (name: string) => {
      calls.push(name)
      if (name === "admin_dev_send_email_claim_v1") return claim()
      if (name === "communication_load_send_v1") return loaded(portal)
      if (name === "communication_begin_provider_attempt_v1") {
        return { status: "success", providerCallPermitted: true, firstProviderAttemptAt: "2026-10-21T11:00:00.000Z" }
      }
      if (name === "communication_mark_provider_accepted_v1" || name === "job_complete_v1") return { status: "success" }
      throw new Error(`unexpected ${name}`)
    })
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({ message: "The queued email was submitted to the email provider." })
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${resendKey}|${linkSecret}|${session}|alex@example.com`))
    expect(send).toHaveBeenCalledTimes(1)
    const sent = send.mock.calls[0] as unknown as [{ idempotencyKey: string; text: string; html: string }]
    expect(sent[0].idempotencyKey).toBe(`send-email:${communicationId}:v1`)
    expect(sent[0].text).toContain(`${portal}/action/${actionId}#t=`)
    expect(sent[0].html).toContain(`${portal}/action/${actionId}#t=`)
    expect(sent[0].text).not.toContain("customer.profilerelaunch.com")
    expect(sent[0].html).not.toContain("customer.profilerelaunch.com")
    expect(mocks.sessionFromToken).toHaveBeenCalledWith(session)
    expect(mocks.rpc.mock.calls[0]).toEqual(["admin_dev_send_email_claim_v1", {
      p_token: createHash("sha256").update(session).digest("hex"),
      p_request: key,
      p_communication: communicationId,
      p_confirmed: true,
      p_customer_origin: portal,
    }])
    expect(calls).not.toEqual(expect.arrayContaining([
      "job_promote_outbox_v1",
      "job_claim_batch_v1",
      "guard_enqueue_daily_reconcile_v1",
    ]))
  })

  it("does not send when the HTML upload host differs from the plain-text DEV portal", async () => {
    const calls: string[] = []
    const send = vi.fn()
    mocks.rpc.mockImplementation(async (name: string) => {
      calls.push(name)
      if (name === "admin_dev_send_email_claim_v1") return claim()
      if (name === "communication_load_send_v1") return {
        ...loaded(portal, "https://customer.profilerelaunch.com"),
        bodyHtml: `<p>Please upload at ${portal}/action/${actionId}</p><p>https://customer.profilerelaunch.com/action/${actionId}</p>`,
      }
      if (name === "job_fail_v1") return { status: "success" }
      throw new Error(`unexpected ${name}`)
    })
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(409)
    expect(send).not.toHaveBeenCalled()
    expect(calls).toEqual(["admin_dev_send_email_claim_v1", "communication_load_send_v1", "job_fail_v1"])
  })

  it("does not send again when the same request is still running", async () => {
    const send = vi.fn()
    mocks.rpc.mockResolvedValue(claim({ replay: true, currentJobStatus: "RUNNING" }))
    const running = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(running.status).toBe(409)
    expect(await running.json()).toEqual({ message: "That email is already being processed. This request will not send it again." })
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(await settleDevSendEmailClaim({
      rpc: { async rpc() { throw new Error("replay must not settle") } },
      claim: claim({ replay: true, currentJobStatus: "RUNNING" }),
      provider: { send },
    })).toBe("unavailable")
  })

  it("does not send again when provider acceptance is already unknown", async () => {
    const send = vi.fn()
    mocks.rpc.mockResolvedValue({ status: "denied", reason: "acceptance_unknown" })
    const unknown = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(unknown.status).toBe(409)
    expect(await unknown.json()).toEqual({ message: "Provider acceptance is unknown. The email was not sent again." })
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it("does not send again when the same request is replayed", async () => {
    const send = vi.fn()
    mocks.rpc.mockResolvedValue(claim({ replay: true, currentJobStatus: "SUCCEEDED" }))
    const done = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(done.status).toBe(200)
    expect(await done.json()).toEqual({ message: "That queued email was already processed." })
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it("leaves a job that is not SEND_EMAIL unchanged", async () => {
    const send = vi.fn()
    mocks.rpc.mockResolvedValue({ status: "denied", reason: "not_send_email" })
    const refused = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ message: "That job is not an approved email and was left unchanged." })
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it("blocks batch, payment and Guard calls inside the email handler", async () => {
    const calls: string[] = []
    const fenced = fenceDevSendRpc({
      async rpc<T>(name: string): Promise<T> {
        calls.push(name)
        return { status: "success" } as T
      },
    })
    await expect(fenced.rpc("job_promote_outbox_v1", {})).rejects.toThrow(/Only the queued email job/)
    await expect(fenced.rpc("job_claim_batch_v1", {})).rejects.toThrow(/Only the queued email job/)
    await expect(fenced.rpc("guard_enqueue_daily_reconcile_v1", {})).rejects.toThrow(/Only the queued email job/)
    expect(calls).toEqual([])
    await fenced.rpc("communication_load_send_v1", {})
    expect(calls).toEqual(["communication_load_send_v1"])
  })

  it("still claims a locked queued email when branded attach is skipped", async () => {
    mocks.attach.mockResolvedValue("skipped")
    const send = vi.fn(async () => ({ ok: true as const, providerMessageId: "msg_other", replay: false }))
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_dev_send_email_claim_v1") return claim()
      if (name === "communication_load_send_v1") return loaded(portal)
      if (name === "communication_begin_provider_attempt_v1") {
        return { status: "success", providerCallPermitted: true, firstProviderAttemptAt: "2026-10-21T11:00:00.000Z" }
      }
      if (name === "communication_mark_provider_accepted_v1" || name === "job_complete_v1") return { status: "success" }
      throw new Error(`unexpected ${name}`)
    })
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ message: "The queued email was submitted to the email provider." })
    expect(mocks.attach).toHaveBeenCalledWith(communicationId)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("retries branded attachment on the same queued email and does not claim while attach fails", async () => {
    mocks.attach.mockResolvedValue("failed")
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      message: "The branded review notice could not be attached. The mail provider was not called. Confirm and process this same queued email again.",
    })
    expect(mocks.attach).toHaveBeenCalledWith(communicationId)
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not send an obsolete receptionist review from Process queued email", async () => {
    mocks.attach.mockResolvedValue("already_decided")
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      message: "This receptionist has already been reviewed. The queued notice was not sent.",
    })
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("attaches then claims the same queued email", async () => {
    mocks.attach.mockResolvedValue("attached")
    const send = vi.fn(async () => ({ ok: true as const, providerMessageId: "msg_retry", replay: false }))
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_dev_send_email_claim_v1") return claim()
      if (name === "communication_load_send_v1") return loaded(portal)
      if (name === "communication_begin_provider_attempt_v1") {
        return { status: "success", providerCallPermitted: true, firstProviderAttemptAt: "2026-10-21T11:00:00.000Z" }
      }
      if (name === "communication_mark_provider_accepted_v1" || name === "job_complete_v1") return { status: "success" }
      throw new Error(`unexpected ${name}`)
    })
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ message: "The queued email was submitted to the email provider." })
    expect(mocks.sessionFromToken).toHaveBeenCalledWith(session)
    expect(mocks.attach).toHaveBeenCalledWith(communicationId)
    expect(mocks.sessionFromToken.mock.invocationCallOrder[0]).toBeLessThan(mocks.attach.mock.invocationCallOrder[0])
    expect(mocks.rpc.mock.calls.map(call => call[0])[0]).toBe("admin_dev_send_email_claim_v1")
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("does not attach when the administrator session is invalid", async () => {
    mocks.sessionFromToken.mockResolvedValue({})
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ message: "Your session has ended. Please sign in again." })
    expect(mocks.sessionFromToken).toHaveBeenCalledWith(session)
    expect(mocks.attach).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not attach when the session has expired", async () => {
    mocks.sessionFromToken.mockResolvedValue(staffSession({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    }))
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ message: "Your session has ended. Please sign in again." })
    expect(mocks.attach).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not attach when the session has been revoked", async () => {
    mocks.sessionFromToken.mockResolvedValue(null)
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ message: "Your session has ended. Please sign in again." })
    expect(mocks.attach).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not attach when the last Admin sign-in is stale", async () => {
    mocks.sessionFromToken.mockResolvedValue(staffSession({
      createdAt: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    }))
    mocks.rpc.mockImplementation(async (name: string) => { throw new Error(`unexpected ${name}`) })
    const send = vi.fn()
    const response = await devSendEmailCommand(req({ communicationId, confirmed: true }), { provider: { send } })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      message: "Sign out and sign in with a new email code, then try again within 30 minutes.",
    })
    expect(mocks.attach).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
