# TELLOYA-SETUP-04 — Final customer preference confirmation and configuration readiness

## Implementation summary

Controlled transition from a completed setup consultation to customer-confirmed receptionist preferences and derived technical configuration **input** — without a parallel onboarding system, and without provisioning, payment, or activation side effects.

**Delivered**

- Admin final-preferences workspace on the existing Commercial Setup queue, populated from the saved questionnaire and consultation evidence
- Immutable, versioned preference-review snapshots with draft / ready_for_review / confirmed / change_requested / superseded
- Customer page **Your AI receptionist, ready for your review** with topic summaries, expandable FAQs, location differences only when present, confirm, and request-changes
- Admin change-request handling via revise + republish; historical versions retained
- Automatic configuration-readiness derivation after a valid confirmation (`input_ready` / `input_blocked`, `provisioningAllowed: false`)
- Setup Centre and Admin queue states from authoritative evidence
- Six DRAFT communication templates on the existing ProfileRelaunch catalogue (not approved, not dispatched)
- Source-only migration `20261204200000_commercial_setup_preference_review_v1.sql`

**Not delivered (deferred to SETUP-05+ / owner apply)**

- Template approval, catalogue seeding beyond this source file, or mail dispatch
- Retell / AI agent creation, telephone allocation, live voice, Stripe, or ACTIVE service marking
- Writing `commercial_location_preferences` or `commercial_location_configurations` from SETUP-04 itself (SETUP-05 adds an Admin adopt command that writes preferences from the confirmed snapshot without a second customer confirmation)

## Baseline reconciliation

