# ADMIN-TY-R9-15 — Offer after demo (ChatGPT checklist)

Cursor delivers code/tests/CI only. ChatGPT applies the DEV migration and operates smoke.

## Migration

Apply once to clean DEV (`zxrpyhqjlkkyjphctiam`) after merge:

- File: `supabase/migrations/20261130140000_telloya_r9_15_offer_after_demo_v1.sql`
- Size: 113,151 characters
- MD5: `43b72c7d0f3e2f6f3ba3c039dccf4686`
- SHA-256: `31ffdff746ff41e142684b675e87ba7acbd0cc4276301be43b4b6a77356a1cac`
- `containsDataChange`: false (functions / grants only)
- Do **not** apply to Production
- After apply: set manifest `appliedToDev: true`, clear `pendingMigrations()`, advance readiness/cutover strings to the new DEV ledger head

## Behaviour delivered in this PR

1. Complete demo (or one-shot attestation on an already-completed demo) records Admin authority + operating location.
2. Approve & Send is allowed with demo-attested **pending** membership (mailbox may still be unverified). Circular gates removed: test-recipient provision/permit, invitation readiness, and subscription OFFERED all accept demo-attested pending; no `mark_ready` and no pre-mailbox verification required to queue the offer email.
3. Offer email uses `/login/invite/ready` CTA when unverified; SEND_EMAIL materialises the invite token. Invitation row is bound to the TELLOYA_OFFER communication (no separate invitation email).
4. Invited mailbox OTP auto-finalises pending demo-attested memberships. Agreement acceptance / payment stay verified-only.
5. Saved Admin draft plan suppresses the false `plan_interest_missing` warning.

## Canonical TELLOYA_OFFER template (reuse existing approval)

- Body must equal `admin_private.telloya_offer_composer_contract_body_v1()` (`TELLOYA_OFFER_COMPOSER_CONTRACT_V1`). This PR does not change the template body.
- Approve via existing Admin Settings path: `admin_settings_command_v1` → `approve_template_draft` on the DRAFT `TELLOYA_OFFER` row (same mechanism as prior Telloya offer work). Queue refuses non-contract bodies (`template_unapproved` / `composer_contract`).
- Regression: `apps/admin/lib/commercial/telloya-r9-15-offer-after-demo.database.test.ts` calls that approval before Approve & Send on the unverified prospect path.

## DEV config (unchanged names)

- `TELLOYA_ADMIN_JOURNEY_ENABLED=true` on Admin preview (not Production)
- `CUSTOMER_ORIGIN` trusted Customer Portal origin
- `COMMUNICATIONS_LINK_SECRET` + `COMMUNICATIONS_LINK_KEY_VERSION` (invite materialisation)
- Telloya offer mail control enabled + test recipient allowlisted for the smoke mailbox
- Approved TELLOYA_OFFER composer-contract template via the path above

## Operator smoke (ChatGPT)

Reuse existing completed demo enquiry (e.g. TY-26-Z8MUE7): record attestation if missing, save draft if needed, Approve & Send, confirm one offer email with portal access link, complete invited OTP, confirm membership finalises without a second Admin click.