import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { CustomerCaseDetail, WorkStage } from "./parse"
import {
  customerProgressStep,
  presentDetailRows,
  presentNextStep,
  presentProgress,
  presentTimeline,
  timelineMessage,
} from "./workspace"

const submittedAt = "2026-10-03T12:00:00.000Z"
const closedAt = "2026-10-08T12:00:00.000Z"

function detail(overrides: Partial<CustomerCaseDetail["case"]> = {}, timeline: CustomerCaseDetail["timeline"] = [{ code: "CASE_RECEIVED", occurredAt: submittedAt }]): CustomerCaseDetail {
  return {
    found: true,
    case: {
      reference: "PR-26-ABCDEF",
      caseType: "PROFILE_RECOVERY",
      serviceTrack: "MANAGED",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      status: "UNDER_REVIEW",
      workStage: "INITIAL_REVIEW",
      submittedAt,
      closedAt: null,
      attentionItems: [],
      outcomeCode: null,
      ...overrides,
    },
    timeline,
    timelineTruncated: false,
  }
}

describe("customer progress presentation", () => {
  const mapping: Record<string, WorkStage[]> = {
    RECEIVED: ["INITIAL_REVIEW"],
    INFORMATION: ["EVIDENCE_COLLECTION", "ASSESSMENT_READY"],
    SERVICE_SETUP: ["SERVICE_SELECTION", "PAYMENT_REQUIRED", "AUTHORIZATION_REQUIRED"],
    PREPARATION: ["PREPARATION", "READY_TO_SUBMIT"],
    SUBMITTED: ["SUBMITTED", "WAITING_GOOGLE", "OWNER_ACTION", "FURTHER_REVIEW"],
    DECISION: ["OUTCOME_REVIEW", "FINISHED"],
  }

  it("maps each work stage to the current customer step and writes nothing", () => {
    for (const [step, stages] of Object.entries(mapping)) {
      for (const stage of stages) {
        expect(customerProgressStep("UNDER_REVIEW", stage)).toBe(step)
      }
    }
    expect(customerProgressStep("CLOSED", "INITIAL_REVIEW")).toBe("DECISION")
    expect(customerProgressStep("CANCELLED", "FINISHED")).toBeNull()
    expect(presentProgress("CANCELLED", "FINISHED")).toBeNull()
    const progress = presentProgress("UNDER_REVIEW", "SERVICE_SELECTION")
    expect(progress?.map(step => step.text)).toEqual([
      "Case received. Completed.",
      "Information. Completed.",
      "Service setup. Now.",
      "Preparing your case. Upcoming.",
      "Submitted to Google. Upcoming.",
      "Decision. Upcoming.",
    ])
    expect(progress?.find(step => step.position === "current")?.code).toBe("SERVICE_SETUP")
    expect(progress?.find(step => step.position === "current")?.ownerLabel).toBe("ProfileRelaunch")
    expect(presentProgress("UNDER_REVIEW", "EVIDENCE_COLLECTION", { customerMustAct: true })?.find(step => step.position === "current")).toMatchObject({
      code: "INFORMATION",
      ownerLabel: "Your step",
    })
    expect(presentProgress("UNDER_REVIEW", "EVIDENCE_COLLECTION")?.find(step => step.position === "current")?.ownerLabel).toBe("ProfileRelaunch")
    const source = readFileSync(new URL("./workspace.ts", import.meta.url), "utf8")
    expect(source).toContain("current-position presentation")
    expect(source).toContain("If the authoritative case moves backward")
    expect(source).not.toMatch(/\.rpc\(|insert into|update public/i)
    expect(customerProgressStep("UNDER_REVIEW", "INITIAL_REVIEW")).toBe(customerProgressStep("UNDER_REVIEW", "INITIAL_REVIEW"))
  })

  it("keeps a Guided preparation journey free of a mandatory Google decision", () => {
    const preparing = presentProgress("UNDER_REVIEW", "PREPARATION", { serviceTrack: "GUIDED" })
    expect(preparing?.map(step => step.text)).toEqual([
      "Case received. Completed.",
      "Information. Completed.",
      "Service setup. Completed.",
      "Preparing your pack. Now.",
      "Pack ready for you. Upcoming.",
    ])
    const ready = presentProgress("UNDER_REVIEW", "READY_TO_SUBMIT", { serviceTrack: "GUIDED" })
    expect(ready?.find(step => step.position === "current")?.label).toBe("Pack ready for you")
    const unpublished = presentProgress("UNDER_REVIEW", "READY_TO_SUBMIT", { serviceTrack: "GUIDED", packPublished: false })
    expect(unpublished?.find(step => step.position === "current")?.label).toBe("Preparing your pack")
    expect(unpublished?.find(step => step.code === "HANDOVER")?.position).toBe("upcoming")
    expect(ready?.some(step => step.code === "SUBMITTED" || step.code === "DECISION")).toBe(false)
    const handedOver = presentProgress("CLOSED", "FINISHED", { serviceTrack: "GUIDED", outcomeCode: null })
    expect(customerProgressStep("CLOSED", "FINISHED", "GUIDED")).toBe("HANDOVER")
    expect(handedOver?.some(step => step.position === "current")).toBe(false)
    expect(handedOver?.every(step => step.position === "earlier")).toBe(true)
    expect(handedOver?.map(step => step.code)).toEqual(["RECEIVED", "INFORMATION", "SERVICE_SETUP", "PREPARATION", "HANDOVER"])
    expect(handedOver?.find(step => step.code === "HANDOVER")?.text).toBe("Pack ready for you. Completed.")
    expect(handedOver?.some(step => step.code === "DECISION" || step.code === "SUBMISSION")).toBe(false)
    const closedWithPack = presentProgress("CLOSED", "FINISHED", { serviceTrack: "GUIDED", outcomeCode: null, packPublished: true })
    expect(closedWithPack?.find(step => step.code === "HANDOVER")?.position).toBe("earlier")
    expect(closedWithPack?.some(step => step.position === "current")).toBe(false)
    const closedWithoutPack = presentProgress("CLOSED", "FINISHED", { serviceTrack: "GUIDED", outcomeCode: null, packPublished: false })
    expect(closedWithoutPack?.some(step => step.code === "HANDOVER")).toBe(false)
    expect(closedWithoutPack?.find(step => step.code === "PREPARATION")?.text).toBe("Preparing your pack. Completed.")
    expect(closedWithoutPack?.some(step => step.position === "current" || step.position === "upcoming")).toBe(false)
    expect(closedWithoutPack?.some(step => step.code === "DECISION" || step.code === "SUBMISSION")).toBe(false)
    expect(preparing?.find(step => step.code === "PREPARATION")?.ownerLabel).toBe("ProfileRelaunch")
    const reopened = presentProgress("UNDER_REVIEW", "PREPARATION", { serviceTrack: "GUIDED", packPublished: false })
    expect(reopened?.find(step => step.position === "current")?.label).toBe("Preparing your pack")
    expect(reopened?.find(step => step.code === "HANDOVER")?.position).toBe("upcoming")
    expect(reopened?.some(step => step.code === "DECISION" || step.code === "SUBMISSION")).toBe(false)
    expect(presentProgress("UNDER_REVIEW", "PREPARATION", { serviceTrack: "MANAGED" })?.map(step => step.label)).toEqual([
      "Case received",
      "Information",
      "Service setup",
      "Preparing your case",
      "Submitted to Google",
      "Decision",
    ])
    expect(customerProgressStep("CLOSED", "INITIAL_REVIEW", "GUIDED")).toBe("RECEIVED")
    const submitted = presentProgress("UNDER_REVIEW", "SUBMITTED", { serviceTrack: "GUIDED" })
    expect(submitted?.find(step => step.position === "current")?.label).toBe("Submission recorded")
    expect(submitted?.find(step => step.position === "current")?.ownerLabel).toBe("Recorded")
    expect(submitted?.some(step => step.code === "DECISION")).toBe(false)
    const decided = presentProgress("CLOSED", "FINISHED", {
      serviceTrack: "GUIDED",
      outcomeCode: "RESTORED",
      timeline: [{ code: "SUBMITTED_TO_GOOGLE" }],
    })
    expect(decided?.find(step => step.position === "current")?.code).toBe("DECISION")
    expect(decided?.find(step => step.code === "SUBMISSION")?.position).toBe("earlier")
    const decisionWithoutSubmission = presentProgress("CLOSED", "FINISHED", {
      serviceTrack: "GUIDED",
      timeline: [{ code: "GOOGLE_DECISION_RECORDED" }],
    })
    expect(decisionWithoutSubmission?.some(step => step.code === "SUBMISSION")).toBe(false)
    expect(decisionWithoutSubmission?.find(step => step.position === "current")?.code).toBe("DECISION")
  })
})

describe("what happens next", () => {
  it("uses the first UX-10C attention label and lists the rest", () => {
    const next = presentNextStep({
      reference: "PR-26-ABCDEF",
      status: "AWAITING_CUSTOMER",
      workStage: "EVIDENCE_COLLECTION",
      caseType: "PROFILE_RECOVERY",
      outcomeCode: null,
      attentionItems: [
        { code: "EVIDENCE_REQUIRED", dueAt: "2026-10-08T12:00:00.000Z" },
        { code: "QUOTE_ACCEPTANCE", expiresAt: "2026-10-20T12:00:00.000Z" },
        { code: "GUIDED_PAYMENT", expiresAt: "2026-10-21T12:00:00.000Z" },
      ],
    })
    expect(next.title).toBe("Upload evidence")
    expect(next.support).toBe("Upload the requested evidence in your customer portal.")
    expect(next.href).toBe("/portal/cases/PR-26-ABCDEF/documents")
    expect(next.alsoWaiting).toBe("You also have 2 other steps waiting for you.")
    expect(next.remaining).toEqual(["Review your quote", "Complete your payment"])
    expect(next.body).toBeNull()

    const oneMore = presentNextStep({
      status: "AWAITING_CUSTOMER",
      workStage: "PAYMENT_REQUIRED",
      caseType: "PROFILE_RECOVERY",
      outcomeCode: null,
      attentionItems: [
        { code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" },
        { code: "CASE_PERMISSION", expiresAt: "2026-10-21T12:00:00.000Z" },
      ],
    })
    expect(oneMore.title).toBe("Accept your service agreement")
    expect(oneMore.support).toBe("Review your Service Agreement in the customer portal.")
    expect(oneMore.href).toBeNull()
    expect(oneMore.actionLabel).toBeNull()
    expect(oneMore.alsoWaiting).toBe("You also have 1 other step waiting for you.")
    expect(oneMore.remaining).toEqual(["Confirm case-management permission"])
  })

  it("uses the calm wording for each customer state, including a recognised outcome", () => {
    const base = { caseType: "PROFILE_RECOVERY" as const, outcomeCode: null, attentionItems: [] }
    expect(presentNextStep({ ...base, status: "RECEIVED", workStage: "INITIAL_REVIEW" })).toMatchObject({
      title: "We're reviewing your case",
      body: "We've received your request and are reviewing the information you provided.",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "PREPARATION" })).toMatchObject({
      title: "We're preparing your case",
      body: "Nothing is needed from you right now. We'll let you know when that changes.",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "PREPARATION", serviceTrack: "GUIDED" })).toMatchObject({
      title: "We're preparing your pack",
      body: "Nothing is needed from you right now. We'll let you know when your pack is ready.",
      href: null,
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "READY_TO_SUBMIT", serviceTrack: "GUIDED" })).toMatchObject({
      title: "We're preparing your pack",
      body: "Nothing is needed from you right now. We'll let you know when your pack is ready.",
      href: null,
      actionLabel: null,
    })
    expect(presentNextStep({
      ...base,
      status: "UNDER_REVIEW",
      workStage: "READY_TO_SUBMIT",
      serviceTrack: "GUIDED",
      packHref: "/portal/cases/PR-26-ABCDEF/documents",
    })).toMatchObject({
      title: "Pack ready for you",
      body: "Download your documents. You choose if and when to send them to Google. We have not sent them.",
      href: "/portal/cases/PR-26-ABCDEF/documents",
      actionLabel: "Download your completed pack",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "SUBMITTED" })).toMatchObject({
      title: "Your case has been submitted",
      body: "We've recorded the submission to Google. Nothing is needed from you right now.",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "WAITING_GOOGLE" })).toMatchObject({
      title: "We're waiting for Google",
      body: "Your case is with Google. We'll update you when a decision or further action is recorded.",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED", outcomeCode: "RESTORED" })).toMatchObject({
      title: "Your profile was restored",
      body: "This case is complete.",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED", outcomeCode: "PARTIALLY_RESTORED" })).toMatchObject({
      title: "Your profile was partly restored",
      body: "Part of the profile was restored. The profile was not fully restored.",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED", outcomeCode: "NOT_RESTORED" })).toMatchObject({
      title: "Your profile was not restored",
      body: "The profile was not restored. This case is complete.",
    })
    expect(presentNextStep({
      ...base,
      caseType: "REVIEW_PROTECTION",
      status: "CLOSED",
      workStage: "FINISHED",
      outcomeCode: "REMOVED",
    })).toMatchObject({
      title: "The review was removed",
      body: "This case is complete.",
    })
    expect(presentNextStep({
      ...base,
      caseType: "REVIEW_PROTECTION",
      status: "CLOSED",
      workStage: "FINISHED",
      outcomeCode: "NOT_REMOVED",
    })).toMatchObject({
      title: "The review was not removed",
      body: "The review was not removed. This case is complete.",
    })
    expect(presentNextStep({
      ...base,
      caseType: "REVIEW_PROTECTION",
      status: "CLOSED",
      workStage: "FINISHED",
      outcomeCode: "RESPONSE_RECOMMENDED",
    })).toMatchObject({
      title: "A response was recommended",
      body: "A response to the review was recommended. The review was not removed.",
    })
    expect(presentNextStep({ ...base, status: "CANCELLED", workStage: "FINISHED", outcomeCode: "WITHDRAWN" })).toMatchObject({
      title: "This case was withdrawn",
      body: "This case was withdrawn and is now closed. This closure does not report a restoration or removal result.",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "OUTCOME_REVIEW", outcomeCode: "NOT_RESTORED" })).toMatchObject({
      title: "We're working on your case",
    })
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "FURTHER_REVIEW", outcomeCode: "NOT_RESTORED" }).title).toBe("We're working on your case")
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "OUTCOME_REVIEW", outcomeCode: "RESTORED" })).toMatchObject({
      title: "Your case is complete",
    })
    expect(presentNextStep({ ...base, status: "CANCELLED", workStage: "FINISHED", outcomeCode: "RESTORED" })).toMatchObject({
      title: "This case was cancelled",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED", outcomeCode: "WITHDRAWN" })).toMatchObject({
      title: "Your case is complete",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED" })).toMatchObject({
      title: "Your case is complete",
      body: "No further action is currently needed for this case.",
    })
    expect(presentNextStep({ ...base, status: "CLOSED", workStage: "FINISHED", serviceTrack: "GUIDED" })).toMatchObject({
      title: "Your Guided Relaunch service is complete",
      body: "Your preparation is complete. Sending anything to Google is your choice, and a later Google decision is separate.",
      href: null,
    })
    expect(presentNextStep({
      ...base,
      status: "CLOSED",
      workStage: "FINISHED",
      serviceTrack: "GUIDED",
      packHref: "/portal/cases/PR-26-ABCDEF/documents",
    })).toMatchObject({
      title: "Your Guided Relaunch service is complete",
      body: "Your Guided Relaunch service is complete. Your submission pack remains available in your account. You can tell us when you've submitted it to Google and update us when you hear back.",
      href: "/portal/cases/PR-26-ABCDEF/documents",
      actionLabel: "Download your completed pack",
    })
    expect(presentNextStep({
      ...base,
      status: "CLOSED",
      workStage: "FINISHED",
      serviceTrack: "GUIDED",
      timeline: [{ code: "SUBMITTED_TO_GOOGLE" }],
    })).toMatchObject({
      title: "A submission has been recorded",
      body: "We've recorded that this pack was sent to Google. That record is not a decision from Google.",
    })
    expect(presentNextStep({
      ...base,
      status: "CLOSED",
      workStage: "FINISHED",
      serviceTrack: "GUIDED",
      timeline: [{ code: "GOOGLE_DECISION_RECORDED" }],
    })).toMatchObject({
      title: "A Google decision was recorded",
      body: "We've recorded a decision from Google for this case.",
    })
    expect(presentNextStep({
      ...base,
      status: "CLOSED",
      workStage: "FINISHED",
      serviceTrack: "GUIDED",
      timeline: [{ code: "GOOGLE_DECISION_RECORDED" }],
    }).body).not.toMatch(/restored/i)
    expect(presentNextStep({ ...base, status: "UNDER_REVIEW", workStage: "SUBMITTED", serviceTrack: "GUIDED" })).toMatchObject({
      title: "A submission has been recorded",
      body: "We've recorded that this pack was sent to Google. That record is not a decision from Google.",
    })
    expect(presentNextStep({ ...base, status: "CANCELLED", workStage: "FINISHED" })).toMatchObject({
      title: "This case was cancelled",
      body: "No further action is currently available for this case.",
    })
    expect(presentNextStep({ ...base, status: "AWAITING_CUSTOMER", workStage: "EVIDENCE_COLLECTION" }).title).not.toBe("Nothing needed from you")
  })
})

