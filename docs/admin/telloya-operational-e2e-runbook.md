# Telloya operational E2E, DEV mail parity, and email brand

Historical PR instruction: this file was source-only at authoring. Independently verified applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`) on 25 December 2026. Do not replay. Do not apply to Production. Do not change provider routing or send previously delivered snapshots. See `docs/admin/telloya-canonical-dev-ledger.md`.

## Change summary

- Shared Telloya customer-email brand: forest header `#10261F`, CTA `#0A6E3C`, Connected T CID lockup, verified mailbox `support@profilerelaunch.com`, From display `Telloya <support@profilerelaunch.com>`. Dark headers no longer repeat the Telloya wordmark under the logo; alt text and plain-text brand remain.
- DEV dispatch no longer requires per-session `dev_mail_dispatch_activation` or a per-recipient allowlist. Eligible mail uses the customer record email, template approval, origin checks, idempotency, retry, and delivery tracking.
- Queued communications present at apply time, including rows that are not yet content-locked, are copied into `admin_private.dev_mail_legacy_hold` and stay unsent until an operator reviews them. Legacy hold and emergency pause are enforced at candidate selection, claim, and the final provider-attempt boundary.
- Optional emergency pause: `public.admin_dev_mail_emergency_pause_v1`. `COMMUNICATIONS_SEND_ENABLED` remains the environment kill switch.
- DEV-only operational grant `public.admin_telloya_dev_operational_grant_v1` admits a named test customer for **direct dial** of the allocated Twilio number. Grant, revoke, expire and DEV release require the Admin deployment to be outside Production and the connected database to carry the verified DEV identity (`admin_private.telloya_dev_database_identity`). The submitted `environment` value is not evidence. Direct-dial release checks active subscription eligibility, the Telloya entitlement, current QA, current acceptance, current configuration, allocated-number ownership and matching provider evidence for that subscription and location. Recovery revalidates those prerequisites and updates only the matching subscription entitlement. It does not invent forwarding evidence and does not bypass Managed Business Number verification or production forwarding. Production has no grants, so LIVE stays closed there.
- Inbound admission `public.commercial_operational_reserve_inbound_v1` requires a valid named DEV grant before ordinary admission. A missing grant is `grant_required`. An expired grant is `grant_expired`. The grant pins the allocated telephone number as well as the authorised caller, customer, location and agent. Expiry is applied automatically. An admitted call can still finish.
- Activation confirmation mail is bound to the exact location, grant and LIVE cycle in `admin_private.telloya_activation_communications`. Candidate selection, claim and the final provider-attempt revalidate that the service is still live and the grant is still open. Suspension, expiry or revocation blocks dispatch. A second queue for the same cycle is a replay.
- `service_provisions_live_closed` is now grant-scoped. The guard trigger still raises `service_provisions_live_closed` without an open DEV grant.
- Operational minute totals exclude `controlled_telephone_test` leads. Enquiry lists stay newest first. Controlled-test cards use unique heading ids.

## Migration

File: `supabase/migrations/20261223200000_telloya_operational_e2e_v1.sql`  
`appliedToDev`: true. Contains DML (legacy hold snapshot, DRAFT activation template v2). Safe to replay: false. Applied once to canonical DEV. Do not replay.  
Hashes: 171456 bytes, md5 `dd1049bec15ef8769e5a099ffd7875b7`, sha256 `3af68bc1bcf0ac5cdd87f8c35e67b610efc08c9b470080348fd7ac94364c67bd`.

Prerequisites after independent review, on DEV only:

1. Confirm the DEV database, DEV storage, and DEV customer portal origin. Fail closed if Production URLs, keys, or buckets are present.
2. Confirm `TELLOYA_ACTIVATION_CONFIRMATION` v2 remains DRAFT until a separate approval.
3. Apply the SQL once. Do not replay. Do not apply to Production.
4. Confirm held rows in `admin_private.dev_mail_legacy_hold` and that they do not appear in `dev_mail_dispatch_candidates_v1`.
5. Confirm `dev_mail_dispatch_readiness_v1` reports `paused=false` with schedule, worker, and Vault credentials. Set `DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED=true` only after the five-minute recovery job is installed.

