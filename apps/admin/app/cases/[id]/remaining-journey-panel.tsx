"use client"
import { CommandForm, Reason } from "../../records/forms"
import { Badge } from "../../ui"
import { ukDate } from "@/lib/admin/activity"
import { SIMULATED_LABEL } from "@/lib/dev-qa/managed-journey"
import {
  REMAINING_JOURNEY_STEP_LABELS,
  remainingJourneyBlocksRealEffects,
  remainingJourneyCanRecord,
  remainingJourneyNext,
  type RemainingJourneyEvent,
  type RemainingJourneyStep,
} from "@/lib/dev-qa/remaining-journey"

const endpoint = "/api/dev-qa/remaining-journey"

function outcomeChoices(recorded: RemainingJourneyEvent[]): RemainingJourneyStep[] {
  const next = remainingJourneyNext(recorded)
  if (next === "successful_outcome" || next === "unsuccessful_outcome") {
    return remainingJourneyCanRecord(recorded, "pending_outcome").allowed
      ? []
      : ["successful_outcome", "unsuccessful_outcome"]
  }
  return next === "complete" ? [] : [next]
}

export function RemainingJourneyPanel({
  caseId,
  caseRef,
  version,
  events,
}: {
  caseId: string
  caseRef: string
  version: number
  events: RemainingJourneyEvent[]
}) {
  const next = remainingJourneyNext(events)
  const choices = outcomeChoices(events)
  return <section className="panel notice-danger" aria-labelledby="remaining-journey-heading">
    <h3 id="remaining-journey-heading">{SIMULATED_LABEL} — isolated remaining-journey harness</h3>
    <p>This control is an isolated DEV rehearsal on designated fictional fixtures ({caseRef}) in canonical DEV Preview. Recording a step writes a durable internal audit note. It does not exercise the customer-facing workflow or billing commands, does not grant genuine authorisation, and does not create a collectible payment. Functional coverage of those transitions is separate isolated test coverage, not this rehearsal.</p>
    {events.length === 0
      ? <p className="muted">No isolated rehearsal steps are recorded on this fixture yet.</p>
      : <ol className="history-list">
        {events.map((event, index) => <li key={`${event.step}-${event.at}-${index}`}>
          <strong>{REMAINING_JOURNEY_STEP_LABELS[event.step]}</strong> · {ukDate(event.at)} · <Badge>{SIMULATED_LABEL}</Badge>
          <p className="preserve-lines">{event.note}</p>
        </li>)}
      </ol>}
    {next === "complete"
      ? <p>The isolated remaining journey is complete on this fixture. Simulated invoice states are not collectible debt.</p>
      : choices.map(step => <details key={step} open={choices.length === 1}>
        <summary>Record {REMAINING_JOURNEY_STEP_LABELS[step]}</summary>
        <p>{remainingJourneyBlocksRealEffects(step).join(" ")}</p>
        <CommandForm
          actionUrl={endpoint}
          endpoint="command"
          submitLabel={`Record ${REMAINING_JOURNEY_STEP_LABELS[step]}`}
          payload={form => ({
            caseId,
            version,
            step,
            note: form.get("reason"),
            confirmed: form.get("confirmed") === "true",
          })}
        >
          <Reason label="Isolated rehearsal note" />
          <label className="checkbox">
            <input type="checkbox" name="confirmed" value="true" required />
            I confirm this is an isolated DEV rehearsal, not a live Google submission, service activation, or collectible payment.
          </label>
        </CommandForm>
      </details>)}
  </section>
}
