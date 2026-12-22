import { describe, expect, it } from "vitest"
import {
  enquiryFollowUpCopy,
  persistedTelloyaJourney,
  telloyaJourneyProgress,
  telloyaPlanInterestLabel,
} from "./telloya-admin-journey"

describe("Telloya admin journey progress", () => {
  it("uses the same admin flow for a general enquiry and a personalised demonstration", () => {
    const general = telloyaJourneyProgress({ source: "telloya" })
    const demo = telloyaJourneyProgress({ source: "telloya", requestIntent: "personalised-demo", planTier: "growth" })
    expect(general?.planLabel).toBe("Plan to be confirmed")
    expect(general?.requestLabel).toBe("Telloya enquiry")
    expect(general?.current).toBe("demo")
    expect(demo?.requestLabel).toBe("Personalised live demonstration")
    expect(demo?.planLabel).toBe("Growth")
    expect(demo?.current).toBe("demo")
    expect(demo?.stages.find(stage => stage.id === "enquiry")?.state).toBe("complete")
    expect(demo?.stages.find(stage => stage.id === "demo")?.state).toBe("current")
    expect(demo?.stages.find(stage => stage.id === "active")?.state).toBe("upcoming")
  })

  it("does not invent a journey for another ProfileRelaunch enquiry", () => {
    expect(telloyaJourneyProgress({ source: "contact", planTier: "growth" })).toBeNull()
  })

  it("keeps later stages closed until the earlier record exists", () => {
    const progress = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: false,
    })
    expect(progress?.current).toBe("agreement")
    expect(progress?.next).toMatch(/Legal approval is still required/)
  })

  it("moves from the demonstration through quote, sent, and response", () => {
    const completed = telloyaJourneyProgress({ source: "telloya", demoStatus: "COMPLETED" })
    expect(completed?.current).toBe("quote")
    expect(completed?.next).toMatch(/Save or review the personalised quote/)
    const prepared = telloyaJourneyProgress({ source: "telloya", demoStatus: "COMPLETED", offerStatus: "prepared" })
    expect(prepared?.current).toBe("quote")
    expect(prepared?.next).toMatch(/Approve & Send Offer/)
    const sent = telloyaJourneyProgress({ source: "telloya", demoStatus: "COMPLETED", offerStatus: "sent" })
    expect(sent?.current).toBe("sent")
    expect(sent?.next).toMatch(/Wait for the customer to review/)
    const amendment = telloyaJourneyProgress({ source: "telloya", demoStatus: "COMPLETED", offerStatus: "amendment" })
    expect(amendment?.current).toBe("response")
    expect(amendment?.next).toMatch(/Review the amendment request/)
    const paid = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "paid",
      setupStatus: "preparing",
    })
    expect(paid?.current).toBe("setup")
    expect(paid?.next).toBe("Awaiting customer business preferences. Going live stays blocked.")
  })

  it("makes missing purchaser verification the quote-stage next action", () => {
    const progress = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      purchaserStatus: "missing",
    })
    expect(progress?.current).toBe("quote")
    expect(progress?.next).toMatch(/purchasing establishment/)
  })

  it("awaits customer payment once the accepted offer is eligible", () => {
    const awaiting = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "none",
      paymentEligible: true,
    })
    expect(awaiting?.current).toBe("payment")
    expect(awaiting?.next).toBe("Awaiting customer payment — the customer can now complete secure payment.")
    const unspecified = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "none",
    })
    expect(unspecified?.next).toBe("Awaiting customer payment — the customer can now complete secure payment.")
  })

  it("keeps payment-blocked wording only when eligibility is outstanding", () => {
    const blocked = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "none",
      paymentEligible: false,
    })
    expect(blocked?.current).toBe("payment")
    expect(blocked?.next).toBe("Recurring payment stays closed until the accepted terms and tax treatment are approved.")
    const verifying = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "verifying",
      paymentEligible: true,
    })
    expect(verifying?.next).toMatch(/Payment is being verified/)
    const failed = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      paymentStatus: "failed",
    })
    expect(failed?.next).toMatch(/The latest payment failed/)
  })

  it("hides stale workflow prompts from administrator follow-up", () => {
    const stale = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      nextAction: "Mark the demonstration booked after it is arranged offline.",
    })
    expect(stale?.followUp).toBe("No follow-up deadline recorded.")
    const authored = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      nextAction: "Call the owner on Tuesday about the shopfront photos.",
    })
    expect(authored?.followUp).toContain("shopfront photos")
    const paymentPrompt = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
      agreementAccepted: true,
      nextAction: "Awaiting customer payment — the customer can now complete secure payment.",
    })
    expect(paymentPrompt?.followUp).toBe("No follow-up deadline recorded.")
  })
})

describe("persisted Telloya journey overlay", () => {
  const paidOffer = {
    availability: "ready" as const,
    state: "ACTIVE",
    amendments: [] as { status: string }[],
    emailQueued: true,
    agreementAccepted: true,
    paymentStatus: "paid" as const,
    provisionState: "FORWARDING_REQUIRED",
  }
  const completedDemo = { availability: "ready" as const, status: "COMPLETED" as const }

  it("keeps the banner and progress tracker on the same stage after payment", () => {
    const snapshot = persistedTelloyaJourney({ source: "telloya" }, completedDemo, paidOffer)
    const progress = telloyaJourneyProgress(snapshot)
    expect(progress?.current).toBe("setup")
    const incomplete = telloyaJourneyProgress({
      source: "telloya",
      demoStatus: "COMPLETED",
      offerStatus: "accepted",
    })
    expect(incomplete?.current).toBe("agreement")
    expect(progress?.current).not.toBe(incomplete?.current)
  })
})

describe("enquiry follow-up copy", () => {
  const formatDate = (iso: string) => `uk:${iso}`

  it("preserves ProfileRelaunch and Relaunch Guard next-action text", () => {
    expect(enquiryFollowUpCopy({
      telloya: false,
      nextAction: "Call the owner about the shopfront photos.",
      nextActionAt: "2026-12-22T09:00:00.000Z",
      formatDate,
    })).toBe("Call the owner about the shopfront photos. · uk:2026-12-22T09:00:00.000Z")
    expect(enquiryFollowUpCopy({
      telloya: false,
      nextAction: "",
      formatDate,
    })).toBe("No next action recorded.")
  })

  it("keeps Telloya follow-up on administrator-authored notes", () => {
    expect(enquiryFollowUpCopy({
      telloya: true,
      nextAction: "Mark the demonstration booked after it is arranged offline.",
      formatDate,
    })).toBe("No administrator follow-up recorded.")
    expect(enquiryFollowUpCopy({
      telloya: true,
      nextAction: "Call the owner on Tuesday about the shopfront photos.",
      formatDate,
    })).toContain("shopfront photos")
  })
})

describe("Telloya plan interest label", () => {
  it("does not call a missing plan a required plan", () => {
    expect(telloyaPlanInterestLabel("")).toBe("Plan to be confirmed")
    expect(telloyaPlanInterestLabel(undefined)).toBe("Plan to be confirmed")
  })
})