## Required DEV environment configuration

Keep the existing develop Preview lane:

- `VERCEL_ENV=preview`, `VERCEL_GIT_COMMIT_REF=develop`
- `SUPABASE_URL` is the DEV project
- `CUSTOMER_ORIGIN=https://profilerelaunch-customer-git-develop-<team>.vercel.app`
- `AWS_EVIDENCE_BUCKET=profilerelaunch-evidence-dev-01`
- `COMMUNICATIONS_SEND_ENABLED=true` unless an emergency stop is required
- `DEV_MAIL_DISPATCH_WORKER_ENABLED=true` and a 32+ character worker secret
- `DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED=true` only after the recovery cron is present
- Vault: `dev_mail_dispatch_url`, `dev_mail_dispatch_bearer`, `dev_mail_dispatch_bypass`

Do not set Production Stripe, Production Twilio routing, or Production customer URLs on this lane.

## Email preview evidence

Desktop (600px) and mobile (375px) HTML previews are generated by `lib/email/telloya-email-previews.test.ts` into `/opt/cursor/artifacts/telloya-email-previews/`. Rendered PNG screenshots for enquiry acknowledgement, offer, payment confirmation, operational enquiry, and live activation are under `/opt/cursor/artifacts/telloya-email-*.png`. They are not sent.

## Operational E2E runbook (ABC Plumbing, `VC-26-W6WUPJ`)

1. Confirm the subscription, location, payment eligibility, current receptionist acceptance, allocated Twilio number, and DEV environment records.
2. In Admin, open the customer and use **Grant DEV testing** for the location. Supply the authorised test caller E.164, a bounded expiry, and a note. Do not use manual SQL as the everyday workflow.

   `select public.admin_telloya_dev_operational_grant_v1(token, request_id, subscription_id, location_id, version, 'grant', '{"admissionMode":"direct_dial","note":"ABC Plumbing operational E2E","authorisedFromE164":"+44...","expiresAt":"..."}');`

3. Check readiness, then **Activate DEV testing**. Release authenticates first. Unauthorised, stale-session, conflict, invalid and unrelated denied results do not proceed. When the named grant is open and location-scoped eligibility is met, the command may move `TEST_REQUIRED`, `AWAITING_CONFIRMATION`, `READY_FOR_PROVIDER_VERIFICATION`, or `SUSPENDED` to `LIVE` and persist that live receipt. It does not record forwarding evidence. The Admin HTTP response is success when the database returns `live`.

   `select public.admin_telloya_activation_command_v1(token, request_id, subscription_id, location_id, version, 'dev', 'evaluate', null);`  
   `select public.admin_telloya_activation_command_v1(token, request_id, subscription_id, location_id, version, 'dev', 'release', null);`

4. Approve `TELLOYA_ACTIVATION_CONFIRMATION` v2 only after independent review. Queue the welcome/activation confirmation. Confirm queued → provider accepted → delivered, and that a second queue is a replay.
5. Dial the existing Twilio number directly. Do not invent carrier forwarding.
6. Confirm the customer dashboard shows service status, plan and period, included/used/remaining minutes from persisted events, call history, newest-first enquiries, and follow-up status. Controlled setup tests must not add minutes.
7. Confirm the operational enquiry notification is queued once after a successful customer-phone call, matches the portal capture, and is not sent for controlled tests.
8. Suspend, recover, expire or revoke through Admin. Suspension and expiry appear on the customer dashboard. Recover restores authorised DEV testing while the grant remains open. Expire or revoke stops new calls. An admitted call can still finish. Production forwarding and LIVE without a grant must still fail.

## Rollback

Do not replay the migration. On DEV only, after review:

1. `admin_telloya_dev_operational_grant_v1(..., 'revoke', ...)` for every open grant.
2. `admin_dev_mail_emergency_pause_v1(..., 'pause', 'Rollback DEV automatic dispatch')` if mail must stop.
3. Restore `service_provisions_live_closed` to `CHECK (state <> 'LIVE')` only with a reviewed follow-up migration. Do not do that from this PR.
4. Held legacy mail stays held. Do not bulk-release it.

CAPTCHA and Asterisk remain out of scope.
