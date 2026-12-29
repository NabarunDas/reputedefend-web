import { describe, expect, it } from "vitest"
import { DEV_QA_MANAGED_REVIEW_FIXTURE, MEADOW_PRESERVED_CASE, SIMULATED_STATUS } from "./managed-journey"
import {
  MANAGED_REVIEW_CASE_TYPE,
  MANAGED_REVIEW_PAYMENT_COMMANDS,
  MANAGED_REVIEW_SANDBOX_AMOUNT_MINOR,
  MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
  MANAGED_REVIEW_SUCCESS_OUTCOME,
  MANAGED_REVIEW_UNSUCCESSFUL_OUTCOME,
  managedReviewSimulationAllowed,
  managedReviewSimulationBlocks,
  managedReviewSimulationCanRecord,
  managedReviewSimulationCoversPath,
  managedReviewSimulationGoogleAttestation,
  managedReviewSimulationOutcome,
  managedReviewSimulationPaymentMode,
  managedReviewSimulationSandboxReconciliation,
  managedReviewSimulationWalk,
} from "./managed-review-simulation"
import {
  remainingJourneyCanRecord,
  remainingJourneyGate,
  remainingJourneyNext,
  remainingJourneyNote,
  type RemainingJourneyEvent,
} from "./remaining-journey"

function event(step: RemainingJourneyEvent["step"]): RemainingJourneyEvent {
  return { step, at: "2026-06-01T12:00:00.000Z", note: remainingJourneyNote(step, "Isolated Managed Review rehearsal."), simulated: true }
}

function walk(path: "successful" | "unsuccessful"): RemainingJourneyEvent[] {
  const recorded: RemainingJourneyEvent[] = []
  for (const step of managedReviewSimulationWalk(path)) {
    const gate = remainingJourneyCanRecord(recorded, step)
    expect(gate.allowed, `${path} ${step}: ${gate.reason}`).toBe(true)
    recorded.push(event(step))
  }
  expect(remainingJourneyNext(recorded)).toBe("complete")
  return recorded
}

describe("Managed Review isolated simulation", () => {
  it("stays on designated DEV fixtures and never attests genuine Google access or removal", () => {
    expect(managedReviewSimulationAllowed(MEADOW_PRESERVED_CASE).allowed).toBe(false)
    expect(managedReviewSimulationAllowed("RV-26-QATEST").allowed).toBe(false)
    expect(managedReviewSimulationAllowed("RV-26-ZEPMNB").allowed).toBe(false)
    expect(managedReviewSimulationAllowed(DEV_QA_MANAGED_REVIEW_FIXTURE).allowed).toBe(true)
    expect(managedReviewSimulationAllowed("RV-26-ABCDEF").allowed).toBe(false)
    expect(managedReviewSimulationGoogleAttestation()).toEqual({
      genuineGoogleSubmission: false,
      genuineManagerAccess: false,
      accessStatus: SIMULATED_STATUS,
    })
    expect(managedReviewSimulationBlocks("manager_access_prerequisite")).toEqual(expect.arrayContaining([
      "Simulated manager access is not genuine Google verification and does not write a VERIFIED location_manager_access row.",
    ]))
    expect(managedReviewSimulationBlocks("simulated_submission")).toEqual(expect.arrayContaining([
      "This records a rehearsal submission only. Nothing is sent to Google.",
    ]))
    expect(remainingJourneyNote("manager_access_prerequisite", "Rehearsed manager access.")).not.toMatch(/VERIFIED location_manager_access/)
    expect(remainingJourneyGate({
      projectRef: "cxwwekdzkkjjbiyofrov",
      vercelEnv: "production",
      nodeEnv: "production",
      supabaseUrl: "https://cxwwekdzkkjjbiyofrov.supabase.co",
      caseRef: DEV_QA_MANAGED_REVIEW_FIXTURE,
    }).allowed).toBe(false)
  })

  it("walks manager access, preparation, simulated submission, success fee, sandbox payment, receipt and closure", () => {
    expect(managedReviewSimulationCoversPath("successful")).toBe(true)
    const recorded = walk("successful")
    expect(recorded.map(item => item.step)).toEqual(managedReviewSimulationWalk("successful"))
    expect(recorded[0]?.step).toBe("manager_access_prerequisite")
    expect(managedReviewSimulationOutcome("successful")).toEqual({
      outcome: MANAGED_REVIEW_SUCCESS_OUTCOME,
      qualifyingSuccessFee: true,
      liveStripe: false,
    })
    expect(managedReviewSimulationPaymentMode("simulated_invoicing_and_payment")).toBe("stripe_sandbox")
    expect(managedReviewSimulationPaymentMode("customer_receipt")).toBe("stripe_sandbox")
    expect(managedReviewSimulationSandboxReconciliation("successful")).toEqual({
      eventType: MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
      livemode: false,
      amountMinor: MANAGED_REVIEW_SANDBOX_AMOUNT_MINOR,
      receiptRecorded: true,
      collectibleLiveCharge: false,
      genuineGoogleRemoval: false,
    })
    expect(MANAGED_REVIEW_PAYMENT_COMMANDS).toEqual([
      "payment_prepare_invoice_v1",
      "payment_record_invoice_v1",
      "payment_apply_provider_event_v1",
    ])
    expect(managedReviewSimulationBlocks("simulated_invoicing_and_payment")).toEqual(expect.arrayContaining([
      "Stripe sandbox or test-mode events only. Not a live charge.",
    ]))
    expect(MANAGED_REVIEW_CASE_TYPE).toBe("REVIEW_PROTECTION")
    expect(managedReviewSimulationCanRecord(recorded, "case_closure").allowed).toBe(false)
  })

  it("walks an unsuccessful Managed Review without a success fee or sandbox charge", () => {
    expect(managedReviewSimulationCoversPath("unsuccessful")).toBe(true)
    const recorded = walk("unsuccessful")
    expect(recorded.map(item => item.step)).toEqual(managedReviewSimulationWalk("unsuccessful"))
    expect(recorded.map(item => item.step)).not.toContain("conditional_fee_eligibility")
    expect(recorded.map(item => item.step)).not.toContain("simulated_invoicing_and_payment")
    expect(recorded.map(item => item.step)).not.toContain("customer_receipt")
    expect(managedReviewSimulationOutcome("unsuccessful")).toEqual({
      outcome: MANAGED_REVIEW_UNSUCCESSFUL_OUTCOME,
      qualifyingSuccessFee: false,
      liveStripe: false,
    })
    expect(managedReviewSimulationSandboxReconciliation("unsuccessful")).toBeNull()
    expect(managedReviewSimulationPaymentMode("unsuccessful_outcome")).toBe("none")
  })
})
