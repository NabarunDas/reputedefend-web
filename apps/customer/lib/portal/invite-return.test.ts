import { beforeEach, describe, expect, it, vi } from "vitest"

const cookieGet = vi.fn()
const cookieSet = vi.fn()
const loadOnboarding = vi.fn()

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet, set: cookieSet }),
}))
vi.mock("@/lib/portal/onboarding/load", () => ({
  loadOnboardingStatus: (...args: unknown[]) => loadOnboarding(...args),
}))
vi.mock("@/lib/portal/onboarding/flag", () => ({
  commercialOfferReadEnabled: () => process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED === "true",
  onboardingStatusReadEnabled: () => process.env.CUSTOMER_ONBOARDING_STATUS_READ_ENABLED === "true",
}))

describe("invite offer return", () => {
  beforeEach(() => {
    cookieGet.mockReset()
    cookieSet.mockReset()
    loadOnboarding.mockReset()
    vi.unstubAllEnvs()
  })

  it("returns exactly one eligible Telloya offer path after a handoff cookie", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    cookieGet.mockReturnValue({ value: "1" })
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
    const { consumeInviteHandoffCookie, resolveInviteOfferReturnPath } = await import("./invite-return")
    expect(await consumeInviteHandoffCookie()).toBe(true)
    expect(cookieSet).toHaveBeenCalled()
    expect(await resolveInviteOfferReturnPath()).toBe("/portal/onboarding/offer/VC-26-W6WUPJ")
  })

  it("does not invent an offer path when more than one eligible offer exists", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    loadOnboarding.mockResolvedValue({
      status: "ready",
      requests: [
        {
          product: "Telloya",
          stage: "awaiting_customer",
          statusLabel: "Offer prepared",
          waitingFor: "you",
          customerActionRequired: true,
          businessName: "One",
          locations: null,
          completed: [],
          nextStep: "Review",
          receivedAt: "2026-11-01T09:00:00.000Z",
          updatedAt: "2026-11-01T09:30:00.000Z",
          offerRef: "VC-26-AAAAA2",
          offerState: "eligible",
        },
        {
          product: "Telloya",
          stage: "awaiting_customer",
          statusLabel: "Offer prepared",
          waitingFor: "you",
          customerActionRequired: true,
          businessName: "Two",
          locations: null,
          completed: [],
          nextStep: "Review",
          receivedAt: "2026-11-02T09:00:00.000Z",
          updatedAt: "2026-11-02T09:30:00.000Z",
          offerRef: "VC-26-BBBBB3",
          offerState: "eligible",
        },
      ],
    })
    const { resolveInviteOfferReturnPath } = await import("./invite-return")
    expect(await resolveInviteOfferReturnPath()).toBeNull()
  })
})
