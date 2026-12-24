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
| Repository migration head when authored | `20261205010000`, later applied exactly once on clean DEV (142 entries) |
| Pending repository file | `20261207120000_telloya_setup_handover_v1.sql` |
| Production | Unchanged historical head `20261014170000` |

Do not edit or replay applied migrations. Do not apply SETUP-05 from Cursor.

## Existing architecture assessment

Authoritative workflow after this package:

1. Owner records a Retell agent and Twilio number on the existing Admin paid-setup commands (`confirm AI configuration`, `record provider and number allocation`). Those commands write `commercial_location_allocations` and `commercial_provider_number_owners`.
2. SETUP-04 confirmed preferences are adopted into `commercial_location_preferences` with `confirmation_source='setup_preference_review'` so the allocation prerequisites exist without a second customer confirmation.
3. Admin `POST /api/webhooks/retell` verifies `x-retell-signature` against the original raw body, projects a bounded payload, and calls `public.telloya_operational_ingest_event_v1`.
4. Ingest resolves tenant identity only from `commercial_provider_number_owners` (E.164 + agent for phone calls; unique agent for `web_call`). Caller-supplied tenant ids are ignored.
5. The same transaction writes existing `telloya_voice_event_receipts` / `telloya_voice_leads`, calls `commercial_usage_apply_event_v1`, and records one `telloya_enquiry_notification_intents` row per lead. Intent status stays `pending` or `skipped_*` until a real `communications` row exists. `queued` is not recorded without that row.
6. Customer workspace RPCs already require a matching `commercial_usage_events` customer-phone row (or a bound admission). Web QA uses `call_scope='admin_web_qa'`. Controlled telephone tests are classified only from a `commercial_agent_test_bindings` row whose intent matches the number owner's environment, customer, subscription, location and agent. That classification is persisted on the lead for the provider call id and reused for started, ended, analysed and delayed events. An open test window does not classify an unbound call. Caller-supplied `callScope` is ignored. Tests are billed through the existing `admin_web_qa` usage path and excluded from customer enquiry lists. Production telephone tests do not notify the customer. DEV operators may use designated test recipients only.

Do not use `telloya_voice_number_bindings` with `active=true` for commercially owned numbers. Commercial guard already rejects that combination. The operational webhook does not activate those bindings.

## Migration

- File: `supabase/migrations/20261205010000_telloya_operational_call_integration_v1.sql`
- 118324 characters / 118328 bytes
- MD5 `09c745ef871abf2f0c03ed31cbfd2cf8`
- SHA-256 `fb92ef19f1137f2d8688697504c0f047be6369e77a2b7924998463368b487d93`
- `appliedToDev: true` on clean DEV (142 applied entries, head `20261205010000`, applied exactly once). `containsDataChange: true` (one DRAFT `TELLOYA_ENQUIRY_CAPTURED` catalogue row), `safeToReplay: false`. Do not replay. Do not apply to Production.

The file extends `telloya_voice_leads`; it does not create a second call table, lead table, usage ledger, polling notification worker, or customer dashboard. Missing analysis is reconciled through `telloya_operational_reconcile_missing_analysis_v1` (called from ingest, including duplicates, and from the existing job worker start). Pending enquiry mail without a communication is listed by `telloya_enquiry_list_pending_mail_v1` from the same job worker start and composed through the existing queue RPC. Approved-template mail uses `telloya_enquiry_queue_mail_v1` plus the existing dispatcher. Production is not given a customer origin in this phase.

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
| Additional keys | string values only | Persist only keys listed in `telloya_approved_extraction_fields` for that location and subscription. Labels come from that table. Unknown, unapproved and unnecessary sensitive keys are discarded. If no additional fields are configured, persist none. Syntax still `^[a-z][a-z0-9_]{0,47}$`, max 8 keys, max 280 chars each. |

The application gate for a captured enquiry is `custom_analysis_data`, especially `enquiry_classification` and the structured fields above. Retell's dashboard preset **Successful / Unsuccessful** uses a separate provider field (`call_analysis.call_successful`) whose default success criteria are often “task completed / appointment booked”. A completed operational call with a fully captured enquiry can therefore show Unsuccessful in Retell while Telloya records an actionable enquiry. Do not change the working agent prompt, admission contract, or provider configuration to chase that dashboard label. See `docs/admin/telloya-e2e-remediation-runbook.md`.

