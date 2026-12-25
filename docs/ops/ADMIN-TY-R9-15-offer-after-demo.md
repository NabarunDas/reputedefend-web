# ADMIN-TY-R9-15 — Offer after demo (ChatGPT checklist)

Current verified state (25 December 2026): `20261130140000` is applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). `pendingMigrations()` is empty. See `docs/admin/telloya-canonical-dev-ledger.md`. Do not replay this file. Do not apply it to Production. The historical PR instruction below is provenance from before that apply.

Cursor delivered code/tests/CI only. ChatGPT applied the DEV migration and operated smoke.

## Migration

Applied once to clean DEV (`zxrpyhqjlkkyjphctiam`); do not replay:

- File: `supabase/migrations/20261130140000_telloya_r9_15_offer_after_demo_v1.sql`
- Size: 113,503 characters
- MD5: `781e0ac50b311cffde9102f303bf9d68`
- SHA-256: `b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664`
- `containsDataChange`: false (functions / grants only)
- Do **not** apply to Production
- Historical PR instruction: after apply, set manifest `appliedToDev: true`, clear `pendingMigrations()`, advance readiness/cutover strings to the new DEV ledger head. That reconciliation is complete.

### Incremental apply (historical — clean DEV already at `20261128140000`)

Historical PR instruction, already completed. Do not replay. Apply only this pending file once against project `zxrpyhqjlkkyjphctiam` (head must be `20261128140000`; do not empty-rebuild):

```bash
psql "$CLEAN_DEV_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261130140000_telloya_r9_15_offer_after_demo_v1.sql
```

Register the version in the hosted ledger the same way prior single-file DEV applies were registered. Do not replay. Do not apply to Production.

## Behaviour delivered in this PR

1. Complete demo (or one-shot attestation on an already-completed demo) records Admin authority + operating location.
2. Approve & Send is allowed with demo-attested **pending** membership (mailbox may still be unverified). Circular gates removed: test-recipient provision/permit, invitation readiness, and subscription OFFERED all accept demo-attested pending; no `mark_ready` and no pre-mailbox verification required to queue the offer email.
3. Relaxed `OFFERED` issuance is **Telloya-only** (`plan.product_code = 'TELLOYA'` + `telloya_demo_attested_request_ok_v1`). Other products stay verified-only. Unaccepted Telloya `OFFERED` may withdraw to `CANCELED` before mailbox proof.
4. Offer email uses `/login/invite/ready` CTA when unverified; SEND_EMAIL materialises the invite token. Invitation row is bound to the TELLOYA_OFFER communication (no separate invitation email).
5. Invited mailbox OTP auto-finalises pending demo-attested memberships. Agreement acceptance / payment stay verified-only.
6. Saved Admin draft plan suppresses the false `plan_interest_missing` warning.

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

## Operator path before smoke (existing mechanisms only)

1. Approve DRAFT `TELLOYA_OFFER` v1 via Admin Settings → `approve_template_draft` (composer-contract body only).
2. Enable Telloya offer mail control (`telloya_offer_mail_control.mail_enabled = true`).
3. Owner-bound test recipient: create grant, then `telloya_offer_mail_test_recipient_provision_v1` for the smoke mailbox/customer (exact match; expiry/revocation preserved).

## Operator smoke (ChatGPT)

Reuse existing completed demo enquiry (e.g. TY-26-Z8MUE7): record attestation if missing, save draft if needed, Approve & Send, confirm one offer email with portal access link, complete invited OTP, confirm membership finalises without a second Admin click. Decline/withdraw before OTP must succeed without mailbox proof.
