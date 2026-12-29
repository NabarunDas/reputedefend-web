/**
 * Isolated DEV Managed Review simulation catalogue.
 *
 * This is a reading of designated-fixture remaining-journey notes plus the
 * CaseFlow/command walk in managed-acceptance-walk.database.test.ts. It does
 * not submit to Google, write a VERIFIED location_manager_access row, or
 * collect a live Stripe charge. Sandbox/test-mode events are the only payment
 * path. Simulated outcomes never attest a real Google removal.
 */

import { isQualifyingSuccessFeeOutcome } from "../payments/success-fee"
import {
  DEV_QA_MANAGED_REVIEW_FIXTURES,
  SIMULATED_LABEL,
  SIMULATED_STATUS,
  isDesignatedManagedReviewFixture,
  isPreservedMeadowCase,
  type ManagedJourneyGate,
} from "./managed-journey"
import {
  REMAINING_JOURNEY_STEPS,
  remainingJourneyBlocksRealEffects,
  remainingJourneyCanRecord,
  remainingJourneyNext,
  type RemainingJourneyEvent,
  type RemainingJourneyStep,
} from "./remaining-journey"

export const MANAGED_REVIEW_SERVICE = "MANAGED_REVIEW" as const
export const MANAGED_REVIEW_CASE_TYPE = "REVIEW_PROTECTION" as const
export const MANAGED_REVIEW_SUCCESS_OUTCOME = "REMOVED" as const
export const MANAGED_REVIEW_UNSUCCESSFUL_OUTCOME = "NOT_REMOVED" as const
export const MANAGED_REVIEW_SANDBOX_AMOUNT_MINOR = 14900
export const MANAGED_REVIEW_SANDBOX_EVENT_TYPE = "invoice.paid" as const
export const MANAGED_REVIEW_PAYMENT_COMMANDS = [
  "payment_prepare_invoice_v1",
  "payment_record_invoice_v1",
  "payment_apply_provider_event_v1",
] as const

export const MANAGED_REVIEW_SIMULATION_STEPS = [
  "manager_access_prerequisite",
  "case_preparation",
  "simulated_submission",
  "successful_outcome",
  "unsuccessful_outcome",
  "conditional_fee_eligibility",
  "simulated_invoicing_and_payment",
  "customer_receipt",
  "case_closure",
] as const satisfies readonly RemainingJourneyStep[]

export type ManagedReviewSimulationPath = "successful" | "unsuccessful"

export function managedReviewSimulationWalk(path: ManagedReviewSimulationPath): RemainingJourneyStep[] {
  const prefix: RemainingJourneyStep[] = [
    "manager_access_prerequisite",
    "case_preparation",
    "internal_review_and_approval",
    "simulated_submission",
    "pending_outcome",
  ]
  if (path === "unsuccessful") {
    return [...prefix, "unsuccessful_outcome", "case_closure"]
  }
  return [
    ...prefix,
    "successful_outcome",
    "success_verification",
    "conditional_fee_eligibility",
    "simulated_invoicing_and_payment",
    "customer_receipt",
    "case_closure",
  ]
}

export function managedReviewSimulationAllowed(caseRef: string): ManagedJourneyGate {
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot enter the Managed Review simulation." }
  }
  if (!isDesignatedManagedReviewFixture(caseRef)) {
    return { allowed: false, reason: "Managed Review simulation is limited to the designated isolated Managed Review fixture." }
  }
  return {
    allowed: true,
    reason: `${SIMULATED_LABEL} Managed Review rehearsal is available on ${DEV_QA_MANAGED_REVIEW_FIXTURES.join(", ")}. It does not submit to Google or collect a live charge.`,
  }
}

export function managedReviewSimulationCoversPath(path: ManagedReviewSimulationPath): boolean {
  const walk = managedReviewSimulationWalk(path)
  const required: RemainingJourneyStep[] = path === "unsuccessful"
    ? ["manager_access_prerequisite", "case_preparation", "simulated_submission", "unsuccessful_outcome", "case_closure"]
    : [
      "manager_access_prerequisite",
      "case_preparation",
      "simulated_submission",
      "successful_outcome",
      "conditional_fee_eligibility",
      "simulated_invoicing_and_payment",
      "customer_receipt",
      "case_closure",
    ]
  return required.every(step => walk.includes(step) && (REMAINING_JOURNEY_STEPS as readonly string[]).includes(step))
    && (path === "unsuccessful"
      ? !walk.includes("simulated_invoicing_and_payment") && !walk.includes("customer_receipt")
      : true)
}

export function managedReviewSimulationNext(
  recorded: readonly RemainingJourneyEvent[],
): RemainingJourneyStep | "complete" {
  return remainingJourneyNext(recorded)
}

export function managedReviewSimulationCanRecord(
  recorded: readonly RemainingJourneyEvent[],
  step: RemainingJourneyStep,
): ManagedJourneyGate {
  return remainingJourneyCanRecord(recorded, step)
}

export function managedReviewSimulationGoogleAttestation(): {
  genuineGoogleSubmission: false
  genuineManagerAccess: false
  accessStatus: typeof SIMULATED_STATUS
} {
  return {
    genuineGoogleSubmission: false,
    genuineManagerAccess: false,
    accessStatus: SIMULATED_STATUS,
  }
}

export function managedReviewSimulationPaymentMode(step: RemainingJourneyStep): "none" | "stripe_sandbox" {
  if (step === "simulated_invoicing_and_payment" || step === "customer_receipt") return "stripe_sandbox"
  return "none"
}

export function managedReviewSimulationOutcome(path: ManagedReviewSimulationPath): {
  outcome: typeof MANAGED_REVIEW_SUCCESS_OUTCOME | typeof MANAGED_REVIEW_UNSUCCESSFUL_OUTCOME
  qualifyingSuccessFee: boolean
  liveStripe: false
} {
  const outcome = path === "successful" ? MANAGED_REVIEW_SUCCESS_OUTCOME : MANAGED_REVIEW_UNSUCCESSFUL_OUTCOME
  return {
    outcome,
    qualifyingSuccessFee: isQualifyingSuccessFeeOutcome(MANAGED_REVIEW_CASE_TYPE, outcome),
    liveStripe: false,
  }
}

export function managedReviewSimulationBlocks(step: RemainingJourneyStep): string[] {
  return remainingJourneyBlocksRealEffects(step)
}

export function managedReviewSimulationSandboxReconciliation(path: ManagedReviewSimulationPath): {
  eventType: "invoice.paid"
  livemode: false
  amountMinor: number
  receiptRecorded: true
  collectibleLiveCharge: false
  genuineGoogleRemoval: false
} | null {
  if (path !== "successful") return null
  return {
    eventType: MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
    livemode: false,
    amountMinor: MANAGED_REVIEW_SANDBOX_AMOUNT_MINOR,
    receiptRecorded: true,
    collectibleLiveCharge: false,
    genuineGoogleRemoval: false,
  }
}
