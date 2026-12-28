# Communications ledger and outgoing mail — Step 11

DATABASE APPLIED / LIVE DELIVERY DISABLED. The additive migration `20260929210000_communications_outgoing_mail_v1.sql` is applied to `profilerelaunch-dev` as `20260929210000 communications_outgoing_mail_v1`, exactly once after `20260929183214_jobs_outbox_operational_health_v1`. No Resend webhook is configured. `JOB_PROVIDER_MODE` remains `disabled`. `COMMUNICATIONS_SEND_ENABLED` is not set. No production Admin cron is configured at launch. No real customer email is sent.

**Live outgoing customer email remains disabled.** Step 11 is not fully live: Resend sending is still gated off, the webhook is unconfigured, the scheduler is still daily, and no live outbound-email acceptance test has occurred.

The Admin production cron is intentionally absent at launch. Do not add a schedule until transactional mail/background jobs are deliberately activated, at which point the cadence and CRON_SECRET must be configured together. Do not send email synchronously from the Admin browser request.

Step 10 is COMPLETE / LIVE-TESTED. Applied migration: `20260929183214_jobs_outbox_operational_health_v1.sql`.

## Purpose

Establish the durable communications model:

- reviewed outbound customer email
- immutable recipient/content snapshots
- versioned templates
- transactional queue onto the Step 10 outbox
- `SEND_EMAIL` jobs with a stable provider idempotency key
- provider acceptance separate from delivery
- explicit `ACCEPTANCE_UNKNOWN` when a provider call may have succeeded
- append-only delivery events with provider occurrence time
- signed Resend webhook intake (unconfigured)
- bounce classification that distinguishes Permanent, Transient and Undetermined
- HMAC-derived `COMMUNICATION_ACCESS` upload links scoped to one evidence request
- immutable provider payload: snapshotted sender plus stored link-key version

The working marketing enquiry path is unchanged. Homepage/contact intake still persists first, then uses the existing Resend enquiry provider and `SENT` / `FAILED` / `UNKNOWN` notification outcomes. It is not routed through `SEND_EMAIL`.

## Live-mail activation gate

Queueing requires `communicationsSendEnabled()`:

- `VERCEL_ENV=production`
- Production `SUPABASE_URL` (`cxwwekdzkkjjbiyofrov`)
- Production evidence bucket
- `COMMUNICATIONS_SEND_ENABLED=true`
- `JOB_WORKER_ENABLED=true`
- `JOB_PROVIDER_MODE=production`
- valid `RESEND_API_KEY` and `COMMUNICATIONS_FROM_EMAIL`
- worker cadence of 300 seconds or faster

No production worker schedule is configured, so a Production deployment refuses Queue and does not insert a `SEND_EMAIL` outbox row. Leave `COMMUNICATIONS_SEND_ENABLED` unset on Production.

The Admin develop Preview uses that same review, queue, `SEND_EMAIL` outbox key and Resend adapter when it is pinned to the DEV Supabase project, the derived DEV customer portal origin and the DEV evidence bucket, and the same sender credentials are present. The scheduled worker stays disabled on that Preview. A signed-in Admin processes one queued email from the communications page. A second request with the same idempotency key does not call the provider while that job is still running. An evidence request is sent only when its plain-text and HTML copies each contain the same single DEV customer-portal upload URL. The claim migration is `supabase/migrations/20261021132018_dev_send_email_claim_v1.sql`. It is an additive function on the shared chain. DEV applied that SQL under ledger version `20261021132018`, the repository filename was aligned to that version, and the SQL was not replayed. It is not applied to Production, and applying the chain to Production later does not enable Production mail. See `docs/admin/dev-mail-01.md`.

## Legacy `public.communications`

Existing rows keep `PENDING` / `SENT` / `FAILED`. `SENT` remains provider acceptance from intake delivery. It is not shown as “Delivered”. New lifecycle and delivery columns stay null on those rows.

## Lifecycle and delivery

Workflow (`lifecycle`): `DRAFT` → `REVIEWED` → `QUEUED`, or `CANCELLED`.

