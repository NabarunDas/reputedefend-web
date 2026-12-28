import { describe, expect, it } from "vitest"
import {
  agreementRequestButton,
  authorizationCaseUpdateFields,
  authorizationDestinationValid,
  authorizationGoogleSentence,
  authorizationPortalUrl,
  brandAuthorizationCaseUpdate,
  configuredCustomerPortalOrigin,
  isAuthorizationCaseUpdate,
  permissionRequestButton,
  renderAuthorizationRequest,
} from "./authorization-request"

const portalUrl = "https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service"
const actionUrl = "https://customer.profilerelaunch.com/action/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"

describe("authorization request email", () => {
  it("renders a compact agreement request to the signed-in portal without a token", () => {
    const rendered = renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      portalUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })
    expect(rendered?.subject).toBe("ProfileRelaunch — Your service agreement is ready · Case RV-26-QATEST")
    expect(rendered?.text).toContain(agreementRequestButton)
    expect(rendered?.text).not.toContain("Amount due today")
    expect(rendered?.html).toContain(portalUrl)
    expect(rendered?.html).not.toContain("#t=")
    expect(rendered?.html).not.toContain("/action/")
    expect(rendered?.text).toContain(authorizationGoogleSentence)
    expect(rendered?.text).toContain("separate from the paid-service agreement")
    expect(rendered?.text).toContain("We never ask for a Google password, one-time code or recovery code")
    expect(rendered?.text).not.toContain("Meadow Test Clinic")
    expect(rendered?.text).not.toMatch(/send us your (password|OTP|recovery code)/i)
    expect(rendered?.html).toContain("What you need to do")
    expect(rendered?.html.match(/For your security/g)).toHaveLength(1)
    expect(rendered?.text.match(/For your security/g)).toHaveLength(1)
    expect(rendered?.text).not.toContain("DEV isolated test email")
    expect(rendered?.html).not.toContain("DEV isolated test email")
  })

  it("marks isolated DEV mail without changing the production template", () => {
    const isolated = renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      portalUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
      isolated: true,
    })
    expect(isolated?.text).toContain("DEV isolated test email")
    expect(isolated?.html).toContain("DEV isolated test email")
    expect(isolated?.html).toContain("not production terms")
    expect(isolated?.subject).toBe("ProfileRelaunch — Your service agreement is ready · Case RV-26-QATEST")
  })

  it("renders a permission request that does not claim Google access", () => {
    const rendered = renderAuthorizationRequest({
      kind: "CASE_MANAGEMENT_PERMISSION",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      portalUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })
    expect(rendered?.subject).toContain("case-management permission")
    expect(rendered?.text).toContain(permissionRequestButton)
    expect(rendered?.text).toContain("does not grant Google Manager access")
    expect(rendered?.html).not.toContain("#t=")
    expect(rendered?.html).not.toContain("/action/")
  })

  it("refuses a malformed case reference, action URL or tokenised URL", () => {
    expect(renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "CASE-1",
      businessName: "North Harbour Clinic",
      portalUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })).toBeNull()
    expect(renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      portalUrl: `${portalUrl}#t=secret`,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })).toBeNull()
    expect(renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      portalUrl: actionUrl,
      replyTo: "support@profilerelaunch.com",
      expiresLabel: "28 December 2026",
    })).toBeNull()
    expect(authorizationPortalUrl("https://customer.profilerelaunch.com", "RV-26-QATEST")).toBe(portalUrl)
    expect(configuredCustomerPortalOrigin({ CUSTOMER_ORIGIN: "https://customer.example" })).toBe("https://customer.example")
    expect(configuredCustomerPortalOrigin({ VERCEL_ENV: "production", CUSTOMER_ORIGIN: "https://customer.example" })).toBe("https://customer.profilerelaunch.com")
    expect(authorizationDestinationValid({
      origin: "https://customer.example",
      configuredOrigin: "https://customer.profilerelaunch.com",
      caseRef: "RV-26-QATEST",
      subject: "ProfileRelaunch — Your service agreement is ready · Case RV-26-QATEST",
      bodyText: `Open ${portalUrl}`,
      bodyHtml: `<p>${portalUrl}</p>`,
    })).toBe(false)
  })

  it("brands a CASE_UPDATE draft onto the dedicated authorization renderer", () => {
    const fields = authorizationCaseUpdateFields("SERVICE_AGREEMENT", "RV-26-QATEST", "https://customer.profilerelaunch.com")
    expect(isAuthorizationCaseUpdate("An update on your enquiry — RV-26-QATEST", `${fields.fact} ${fields.effect} ${fields.nextStep}`)).toBe(true)
    const branded = brandAuthorizationCaseUpdate({
      subject: "An update on your enquiry — RV-26-QATEST",
      bodyText: `${fields.fact} ${fields.effect} ${fields.nextStep}`,
      origin: "https://customer.profilerelaunch.com",
      replyTo: "support@profilerelaunch.com",
    })
    expect(branded?.html).toContain(portalUrl)
    expect(branded?.text).not.toContain("#t=")
    expect(brandAuthorizationCaseUpdate({
      subject: "A note on your case",
      bodyText: "We have reviewed the case and will write again.",
      origin: "https://customer.profilerelaunch.com",
      replyTo: "support@profilerelaunch.com",
    })).toBeNull()
  })
})
