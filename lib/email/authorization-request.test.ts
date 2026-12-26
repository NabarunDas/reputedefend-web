import { describe, expect, it } from "vitest"
import {
  agreementRequestButton,
  authorizationGoogleSentence,
  permissionRequestButton,
  renderAuthorizationRequest,
} from "./authorization-request"

const actionUrl = "https://customer.profilerelaunch.com/action/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"

describe("authorization request email", () => {
  it("renders a compact agreement request without exposing a token or asking for Google secrets", () => {
    const rendered = renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      actionUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })
    expect(rendered?.subject).toBe("ProfileRelaunch — Your service agreement is ready · Case RV-26-QATEST")
    expect(rendered?.text).toContain(agreementRequestButton)
    expect(rendered?.text).not.toContain("Amount due today")
    expect(rendered?.html).toContain(actionUrl)
    expect(rendered?.html).not.toContain("#t=")
    expect(rendered?.text).toContain(authorizationGoogleSentence)
    expect(rendered?.text).toContain("separate from the paid-service agreement")
    expect(rendered?.text).toContain("We never ask for a Google password, one-time code or recovery code")
    expect(rendered?.text).not.toContain("Meadow Test Clinic")
    expect(rendered?.text).not.toMatch(/send us your (password|OTP|recovery code)/i)
    expect(rendered?.html).toContain("What you need to do")
  })

  it("renders a permission request that does not claim Google access", () => {
    const rendered = renderAuthorizationRequest({
      kind: "CASE_MANAGEMENT_PERMISSION",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      actionUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })
    expect(rendered?.subject).toContain("case-management permission")
    expect(rendered?.text).toContain(permissionRequestButton)
    expect(rendered?.text).toContain("does not grant Google Manager access")
    expect(rendered?.html).not.toContain("#t=")
  })

  it("refuses a malformed case reference or tokenised URL", () => {
    expect(renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "CASE-1",
      businessName: "North Harbour Clinic",
      actionUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })).toBeNull()
    expect(renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      actionUrl: `${actionUrl}#t=secret`,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })).toBeNull()
  })
})
