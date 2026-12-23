import { describe, expect, it } from "vitest"
import { TELLOYA_CTA_GREEN, TELLOYA_HEADER_FOREST } from "./telloya-brand"
import {
  renderTelloyaActivationConfirmation,
  TELLOYA_ACTIVATION_CLOSING,
  TELLOYA_ACTIVATION_DASHBOARD_CTA,
  TELLOYA_ACTIVATION_DEV_SENTENCE,
  TELLOYA_ACTIVATION_LIVE_SENTENCE,
  TELLOYA_ACTIVATION_SIGN_OFF,
  telloyaActivationDashboardHref,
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
  it("renders one DEV greeting, one place line, one closing, and no live-service claim", () => {
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      templateVersion: 3,
      lane: "dev",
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
    expect(rendered?.text).toContain("Live answering stays off.")
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.text).not.toContain("forwarding has been verified")
    expect(rendered?.html).toContain("TELLOYA_ACTIVATION_CONFIRMATION")
    expect(rendered?.html).toContain(TELLOYA_HEADER_FOREST)
    expect(rendered?.html).toContain(TELLOYA_CTA_GREEN)
    expect(rendered?.html).toContain(TELLOYA_ACTIVATION_DASHBOARD_CTA)
    expect(rendered?.html).toContain(telloyaActivationDashboardHref("dev"))
    expect(rendered?.text).toContain(telloyaActivationDashboardHref("dev"))
  })

  it("keeps historical live-on wording for production previews without claiming DEV testing", () => {
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "production",
    })
    expect(rendered).not.toBeNull()
    expect(count(rendered!.text, "Hello Alex Owner,")).toBe(1)
    expect(count(rendered!.text, "ABC Plumbing")).toBe(1)
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.html).toContain(telloyaActivationDashboardHref("production"))
  })

  it("does not claim live service when rendering a DEV lane", () => {
    expect(renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Your Telloya receptionist is now answering",
      templateBody: TELLOYA_ACTIVATION_LIVE_SENTENCE,
      templateVersion: 2,
      lane: "dev",
    })).toBeNull()
  })

  it("keeps the closed v1 body intact for content validation", () => {
    const templateBody = "Hello,\n\nThis draft is not sent. Live answering stays off.\n\nTelloya"
    const rendered = renderTelloyaActivationConfirmation({
      ...shared,
      templateSubject: "Telloya activation",
      templateBody,
      templateVersion: 1,
      lane: "dev",
    })
    expect(rendered?.text).toContain(templateBody)
    expect(rendered?.text).toContain("Live answering stays off.")
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
  })
})
