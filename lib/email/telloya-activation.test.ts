import { describe, expect, it } from "vitest"
import { TELLOYA_CTA_GREEN, TELLOYA_HEADER_FOREST } from "./telloya-brand"
import {
  renderTelloyaActivationConfirmation,
  renderTelloyaActivationProductionWelcomeDraftPreview,
  TELLOYA_ACTIVATION_CLOSING,
  TELLOYA_ACTIVATION_DASHBOARD_CTA,
  TELLOYA_ACTIVATION_DEV_SENTENCE,
  TELLOYA_ACTIVATION_LIVE_SENTENCE,
  TELLOYA_ACTIVATION_PRODUCTION_WELCOME,
  TELLOYA_ACTIVATION_SIGN_OFF,
  telloyaActivationDashboardHref,
  telloyaActivationPlaceLine,
} from "./telloya-activation"

const shared = {
  customerName: "Alex Owner",
  businessName: "ABC Plumbing",
  locationName: "Workshop",
  recipient: "alex@example.test",
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

describe("Telloya activation confirmation composer", () => {
  it("renders one DEV testing greeting, one place line, one closing, and no live-off contradiction", () => {
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      templateVersion: 3,
      lane: "dev",
      activationState: "dev_testing",
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.subject).toBe("Your Telloya DEV operational testing note")
    expect(count(rendered!.text, "Hello Alex Owner,")).toBe(1)
    expect(count(rendered!.text, "ABC Plumbing")).toBe(1)
    expect(count(rendered!.text, "Workshop")).toBe(1)
    expect(count(rendered!.text, TELLOYA_ACTIVATION_CLOSING)).toBe(1)
    expect(count(rendered!.text, TELLOYA_ACTIVATION_SIGN_OFF)).toBe(1)
    expect(rendered?.text).toContain("This note is for ABC Plumbing at Workshop.")
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.text).not.toContain("Live answering stays off.")
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.text).not.toContain("Welcome to Telloya!")
    expect(rendered?.text).not.toContain("forwarding has been verified")
    expect(rendered?.html).toContain("TELLOYA_ACTIVATION_CONFIRMATION")
    expect(rendered?.html).toContain(TELLOYA_HEADER_FOREST)
    expect(rendered?.html).toContain(TELLOYA_CTA_GREEN)
    expect(rendered?.html).toContain(TELLOYA_ACTIVATION_DASHBOARD_CTA)
    expect(rendered?.html).toContain(telloyaActivationDashboardHref("dev"))
    expect(rendered?.text).toContain(telloyaActivationDashboardHref("dev"))
  })

  it("deduplicates the ABC Plumbing business and location names", () => {
    expect(telloyaActivationPlaceLine("ABC Plumbing", "ABC Plumbing")).toBe("This note is for ABC Plumbing.")
    expect(telloyaActivationPlaceLine("ABC Plumbing", "ABC Plumbing - High Street")).toBe(
      "This note is for ABC Plumbing - High Street.",
    )
    const rendered = renderTelloyaActivationConfirmation({
      customerName: "Alex Owner",
      businessName: "ABC Plumbing",
      locationName: "ABC Plumbing",
      recipient: "alex@example.test",
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      templateVersion: 3,
      lane: "dev",
      activationState: "dev_testing",
    })
    expect(rendered).not.toBeNull()
    expect(count(rendered!.text, "Hello Alex Owner,")).toBe(1)
    expect(count(rendered!.text, "This note is for ABC Plumbing.")).toBe(1)
    expect(rendered?.text).not.toContain("This note is for ABC Plumbing at ABC Plumbing.")
    expect(count(rendered!.text, "ABC Plumbing")).toBe(1)
    expect(count(rendered!.text, TELLOYA_ACTIVATION_CLOSING)).toBe(1)
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.text).not.toContain("Live answering stays off.")
  })

  it("keeps historical live-on wording for production previews without claiming DEV testing", () => {
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "production",
      activationState: "production",
    })
    expect(rendered).not.toBeNull()
    expect(count(rendered!.text, "Hello Alex Owner,")).toBe(1)
    expect(count(rendered!.text, "ABC Plumbing")).toBe(1)
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_PRODUCTION_WELCOME)
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.html).toContain(telloyaActivationDashboardHref("production"))
  })

  it("does not claim live service when rendering a DEV lane", () => {
    expect(renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "dev",
      activationState: "production",
    })).toBeNull()
  })

  it("names the receptionist when supplied without dispatching mail", () => {
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      receptionistName: "Suzzane",
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      templateVersion: 3,
      lane: "dev",
      activationState: "dev_testing",
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.text).toContain("Your AI receptionist is Suzzane.")
    expect(count(rendered!.text, "Hello Alex Owner,")).toBe(1)
    expect(count(rendered!.text, "ABC Plumbing")).toBe(1)
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.text).not.toContain("Live answering stays off.")
  })

  it("keeps the closed v1 body intact for inactive draft previews", () => {
    const templateBody = "Hello,\n\nThis draft is not sent. Live answering stays off.\n\nTelloya"
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Telloya activation",
      templateBody,
      templateVersion: 1,
      lane: "dev",
      activationState: "inactive",
    })
    expect(rendered?.text).toContain(templateBody)
    expect(rendered?.text).toContain("Live answering stays off.")
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_PRODUCTION_WELCOME)
  })

  it("keeps the proposed production welcome on a labelled draft preview only", () => {
    const live = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "production",
      activationState: "production",
    })
    const drafted = renderTelloyaActivationProductionWelcomeDraftPreview({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "production",
      activationState: "production",
    })
    expect(live?.text).not.toContain(TELLOYA_ACTIVATION_PRODUCTION_WELCOME)
    expect(drafted?.text).toContain(TELLOYA_ACTIVATION_PRODUCTION_WELCOME)
    expect(drafted?.text).toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(renderTelloyaActivationProductionWelcomeDraftPreview({
      ...shared,
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      templateVersion: 3,
      lane: "dev",
      activationState: "dev_testing",
    })).toBeNull()
  })
})
