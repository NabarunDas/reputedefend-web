/**
 * Isolated DEV remaining-journey harness.
 *
 * This is a reading of designated-fixture facts on RV-26-MRVWQ2 only. It
 * does not submit to Google, collect a payment, write location_manager_access,
 * or touch QATEST, Harbour QA Two, Meadow, or production records. Simulated
 * outcomes never become genuine activation.
 */

import {
  DEV_QA_MANAGED_REVIEW_FIXTURES,
  MANAGED_JOURNEY_REHEARSAL_STEPS,
  SIMULATED_LABEL,
  isDesignatedManagedReviewFixture,
  isPreservedMeadowCase,
  managedJourneySimulationEnvironmentAllowed,
  type ManagedJourneyEnvironment,
  type ManagedJourneyGate,
} from "./managed-journey"

export const REMAINING_JOURNEY_STEPS = [
  "manager_access_prerequisite",
  "case_preparation",
  "internal_review_and_approval",
  "simulated_submission",
  "pending_outcome",
  "successful_outcome",
  "unsuccessful_outcome",
  "success_verification",
  "conditional_fee_eligibility",
  "simulated_invoicing_and_payment",
  "customer_receipt",
  "case_closure",
] as const

export type RemainingJourneyStep = (typeof REMAINING_JOURNEY_STEPS)[number]

export type RemainingJourneyEvent = {
  step: RemainingJourneyStep
  at: string
  note: string
  simulated: true
}

export const REMAINING_JOURNEY_NOTE_PREFIX = `${SIMULATED_LABEL} remaining-journey`

export const REMAINING_JOURNEY_STEP_LABELS: Record<RemainingJourneyStep, string> = {
  manager_access_prerequisite: "Manager-access prerequisite",
  case_preparation: "Case preparation",
  internal_review_and_approval: "Internal review and approval",
  simulated_submission: "Simulated submission",
  pending_outcome: "Pending outcome",
  successful_outcome: "Successful outcome",
  unsuccessful_outcome: "Unsuccessful outcome",
  success_verification: "Success verification",
  conditional_fee_eligibility: "Conditional fee eligibility",
  simulated_invoicing_and_payment: "Stripe sandbox payment",
  customer_receipt: "Customer receipt",
  case_closure: "Case closure",
}

export function remainingJourneyAllowed(caseRef: string): ManagedJourneyGate {
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot enter the remaining-journey harness." }
  }
  if (!isDesignatedManagedReviewFixture(caseRef)) {
    return { allowed: false, reason: "The remaining-journey harness is limited to the designated isolated Managed Review fixture." }
  }
  return { allowed: true, reason: `Isolated remaining-journey rehearsal is available on ${DEV_QA_MANAGED_REVIEW_FIXTURES.join(", ")}.` }
}

export function remainingJourneyGate(input: ManagedJourneyEnvironment): ManagedJourneyGate {
  const fixture = remainingJourneyAllowed(input.caseRef)
  if (!fixture.allowed) return fixture
  return managedJourneySimulationEnvironmentAllowed(input)
}

