import { describe, expect, it } from "vitest"
import {
  INVITED_CONTINUE_PORTAL,
  caseOwned,
  enquiryOwned,
  invitedContinueFromInvitation,
  invitedContinuePath,
  offerContinuePathFromRef,
  offerContinueRefFromPath,
  parsePortalContinueToken,
  portalContinuePathFromToken,
  portalContinueTokenFromPath,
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
  it("allows only the portal home or one server-shaped offer, enquiry, or workspace path", () => {
    const enquiry = `/portal/telloya/enquiries/te-${"ab".repeat(32)}`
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
    expect(invitedContinuePath(enquiry)).toBe(enquiry)
    expect(invitedContinuePath(`${enquiry}?next=/portal/account`)).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/telloya")).toBe("/portal/telloya")
    expect(invitedContinuePath("/portal/telloya/calls")).toBe("/portal/telloya/calls")
    expect(invitedContinuePath("/portal/telloya/enquiries")).toBe("/portal/telloya/enquiries")
    expect(invitedContinuePath("/portal/telloya/usage")).toBe("/portal/telloya/usage")
    expect(invitedContinuePath("/portal/onboarding/setup")).toBe("/portal/onboarding/setup")
    expect(invitedContinuePath("/portal/payments")).toBe("/portal/payments")
    expect(invitedContinuePath("/portal/recovery")).toBe("/portal/recovery")
    expect(invitedContinuePath("/portal/cases/PR-26-ABCDEF")).toBe("/portal/cases/PR-26-ABCDEF")
    expect(invitedContinuePath("/portal/cases/PR-26-ABCDEF/service")).toBe("/portal/cases/PR-26-ABCDEF/service")
    expect(invitedContinuePath("/portal/cases/PR-26-ABCDEF/payments")).toBe("/portal/cases/PR-26-ABCDEF/payments")
    expect(invitedContinuePath("/portal/cases/RV-26-ABCDEF/documents")).toBe("/portal/cases/RV-26-ABCDEF/documents")
    expect(invitedContinuePath("/portal/cases/PR-26-ABCDEF/extra")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/onboarding/setup/VC-26-T49EBU/connection")).toBe("/portal/onboarding/setup/VC-26-T49EBU/connection")
    expect(invitedContinuePath("/portal/onboarding/setup/VC-26-T49EBU/receptionist")).toBe("/portal/onboarding/setup/VC-26-T49EBU/receptionist")
    expect(invitedContinuePath("https://evil.example/portal/telloya")).toBe(INVITED_CONTINUE_PORTAL)
    expect(invitedContinuePath("/portal/telloya/enquiries/te-not-a-hash")).toBe(INVITED_CONTINUE_PORTAL)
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

  it("stores a host-only destination token, never a URL or open redirect", () => {
    const selector = `te-${"ab".repeat(32)}`
    expect(portalContinueTokenFromPath("/portal/onboarding/offer/VC-26-T49EBU")).toBe("VC-26-T49EBU")
    expect(portalContinueTokenFromPath(`/portal/telloya/enquiries/${selector}`)).toBe(selector)
    expect(portalContinueTokenFromPath("/portal/telloya")).toBe("telloya")
    expect(portalContinueTokenFromPath("/portal/onboarding/setup/VC-26-T49EBU/connection")).toBe("setup-conn-VC-26-T49EBU")
    expect(portalContinueTokenFromPath("/portal/account")).toBeNull()
    expect(portalContinueTokenFromPath("/portal")).toBeNull()
    expect(parsePortalContinueToken("https://evil.example")).toBeNull()
    expect(parsePortalContinueToken("/portal/telloya")).toBeNull()
    expect(portalContinuePathFromToken(selector)).toBe(`/portal/telloya/enquiries/${selector}`)
    expect(portalContinuePathFromToken("telloya")).toBe("/portal/telloya")
    expect(portalContinuePathFromToken("setup-rx-VC-26-T49EBU")).toBe("/portal/onboarding/setup/VC-26-T49EBU/receptionist")
    expect(portalContinuePathFromToken("not-a-token")).toBe(INVITED_CONTINUE_PORTAL)
    expect(portalContinueTokenFromPath("/portal/recovery")).toBe("recovery")
    expect(portalContinueTokenFromPath("/portal/cases/PR-26-ABCDEF/service")).toBe("case-svc-PR-26-ABCDEF")
    expect(parsePortalContinueToken("case-pay-RV-26-ABCDEF")).toEqual({
      kind: "case",
      value: "case-pay-RV-26-ABCDEF",
      path: "/portal/cases/RV-26-ABCDEF/payments",
    })
    expect(portalContinuePathFromToken("case-PR-26-ABCDEF")).toBe("/portal/cases/PR-26-ABCDEF")
    expect(portalContinuePathFromToken("case-PR-26-IIIIII")).toBe(INVITED_CONTINUE_PORTAL)
    expect(parsePortalContinueToken("case-https://evil.example")).toBeNull()
  })

  it("treats only a ready enquiry or an owned inactive service as a continue destination", () => {
    const selector = `te-${"ab".repeat(32)}`
    expect(enquiryOwned({ status: "ready", enquiry: { selector } })).toBe(true)
    expect(enquiryOwned({ status: "unavailable", reason: "service_not_active" })).toBe(true)
    expect(enquiryOwned({ status: "unavailable", reason: "read_failed" })).toBe(false)
    expect(enquiryOwned({ status: "unavailable" })).toBe(false)
    expect(enquiryOwned({ status: "unauthorized" })).toBe(false)
    expect(enquiryOwned({ status: "ready" })).toBe(false)
    expect(enquiryOwned(null)).toBe(false)
  })

  it("treats only a found owned case as a continue destination", () => {
    expect(caseOwned({ found: true, case: { reference: "PR-26-ABCDEF" } })).toBe(true)
    expect(caseOwned({ found: false })).toBe(false)
    expect(caseOwned(null)).toBe(false)
    expect(caseOwned({ status: "unauthorized" })).toBe(false)
  })
})
