# TELLOYA-SETUP-01 — Questionnaire field mapping

Assessment only. No schema change in this phase.

## Legend

- **Reuse** — already in `commercial_preference_payload_ok_v1` / related records
- **Prepopulate** — available from business / membership / offer / location reads
- **Extend** — needs controlled payload or companion draft table in SETUP-02
- **Defer** — later phase

## Section A — Business

| Customer question | Mapping | Notes |
| --- | --- | --- |
| Business trading name | Prepopulate `businesses.display_name` | Legal/ownership changes stay controlled |
| Contact person | Prepopulate membership / customer name | |
| Contact details | Prepopulate verified email/phone | |
| Business address | Prepopulate location address where held | |
| Website | Extend | Not in preference payload today |
| Business description | Extend | |
| Services offered / not offered | Extend | |
| Areas covered | Extend | |
| FAQ + approved answers | Extend | Align with enquiry-detail framework |
| Additional business information | Extend → `specialInstructions` partially | |

## Section B — Availability

| Customer question | Mapping | Notes |
| --- | --- | --- |
| Opening hours | Reuse `openingHours` | |
| Timezone | Reuse `timezone` | Must exist in `pg_timezone_names` |
| Exceptional hours | Reuse `exceptionalHours` | |
| Holiday arrangements | Extend or fold into exceptional hours | |
| Out-of-hours handling | Reuse `outOfHours` | Distinguish business hours vs AI availability in UX |
| Callback windows | Reuse `callbackWindows` | |
| Urgent / emergency availability | Reuse `urgentRules` | |

## Section C — Receptionist persona

| Customer question | Mapping | Notes |
| --- | --- | --- |
| Voice presentation | Reuse `voicePresentation` | female / male / no_preference |
| Accent | Reuse `accent` | |
| Primary language | Reuse `spokenLanguage` | |
| Additional languages | Reuse `additionalLanguages` | ≤4 |
| Personality | Extend | Not first-class today |
| Receptionist name | Extend | Do not expose provider IDs |
| Greeting | Reuse `greeting` | |
| Pronunciation | Reuse `pronunciationNotes` | |
| “Help me choose” | Extend draft marker | No provider preview in SETUP-01/02 without approval |

## Section D — Call handling

| Customer question | Mapping | Notes |
| --- | --- | --- |
| Enquiry type rules | Extend + `enquiryDetails` | Keep 1–8 detail slots |
| Callback / escalation | Reuse `callbackInstructions`, `directContactRules` | |
| Unanswerable questions | Extend → special / callback instructions | Receptionist must not invent facts |
| Custom capture fields | Reuse `enquiryDetails` | |

## Section E — Notifications

| Customer question | Mapping | Notes |
| --- | --- | --- |
| Primary recipient | Prepopulate + Extend | Use existing communication infrastructure |
| Additional recipients | Extend | Require verification before delivery |
| Delivery methods | Reuse recorded channels only | Do not offer unsupported channels |
| Urgent handling | Reuse `urgentRules` | |
| Summary requirements | Extend | |

## Section F — Review

| Concept | Mapping | Notes |
| --- | --- | --- |
| Completed / unanswered / needs help | Draft metadata | SETUP-02 |
| Submit for review | Draft → submitted state | Must not auto-confirm prefs or activate |

## Plan label (SETUP-01 presentation)

| Source | Use |
| --- | --- |
| Accepted offer `conditions.tier` | Authoritative Telloya Basic / Growth / Pro / Custom |
| Optional handover `plan` when present | Same tiers; Completes as product “Complete” |
| Neither available | Honest generic “Telloya” (never infer from amount) |

## Common vs location-specific

- Common business knowledge (description, FAQ, persona defaults): business-level draft with location overrides.
- Hours, timezone, forwarding-related contact rules: location-specific (matches current preference rows).

## Versioning and audit (SETUP-02+)

1. Draft questionnaire answers (customer or Admin assisted)
2. Submitted answers awaiting review
3. Admin-reviewed preferences
4. Customer-confirmed preferences (`commercial_location_preferences` + events)
5. Provider configuration (`commercial_location_configurations`)
6. Operational activation (provisions / LIVE gates)

Optimistic concurrency must follow existing preference/configuration version fields. Draft edits must not silently overwrite confirmed preferences.
