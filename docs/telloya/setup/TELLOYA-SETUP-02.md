# TELLOYA-SETUP-02 — Guided Business and Receptionist Questionnaire

## Implementation summary

Functional customer questionnaire for post-payment Telloya / Complete setup.

**Delivered**

- Route `/portal/onboarding/setup/[reference]/questionnaire` with six guided sections
- Server-side draft persistence (`save` / `submit`) with optimistic concurrency and idempotent requests
- Setup Centre Start / Continue / Review CTAs driven by real draft evidence
- Persistent Help me set up → save (SETUP-03 replaces contact-only navigation with structured assistance)
- Shared typed questionnaire contract for Admin-assisted editing (SETUP-03)
- Migration `20261203010000_customer_setup_questionnaire_v1.sql` (applied on hosted DEV; do not replay)

**Not delivered (deferred)**

- SETUP-04 final preference confirmation and configuration conversion
- Provider / Retell / telephone / payment / Production / hosted apply

## Data model

| Object | Purpose |
| --- | --- |
| `admin_private.commercial_setup_questionnaire_drafts` | One draft per commercial subscription |
| `admin_private.commercial_setup_questionnaire_events` | Save/submit audit trail |
| `public.customer_portal_setup_questionnaire_v1` | Owned read + prepopulate |
| `public.customer_portal_setup_questionnaire_command_v1` | Save / submit command |

Draft answers are **not** `commercial_location_preferences`. Submission does not confirm preferences, create configuration evidence, provision a provider, allocate a number, or activate a service.

### Migration

- File: `supabase/migrations/20261203010000_customer_setup_questionnaire_v1.sql`
- Bytes: 28795
- MD5: `c0f70213b65bc4fb352a5643ebabefc2`
- SHA-256: `d498ecd77ea7b240a2fb786f92426bb9a27148b23c4cf432f43d1db2e8e1969d`
- Manifest: `appliedToDev: true` after independent verification against hosted DEV (137 / head `20261203010000`)

## Field mapping and contract

See `TELLOYA-SETUP-02-field-mapping.md` and `apps/customer/lib/portal/onboarding/questionnaire-types.ts`.

Extended fields (website, FAQ, personality, notification preferences, etc.) live in the draft contract with a documented path into later confirmation/configuration. Preference-shaped fields remain compatible with `commercial_preference_payload_ok_v1` for SETUP-04.

## Security assessment

- Portal session via `p_token_hash` only; commercial public ref is the browser selector
- Ownership: subscription.customer_id, verified membership, financial verified via handover projection
- Active subscriptions cannot enter initial questionnaire (`status: active` → workspace)
- Payload allow-lists, size caps, unexpected-field rejection
- Tables RLS enabled; grants revoked from PUBLIC/anon/authenticated/service_role; EXECUTE service_role only
- Optimistic concurrency on `record_version`; command receipts for idempotency
- No localStorage / URL persistence of questionnaire answers
- Customer text is never executed as instructions or used to trigger provider operations

## Setup Centre states

| Evidence | Primary CTA |
| --- | --- |
| No draft | Start personalising your receptionist |
| Draft | Continue your setup |
| Submitted | Review your answers |
| Operationally active | Open your Telloya workspace (no questionnaire intro) |

Questionnaire submission marks business progress and sets consultation to waiting for Telloya without inventing consultation completion.

## Known limitations

- Customer location-specific editing remains deferred; customer non-empty override payloads are rejected and existing authorised overrides are preserved (Admin overrides land in SETUP-03)
- Additional notification recipients are stored but not verified for delivery in this phase
- No live voice preview

## Final integration safeguards

- Serialized client saves with edit-revision tracking; queued saves adopt the latest acknowledged `record_version`
- Failed or uncertain requests resolve waiters, park the exact idempotent request for retry, and keep answers on the page
- Session expiry opens reauthentication without leaving the questionnaire page; answers are never silently discarded
- Duplicate concurrent idempotency keys return one consistent receipt
- Navigation-only saves preserve `submitted` status; answer edits require resubmit
- Review summarises provided / suggested / unanswered / needs-help answers
- Custom enquiry questions share the existing 8-item preference limits with explicit validation
- Call-handling preference codes and nested location-override fields are strictly validated

## SETUP-03

Delivered in `TELLOYA-SETUP-03.md` (assistance, consultation evidence, Admin-assisted draft editing, queue enrichment).
