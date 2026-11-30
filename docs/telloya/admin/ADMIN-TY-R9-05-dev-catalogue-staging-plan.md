# ADMIN-TY-R9-05 — DEV-only catalogue staging plan

**Status:** plan only. Not a seed script. Not applied. Not APPROVED. Not published. Does not create hosted catalogue rows.

**Scope:** Basic, Growth, Pro, and Guard conditions for Telloya, using existing `plan_versions`, `plan_components`, `commercial_plan_conditions`, and `commercial_agreement_versions` tables. Custom remains case-approved only.

## Preconditions (must all be true before any DEV seed authorisation)

1. Final paid Telloya Service Agreement text locked and counsel-confirmed (see `ADMIN-TY-R9-05-telloya-paid-agreement-redline.md`).
2. Exact APPROVED `version_ref` + `content_hash` computed from that locked body.
3. UK tax encode decision written into seed rows as `tax_behaviour = NOT_APPLICABLE` while seller remains `NOT_VAT_REGISTERED` (owner policy already approved — encode only).
4. Separate owner authorisation to seed DEV (this document is not that authorisation).
5. DEV migration ledger is reconciled at head `20261128140000` (127 applied; `pendingMigrations()` empty after ADMIN-TY-R9-06). Do not replay `20261128120000`, `20261128130000`, or `20261128140000`. Catalogue seed remains a separate owner authorisation and is independent of those already-applied schema tips.

## Proposed staging rows (placeholders — fill checksums only after final SA lock)

| Tier | Monthly GBP (ex Guard) | Included minutes | Locations / numbers | `tax_behaviour` (UK path) | Agreement |
| --- | --- | --- | --- | --- | --- |
| Basic | £49.00 (`4900`) | 120 | 1 / 1 | `NOT_APPLICABLE` | Shared locked TELLOYA SA version |
| Growth | £79.00 (`7900`) | 300 | 1 / 1 | `NOT_APPLICABLE` | Same |
| Pro | £120.00 (`12000`) | 500 | 1 / 1 | `NOT_APPLICABLE` | Same |
| Guard addon | £9.99 (`999`) per confirmed location | n/a | per offer | inherited | Same SA; conditions row |

Overage: £0.25/min only with opt-in + hard cap (stored on acceptance; not a catalogue price row).

**Checksums:** leave blank until final SA body exists. Then record:

- `commercial_agreement_hash_v1(...)` for the APPROVED agreement row.
- `commercial_plan_conditions_hash_v1(...)` per tier conditions row.

## Staging sequence (DEV only, after separate authorisation)

1. Insert DRAFT agreement version → owner APPROVE in Admin (or authorised SQL) → never invent APPROVED.
2. Insert DRAFT Basic/Growth/Pro plan_versions citing that `terms_ref` and `NOT_APPLICABLE`.
3. Insert plan_components (`TELLOYA` LOCATION limits) and Guard unit conditions.
4. Approve plans one tier at a time; verify offer command against disposable or DEV test business with verified GB establishment.
5. Do **not** seed international eligibility; paid non-UK Checkout stays closed until per-country records exist.
6. Do **not** set `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED` or call Stripe as part of staging.

## Explicit non-goals of this plan

- No Production seed.
- Tips `20261128120000`, `20261128130000`, `20261128140000` are already applied on DEV (ADMIN-TY-R9-06); do not replay; do not apply to Production. This staging plan still does not seed catalogue or legal rows.
- No customer email, Retell activation, or website legal publication.
- No fake verified business or mailbox.

## Later separate authorisations (after staging succeeds)

1. Controlled internal test email (allowlist + grant + mail-control).
2. Customer Preview `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED=true` for a named UK-eligible test subscription only.
3. Stripe TEST Checkout with fake/injected providers first; real Stripe TEST only with explicit owner permission.
