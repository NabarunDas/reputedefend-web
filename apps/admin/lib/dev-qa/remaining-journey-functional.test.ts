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
    const blocked = remainingJourneyFunctionalState("simulated_submission", {
      ...ready,
      authorizationReady: false,
    })
    expect(blocked.authorizationBypassed).toBe(false)
    expect(blocked.collectiblePaymentCreated).toBe(false)
    expect(blocked.customerPayableTodayMinor).toBe(0)
    expect(blocked.blockedReason).toMatch(/Genuine authorisation is still required/)
  })

  it("does not create a collectible payment before verified success", () => {
    for (const step of ["case_preparation", "pending_outcome", "successful_outcome"] as const) {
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
})