Privacy: Retell Basic Attributes Only, subject to owner verification. Do not enable transcript or recording storage in this application. Existing 90-day lead redaction remains. Owner still needs to confirm long-term retention.

## Notifications

Template key `TELLOYA_ENQUIRY_CAPTURED` v1 stays **DRAFT** in this migration. The composer is `lib/email/telloya-enquiry.ts`. Subject: `New Telloya enquiry — [Business name]`.

Required flow after an actionable enquiry is identified:

1. Resolve an approved template and a verified, location-configured recipient (DEV customer mail also requires the existing offer-mail allowlist; controlled telephone tests use designated test recipients only).
2. Insert a `communications` row (`QUEUED`, `content_locked`) and enqueue `SEND_EMAIL` through the existing outbox.
3. Record the real `communication_id` on `telloya_enquiry_notification_intents`.
4. On the Admin develop lane, claim immediately through `dev_mail_dispatch_claim_telloya_enquiry_v1` and the shared Resend handler. The develop customer origin is `devCustomerPortalOrigin` (same-team develop Customer Preview). Production uses the existing job worker for already-queued `SEND_EMAIL` jobs and is not given a customer origin or `COMMUNICATIONS_SEND_ENABLED` in this phase. There is no extra polling worker.
5. If compose or queue fails after ingest leaves `pending`, the existing job worker start lists those leads through `telloya_enquiry_list_pending_mail_v1` and retries compose/queue. A later webhook can recover other pending leads too. A duplicate of the same call is not required.
6. Provider acceptance and delivery update the communication and the intent. Admin operations distinguish queued, accepted, delivered, failed and skipped from those rows.

`queued`, `accepted` and `delivered` are not reported without a matching communication. Information-only calls are not notified merely because a callback number exists. Duplicate webhooks re-dispatch a previously queued but undispatched communication. Enquiry rows remain if dispatch fails.

Do not approve the template or dispatch hosted email from this package.

## Usage and spending — launch blocker

A completed-call webhook cannot enforce a pre-call spending cap. Calls already in progress are not stopped from this path.

`admitInboundCall` remains `UNVERIFIED`. `TELLOYA_INBOUND_ADMISSION_ENABLED` and `TELLOYA_USAGE_EVENTS_ENABLED` stay off. `call_inbound` returns `{call_inbound:{reject:true}}`.

Retell fail-opens onto a default inbound agent if the inbound webhook is unavailable. That is a launch blocker until independently verified.

Do not implement Stripe charges from the webhook.

Post-call ingest still writes usage events from stored commercial terms when a DEV/Production number owner and an offer acceptance exist. Live `customer_phone` calls consume the subscription allowance. `admin_web_qa` and server-classified `controlled_telephone_test` calls are applied as `admin_web_qa` and do not consume live minutes or create billable overage.

## Privacy

Do not store or log: raw webhook bodies, full transcripts, recordings or recording URLs, provider credentials, arbitrary analysis objects, or unnecessary caller information. Diagnostics store environment, event type, call ref, body SHA-256 and a reason code only.

`telloya_voice_redact_expired_leads_v1` still uses the existing 90-day window and legal-hold skip. It now also clears `captured_answers`. Late webhook events cannot restore already-redacted personal information (`telloya_lead_pii_locked_v1`). Do not change the production retention period without owner approval.

No unsupported AI-training or retention assurances.

## Owner runbook (ChatGPT + owner)

