# TELLOYA-SETUP-02 — Questionnaire field mapping

Shared typed contract: `apps/customer/lib/portal/onboarding/questionnaire-types.ts`  
Persistence: `admin_private.commercial_setup_questionnaire_drafts` (answers + uncertainty + location_overrides)

Draft answers are **not** confirmed `commercial_location_preferences`. SETUP-04 converts reviewed answers into authoritative preferences.

## Legend

- **Prepopulate** — shown from business / membership / handover / customer row
- **Draft** — stored in questionnaire draft only in this phase
- **Preference-shaped** — compatible with later `commercial_preference_payload_ok_v1` confirmation
- **Extended** — must survive into eventual configuration input; do not force into an incompatible legacy-only payload

## Section A — Your business

| Field | Path | Mapping |
| --- | --- | --- |
| Trading name | `business.tradingName` | Prepopulate handover business name; Draft |
| Customer-facing name | `business.customerFacingName` | Draft / Extended |
| Website | `business.website` | Draft / Extended |
| Description | `business.description` | Draft / Extended |
| Services provided | `business.servicesProvided` | Draft / Extended |
| Areas covered | `business.areasCovered` | Draft / Extended |
| Services not provided | `business.servicesNotProvided` | Draft / Extended |
| FAQs | `business.faqs[]` | Draft / Extended (≤12) |
| Other knowledge | `business.otherKnowledge` | Draft / Extended |

Legal ownership, verified contact and billing stay on controlled update processes.

## Section B — Your working hours

| Field | Path | Mapping |
| --- | --- | --- |
| Timezone | `hours.timezone` | Preference-shaped |
| Opening hours | `hours.openingHours` | Preference-shaped (7 days) |
| Exceptional hours | `hours.exceptionalHours` | Preference-shaped |
| Holidays | `hours.holidayNotes` | Draft / Extended |
| Callback windows | `hours.callbackWindows` | Preference-shaped |
| Out of hours | `hours.outOfHours` | Preference-shaped |
| Emergency availability | `hours.urgentRules` | Preference-shaped |

UX must explain that receptionist missed-call availability is separate from shop opening hours.

## Section C — Your receptionist

| Field | Path | Mapping |
| --- | --- | --- |
| Voice | `receptionist.voicePresentation` | Preference-shaped |
| Accent | `receptionist.accent` | Preference-shaped |
| Primary language | `receptionist.spokenLanguage` | Preference-shaped |
| Additional languages | `receptionist.additionalLanguages` | Preference-shaped (≤4) |
| Personality | `receptionist.personality` | Draft / Extended |
| Receptionist name | `receptionist.receptionistName` | Draft / Extended |
| Greeting | `receptionist.greeting` | Preference-shaped |
| Pronunciation | `receptionist.pronunciationNotes` | Preference-shaped |
| Communication preferences | `receptionist.communicationPreferences` | Draft / Extended |

Uncertainty markers (for example `receptionist.accent`) live in `uncertainty`, not answers. No live provider / voice generation.

## Section D — Handling your calls

| Field | Path | Mapping |
| --- | --- | --- |
| Enquiry type rules | `calls.newEnquiries` … `calls.escalation` | Draft / Extended — store recommended preference codes from `questionnaire-call-options.ts` |
| Extra instructions | `calls.specialInstructions` | Draft / Extended |
| Enquiry capture fields | `calls.enquiryDetails` | Preference-shaped (0–8 items, 3–80 chars, no duplicates; predefined + custom) |
| Direct contact / escalation | `calls.directContactRules`, `calls.escalation` | Preference-shaped / Extended |

Do not collect credentials or payment card details. Receptionist must not make unauthorised promises. Never silently truncate enquiry details, languages, or recipients — reject over-limit input with guidance.

## Section E — Receiving your enquiries

| Field | Path | Mapping |
| --- | --- | --- |
| Primary recipient | `notifications.primaryRecipient*` | Prepopulate verified contact; Draft |
| Additional emails | `notifications.additionalEmails` | Draft — not delivery-verified in SETUP-02 |
| Delivery methods | `notifications.deliveryMethods` | Draft — email only in this phase |
| Urgent notification | `notifications.urgentNotification` | Draft / Extended |
| Summary requirements | `notifications.summaryRequirements` | Draft / Extended |

## Section F — Review

| Concept | Storage |
| --- | --- |
| Current step | `current_step` |
| Completed / unanswered / unsure | Derived from answers + `uncertainty` |
| Submit for review | `status = submitted`, `submitted_at` set |

Submission must not confirm preferences, create configuration evidence, provision a provider, allocate a telephone number, or activate a service.

## Location scope

- Business-level answers are the default for SETUP-02 UI; location-specific editing is disabled until assisted setup.
- `location_overrides` uses a typed contract (`locationId`, `locationName`, optional `hours`/`calls`).
- Empty override arrays mean “leave existing overrides unchanged”.
- Non-empty overrides are validated and must name selected subscription locations only.
