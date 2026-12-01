import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { readFileSync } from "node:fs"

/**
 * Regression for the invited OTP → handoff route → offer/hub journey.
 * Exercises the real Route Handler cookie boundary (no Server Component cookies().set).
 */

const state = vi.hoisted(() => ({
  issued: 0,
  rpc: vi.fn(),
  createUser: vi.fn(),
  listUsers: vi.fn(),
  updateUserById: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  users: [] as Array<{ id: string; email: string; email_confirmed_at: string | null }>,
}))

vi.mock("@/lib/backend", async original => {
  const { createHash } = await import("node:crypto")
  return {
    ...await original<typeof import("@/lib/backend")>(),
    backend: () => ({
      rpc: state.rpc,
      identity: { auth: { signInWithOtp: state.signInWithOtp, verifyOtp: state.verifyOtp } },
      database: { auth: { admin: { createUser: state.createUser, listUsers: state.listUsers, updateUserById: state.updateUserById, signOut: state.signOut } } },
      revokeProviderSession: state.signOut,
    }),
    newToken: () => {
      state.issued += 1
      return (state.issued % 2 === 0 ? "b" : "a").repeat(64)
    },
    tokenHash: (value: string) => createHash("sha256").update(value).digest("hex"),
  }
})

const loadOnboarding = vi.hoisted(() => vi.fn())
const portalSession = vi.hoisted(() => vi.fn())
vi.mock("@/lib/portal/onboarding/load", () => ({
  loadOnboardingStatus: (...args: unknown[]) => loadOnboarding(...args),
}))
vi.mock("@/lib/portal/onboarding/flag", () => ({
  commercialOfferReadEnabled: () => process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED === "true",
  onboardingStatusReadEnabled: () => process.env.CUSTOMER_ONBOARDING_STATUS_READ_ENABLED === "true",
}))
vi.mock("@/lib/portal/products-hub", () => ({
  productsHubEnabled: () => process.env.CUSTOMER_PRODUCTS_HUB_ENABLED === "true",
}))
vi.mock("@/lib/portal/session", () => ({
  portalSessionFromToken: (...args: unknown[]) => portalSession(...args),
}))
vi.mock("@/lib/portal/config", async original => {
  const actual = await original<typeof import("./config")>()
  return {
    ...actual,
    portalAvailable: () => process.env.CUSTOMER_PORTAL_ENABLED === "true",
  }
})

