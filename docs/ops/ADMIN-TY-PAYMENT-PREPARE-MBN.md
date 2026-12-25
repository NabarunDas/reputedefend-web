# Payment preparation includes Managed Business Number (ChatGPT checklist)

Current verified state (25 December 2026): `20261221140000` is applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). `pendingMigrations()` is empty. See `docs/admin/telloya-canonical-dev-ledger.md`. Do not replay this file. Do not apply it to Production. The historical PR instruction below is provenance from before that apply.

Cursor delivered code, tests, CI, and screenshots only. Do **not** replay the migration on hosted DEV or Production from this document. Do **not** enable feature flags. Do **not** modify live records, initiate payments, or change production configuration.

## Migration

Applied on canonical DEV; do not replay:

- File: `supabase/migrations/20261221140000_telloya_payment_prepare_managed_number_v1.sql`
- `containsDataChange`: false (functions and grants only)
- `appliedToDev`: true
- Do **not** replay on DEV or apply to Production from this change

Historical PR instruction: after owner-approved apply, set manifest `appliedToDev: true`, clear this filename from `pendingMigrations()`, and advance readiness/cutover strings to the new DEV ledger head. That reconciliation is complete.

## Behaviour delivered in this PR

1. `public.customer_portal_commercial_payment_prepare_v1` includes the immutable accepted Managed Business Number charge. The previous amount check was base plus Guard only, so Growth + Managed Business Number (£88.99 / 8899) was refused as `conflict` (HTTP 409) with zero Checkout preparations.
2. Inclusion, amount (£9.99) and routing allowance (1,000 unused minutes) are validated against `admin_private.commercial_offer_managed_number` via `admin_private.commercial_managed_number_charge_v1`.
3. The final amount is cross-checked with `admin_private.commercial_billable_amount_v1`, which already returns 8899 for that composition.
4. Existing security, tax, consent, customer ownership, Stripe lane and idempotency controls are unchanged. Stored command receipts stay immutable. A new request UUID after this apply is a legitimate fresh payment attempt.
5. Initial invoice settlement and renewal settlement already compare the accepted amount to `commercial_billable_amount_v1`. They are covered by rehearsal at £88.99 and are not rewritten.
6. After an offer is accepted and payment is eligible, Admin shows: “Awaiting customer payment — the customer can now complete secure payment.” Payment-blocked wording is shown only when a genuine eligibility condition remains outstanding.

## DEV evidence (do not mutate)

Offer `VC-26-F6HQ9S` is ACCEPTED at £88.99. The payment endpoint returned HTTP 409 twice. There are zero Checkout preparations, zero provider operations, and no payment collected. This PR does not touch that live offer. After an approved apply, a **new** request UUID can prepare Checkout for that accepted amount.

## Operator smoke (ChatGPT, after a later approved apply)

Growth catalogue:

- No add-ons: £79.00
- Managed Business Number only: £88.99
- One Guard only: £88.99
- Both add-ons: £98.98

A mismatched Managed Business Number amount or missing routing row must remain `conflict`. Duplicate Checkout on an existing preparation must replay. Complete and non-MBN payment behaviour stay unchanged. Mail, Stripe, Retell, and live answering stay closed unless those controls are already enabled by a separate approved step.