Delivery (`delivery_status`): `NONE` → `ACCEPTANCE_UNKNOWN` / `PROVIDER_ACCEPTED` → `DELIVERED`, or `BOUNCED` (permanent) / `TRANSIENT_BOUNCE` / `UNDETERMINED_BOUNCE` / `COMPLAINED` / `SUPPRESSED` / `FAILED`.

Provider accepted is not delivered. Admin labels accepted Resend API calls as “Accepted by email provider”.

`ACCEPTANCE_UNKNOWN` means the worker called the provider and did not learn whether the message was accepted (timeout or crash after the HTTP request). `communication_begin_provider_attempt_v1` persists `first_provider_attempt_at` before every Resend call and never resets it. The same idempotency key may be retried only while that timestamp is less than 23 hours old. After the window, the worker makes zero provider calls, dead-letters, and Admin tells staff to reconcile against the provider. Generic dead-letter replay cannot bypass this check.

## Templates

`admin_private.communication_templates` is versioned and immutable. Editing later means inserting a new version. Each communication snapshots `template_key`, `template_version`, recipient, subject, plain text and HTML.

First templates:

- `EVIDENCE_REQUEST` — approved wording with `{case_ref}`, `{specific_document}` and a server-built upload URL
- `CASE_UPDATE` — reviewed `{fact}` `{effect}` `{next_step}`

Unresolved placeholders fail closed. Browser HTML is rejected.

## Secure evidence-request links

The snapshot stores `https://{customer-origin}/action/{action-id}` only. The `#t=` capability is never persisted in communications, jobs, outbox, audit, events, logs or Admin UI.

At draft time Admin derives a dedicated `COMMUNICATION_ACCESS` action UUID from the Admin command/request UUID plus a fixed application namespace. The same idempotency key therefore recovers the same action ID, capability hash and communication. The plaintext token is `HMAC-SHA256(secret-for-stored-version, communication-access:{actionId}:v{version})`. Only the SHA-256 hash and the non-secret `COMMUNICATIONS_LINK_KEY_VERSION` are stored. The worker re-derives the token from the stored version’s secret in memory at send/retry time and appends `#t=` to the provider payload only.

`COMMUNICATION_ACCESS` is pinned to the exact `evidence_request_id` named in that evidence-request email. `evidence_request_id` and `link_key_version` are immutable after insert. `customer_case_pack_v1` exposes only that OPEN request. `customer_evidence_begin_v1` rejects any other request ID. Fulfilment, cancellation, revocation and expiry fail closed. An expired OPEN `COMMUNICATION_ACCESS` is revoked through the existing system revocation path before a replacement is issued. An unexpired OPEN action for the same request is refused with a controlled `denied` result. Ordinary `CASE_ACCESS` stays case-wide.

Review snapshots the exact outbound `from` value from `COMMUNICATIONS_FROM_EMAIL` and sets `content_locked`. After that transaction commits, a database trigger prevents mutation of the provider-request identity and content fields, including sender and link-key version. The browser cannot supply a sender. Retries use the stored sender and stored link-key version, so later env rotation affects new communications only. Operational fields such as lifecycle, delivery status, provider references and timestamps remain writable.

Existing manually issued `CASE_ACCESS` links stay open. `COMMUNICATIONS_LINK_SECRET` / `COMMUNICATIONS_LINK_KEY_VERSION` are not configured by this PR; without the current-version secret EVIDENCE_REQUEST cannot be drafted or sent.

## Queue contract

`admin_communication_command_v1` `queue` is one PostgreSQL transaction and also requires `sendEnabled=true` from the server gate:

1. refuse queue while live mail is not operational
2. validate reviewed, locked snapshot
3. refuse browser-supplied recipient/subject/body changes
4. set `QUEUED`
5. insert outbox topic `SEND_EMAIL` with event key `send-email:{id}:v{content_version}`
6. write `COMMUNICATION_CHANGED` audit

A rollback leaves neither a queued communication nor a job.

## SEND_EMAIL

