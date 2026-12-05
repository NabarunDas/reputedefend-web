# TELLOYA-SETUP-05 — Operational call integration, dashboard and notifications

Coding and local testing only. Do not merge from Cursor. Do not apply hosted SQL, change Vercel, create Retell agents, buy Twilio numbers, place live calls, send email, charge Stripe, or open admission or activation.

## Owner decision — revised scope

Automated Retell and Twilio provisioning is deferred. The owner configures customer-specific Retell agents and Twilio numbers manually, with ChatGPT assistance.

This package automates operational activity **after** that configuration:

- Receive signed Retell call events.
- Persist call lifecycle and permitted enquiry fields.
- Project the existing customer Telloya workspace.
- Reconcile subscription usage through the existing ledger.
- Record a notification intent for a captured enquiry.
- Provide Admin operational monitoring.

It does **not** create agents, purchase numbers, configure Twilio, enable live forwarding, or add a separate technical-configuration approval journey.

## Verified DEV baseline

| Item | Value |
| --- | --- |
| Starting commit | `9c329af0ed85671ad9eac458e84c200a1921cc22` (PR #559 / TELLOYA-SETUP-04) |
| Verified DEV applied count | **141** |
| Verified DEV applied head | `20261204200000` commercial setup preference review |
| SETUP-04 appliedToDev | `true` (applied exactly once; do not replay) |
| Repository migration head | `20261205010000` (source-only pending) |
| Production | Unchanged historical head `20261014170000` |

Do not edit or replay applied migrations. Do not apply SETUP-05 from Cursor.

## Existing architecture assessment

Authoritative workflow after this package:

1. Owner records a Retell agent and Twilio number on the existing Admin paid-setup commands (`confirm AI configuration`, `record provider and number allocation`). Those commands write `commercial_location_allocations` and `commercial_provider_number_owners`.
2. SETUP-04 confirmed preferences are adopted into `commercial_location_preferences` with `confirmation_source='setup_preference_review'` so the allocation prerequisites exist without a second customer confirmation.
3. Admin `POST /api/webhooks/retell` verifies `x-retell-signature` against the original raw body, projects a bounded payload, and calls `public.telloya_operational_ingest_event_v1`.
4. Ingest resolves tenant identity only from `commercial_provider_number_owners` (E.164 + agent for phone calls; unique agent for `web_call`). Caller-supplied tenant ids are ignored.
5. The same transaction writes existing `telloya_voice_event_receipts` / `telloya_voice_leads`, calls `commercial_usage_apply_event_v1`, and records one `telloya_enquiry_notification_intents` row per lead.
6. Customer workspace RPCs already require a matching `commercial_usage_events` customer-phone row (or a bound admission). Test/web calls use `call_scope='admin_web_qa'`, are excluded from customer billing, and do not appear in customer enquiry lists.

Do not use `telloya_voice_number_bindings` with `active=true` for commercially owned numbers. Commercial guard already rejects that combination. The operational webhook does not activate those bindings.

## Source-only migration

- File: `supabase/migrations/20261205010000_telloya_operational_call_integration_v1.sql`
- 47755 characters / 47759 bytes
- MD5 `0e4225d271bb7526cb31fefd287fabdf`
- SHA-256 `a3c324271ce98bfb9f3ce06e3dac633b9c7dfb1e4dc8ff29e9e9ee0806b338c2`
- `appliedToDev: false`, `containsDataChange: true` (one DRAFT `TELLOYA_ENQUIRY_CAPTURED` catalogue row), `safeToReplay: false`

The file extends `telloya_voice_leads`; it does not create a second call table, lead table, usage ledger, notification worker, or customer dashboard.

## Webhook contract

| Item | Value |
| --- | --- |
| Application | Admin (`apps/admin`) |
| Path | `POST /api/webhooks/retell` |
| DEV hooks host | `dev-hooks.profilerelaunch.com` (same develop/DEV lane as Resend) |
| Signature | `x-retell-signature` `v={unix_ms},d={hmac-sha256(raw_body + timestamp)}` keyed by the lane Retell API key. Replay window 5 minutes. Verify against the original raw body. |
| Events | `call_started`, `call_ended`, `call_analyzed`. `call_inbound` is accepted only to return `{call_inbound:{reject:true}}` while admission stays UNVERIFIED. |
| Flag | `TELLOYA_VOICE_WEBHOOK_ENABLED=true` required. Any other value, including unset, returns 404. |
| Lane | `VERCEL_ENV=production` → production key. `preview` or `development` → DEV key. Missing/other → 404. |
| HTTP | 204 durable (`accepted`, `duplicate`, `conflict`, `unknown_binding`, `rejected`). 401 bad signature. 404 disabled. 413 over 64 KiB. 503 transient persistence failure. `call_inbound` is always HTTP 200 with `reject:true` while UNVERIFIED. |

This is not a public unauthenticated data-reading endpoint. Middleware allowlists POST only. Vercel Authentication must exclude the DEV hooks host the same way Stripe and Resend already require.

Do not register a Retell **inbound** webhook URL until admission is independently verified. If every inbound webhook attempt fails and a default inbound agent is set, Retell fail-opens and connects the call. Leave the default inbound agent unset on DEV numbers used for this work.

## Required environment variables and flags

All default off / absent unless the owner sets them. No values are recorded here.

| Name | Role |
| --- | --- |
| `TELLOYA_VOICE_WEBHOOK_ENABLED` | Exactly `true` to accept signed operational events. Default off. |
| `TELLOYA_RETELL_DEV_API_KEY` | Server-only DEV signature key. |
| `TELLOYA_RETELL_PRODUCTION_API_KEY` | Server-only production signature key. |
| `TELLOYA_INBOUND_ADMISSION_ENABLED` | Stays off. `call_inbound` remains fail-closed UNVERIFIED. |
| `TELLOYA_USAGE_EVENTS_ENABLED` | Stays off. Post-call ingest uses the existing usage apply RPC; it does not open the separate usage-events webhook. |
| `ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED` | Existing paid-setup queue. |
| `ADMIN_COMMERCIAL_CONFIRM_PREFERENCES_ENABLED` | Also gates SETUP-04 adopt. |
| `ADMIN_COMMERCIAL_CONFIRM_AI_CONFIGURATION_ENABLED` | Existing agent evidence. |
| `ADMIN_COMMERCIAL_RECORD_NUMBER_ALLOCATION_ENABLED` | Existing number/agent binding evidence. |
| `VERCEL_ENV` | Trusted lane. |

Do not enable live admission, forwarding, mail dispatch, or Stripe from this package.

## Manual agent and number registration

1. Confirm the SETUP-04 preference review for the subscription.
2. On Paid setup, **Adopt confirmed SETUP-04 preferences** for each location. Staff attestation 20–500 characters. Greeting, hours and callback copy are mapped from the confirmed snapshot; incompleteness is denied rather than invented. This writes `commercial_location_preferences` with `confirmation_source='setup_preference_review'`.
3. Confirm AI configuration with the Retell agent reference, integer revision, voice and language (existing command).
4. Record provider and number allocation with the Twilio number in E.164, provider environment, and test-readiness attestation (existing command).
5. The same number cannot be owned by another customer or environment in this database (`commercial_provider_number_owners` primary key is provider + E.164).

Do not automatically create agents, purchase numbers, configure Twilio, or enable live forwarding.

## Post-call analysis template (manual Retell configuration)

Configure Retell post-call analysis `custom_analysis_data` with this allowlist. Missing values must be JSON `null`. Do not invent names, numbers, bookings or business facts. Do not persist the raw analysis object.

| Field | Type | Notes |
| --- | --- | --- |
| `caller_name` | string or null | Max 120. |
| `callback_number` | string or null | UK `07…` and `00…` are normalised to E.164. Invalid values become null. |
| `service_requested` | string or null | Max 280. Reason for calling. |
| `job_location` | string or null | Max 280. Postcode or place only when spoken. |
| `callback_window` | string or null | Preference, not a booking. |
| `summary` | string or null | Max 600. Prefer structured fields; provider `call_summary` is a fallback with the same limit. |
| `enquiry_classification` | `actionable_enquiry` \| `information` \| `incomplete` \| `failed` \| `unknown` \| null | Do not mark every call as an enquiry. |
| `follow_up_requested` | boolean or null | |
| `information_capture_complete` | boolean or null | |
| Additional keys | string values only | `^[a-z][a-z0-9_]{0,47}$`, max 8 keys, max 280 chars each, from agreed customer configuration. |

Privacy: Retell Basic Attributes Only, subject to owner verification. Do not enable transcript or recording storage in this application. Existing 90-day lead redaction remains. Owner still needs to confirm long-term retention.

## Notifications

Template key `TELLOYA_ENQUIRY_CAPTURED` v1 stays **DRAFT**. The composer is `lib/email/telloya-enquiry.ts`. Subject: `New Telloya enquiry — [Business name]`.

Flow: call persisted → one intent per lead → while DRAFT, status `skipped_draft_template` (no `communications` insert, no Resend). Recipient is the verified questionnaire notification address, never caller input. The enquiry is retained if mail later fails. There is no five-minute poller.

Do not approve the template, dispatch hosted email, or treat a queued intent as a send.

## Usage and spending — launch blocker

A completed-call webhook cannot enforce a pre-call spending cap. Calls already in progress are not stopped from this path.

`admitInboundCall` remains `UNVERIFIED`. `TELLOYA_INBOUND_ADMISSION_ENABLED` and `TELLOYA_USAGE_EVENTS_ENABLED` stay off. `call_inbound` returns `{call_inbound:{reject:true}}`.

Retell fail-opens onto a default inbound agent if the inbound webhook is unavailable. That is a launch blocker until independently verified.

Do not implement Stripe charges from the webhook.

Post-call ingest still writes usage events from stored commercial terms when a DEV/Production number owner and an offer acceptance exist. `admin_web_qa` calls are excluded from customer seconds.

## Privacy

Do not store or log: raw webhook bodies, full transcripts, recordings or recording URLs, provider credentials, arbitrary analysis objects, or unnecessary caller information. Diagnostics store environment, event type, call ref, body SHA-256 and a reason code only.

No unsupported AI-training or retention assurances.

## Owner runbook (ChatGPT + owner)

1. Confirm DEV ledger is 141 / `20261204200000`. Do not replay SETUP-04. Apply SETUP-05 only after independent review.
2. Deploy Admin with the webhook route. Do not set `TELLOYA_VOICE_WEBHOOK_ENABLED` until signature verification is ready.
3. Set `TELLOYA_RETELL_DEV_API_KEY` on Admin Preview. Never put it in client env or this document.
4. Exclude `dev-hooks.profilerelaunch.com` from Vercel Authentication for POST `/api/webhooks/retell` the same way Resend is excluded. Keep session protection on every other Admin path.
5. Adopt SETUP-04 preferences, then record the Retell agent and Twilio number on Paid setup.
6. In Retell, subscribe **account** webhook events `call_started`, `call_ended`, `call_analyzed` to `https://dev-hooks.profilerelaunch.com/api/webhooks/retell`. Do not register the inbound-call webhook until admission is verified. Leave default inbound agent unset.
7. Paste the post-call analysis fields above. Enable Basic Attributes Only.
8. Set `TELLOYA_VOICE_WEBHOOK_ENABLED=true` on Admin Preview only.
9. Place one controlled DEV test call (or a controlled Admin web call). Confirm: signature 204, lead row, usage event for phone calls only, customer workspace enquiry after `call_ended` usage, Admin operations row, notification intent `skipped_draft_template`.
10. To disable: set `TELLOYA_VOICE_WEBHOOK_ENABLED` to anything except `true`, or remove the Retell webhook subscription. Existing leads remain. Do not replay migrations.

## Launch blockers (owner decisions)

1. Pre-call spend control is not enforced by a completed-call webhook. Admission stays closed.
2. Retell inbound fail-open if the inbound webhook is unavailable and a default agent is set.
3. `TELLOYA_ENQUIRY_CAPTURED` is DRAFT — no customer email until separate approval.
4. SETUP-05 SQL is source-only until independent DEV apply.
5. Owner must confirm Retell privacy settings (Basic Attributes Only) and retention.
6. Owner must confirm whether 90-day lead redaction is the production retention decision.

## Local testing

Signed fixture → Admin webhook handler → ingest RPC → lead + usage + draft-template skip. Invalid signatures, disabled flag, unknown bindings, DEV/Production separation, incomplete/failed/information calls, UK numbers, and web-call isolation are covered in automated tests. No live provider or financial side effects.
