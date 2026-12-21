import { describe, expect, it } from "vitest"
import {
  INVITED_CONTINUE_PORTAL,
  invitedContinueFromInvitation,
  invitedContinuePath,
  offerContinuePathFromRef,
  offerContinueRefFromPath,
} from "./invited-continue"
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
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")).toBe("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-T49EBU?next=/portal/account")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-T49EBU?product=recovery")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/account")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/onboarding/offer/VC-26-IIIIII")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("//evil.example")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("https://customer.profilerelaunch.com/portal")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath(undefined)).toBe(INVITED_CONTINUE_PORTAL)
  })

  it("opens the eligible offer bound to the redeemed invitation, including when the customer has another offer", () => {
    const bakery = request()
    const yard = request({ offerRef: "VC-26-AB2347", businessName: "North Yard" })
    expect(invitedContinueFromInvitation([bakery, yard], "VC-26-AB2347")).toBe("/portal/onboarding/offer/VC-26-AB2347?product=telloya")
    expect(invitedContinueFromInvitation([bakery, yard], "VC-26-T49EBU")).toBe("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")
    expect(invitedContinueFromInvitation([bakery], "VC-26-T49EBU")).toBe("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")
    expect(invitedContinueFromInvitation([bakery, yard], "VC-26-ZZZZZZ")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromInvitation([bakery], null)).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromInvitation([request({ offerState: "accepted" })], "VC-26-T49EBU")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromInvitation([request({ offerRef: null, offerState: null })], "VC-26-T49EBU")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromInvitation([], "VC-26-T49EBU")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinueFromInvitation([request({ product: "Complete" })], "VC-26-T49EBU")).toBe("/portal/onboarding/offer/VC-26-T49EBU")
  })

  it("reads an offer reference only from an allowlisted proposal path", () => {
    expect(offerContinueRefFromPath("/portal/onboarding/offer/VC-26-T49EBU")).toBe("VC-26-T49EBU")
    expect(offerContinueRefFromPath("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")).toBe("VC-26-T49EBU")
    expect(offerContinueRefFromPath("/portal/onboarding/offer/visual")).toBeNull()
    expect(offerContinueRefFromPath("/portal/onboarding/offer/VC-26-T49EBU/extra")).toBeNull()
    expect(offerContinueRefFromPath("/portal")).toBeNull()
    expect(offerContinuePathFromRef("VC-26-T49EBU")).toBe("/portal/onboarding/offer/VC-26-T49EBU")
    expect(offerContinuePathFromRef("VC-26-T49EBU", "Telloya")).toBe("/portal/onboarding/offer/VC-26-T49EBU?product=telloya")
    expect(offerContinuePathFromRef("VC-26-T49EBU", "Complete")).toBe("/portal/onboarding/offer/VC-26-T49EBU")
    expect(offerContinuePathFromRef("not-an-offer")).toBe(INVITED_CONTINUE_PORTAL)
  })
})
