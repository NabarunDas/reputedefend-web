# TELLOYA-SETUP-04 — Preference review state model

Extends `TELLOYA-SETUP-01-state-model.md`, `TELLOYA-SETUP-02-state-model.md`, and `TELLOYA-SETUP-03-state-model.md`. Financial verification and operational activation rules are unchanged.

## Preference review versions

| Status | Meaning | Customer projection |
| --- | --- | --- |
| `draft` | Admin-prepared snapshot, not yet published | Preparing (answers hidden) |
| `ready_for_review` | Published for the named customer | Full topic summaries; confirm / request changes |
| `change_requested` | Customer asked for adjustments on this version | Current review preserved; notes shown |
| `confirmed` | Customer attested this version | Confirmed / preparing receptionist |
| `superseded` | Replaced by a later version or later confirmation | Not offered for confirmation |

Rules:

- One working row (`draft` / `ready_for_review` / `change_requested`) per subscription
- One `confirmed` row per subscription
- Confirming a newer version supersedes the previous confirmed row
- `revise` supersedes `change_requested` and opens a new draft
- Stale `review_version` values are rejected
- Questionnaire edits after confirm do not mutate the confirmed snapshot

## Completeness

| Class | Effect |
| --- | --- |
| Blocking | Missing or uncertain required facts; publish refused; do not invent |
| Incomplete | Uncertain optional facts or questionnaire/consultation version mismatch |
| Optional | Empty optional fields |

Required for publish: trading name, timezone, opening hours, personality, voice, spoken language, new-enquiry handling, primary notification name and email.

## Configuration readiness

| Status | Meaning |
| --- | --- |
| `input_ready` | Confirmed snapshot is structurally publishable as configuration **input** |
| `input_blocked` | Confirmed snapshot still has blocking completeness |

Always:

- `provisioningAllowed: false`
- `activationAllowed: false`
- Provider settings remain unset
- Missing technical prerequisites are listed, not guessed

## Admin queue filters

Derived, in order:

- `preparing_receptionist`
- `preferences_confirmed`
- `preferences_change_requested`
- `preferences_ready_for_review`
- `preferences_preparing`
- then SETUP-03 consultation / questionnaire filters

## Customer Setup Centre labels

- Preferences being prepared
- Ready for your review
- Changes requested
- Preferences confirmed
- Preparing your receptionist

No invented percentages, appointment slots, or “your receptionist is live” copy.
