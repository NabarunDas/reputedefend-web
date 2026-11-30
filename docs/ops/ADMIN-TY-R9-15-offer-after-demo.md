# ADMIN-TY-R9-15 — Offer after demo (ChatGPT checklist)

Cursor delivers code/tests/CI only. ChatGPT applies the DEV migration and operates smoke.

## Migration

Apply once to clean DEV (`zxrpyhqjlkkyjphctiam`) after merge:

- File: `supabase/migrations/20261130140000_telloya_r9_15_offer_after_demo_v1.sql`
- Size: 89,870 characters
- MD5: `ed2b5ba855386fab647787d56a6313da`
- SHA-256: `caa8cba4ab184111e693315f78c3257dd37005ea9ae9647f0717be72a0f5d348`
- `containsDataChange`: false (functions / grants only)
- Do **not** apply to Production
- After apply: set manifest `appliedToDev: true`, clear `pendingMigrations()`, advance readiness/cutover strings to the new DEV ledger head

## Behaviour delivered in this PR

1. Complete demo (or one-shot attestation on an already-completed demo) records Admin authority + operating location.
2. Approve & Send is allowed with demo-attested **pending** membership (mailbox may still be unverified).
3. Offer email uses `/login/invite/ready` CTA when unverified; SEND_EMAIL materialises the invite token. Invitation row is bound to the TELLOYA_OFFER communication (no separate invitation email).
4. Invited mailbox OTP auto-finalises pending demo-attested memberships. Agreement acceptance / payment stay verified-only.
5. Saved Admin draft plan suppresses the false `plan_interest_missing` warning.

## DEV config (unchanged names)

- `TELLOYA_ADMIN_JOURNEY_ENABLED=true` on Admin preview (not Production)
- `CUSTOMER_ORIGIN` trusted Customer Portal origin
- `COMMUNICATIONS_LINK_SECRET` + `COMMUNICATIONS_LINK_KEY_VERSION` (invite materialisation)
- Telloya offer mail control enabled + test recipient allowlisted for the smoke mailbox
- Approved TELLOYA_OFFER composer-contract template (no template body change in this PR)

## Operator smoke (ChatGPT)

Reuse existing completed demo enquiry (e.g. TY-26-Z8MUE7): record attestation if missing, save draft if needed, Approve & Send, confirm one offer email with portal access link, complete invited OTP, confirm membership finalises without a second Admin click.