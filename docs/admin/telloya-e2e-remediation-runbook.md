# Telloya final Twilio E2E remediation

Historical PR instruction: this file was source-only at authoring. Independently verified applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`) on 25 December 2026. Do not replay. Do not apply to Production. Do not change provider routing or dispatch an activation email. See `docs/admin/telloya-canonical-dev-ledger.md`.

ABC Plumbing DEV operational inbound admission, call processing, enquiry capture, usage calculation, and automatic email delivery stay as they were after PR #638.

## 1. Customer email deep links

Signed-out enquiry and other customer email links store a host-only continue **token**, not a URL. After OTP the server re-checks tenant ownership (`customer_portal_telloya_enquiry_v1`, onboarding status) and redirects to the allowlisted path. Open redirects and other customers' enquiry selectors fall back to `/portal`.

## 2. Customer portal and email UX

- Overview labels use singular grammar for a count of one (`1 call`, `1 enquiry`). The portal parser also rewrites those labels so hosted DEV is readable before this migration is applied.
- The New enquiry badge uses forest on champagne.
- Call summaries keep meaningful line breaks (`pre-line` / email `preformatted`).
- Identical business and location names are not repeated.
- Mark reviewed / Mark resolved stay available with an optional note.

## 3. Admin operational experience

Call operations no longer says zero operational calls are expected. KPI copy distinguishes operational customer calls from internal QA and controlled telephone tests. Active and suspended customers stay reachable through Services and `/telloya/setup/{reference}` without repeating onboarding. The setup queue excludes those rows.

## 4. DEV grant expiry

Inbound admission already enforced expiry. Authenticated Admin reads now call `telloya_dev_operational_grant_enforce_due_v1` after session validation and the DEV database identity guard: operations, managed services, setup queue, and setup item. Concurrent Overview and Services reads therefore agree, and opening a customer directly also applies due expiry. The customer portal still expires only the authenticated customer. LIVE is authorised DEV testing, not production live answering. Expired grants cannot admit new calls. An already admitted call can still finish. Admin grant / recover / welcome remains the renewal path.

## 5. Notification reliability

Canonical status is `telloya_enquiry_notification_intents` plus `communications.delivery_status`. The legacy `telloya_voice_notification_outbox` CHECK only allowed `pending` / `failed` / `skipped`, so delivered operational mail stayed Pending there. The outbox is no longer a second dispatcher: the CHECK includes `queued` / `accepted` / `delivered` / `sent`, a sync trigger copies intent and communication status, and a one-time backfill aligns existing rows. Confirmed provider delivery takes precedence over a later failed or skipped intent. Duplicate webhooks remain idempotent on ingest and mail queue. DEV mail and environment isolation are unchanged.

## 6. Retell preset assessment (provider-specific)

Finding: a completed operational call with captured enquiry details can show **Unsuccessful** in Retell's preset assessment while Telloya records an actionable enquiry and sends the customer email.

- Telloya's application gate is `call_analysis.custom_analysis_data` (`enquiry_classification`, caller, callback, summary, and the SETUP-05 allowlist). Ingest does not read `call_successful`.
- Retell's dashboard Successful / Unsuccessful label is a separate provider preset, typically `call_analysis.call_successful`, scored against Retell's own success criteria (often “task completed” or “appointment booked”). A receptionist that captured an enquiry and ended the call can fail that preset without failing Telloya.
- This is not an application defect and not a reason to change the working agent prompt, admission contract, or provider configuration.

Do not change Retell routing from this PR.

## 7. Activation welcome email

The composer still uses Telloya brand colours, typography, logo, and shared email components. DEV copy stays distinct from verified production activation. The customer name, place line, optional receptionist name, service state, and absolute portal link remain. Templates stay DRAFT. This PR does not queue or send an activation email.

## Migration

File: `supabase/migrations/20261224180000_telloya_e2e_remediation_v1.sql`  
`appliedToDev`: true. Contains a backfill UPDATE of legacy outbox status only. Safe to replay: false. Applied once to canonical DEV. Do not replay. Do not apply to Production.
