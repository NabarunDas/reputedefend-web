import { describe, expect, it } from "vitest"
import { INVITED_CONTINUE_PORTAL, invitedContinueFromRequests, invitedContinuePath } from "./invited-continue"
import type { OnboardingRequestView } from "./onboarding/types"

function request(overrides: Partial<OnboardingRequestView> = {}): OnboardingRequestView {
  return {
    product: "Telloya",
    stage: "awaiting_customer",
    statusLabel: "Your offer is ready",
    waitingFor: "you",
    customerActionRequired: true,
    businessName: "Harbour Bakery",
    locations: ["High Street"],
    completed: ["Offer recorded"],
    nextStep: "Review the offer.",
    receivedAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:30:00.000Z",
    offerRef: "VC-26-T49EBU",
    offerState: "eligible",
    ...overrides,
  }
}

describe("invited continue destination", () => {
  it("allows only the portal home or one server-shaped offer path", () => {
    expect(invitedContinuePath("/portal")).toBe("/portal")
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-T49EBU")).toBe("/portal/onboarding/offer/VC-26-T49EBU")
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-T49EBU?next=/portal/account")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/account")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-IIIIII")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("//evil.example")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("https://customer.profilerelaunch.com/portal")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath(undefined)).toBe(INVITED_CONTINUE_PORTAL)
  })

  it("opens a single eligible offer and otherwise stays on My Products", () => {
    expect(invitedContinueFromRequests([request()])).toBe("/portal/onboarding/offer/VC-26-T49EBU")
    expect(invitedContinueFromRequests([
      request(),
      request({ offerRef: "VC-26-AB2347", businessName: "North Yard" }),
    ])).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromRequests([request({ offerState: "accepted" })])).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromRequests([request({ offerRef: null, offerState: null })])).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromRequests([])).toBe(INVITED_CONTINUE_PORTAL)
  })
})
