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
  SIMULATED_LABEL,
  isDesignatedManagedQaFixture,
  isPreservedMeadowCase,
  managedJourneySimulationEnvironmentAllowed,
  type ManagedJourneyEnvironment,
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

export const REMAINING_JOURNEY_NOTE_PREFIX = `${SIMULATED_LABEL} remaining-journey`

export const REMAINING_JOURNEY_STEP_LABELS: Record<RemainingJourneyStep, string> = {
  case_preparation: "Case preparation",
  internal_review_and_approval: "Internal review and approval",
  simulated_submission: "Simulated submission",
  pending_outcome: "Pending outcome",
  successful_outcome: "Successful outcome",
  unsuccessful_outcome: "Unsuccessful outcome",
  success_verification: "Success verification",
  conditional_fee_eligibility: "Conditional fee eligibility",
  simulated_invoicing_and_payment: "Simulated invoicing and payment",
  case_closure: "Case closure",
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
  if (!done.has("pending_outcome")) return "pending_outcome"
  if (!done.has("successful_outcome") && !done.has("unsuccessful_outcome")) {
    return "successful_outcome"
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
  return MANAGED_JOURNEY_REHEARSAL_STEPS.includes("case_preparation")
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

const remainingJourneyByCase = new Map<string, RemainingJourneyEvent[]>()

export function remainingJourneyRecordedForCase(caseId: string): RemainingJourneyEvent[] {
  return remainingJourneyByCase.get(caseId) ?? []
}

export function rememberRemainingJourneyEvent(
  caseId: string,
  event: RemainingJourneyEvent,
  prior: readonly RemainingJourneyEvent[] = remainingJourneyRecordedForCase(caseId),
): RemainingJourneyEvent[] {
  const next = [...prior, event]
  remainingJourneyByCase.set(caseId, next)
  return next
}

export function remainingJourneyHistory(
  caseId: string,
  notes: ReadonlyArray<{ note: string; createdAt: string }>,
): RemainingJourneyEvent[] {
  const fromNotes = remainingJourneyEventsFromNotes(notes)
  if (fromNotes.length > 0) return fromNotes
  return remainingJourneyRecordedForCase(caseId)
}

export function resetRemainingJourneyRecordings(): void {
  remainingJourneyByCase.clear()
}