import { POST as inviteVerify } from "@/app/api/portal/auth/invite/verify/route"
import { POST as ordinaryVerify } from "@/app/api/portal/auth/verify/route"
import { continueInviteHandoff } from "@/lib/portal/invite-handoff"
import {
  portalInviteCookieName,
  portalInviteHandoffCookieName,
  portalPendingCookieName,
  portalSessionCookieName,
} from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const customerId = "22222222-2222-4222-8222-222222222222"
const authUser = "66666666-6666-4666-8666-666666666666"
const token = "d".repeat(64)
const pending = "c".repeat(64)
const hash = (value: string) => createHash("sha256").update(value).digest("hex")

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}${path}`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

function get(path: string, cookie = "") {
  return new NextRequest(`${origin}${path}`, {
    method: "GET",
    headers: cookie ? { cookie } : {},
  })
}

describe("invite OTP handoff browser journey", () => {
  beforeEach(() => {
    state.issued = 0
    state.users = [{ id: authUser, email: "alex@example.com", email_confirmed_at: null }]
    state.rpc.mockReset()
    state.createUser.mockReset().mockImplementation(async ({ email, email_confirm }: { email: string; email_confirm: boolean }) => {
      const existing = state.users.find(user => user.email === email)
      if (existing) return { data: { user: null }, error: { message: "User already registered" } }
      const user = { id: authUser, email, email_confirmed_at: email_confirm ? "2026-09-28T12:00:00.000Z" : null }
      state.users.push(user)
      return { data: { user: { ...user } }, error: null }
    })
    state.listUsers.mockReset().mockImplementation(async () => ({ data: { users: state.users.map(user => ({ ...user })) }, error: null }))
    state.updateUserById.mockReset().mockImplementation(async (id: string, attributes: { email_confirm: boolean }) => {
      const user = state.users.find(entry => entry.id === id)
      if (!user) return { data: { user: null }, error: { message: "missing" } }
      if (attributes.email_confirm) user.email_confirmed_at = "2026-09-28T12:00:00.000Z"
      return { data: { user: { ...user } }, error: null }
    })
    state.signInWithOtp.mockReset().mockResolvedValue({ error: null })
    state.verifyOtp.mockReset().mockImplementation(async ({ token: code }: { token: string }) => {
      const user = state.users[0]
      if (!user || code !== "12345678") return { data: { user: null, session: null }, error: { message: "bad code" } }
      user.email_confirmed_at = "2026-11-01T21:00:00.000Z"
      return {
        data: { user: { ...user }, session: { access_token: "provider-access" } },
        error: null,
      }
    })
    state.signOut.mockReset().mockResolvedValue({ error: null })
    loadOnboarding.mockReset()
    portalSession.mockReset().mockImplementation(async (token?: string) => (
      token && /^[a-f0-9]{64}$/.test(token)
        ? {
            customerId,
            authUserId: authUser,
            email: "alex@example.com",
            authenticatedAt: "2026-11-01T21:00:00.000Z",
            expiresAt: "2026-11-02T05:00:00.000Z",
          }
        : null
    ))
    vi.unstubAllEnvs()
    vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    vi.stubEnv("CUSTOMER_INVITED_LOGIN_ENABLED", "true")
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ORIGIN", origin)
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
    vi.stubEnv("SUPABASE_SECRET_KEY", "test")
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("after invited OTP, the handoff route returns the authorized offer without a Server Component cookie write", async () => {
    const invitation = hash(token)
    state.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_attempt_invited_otp_v1") return { status: "ok", email: "alex@example.com", customerId }
      if (name === "customer_portal_finish_invited_otp_v1") return { status: "ok" }
      if (name === "customer_portal_session_v1") {
        return {
          customerId,
          authUserId: authUser,
          email: "alex@example.com",
          authenticatedAt: "2026-11-01T21:00:00.000Z",
          expiresAt: "2026-11-02T05:00:00.000Z",
        }
      }
      return { status: "unavailable" }
    })
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [{
        product: "Telloya",
        stage: "awaiting_customer",
        statusLabel: "Offer prepared",
        waitingFor: "you",
        customerActionRequired: true,
        businessName: "ABC Plumbing",
        locations: ["Workshop"],
        completed: ["Offer recorded"],
        nextStep: "Review the offer.",
        receivedAt: "2026-11-01T09:00:00.000Z",
        updatedAt: "2026-11-01T09:30:00.000Z",
        offerRef: "VC-26-W6WUPJ",
        offerState: "eligible",
      }],
    })

    const verified = await inviteVerify(post("/api/portal/auth/invite/verify", { code: "12345678" }, {
      cookie: `${portalPendingCookieName()}=${pending}; ${portalInviteCookieName()}=${invitation}`,
    }))
    expect(verified.status).toBe(200)
    const session = verified.cookies.get(portalSessionCookieName())?.value
    const handoff = verified.cookies.get(portalInviteHandoffCookieName())?.value
    expect(session).toMatch(/^[a-f0-9]{64}$/)
    expect(handoff).toBe(invitation)

    const continued = await continueInviteHandoff(get(
      "/api/portal/auth/invite/handoff",
      `${portalSessionCookieName()}=${session}; ${portalInviteHandoffCookieName()}=${handoff}`,
    ))
    expect(portalSession).toHaveBeenCalledWith(session)
    expect(continued.status).toBe(303)
    expect(continued.headers.get("location")).toBe(`${origin}/portal/onboarding/offer/VC-26-W6WUPJ`)
    expect(continued.headers.getSetCookie().join("\n")).toMatch(new RegExp(`${portalInviteHandoffCookieName()}=;`))
    expect(continued.status).not.toBe(500)

    const portalPage = readFileSync(new URL("../../app/portal/page.tsx", import.meta.url), "utf8")
    expect(portalPage).toContain('redirect("/api/portal/auth/invite/handoff")')
    expect(portalPage).not.toContain("consumeInviteHandoffCookie")
    expect(portalPage).not.toMatch(/jar\.set|cookies\(\)\s*\.\s*set\(/)
  })

  it("falls back to My Products when invited OTP cannot bind a sole eligible offer", async () => {
    const invitation = hash(token)
    state.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_attempt_invited_otp_v1") return { status: "ok", email: "alex@example.com", customerId }
      if (name === "customer_portal_finish_invited_otp_v1") return { status: "ok" }
      if (name === "customer_portal_session_v1") {
        return {
          customerId,
          authUserId: authUser,
          email: "alex@example.com",
          authenticatedAt: "2026-11-01T21:00:00.000Z",
          expiresAt: "2026-11-02T05:00:00.000Z",
        }
      }
      return { status: "unavailable" }
    })
    loadOnboarding.mockResolvedValue({ status: "ready", requests: [] })

    const verified = await inviteVerify(post("/api/portal/auth/invite/verify", { code: "12345678" }, {
      cookie: `${portalPendingCookieName()}=${pending}; ${portalInviteCookieName()}=${invitation}`,
    }))
    expect(verified.status).toBe(200)
    const session = verified.cookies.get(portalSessionCookieName())?.value
    const handoff = verified.cookies.get(portalInviteHandoffCookieName())?.value
    const continued = await continueInviteHandoff(get(
      "/api/portal/auth/invite/handoff",
      `${portalSessionCookieName()}=${session}; ${portalInviteHandoffCookieName()}=${handoff}`,
    ))
    expect(continued.status).toBe(303)
    expect(continued.headers.get("location")).toBe(`${origin}/portal/products`)
  })

  it("keeps ordinary login on My Products and clears any stale invitation handoff", async () => {
    state.users = [{ id: authUser, email: "alex@example.com", email_confirmed_at: "2026-09-28T12:00:00.000Z" }]
    state.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_attempt_otp_v1") return { status: "ok", email: "alex@example.com", customerId }
      if (name === "customer_portal_finish_otp_v1") return { status: "ok" }
      if (name === "customer_portal_session_v1") {
        return {
          customerId,
          authUserId: authUser,
          email: "alex@example.com",
          authenticatedAt: "2026-11-01T21:00:00.000Z",
          expiresAt: "2026-11-02T05:00:00.000Z",
        }
      }
      return { status: "unavailable" }
    })
    const stale = hash("stale-invitation")
    const verified = await ordinaryVerify(post("/api/portal/auth/verify", { code: "12345678" }, {
      cookie: `${portalPendingCookieName()}=${pending}; ${portalInviteHandoffCookieName()}=${stale}`,
    }))
    expect(verified.status).toBe(200)
    expect(verified.cookies.get(portalInviteHandoffCookieName())?.value).toBe("")
    const session = verified.cookies.get(portalSessionCookieName())?.value
    const continued = await continueInviteHandoff(get(
      "/api/portal/auth/invite/handoff",
      `${portalSessionCookieName()}=${session}`,
    ))
    expect(continued.status).toBe(303)
    expect(continued.headers.get("location")).toBe(`${origin}/portal/products`)
  })
})
