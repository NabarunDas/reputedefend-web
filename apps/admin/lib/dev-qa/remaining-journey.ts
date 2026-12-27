/**
 * Isolated DEV remaining-journey harness.
 *
 * This is a reading of designated-fixture facts. It does not submit to
 * Google, collect a payment, write location_manager_access, or touch Meadow
 * or production records. Simulated outcomes never become genuine activation.
 */

import {
  DEV_QA_MANAGED_FIXTURES,
  MANAGED_JOURNEY_REHEARSAL_STEPS,
  isDesignatedManagedQaFixture,
  isPreservedMeadowCase,
  type ManagedJourneyGate,
} from "./managed-journey"

export const REMAINING_JOURNEY_STEPS = [
  "case_preparation",
  "internal_review_and_approval",
  "simulated_submission",
  "pending_outcome",
  "successful_outcome",
  "unsuccessful_outcome",
  "success_verification",
  "conditional_fee_eligibility",
  "simulated_invoicing_and_payment",
  "case_closure",
] as const

export type RemainingJourneyStep = (typeof REMAINING_JOURNEY_STEPS)[number]

export type RemainingJourneyEvent = {
  step: RemainingJourneyStep
  at: string
  note: string
  simulated: true
}

export function remainingJourneyAllowed(caseRef: string): ManagedJourneyGate {
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot enter the remaining-journey harness." }
  }
  if (!isDesignatedManagedQaFixture(caseRef)) {
    return { allowed: false, reason: "The remaining-journey harness is limited to designated fictional DEV fixtures." }
  }
  return { allowed: true, reason: `Isolated remaining-journey rehearsal is available on ${DEV_QA_MANAGED_FIXTURES.join(", ")}.` }
}

export function remainingJourneyBlocksRealEffects(step: RemainingJourneyStep): string[] {
  const blocks = [
    "No live Google submission.",
    "No production activation.",
    "No live payment collection.",
  ]
  if (step === "simulated_invoicing_and_payment") {
    blocks.push("Simulated invoice states are not collectible debt.")
  }
  if (step === "conditional_fee_eligibility") {
    blocks.push("A pending outcome is not invoiced as success.")
  }
  return blocks
}

export function remainingJourneyNext(
  recorded: readonly RemainingJourneyEvent[],
): RemainingJourneyStep | "complete" {
  const done = new Set(recorded.map(event => event.step))
  if (done.has("case_closure")) return "complete"
  if (!done.has("case_preparation")) return "case_preparation"
  if (!done.has("internal_review_and_approval")) return "internal_review_and_approval"
  if (!done.has("simulated_submission")) return "simulated_submission"
  if (!done.has("pending_outcome") || (!done.has("successful_outcome") && !done.has("unsuccessful_outcome"))) {
    return "pending_outcome"
  }
  if (done.has("unsuccessful_outcome")) return "case_closure"
  if (!done.has("success_verification")) return "success_verification"
  if (!done.has("conditional_fee_eligibility")) return "conditional_fee_eligibility"
  if (!done.has("simulated_invoicing_and_payment")) return "simulated_invoicing_and_payment"
  return "case_closure"
}

export function remainingJourneyCanRecord(
  recorded: readonly RemainingJourneyEvent[],
  step: RemainingJourneyStep,
): ManagedJourneyGate {
  const next = remainingJourneyNext(recorded)
  if (next === "complete") {
    return { allowed: false, reason: "The isolated remaining journey is already complete on this fixture." }
  }
  if (step === "successful_outcome" || step === "unsuccessful_outcome") {
    if (next !== "pending_outcome" && next !== step) {
      return { allowed: false, reason: "An outcome can be recorded only after the simulated submission is pending." }
    }
    return { allowed: true, reason: "This isolated outcome does not write a live Google decision." }
  }
  if (step !== next) {
    return { allowed: false, reason: `The next isolated step is ${next}.` }
  }
  return { allowed: true, reason: remainingJourneyBlocksRealEffects(step).join(" ") }
}

export function remainingJourneyCoversCatalogue(): boolean {
  return MANAGED_JOURNEY_REHEARSAL_STEPS.includes("case_preparation")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("simulated_external_submission")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("outcome_verification")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("success_fee_eligibility")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("test_only_invoice_lifecycle")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("case_closure")
}
