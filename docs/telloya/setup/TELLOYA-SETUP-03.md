# TELLOYA-SETUP-03 — Assisted Onboarding and Setup Consultation

## Implementation summary

Structured customer assistance requests, Admin-assisted questionnaire editing, consultation lifecycle evidence, and Setup Centre / setup-queue projections — without a parallel onboarding system.

**Delivered**

- In-portal “Help me set up” (Setup Centre + every questionnaire section / review / submitted)
- Assistance confirmation + open-request status; preference updates without duplicate Admin work items
- Automatic Admin setup-queue enrichment from questionnaire / assistance / consultation evidence
- Admin read/edit of the same questionnaire draft contract (`admin_save`) with optimistic concurrency
- Consultation arrange / reschedule / cancel / complete with explicit recorded evidence
- Customer milestone updates from real assistance and consultation status
- Source-only migration `20261203200000_commercial_setup_assistance_consultation_v1.sql` — **applied to DEV once** (verified head `20261203200000`, 140 ledger entries)

**Not delivered (deferred to SETUP-04+)**

- Final customer preference confirmation
- Provider / Retell configuration, telephone allocation, activation
- Production changes, payments, unsolicited mail dispatch

## Shared questionnaire reuse

| Layer | Reuse |
| --- | --- |
| Typed contract | `questionnaire-types` (customer) / vendored admin copy for typecheck isolation |
| Payload validation | `admin_private.commercial_setup_questionnaire_payload_ok_v1` |
| Draft + events tables | Same `commercial_setup_questionnaire_*` rows; authorship widened to `customer` \| `staff` |
| Customer save/submit | Unchanged controller; submit ensures consultation `to_arrange` when missing |
| Admin assisted edit | `admin_commercial_setup_questionnaire_*` — draft/reviewed only, never preference confirmation |

Location overrides: customer non-empty payloads remain rejected; Admin may save overrides only for authorised onboarding locations. Empty arrays preserve existing overrides.

## State model

See `TELLOYA-SETUP-03-state-model.md`.

## Database migration

- File: `supabase/migrations/20261203200000_commercial_setup_assistance_consultation_v1.sql`
- Bytes: 87794
- MD5: `2f47cf14485a58fd095f6ec963f9d391`
- SHA-256: `335e76a26b0cf3836584deb1a35b354b3778bc53a29413ddc4d5b6688f5b36ad`
- Manifest: `appliedToDev: true` (independently verified as applied exactly once)
- Verified DEV ledger reconciled to **140** applied / head `20261203200000`
- Do not replay. Do not edit applied migrations. Do not apply to Production from this workstream.

### Objects

| Object | Purpose |
| --- | --- |
| `commercial_setup_assistance_requests` + events | One assistance row per subscription; open uniqueness |
| `commercial_setup_consultations` + events | Consultation lifecycle with staff attestation |
| Questionnaire actor widen | Staff `admin_save` with audit |
| Customer assistance read/command RPCs | Portal assistance without inventing appointments |
| Admin questionnaire / consultation / assistance RPCs | Operational handling |
| Enriched `admin_commercial_setup_queue_v1` | Progress + `setupFilter` + next meaningful action |

## Communication framework

Assessed reuse of ProfileRelaunch templates, queued dispatch, idempotency and delivery tracking.

**Prepared for later (not dispatched in SETUP-03):**

| Event | Intent |
| --- | --- |
| Assistance acknowledgement | Confirm request received; not an appointment |
| Consultation arranged | Share mutually agreed time/method after Admin records evidence |
| Consultation rescheduled | Replace previous arranged time |
| Consultation cancelled | Clear customer-facing appointment |

No catalogue DRAFT insert was required to ship the workflow. No hosted test communications were sent. DEV allowlists and dispatch gates are unchanged. Delivery is never claimed without delivery evidence.

## Security assessment

- Customer commands use portal session hash + opaque commercial reference; never client-supplied authority IDs
- Admin commands use staff session + commercial command receipts + origin checks
- RLS on private tables; EXECUTE granted to `service_role` only
- Customer projections omit `internal_notes` and staff-only fields
- Optimistic concurrency on assistance, consultation, and questionnaire versions
- Idempotent receipts for customer and Admin commands
- No preference confirmation, provisioning, number allocation, Retell, or activation paths

## Known limitations

- Migration `20261203200000` is applied on DEV exactly once and must not be replayed
- Admin assisted UI uses structured JSON editors for answers/overrides (operational, not a full visual twin of the customer form)
- No external calendar integration
- Communication events are designed but not queued or sent
- Absolute appointment “availability” is never invented for customers

## Recommended SETUP-04 scope

1. Controlled customer confirmation of final preferences after consultation completion
2. Convert confirmed preferences into configuration evidence without silent overwrite
3. Explicit gates before provider configuration / telephone / activation
4. Optional approved communication templates for assistance and consultation events (still gated)

## Out of scope (this PR)

Hosted migrations, Production changes, Stripe payments, Retell / live voice / telephone allocation, unsolicited dispatch, SETUP-04 confirmation.
