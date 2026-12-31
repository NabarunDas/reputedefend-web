import { describe, expect, it } from "vitest"
import {
  SETUP_ASSISTANCE_ACK_SUBJECT,
  SETUP_PREFERENCES_READY_SUBJECT,
  TELLOYA_CONNECTION_READY_SUBJECT,
  TELLOYA_SETUP_PRIVACY,
  composeSetupAssistanceAcknowledgement,
  composeSetupConsultationArranged,
  composeSetupConsultationCancelled,
  composeSetupConsultationRescheduled,
  composeSetupPreferencesConfirmed,
  composeSetupPreferencesReady,
  composeTelloyaConnectionReadyPreview,
} from "./telloya-setup-notices"

describe("Telloya setup notice preview composers", () => {
  it("keeps assistance copy off live answering and appointments", () => {
    const rendered = composeSetupAssistanceAcknowledgement({ customerName: "Alex Owner" })
    expect(rendered?.subject).toBe(SETUP_ASSISTANCE_ACK_SUBJECT)
    expect(rendered?.draftCataloguePreview).toBe(true)
    expect(rendered?.syntheticPreviewFields).toEqual(["named greeting"])
    expect(rendered?.catalogueBody.startsWith("Hello,\n")).toBe(true)
    expect(rendered?.text).toContain("Hello Alex Owner,")
    expect(rendered?.text).toContain("We'll agree any appointment with you separately")
    expect(rendered?.text).toContain("your receptionist is not answering calls yet")
    expect(rendered?.text).toContain(TELLOYA_SETUP_PRIVACY)
    expect(rendered?.text).not.toContain("subscribed")
    expect(rendered?.text).toContain("Telloya")
  })

  it("records arranged and rescheduled consultations without inventing times", () => {
    const arranged = composeSetupConsultationArranged({
      customerName: "Alex Owner",
      consultationDetails: "Thursday 10:00, telephone.",
    })
    expect(arranged?.text).toContain("Thursday 10:00, telephone.")
    expect(arranged?.syntheticPreviewFields).toEqual(["named greeting", "consultation details"])
    expect(arranged?.catalogueBody).not.toContain("Thursday")
    expect(arranged?.text).toContain("This does not take a payment or activate your service.")
    const moved = composeSetupConsultationRescheduled({ customerName: null })
    expect(moved?.syntheticPreviewFields).toEqual([])
    expect(moved?.text).toContain("Hello,")
    expect(moved?.text).toContain("the previous time no longer applies")
    expect(moved?.text).toContain("Your service has not been activated.")
    const cancelled = composeSetupConsultationCancelled({ customerName: "Alex Owner" })
    expect(cancelled?.text).toContain("questionnaire answers are safely saved")
    expect(cancelled?.text).not.toContain("Thursday")
  })

  it("does not claim the AI is live when preferences are ready or confirmed", () => {
    const ready = composeSetupPreferencesReady({ customerName: "Alex Owner" })
    expect(ready?.subject).toBe(SETUP_PREFERENCES_READY_SUBJECT)
    expect(ready?.text).toContain("does not take another payment or turn your receptionist on")
    const confirmed = composeSetupPreferencesConfirmed({ customerName: "Alex Owner" })
    expect(confirmed?.text).toContain("Your receptionist isn't operational yet")
    expect(confirmed?.text).toContain("no telephone number has been allocated")
  })

  it("previews connection guidance without creating a send path or forwarding instruction", () => {
    const rendered = composeTelloyaConnectionReadyPreview({ customerName: "Alex Owner" })
    expect(rendered?.subject).toBe(TELLOYA_CONNECTION_READY_SUBJECT)
    expect(rendered?.draftCataloguePreview).toBe(true)
    expect(rendered?.text).toContain("does not turn forwarding or live answering on")
    expect(rendered?.html).not.toContain("enable forwarding")
    expect(rendered?.text).not.toContain("enable forwarding")
    expect(rendered?.html).not.toContain("Review your connection")
  })
})
