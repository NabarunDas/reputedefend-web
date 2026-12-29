/**
 * Isolated remaining-journey functional coverage.
 *
 * Distinct from the Admin rehearsal harness, which only writes INTERNAL
 * audit notes. This module exercises the customer-facing payment
 * presentation and billing eligibility gates those notes do not run. It
 * never records genuine authorisation, a Google submission, a service
 * activation, or a collectible payment obligation.
 */

import { isQualifyingSuccessFeeOutcome } from "../payments/success-fee"
import { successFeeApprovalOffer, type SuccessFeeApprovalOffer } from "../payments/success-fee-offer"
import type { RemainingJourneyStep } from "./remaining-journey"

export const REMAINING_JOURNEY_HARNESS_KIND = "rehearsal_audit_notes" as const
export const REMAINING_JOURNEY_FUNCTIONAL_KIND = "isolated_customer_billing_transitions" as const

export type RemainingJourneyFunctionalInput = {
  authorizationReady: boolean
  caseType: "PROFILE_RECOVERY" | "REVIEW_PROTECTION"
  outcome: string | null
  verificationReady: boolean
  acceptedEvidence: boolean
  /** Rehearsal notes never write this. Pass a real invoice status only when testing billing presentation. */
  invoiceStatus: "none" | "ISSUED" | "PAID" | "VOID"
}

export type RemainingJourneyFunctionalState = {
  kind: typeof REMAINING_JOURNEY_FUNCTIONAL_KIND
  authorizationBypassed: false
  genuineGoogleSubmission: false
  collectiblePaymentCreated: boolean
  customerPayableTodayMinor: number
  customerOutstanding: boolean
  qualifyingOutcome: boolean
  successFeeApproval: SuccessFeeApprovalOffer["kind"]
  blockedReason: string | null
}

const CASE_ID = "55555555-5555-4555-8555-555555555555"

export function remainingJourneyHarnessKind(): typeof REMAINING_JOURNEY_HARNESS_KIND {
  return REMAINING_JOURNEY_HARNESS_KIND
}

function outcomeForStep(step: RemainingJourneyStep, recorded: string | null): string | null {
  if (
    step === "successful_outcome"
    || step === "unsuccessful_outcome"
    || step === "success_verification"
    || step === "conditional_fee_eligibility"
    || step === "simulated_invoicing_and_payment"
    || step === "customer_receipt"
    || step === "case_closure"
  ) {
    return recorded
  }
  return null
}

/**
 * Customer-facing and billing gates for one remaining-journey step.
 *
 * A rehearsal note is not an input. Genuine `authorizationReady` is required.
 * An ISSUED invoice is the only collectible success-fee state, and this
 * function never creates one.
 */
export function remainingJourneyFunctionalState(
  step: RemainingJourneyStep,
  input: RemainingJourneyFunctionalInput,
): RemainingJourneyFunctionalState {
  if (!input.authorizationReady) {
    return {
      kind: REMAINING_JOURNEY_FUNCTIONAL_KIND,
      authorizationBypassed: false,
      genuineGoogleSubmission: false,
      collectiblePaymentCreated: false,
      customerPayableTodayMinor: 0,
      customerOutstanding: false,
      qualifyingOutcome: false,
      successFeeApproval: "explain",
      blockedReason: "Genuine authorisation is still required. Isolated remaining-journey coverage does not grant it.",
    }
  }
  const outcome = outcomeForStep(step, input.outcome)
  const qualifying = isQualifyingSuccessFeeOutcome(input.caseType, outcome)
  const verificationReady = step === "success_verification"
    || step === "conditional_fee_eligibility"
    || step === "simulated_invoicing_and_payment"
    || step === "customer_receipt"
    || step === "case_closure"
    ? input.verificationReady
    : false
  const invoiceIssued = input.invoiceStatus === "ISSUED"
  const offer = successFeeApprovalOffer(
    {
      paymentModel: "SUCCESS_FEE",
      approvalId: null,
      caseId: CASE_ID,
      acceptedEvidence: input.acceptedEvidence ? [{ id: CASE_ID, filename: "outcome.png", versionNumber: 1 }] : [],
    },
    new Map([[CASE_ID, { caseType: input.caseType, outcome }]]),
    verificationReady,
  )
  return {
    kind: REMAINING_JOURNEY_FUNCTIONAL_KIND,
    authorizationBypassed: false,
    genuineGoogleSubmission: false,
    collectiblePaymentCreated: invoiceIssued,
    customerPayableTodayMinor: invoiceIssued ? 14900 : 0,
    customerOutstanding: invoiceIssued,
    qualifyingOutcome: qualifying,
    successFeeApproval: offer.kind,
    blockedReason: null,
  }
}