describe("timeline wording", () => {
  it("uses the exact customer sentence for every code and never the raw code", () => {
    expect(timelineMessage("CASE_RECEIVED", null)).toBe("We received your ProfileRelaunch case.")
    expect(timelineMessage("EVIDENCE_SUBMITTED", null)).toBe("You submitted evidence.")
    expect(timelineMessage("EVIDENCE_ACCEPTED", null)).toBe("Your evidence was accepted.")
    expect(timelineMessage("QUOTE_ACCEPTED", null)).toBe("You accepted your ProfileRelaunch quote.")
    expect(timelineMessage("SERVICE_AGREEMENT_ACCEPTED", null)).toBe("You accepted the service agreement.")
    expect(timelineMessage("CASE_PERMISSION_CONFIRMED", null)).toBe("You confirmed case-management permission.")
    expect(timelineMessage("SERVICE_AGREEMENT_WITHDRAWN", null)).toBe("The service agreement authorisation was withdrawn.")
    expect(timelineMessage("CASE_PERMISSION_WITHDRAWN", null)).toBe("Case-management permission was withdrawn.")
    expect(timelineMessage("PAYMENT_RECEIVED", null)).toBe("We received a payment for this case.")
    expect(timelineMessage("PACK_PUBLISHED", null)).toBe("Your pack was published for you to download.")
    expect(timelineMessage("NOTIFICATION_DELIVERED", null)).toBe("We emailed you to let you know your pack is ready.")
    expect(timelineMessage("SUBMITTED_TO_GOOGLE", null)).toBe("Your case was submitted to Google.")
    expect(timelineMessage("GOOGLE_DECISION_RECORDED", null)).toBe("A Google decision was recorded for your case.")
    expect(timelineMessage("CUSTOMER_REPORTED_SUBMISSION", null)).toBe("You reported that you submitted this pack to Google. ProfileRelaunch did not submit it.")
    expect(timelineMessage("CUSTOMER_REPORTED_OUTCOME", null)).toBe("You reported a Google outcome. This is your report, not an independently verified Google decision.")
    expect(timelineMessage("CASE_COMPLETED", null)).toBe("This ProfileRelaunch case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "RESTORED")).toBe("Your profile was restored and the case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "PARTIALLY_RESTORED")).toBe("Your profile was partly restored. The profile was not fully restored, and the case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "NOT_RESTORED")).toBe("Your profile was not restored and the case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "REMOVED")).toBe("The review was removed and the case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "NOT_REMOVED")).toBe("The review was not removed and the case was completed.")
    expect(timelineMessage("CASE_COMPLETED", "RESPONSE_RECOMMENDED")).toBe("A response was recommended. The review was not removed, and the case was completed.")
    const withdrawn = "This case was withdrawn and is now closed. This closure does not report a restoration or removal result."
    expect(timelineMessage("CASE_CANCELLED", "WITHDRAWN")).toBe(withdrawn)
    expect(timelineMessage("CASE_COMPLETED", "WITHDRAWN")).toBe(withdrawn)
    expect(timelineMessage("CASE_CANCELLED", null)).toBe("This ProfileRelaunch case was cancelled.")
    const presented = presentTimeline(detail({ outcomeCode: "RESTORED" }, [
      { code: "CASE_COMPLETED", occurredAt: closedAt },
      { code: "CASE_RECEIVED", occurredAt: submittedAt },
    ]))
    expect(presented.map(item => item.message).join(" ")).not.toMatch(/CASE_|actor|review_note|_/)
    expect(presented[1].dateLabel).toBe("3 Oct 2026, 13:00")
  })

  it("keeps an earlier Google decision when the case is later withdrawn", () => {
    const presented = presentTimeline(detail({
      status: "CANCELLED",
      workStage: "FINISHED",
      closedAt,
      outcomeCode: "WITHDRAWN",
    }, [
      { code: "CASE_CANCELLED", occurredAt: closedAt },
      { code: "GOOGLE_DECISION_RECORDED", occurredAt: "2026-10-06T12:00:00.000Z" },
      { code: "SUBMITTED_TO_GOOGLE", occurredAt: "2026-10-04T12:00:00.000Z" },
      { code: "CASE_RECEIVED", occurredAt: submittedAt },
    ]))
    expect(presented.map(item => item.message)).toEqual([
      "This case was withdrawn and is now closed. This closure does not report a restoration or removal result.",
      "A Google decision was recorded for your case.",
      "Your case was submitted to Google.",
      "We received your ProfileRelaunch case.",
    ])
    expect(presented.map(item => item.message).join(" ")).not.toMatch(/No Google result/)
  })
})

describe("case detail rows", () => {
  it("omits an empty location, an undecided service, and a missing closed date", () => {
    const rows = presentDetailRows(detail({ locationName: null, serviceTrack: "UNDECIDED", closedAt: null }))
    expect(rows.map(row => row.term)).toEqual(["Reference", "Business", "Case", "Status", "Started"])
    const closed = presentDetailRows(detail({ closedAt, locationName: "High Street" }))
    expect(closed.map(row => row.term)).toEqual(["Reference", "Business", "Location", "Case", "Arrangement", "Status", "Started", "Closed"])
    expect(closed.find(row => row.term === "Closed")?.value).toBe("8 October 2026")
    expect(closed.find(row => row.term === "Arrangement")?.value).toBe("Managed Relaunch")
  })
})