`communication_load_send_v1(id, content_version)` requires lifecycle `QUEUED`, `content_locked`, the exact content version, and immutable recipient/subject/body. A DRAFT, REVIEWED, CANCELLED or stale-version job fails closed.

The provider idempotency key is the outbox event key and stays stable across retry, lease recovery, crash and dead-letter replay. The matching Resend request body is also immutable: recipient, subject, body, snapshotted sender and the token derived from the stored link-key version.

The Resend adapter calls `resend.emails.send(payload, { idempotencyKey })`. The key is not a custom email header.

Worker sequence: load the immutable communication → prepare the exact payload → `communication_begin_provider_attempt_v1` → if still inside the safety window, call Resend → record accepted / unknown / rejected → complete or fail the durable job.

After the provider accepts, the worker records `PROVIDER_ACCEPTED` and then completes the job. A crash between those steps retries the same key only while the persisted first-attempt clock is inside 23 hours.

## Webhooks

`POST /api/webhooks/resend` verifies the raw body with the official Resend `webhooks.verify` helper against `RESEND_WEBHOOK_SECRET`. Missing secret or invalid signature fails closed. Duplicate `svix-id` values are idempotent. `created_at` is stored as `provider_occurred_at` separately from `received_at`. Unparseable or absurd timestamps do not mutate delivery state.

Handled types: `email.delivered`, `email.bounced`, `email.complained`, `email.suppressed`. After signature verification the handler extracts only a bounded bounce classification (`permanent` / `transient` / `undetermined`) from `data.bounce.type`. Raw webhook JSON is not stored.

- Permanent bounce: terminal `BOUNCED`, suppress the address, later `DELIVERED` cannot override.
- Transient bounce: visible `TRANSIENT_BOUNCE`, no suppression; a later legitimate `DELIVERED` may supersede it.
- Undetermined bounce: visible `UNDETERMINED_BOUNCE`, no suppression; a later legitimate `DELIVERED` may supersede it.
- Complaint and `email.suppressed`: terminal, suppress the address.

If a webhook arrives before `provider_message_id` is stored, it is kept unmatched (`applied=false`). Provider acceptance then reconciles stored events for the same Resend message ID, in provider-time order, exactly once.

Step 11 communications have a unique `(provider, provider_message_id)` index where lifecycle and message ID are present. Legacy rows (`lifecycle` null) are excluded.

### Delivery ordering

- Use provider occurrence time, not processing time.
- `PROVIDER_ACCEPTED` never regresses `DELIVERED` or a later permanent failure.
- An older `DELIVERED` replay cannot overwrite a later bounce/complaint/suppression.
- A later `COMPLAINED` (or bounce/suppression) may supersede earlier `DELIVERED`.
- Duplicate webhook IDs create no duplicate delivery event.

## Retry rules

- Transient failure before acceptance: durable job retry
- Acceptance unknown inside 23 hours: same key only
- Acceptance unknown after 23 hours: no provider call; reconcile
- Provider accepted: do not send another email; reconcile with the stable key
- Delivered: never retry
- Permanent bounce / complaint / suppression: never blindly retry the same address
- Transient or undetermined bounce: do not permanently suppress; a new reviewed communication to the same address is allowed if the address is not otherwise suppressed
- A later verified address requires a new communication; the original recipient snapshot stays

## Admin UI

`/communications` lists lifecycle, delivery, timestamps, provider reference and recent events. Draft → review → queue. Queue is hidden while live mail is disabled. No raw webhook JSON. No arbitrary browser HTML.

## Still disabled after this database apply

- Live Resend sending
- Resend webhook configuration
- `JOB_PROVIDER_MODE=production`
- `COMMUNICATIONS_SEND_ENABLED`
- `COMMUNICATIONS_LINK_SECRET` / `RESEND_WEBHOOK_SECRET` in Vercel
- Background cron/scheduler activation
- Stripe, incoming mail, Google API, Guard automation
- Step 18 Guard alert notifications (`GUARD_ALERT` template exists only as unapplied source; live alert email remains disabled)
- `PREPARATION` / `READY_TO_SUBMIT`
