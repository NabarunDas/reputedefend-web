# TELLOYA-SETUP-02 — Questionnaire state model

Extends `TELLOYA-SETUP-01-state-model.md`. Financial and operational activation rules are unchanged.

## Questionnaire draft lifecycle

| State | Evidence | Customer Setup Centre |
| --- | --- | --- |
| Not started | No draft row | Start personalising your receptionist |
| Draft in progress | `status = draft` | Continue your setup; business milestone waiting for customer |
| Submitted for review | `status = submitted` | Review your answers; business milestone complete for questionnaire purposes |
| Awaiting setup consultation | Submitted without consultation evidence | Consultation milestone waiting for Telloya |
| Operationally active | Handover `operationalStatus = active` | Workspace CTA; no questionnaire intro |

Submitting incomplete answers is allowed. Incomplete answers are not a failure.

## What submission is not

Questionnaire submission must **not**:

- Confirm final commercial preferences
- Create configuration evidence
- Trigger provider provisioning
- Allocate a telephone number
- Advance operational activation
- Bypass Admin Begin Setup safeguards
- Book a consultation or record SETUP-03 assistance

## Persistence rules

- Server-side drafts only (no localStorage / URL / sessionStorage answer storage)
- Optimistic concurrency via `record_version` / `expectedVersion`
- Idempotent commands via `customer_commercial_command_receipts`
- Uncertainty markers stored separately from confirmed answer values
- Autosave may debounce; never claim unsaved answers are saved
- Concurrent first-draft inserts return `stale` instead of unhandled unique violations
- Empty `locationOverrides` on save means leave existing overrides unchanged
- `save` after `submitted` keeps `submitted` when answers/uncertainty/overrides are unchanged; answer edits return the draft to `draft` until resubmit

## Assistance (boundary only)

Help me set up:

1. Persist current answers successfully
2. Preserve current step
3. Navigate to existing ProfileRelaunch contact page with honest wording

Structured assistance requests, Admin tasking and consultation scheduling remain SETUP-03.

## Admin-assisted future path

The same draft contract and tables are intended for Admin-assisted editing in SETUP-03 without a second commercial preference system. Authorship remains auditable through questionnaire events.
