import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"
import { portalInviteHandoffCookieName } from "./config"

const cookieGet = vi.fn()
const loadOnboarding = vi.fn()
const portalSession = vi.fn()

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet, set: vi.fn() }),
}))
vi.mock("@/lib/portal/onboarding/load", () => ({
  loadOnboardingStatus: (...args: unknown[]) => loadOnboarding(...args),
}))
vi.mock("@/lib/portal/onboarding/flag", () => ({
  commercialOfferReadEnabled: () => process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED === "true",
  onboardingStatusReadEnabled: () => process.env.CUSTOMER_ONBOARDING_STATUS_READ_ENABLED === "true",
}))
vi.mock("@/lib/portal/session", () => ({
  portalSessionFromToken: (...args: unknown[]) => portalSession(...args),
}))
vi.mock("@/lib/portal/products-hub", () => ({
  productsHubEnabled: () => process.env.CUSTOMER_PRODUCTS_HUB_ENABLED === "true",
}))
vi.mock("@/lib/portal/config", async original => {
  const actual = await original<typeof import("./config")>()
  return {
    ...actual,
    portalAvailable: () => process.env.CUSTOMER_PORTAL_ENABLED === "true",
  }
})

const invitation = "ab".repeat(32)
const origin = "https://customer.profilerelaunch.com"

function eligibleRequest(offerRef = "VC-26-W6WUPJ") {
  return {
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
    offerRef,
    offerState: "eligible",
  }
}

describe("invite offer return", () => {
  beforeEach(() => {
    cookieGet.mockReset()
    loadOnboarding.mockReset()
    portalSession.mockReset()
    vi.unstubAllEnvs()
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ORIGIN", origin)
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
    vi.stubEnv("SUPABASE_SECRET_KEY", "test")
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  })

  it("reads a just-completed invitation handoff without mutating cookies in a Server Component", async () => {
    cookieGet.mockReturnValue({ value: invitation })
    const { hasInviteHandoffCookie, inviteHandoffInvitationHash } = await import("./invite-return")
    expect(inviteHandoffInvitationHash("1")).toBeNull()
    expect(inviteHandoffInvitationHash(invitation)).toBe(invitation)
    expect(await hasInviteHandoffCookie()).toBe(true)
    expect(cookieGet).toHaveBeenCalledWith(portalInviteHandoffCookieName())
  })

  it("returns exactly one eligible Telloya offer path after a handoff cookie", async () => {
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [eligibleRequest()],
    })
    const { resolveInviteOfferReturnPath } = await import("./invite-return")
    expect(await resolveInviteOfferReturnPath()).toBe("/portal/onboarding/offer/VC-26-W6WUPJ")
  })

  it("does not invent an offer path when more than one eligible offer exists", async () => {
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [
        eligibleRequest("VC-26-AAAAA2"),
        eligibleRequest("VC-26-BBBBB3"),
      ],
    })
    const { resolveInviteOfferReturnPath } = await import("./invite-return")
    expect(await resolveInviteOfferReturnPath()).toBeNull()
  })

  it("clears the handoff cookie on the route-handler response and redirects to the eligible offer", async () => {
    portalSession.mockResolvedValue({ customerId: "customer-1" })
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [eligibleRequest()],
    })
    const { continueInviteHandoff } = await import("./invite-handoff")
    const request = new NextRequest(`${origin}/api/portal/auth/invite/handoff`, {
      headers: {
        cookie: `pr-portal-dev=${"b".repeat(64)}; ${portalInviteHandoffCookieName()}=${invitation}`,
      },
    })
    const response = await continueInviteHandoff(request)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(`${origin}/portal/onboarding/offer/VC-26-W6WUPJ`)
    const setCookie = response.headers.getSetCookie().join("\n")
    expect(setCookie).toMatch(new RegExp(`${portalInviteHandoffCookieName()}=;`))
  })

  it("falls back to My Products when the handoff invitation cannot bind to a sole eligible offer", async () => {
    portalSession.mockResolvedValue({ customerId: "customer-1" })
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [
        eligibleRequest("VC-26-AAAAA2"),
        eligibleRequest("VC-26-BBBBB3"),
      ],
    })
    const { continueInviteHandoff } = await import("./invite-handoff")
    const request = new NextRequest(`${origin}/api/portal/auth/invite/handoff`, {
      headers: {
        cookie: `pr-portal-dev=${"b".repeat(64)}; ${portalInviteHandoffCookieName()}=${invitation}`,
      },
    })
    const response = await continueInviteHandoff(request)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(`${origin}/portal/products`)
    expect(response.headers.getSetCookie().join("\n")).toMatch(new RegExp(`${portalInviteHandoffCookieName()}=;`))
  })

  it("does not call cookies().set from the portal page handoff check", async () => {
    const source = (await import("node:fs")).readFileSync(
      new URL("../../app/portal/page.tsx", import.meta.url),
      "utf8",
    )
    expect(source).toContain("hasInviteHandoffCookie")
    expect(source).toContain('/api/portal/auth/invite/handoff')
    expect(source).not.toContain("consumeInviteHandoffCookie")
    expect(source).not.toMatch(/jar\.set|cookies\(\)\s*\.\s*set\(/)
    const handoff = await import("./invite-return")
    expect(handoff).not.toHaveProperty("consumeInviteHandoffCookie")
    const cleared = handoff.clearInviteHandoffOnResponse(NextResponse.redirect(`${origin}/portal/products`))
    expect(cleared.headers.getSetCookie().join("\n")).toMatch(new RegExp(`${portalInviteHandoffCookieName()}=;`))
  })
})