export function remainingJourneyBlocksRealEffects(step: RemainingJourneyStep): string[] {
  const blocks = [
    "No live Google submission.",
    "No production activation.",
    "No live payment collection.",
  ]
  if (step === "manager_access_prerequisite") {
    blocks.push("Simulated manager access is not genuine Google verification and does not write a VERIFIED location_manager_access row.")
  }
  if (step === "simulated_submission") {
    blocks.push("This records a rehearsal submission only. Nothing is sent to Google.")
  }
  if (step === "simulated_invoicing_and_payment") {
    blocks.push("Stripe sandbox or test-mode events only. Not a live charge.")
  }
  if (step === "customer_receipt") {
    blocks.push("A sandbox receipt is not a live customer charge.")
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
  if (!done.has("manager_access_prerequisite")) return "manager_access_prerequisite"
  if (!done.has("case_preparation")) return "case_preparation"
  if (!done.has("internal_review_and_approval")) return "internal_review_and_approval"
  if (!done.has("simulated_submission")) return "simulated_submission"
  if (!done.has("pending_outcome")) return "pending_outcome"
  if (!done.has("successful_outcome") && !done.has("unsuccessful_outcome")) {
    return "successful_outcome"
  }
  if (done.has("unsuccessful_outcome")) return "case_closure"
  if (!done.has("success_verification")) return "success_verification"
  if (!done.has("conditional_fee_eligibility")) return "conditional_fee_eligibility"
  if (!done.has("simulated_invoicing_and_payment")) return "simulated_invoicing_and_payment"
  if (!done.has("customer_receipt")) return "customer_receipt"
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
    if (!recorded.some(event => event.step === "pending_outcome")) {
      return { allowed: false, reason: "An outcome can be recorded only after the pending stage has been recorded." }
    }
    if (recorded.some(event => event.step === "successful_outcome" || event.step === "unsuccessful_outcome")) {
      return { allowed: false, reason: "An outcome is already recorded on this isolated walk." }
    }
    return { allowed: true, reason: "This isolated outcome does not write a live Google decision." }
  }
  if (step !== next) {
    return { allowed: false, reason: `The next isolated step is ${next}.` }
  }
  return { allowed: true, reason: remainingJourneyBlocksRealEffects(step).join(" ") }
}

export function remainingJourneyCoversCatalogue(): boolean {
  return REMAINING_JOURNEY_STEPS.includes("manager_access_prerequisite")
    && REMAINING_JOURNEY_STEPS.includes("case_preparation")
    && REMAINING_JOURNEY_STEPS.includes("simulated_submission")
    && REMAINING_JOURNEY_STEPS.includes("successful_outcome")
    && REMAINING_JOURNEY_STEPS.includes("unsuccessful_outcome")
    && REMAINING_JOURNEY_STEPS.includes("conditional_fee_eligibility")
    && REMAINING_JOURNEY_STEPS.includes("simulated_invoicing_and_payment")
    && REMAINING_JOURNEY_STEPS.includes("customer_receipt")
    && REMAINING_JOURNEY_STEPS.includes("case_closure")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("case_preparation")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("simulated_external_submission")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("outcome_verification")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("success_fee_eligibility")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("test_only_invoice_lifecycle")
    && MANAGED_JOURNEY_REHEARSAL_STEPS.includes("case_closure")
}

const STEP_PATTERN = new RegExp(`^${REMAINING_JOURNEY_NOTE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\| step=(${REMAINING_JOURNEY_STEPS.join("|")}) \\| `)

export function remainingJourneyNote(step: RemainingJourneyStep, note: string): string {
  const trimmed = note.trim() || "Isolated remaining-journey rehearsal."
  return `${REMAINING_JOURNEY_NOTE_PREFIX} | step=${step} | ${trimmed} This does not submit to Google, activate a service, or create a collectible payment.`
}

export function remainingJourneyEventsFromNotes(
  events: ReadonlyArray<{ note: string; createdAt: string }>,
): RemainingJourneyEvent[] {
  const recorded: RemainingJourneyEvent[] = []
  for (const event of events) {
    const match = event.note.match(STEP_PATTERN)
    if (!match) continue
    recorded.push({
      step: match[1] as RemainingJourneyStep,
      at: event.createdAt,
      note: event.note,
      simulated: true,
    })
  }
  return recorded
}

/**
 * Case-scoped INTERNAL notes are the only remaining-journey history.
 * Process-local maps are not rehearsal evidence and do not survive a
 * refresh or another server instance.
 */
export function remainingJourneyHistory(
  _caseId: string,
  notes: ReadonlyArray<{ note: string; createdAt: string }>,
): RemainingJourneyEvent[] {
  return remainingJourneyEventsFromNotes(notes)
}

export function remainingJourneyAuditWithNote(
  notes: ReadonlyArray<{ note: string; createdAt: string }>,
  note: string,
  createdAt: string,
): Array<{ note: string; createdAt: string }> {
  if (notes.some(row => row.note === note)) return [...notes]
  return [...notes, { note, createdAt }]
}
