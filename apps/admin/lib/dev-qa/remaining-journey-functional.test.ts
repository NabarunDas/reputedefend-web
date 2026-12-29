import { describe, expect, it } from "vitest"
import {
  remainingJourneyFunctionalState,
  remainingJourneyHarnessKind,
  REMAINING_JOURNEY_FUNCTIONAL_KIND,
  REMAINING_JOURNEY_HARNESS_KIND,
} from "./remaining-journey-functional"

const ready = {
  authorizationReady: true,
  caseType: "PROFILE_RECOVERY" as const,
  outcome: "RESTORED" as string | null,
  verificationReady: true,
  acceptedEvidence: true,
  invoiceStatus: "none" as const,
}

describe("remaining-journey functional coverage", () => {
  it("keeps the Admin harness as rehearsal notes, not functional billing coverage", () => {
    expect(remainingJourneyHarnessKind()).toBe(REMAINING_JOURNEY_HARNESS_KIND)
    expect(remainingJourneyHarnessKind()).not.toBe(REMAINING_JOURNEY_FUNCTIONAL_KIND)
  })

  it("refuses to bypass genuine authorisation", () => {
    for (const step of ["manager_access_prerequisite", "simulated_submission"] as const) {
      const blocked = remainingJourneyFunctionalState(step, {
        ...ready,
        authorizationReady: false,
      })
      expect(blocked.authorizationBypassed).toBe(false)
      expect(blocked.collectiblePaymentCreated).toBe(false)
      expect(blocked.customerPayableTodayMinor).toBe(0)
      expect(blocked.blockedReason).toMatch(/Genuine authorisation is still required/)
    }
  })

  it("does not create a collectible payment before verified success", () => {
    for (const step of ["manager_access_prerequisite", "case_preparation", "pending_outcome", "successful_outcome"] as const) {
      const state = remainingJourneyFunctionalState(step, {
        ...ready,
        verificationReady: false,
        invoiceStatus: "none",
      })
      expect(state.kind).toBe(REMAINING_JOURNEY_FUNCTIONAL_KIND)
      expect(state.genuineGoogleSubmission).toBe(false)
      expect(state.collectiblePaymentCreated).toBe(false)
      expect(state.customerOutstanding).toBe(false)
      expect(state.customerPayableTodayMinor).toBe(0)
      expect(state.successFeeApproval).toBe("explain")
    }
  })

  it("does not treat an unsuccessful outcome as a payable success fee", () => {
    const state = remainingJourneyFunctionalState("unsuccessful_outcome", {
      ...ready,
      outcome: "UNCHANGED",
      invoiceStatus: "none",
    })
    expect(state.qualifyingOutcome).toBe(false)
    expect(state.collectiblePaymentCreated).toBe(false)
    expect(state.customerOutstanding).toBe(false)
    expect(state.successFeeApproval).toBe("explain")
  })

  it("keeps simulated invoicing non-collectible unless a real invoice was issued", () => {
    const rehearsal = remainingJourneyFunctionalState("simulated_invoicing_and_payment", ready)
    expect(rehearsal.collectiblePaymentCreated).toBe(false)
    expect(rehearsal.customerPayableTodayMinor).toBe(0)
    expect(rehearsal.successFeeApproval).toBe("approve")
    const billed = remainingJourneyFunctionalState("simulated_invoicing_and_payment", {
      ...ready,
      invoiceStatus: "ISSUED",
    })
    expect(billed.collectiblePaymentCreated).toBe(true)
    expect(billed.customerOutstanding).toBe(true)
    expect(billed.customerPayableTodayMinor).toBe(14900)
  })

  it("treats Managed Review REMOVED as the qualifying success fee and NOT_REMOVED as not payable", () => {
    const removed = remainingJourneyFunctionalState("conditional_fee_eligibility", {
      ...ready,
      caseType: "REVIEW_PROTECTION",
      outcome: "REMOVED",
    })
    expect(removed.qualifyingOutcome).toBe(true)
    expect(removed.genuineGoogleSubmission).toBe(false)
    expect(removed.successFeeApproval).toBe("approve")
    const notRemoved = remainingJourneyFunctionalState("unsuccessful_outcome", {
      ...ready,
      caseType: "REVIEW_PROTECTION",
      outcome: "NOT_REMOVED",
    })
    expect(notRemoved.qualifyingOutcome).toBe(false)
    expect(notRemoved.collectiblePaymentCreated).toBe(false)
    expect(notRemoved.successFeeApproval).toBe("explain")
  })

  it("treats a paid sandbox receipt as reconciled, not an outstanding live charge", () => {
    const state = remainingJourneyFunctionalState("customer_receipt", {
      ...ready,
      caseType: "REVIEW_PROTECTION",
      outcome: "REMOVED",
      invoiceStatus: "PAID",
    })
    expect(state.collectiblePaymentCreated).toBe(false)
    expect(state.customerOutstanding).toBe(false)
    expect(state.customerPayableTodayMinor).toBe(0)
    expect(state.genuineGoogleSubmission).toBe(false)
  })
})