| Item | Value |
| --- | --- |
| Starting commit | `44b54b206db896b462ffba9d783d3922c4ce2a26` (PR #558 / TELLOYA-SETUP-03) |
| Verified DEV applied count | **141** |
| Verified DEV applied head | `20261204200000` commercial setup preference review |
| SETUP-03 appliedToDev | `true` (independently verified as applied exactly once; do not replay) |
| SETUP-04 appliedToDev | `true` (independently verified as applied exactly once; PR #559 merge `9c329af0`; do not replay) |
| SETUP-05 on clean DEV | `20261205010000` applied exactly once (142 entries). Pending repository file is `20261207010000_commercial_quantity_trigger_definer_v1.sql` |
| Production | Unchanged historical head `20261014170000` |

Do not replay or edit applied migrations. SETUP-04 is already on DEV. Do not apply SETUP-04 from Cursor.

## Shared architecture reuse

| Layer | Reuse |
| --- | --- |
| Eligibility | `admin_private.commercial_setup_admin_context_v1` |
| Questionnaire contract | Same typed answers / uncertainty / location overrides |
| Payload validation | `admin_private.commercial_setup_questionnaire_payload_ok_v1` |
| Location authority | `admin_private.onboarding_request_locations` |
| Command receipts | Admin `commercial_command_receipts`; customer `customer_commercial_command_receipts` |
| Queue | Replace `admin_commercial_setup_queue_v1` with preference-review enrichment |
| Communications | Existing template catalogue, dispatcher, delivery tracking — DRAFT rows only |

## Database migration

- File: `supabase/migrations/20261204200000_commercial_setup_preference_review_v1.sql`
- Manifest: `appliedToDev: true`, `containsDataChange: true` (six DRAFT template inserts outside a function body). Applied exactly once to DEV. Do not replay.
- `safeToReplay: false`
- Do not apply from Cursor. Do not apply to Production from this workstream.

Checksums are locked in `apps/admin/lib/recovery/manifest.test.ts`:

- Bytes: `70349`
- Characters: `70319`
- MD5: `2c22570397e13de62fb4abae42607646`
- SHA-256: `9e24175fb6e217fb0388f224eac90042ba52ebfcbf497e6526de0cd34cbd3a31`

### Objects

| Object | Purpose |
| --- | --- |
| `commercial_setup_preference_reviews` + events | Versioned snapshots; one working row; one confirmed row |
| `commercial_setup_preference_change_requests` | Customer change notes bound to a review version |
| `commercial_setup_configuration_readiness` | Derived input only; never a live provider config |
| Customer GET/command RPCs | Portal confirmation without client-supplied authority IDs |
| Admin GET/command RPCs | Prepare, save draft, publish, revise |
| Enriched setup queue | Preference-review status, configuration readiness, next action |
| DRAFT templates | Assistance, consultation, preferences-ready, preferences-confirmed |

## Customer-facing states

| State | Evidence | Setup Centre |
| --- | --- | --- |
| Preferences being prepared | Consultation completed and/or draft snapshot | Waiting for Telloya |
| Ready for your review | Published `ready_for_review` | Customer confirmation CTA |
| Changes requested | Open change request on the current review | Waiting for Telloya; current review preserved |
| Preferences confirmed | Confirmed snapshot | View confirmed preferences |
| Preparing your receptionist | Configuration readiness derived | Not live; no number allocated |

Internal lifecycle terms (`draft`, `ready_for_review`, `confirmed`, `change_requested`, `superseded`) stay in Admin/SQL.

## Configuration readiness

Confirmation builds a typed internal input from the confirmed snapshot:

- Approved FAQ pairs only
- Location overrides preserved
- Customer preferences kept separate from provider settings (`voiceProvider` / `agentId` / `telephoneNumber` remain null)
- Missing technical prerequisites listed explicitly (`retell_agent`, `provider_voice_id`, `telephone_number_allocation`, `forwarding_instructions`, `operator_attested_configuration`)
- `provisioningAllowed: false`, `activationAllowed: false`

Customer confirmation must not trigger Retell, number purchase, mail dispatch, Stripe, or ACTIVE marking.

Questionnaire edits after confirmation do not overwrite the confirmed snapshot. Admin `prepare` only refreshes a **draft**.

## Communication framework

Existing ProfileRelaunch template, approval, queue, dispatcher, and delivery-tracking architecture is reused. No new workers or providers.

| Event | Template key | When it would send (later) |
| --- | --- | --- |
| Assistance acknowledgement | `SETUP_ASSISTANCE_ACKNOWLEDGEMENT` | After a customer help request is recorded |
| Consultation arranged | `SETUP_CONSULTATION_ARRANGED` | After Admin records mutually agreed time/method |
| Consultation rescheduled | `SETUP_CONSULTATION_RESCHEDULED` | After Admin records a replacement time |
| Consultation cancelled | `SETUP_CONSULTATION_CANCELLED` | After Admin cancellation evidence |
| Preferences ready | `SETUP_PREFERENCES_READY` | After publish to `ready_for_review` |
| Preferences confirmed | `SETUP_PREFERENCES_CONFIRMED` | After a valid customer confirmation |

**Safeguards (unchanged):** templates stay DRAFT; approval uses the existing settings command; dispatch remains gated; delivery is never claimed without delivery evidence; DEV allowlists are unchanged. This PR does not approve, seed hosted catalogues, send mail, or open dispatch gates.

Privacy wording is the established questionnaire notice: answers are used to personalise and operate the receptionist; processing by service providers is described in the privacy notice. No absolute AI-training opt-out claim.

## Security assessment

- Customer commands use portal session hash + opaque commercial reference
- Admin commands use staff session, 30-minute reauth, origin checks, and commercial receipts
- Optimistic concurrency on `record_version` / `review_version`; stale and superseded versions cannot be confirmed
- Actor-bound idempotency on request IDs
- Transactional status changes; confirmed snapshots are superseded explicitly, never silently overwritten
- RLS + FORCE RLS; EXECUTE granted to `service_role` only; tables revoked from PUBLIC/anon/authenticated/service_role
- Internal notes never appear in customer projections
- Unauthorised customers receive `unavailable` / `forbidden`; unpaid subscriptions remain denied

## Tests

Customer-portal PGlite suites that pin the pending-upgrade filename chain after a checkpoint (`quotes-agreements`, `documents-evidence`, `dashboard-cases`, `case-workspace`) include `20261203200000` and `20261204200000` before the repository head `20261205010000`. SETUP-03 and SETUP-04 stay in the applied DEV ledger and are not replayed.

## Known limitations

- Migration `20261204200000` is applied on DEV (141 / PR #559). Do not replay it. SETUP-05 (`20261205010000`) is applied exactly once on clean DEV (142 entries, head `20261205010000`). Do not replay it. The only pending repository file is `20261207010000_commercial_quantity_trigger_definer_v1.sql`
- Admin snapshot editing reuses labelled summaries plus outstanding/next-action fields; answer edits go through the existing questionnaire then `prepare`
- Configuration readiness is input only — SETUP-05 must not treat it as a live agent
- Communication templates are DRAFT definitions only
- No invented completion percentages, appointments, or activation dates
- Development visual fixtures can flash Recovery chrome (`My ProfileRelaunch`) until client hydration when `CUSTOMER_PRODUCTS_HUB_ENABLED` is off — the same portal layout Suspense fallback as other setup visual pages. Signed-in hub-on Setup Centre is unaffected.

## Recommended SETUP-05 scope

1. Operator-attested technical configuration from the confirmed snapshot
2. Explicit missing-prerequisite gates before any Retell or number work
3. Keep customer-confirmed preferences separate from provider settings
4. Optional approval of the DRAFT setup communication templates (still gated)

## Out of scope (this PR)

Hosted migrations, Production changes, Vercel flag changes, Stripe, Retell, telephone allocation, email dispatch, live activation, SETUP-05 provisioning.
