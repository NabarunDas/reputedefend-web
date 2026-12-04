# TELLOYA-SETUP-03 — Assistance and consultation state model

Extends `TELLOYA-SETUP-01-state-model.md` and `TELLOYA-SETUP-02-state-model.md`. Financial and operational activation rules are unchanged.

## Assistance request

| State | Evidence | Customer Setup Centre | Admin queue |
| --- | --- | --- | --- |
| None | No assistance row or non-open | Help me set up available | — |
| Open | `assistance.status = open` | Help requested; continue questionnaire allowed | `assistance_requested` / Review assistance |
| Resolved / cancelled | Explicit staff or lifecycle close | Help available again | Derived from row |

Rules:

- Persist pending questionnaire answers before open/submit
- One open assistance per subscription (no duplicate Admin tasks)
- Preference updates reuse the open row (`update`) with optimistic concurrency
- Assistance is **not** a consultation appointment

## Consultation

| State | Evidence | Customer-facing |
| --- | --- | --- |
| None | No row and no submit/assistance trigger | Upcoming / contact setup team |
| To arrange | Row `to_arrange` (e.g. after questionnaire submit) | Consultation being arranged |
| Requested | Assistance requested or explicit request | Consultation being arranged |
| Arranged | Admin recorded mutually agreed datetime + method | Show appointment details |
| Completed | Admin completion evidence | Consultation complete (not prefs approved) |
| Cancelled / reschedule required | Explicit Admin transition | Honest waiting copy; no invented slots |

Rules:

- Questionnaire submit or assistance must **not** invent arranged/completed
- Submitted without assistance still exposes consultation to Admin (`to_arrange`)
- Completion does **not** confirm final preferences or activate service
- Internal notes never appear in customer portal

## Questionnaire authorship

| Actor | Operation | Effect |
| --- | --- | --- |
| Customer | `save` / `submit` | Draft or submitted for review |
| Staff | `admin_save` | Draft/reviewed assisted answers; not customer-confirmed prefs |

Optimistic concurrency across customer and Admin sessions. Stale versions do not silently overwrite newer answers.

## Setup Centre next actions (examples)

- Continue your setup
- Help requested
- Review your submitted answers
- Your setup consultation is being arranged
- Your consultation is scheduled
- Your consultation is complete

Operationally active customers are not forced through initial onboarding again.

## Admin setup filters (`setupFilter`)

Derived from authoritative evidence where possible:

- `awaiting_questionnaire`
- `questionnaire_in_progress`
- `assistance_requested`
- `submitted_for_review`
- `consultation_to_arrange`
- `consultation_arranged`
- `consultation_completed`

SETUP-04 extends this list with preference-review filters. See `TELLOYA-SETUP-04-state-model.md`.

## What SETUP-03 must not do

- Confirm final commercial preferences
- Create provider configuration evidence
- Allocate telephone numbers or call Retell
- Activate service
- Dispatch unsolicited communications
- Fabricate appointment availability