1. Clean DEV already has 142 applied migrations and head `20261205010000`. SETUP-05 is applied exactly once. Do not replay SETUP-04 or SETUP-05. The only pending repository file is `20261207120000_telloya_setup_handover_v1.sql`. `20261207010000` is applied exactly once (143 entries) and must not be replayed.
2. Deploy Admin with the webhook route. Do not set `TELLOYA_VOICE_WEBHOOK_ENABLED` until signature verification is ready.
3. Set `TELLOYA_RETELL_DEV_API_KEY` on Admin Preview. Never put it in client env or this document.
4. Exclude `dev-hooks.profilerelaunch.com` from Vercel Authentication for POST `/api/webhooks/retell` the same way Resend is excluded. Keep session protection on every other Admin path.
5. Adopt SETUP-04 preferences, then record the Retell agent and Twilio number on Paid setup.
6. In Retell, subscribe **account** webhook events `call_started`, `call_ended`, `call_analyzed` to `https://dev-hooks.profilerelaunch.com/api/webhooks/retell`. Do not register the inbound-call webhook until admission is verified. Leave default inbound agent unset.
7. Paste the post-call analysis fields above. Enable Basic Attributes Only.
8. Set `TELLOYA_VOICE_WEBHOOK_ENABLED=true` on Admin Preview only.
9. Place one controlled DEV test call (or a controlled Admin web call). Confirm: signature 204, lead row, usage event for live customer-phone calls only, customer workspace enquiry after `call_ended` usage, Admin operations row. While the template is DRAFT the intent is `skipped_draft_template`. Controlled telephone tests must not consume live allowance or notify the customer recipient. Follow the controlled DEV telephone-test inspection steps below.
10. To disable: set `TELLOYA_VOICE_WEBHOOK_ENABLED` to anything except `true`, or remove the Retell webhook subscription. Existing leads remain. Do not replay migrations.

## Controlled DEV telephone-test inspection

Authorised operators inspect a bound telephone test without consuming live allowance or mailing a real customer.

1. Record the customer, location, agent and number on Paid setup as usual. Do not enable admission or forwarding.
2. Create the server-side test intent for that environment, customer, subscription, location and agent, then bind the provider call id from the provider response (`commercial_agent_test_bindings`). Do not type a call id into an ingest payload. An open window without that binding must not classify a later inbound as a test.
3. Place the controlled DEV telephone test against the bound call id. Ingest classifies `controlled_telephone_test` from the binding, persists that on the lead, and keeps it for started, ended, analysed and delayed events even after the intent window expires.
4. Confirm Admin operations shows the test lead. Confirm `commercial_usage_events` for that provider call id is `admin_web_qa` (or absent as customer_phone). Remaining included minutes on the customer subscription must not change.
5. Confirm the customer dashboard enquiry list and enquiry detail for that location do not include the test lead (`call_scope` is not `customer_phone`).
6. Notification: Production tests stay `skipped_test`. DEV tests may notify only `telloya_enquiry_notification_test_recipients` after the template is separately approved. While `TELLOYA_ENQUIRY_CAPTURED` is DRAFT the intent is `skipped_draft_template`. Do not add a real customer mailbox to the test-recipient list.
7. Unrelated genuine calls to the same number during the window remain `customer_phone` unless they have their own matching binding.

Do not dispatch hosted email, place live customer calls, or open admission from this inspection.

## Launch blockers (owner decisions)

1. Pre-call spend control is not enforced by a completed-call webhook. Admission stays closed.
2. Retell inbound fail-open if the inbound webhook is unavailable and a default agent is set.
3. `TELLOYA_ENQUIRY_CAPTURED` is DRAFT — no customer email until separate approval.
4. SETUP-05 SQL is source-only until independent DEV apply.
5. Owner must confirm Retell privacy settings (Basic Attributes Only) and retention.
6. Owner must confirm whether 90-day lead redaction is the production retention decision.

## Local testing

Signed fixture → Admin webhook handler → ingest RPC → lead + usage. Draft-template skip remains the hosted path. Local tests cover approved-template communication creation, mocked-provider dispatch, communication-id association, provider acceptance, failed dispatch retry, duplicate webhook recovery, pending-mail recovery without a duplicate webhook, verified and unverified recipients, information-only calls, unapproved extraction fields, controlled telephone-test isolation, test-window expiry between events, concurrent test and genuine calls, delayed test analysis, Customer A/B ownership isolation, mixed agent/number rejection, missing analysis without a subsequent call, delayed analysis, redaction of additional answers, and refusal to restore redacted personal information. No live provider or financial side effects.
