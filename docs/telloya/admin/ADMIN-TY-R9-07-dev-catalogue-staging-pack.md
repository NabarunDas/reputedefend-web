# ADMIN-TY-R9-07 — DEV catalogue staging pack (source-only dry-run)

**Status:** executable-shaped, parametrised, DEV-only dry-run package. Not a hosted seed. Not APPROVED. Not Stripe. Not email.

**Reuse only:** `product_catalogue`, `commercial_agreement_versions`, `plan_versions`, `plan_components`, `commercial_plan_conditions`, Admin catalogue approval commands, `telloya_prepare_offer_from_draft_v1`, portal accept + Checkout prepare. No duplicate schema.

## Authoritative DEV baseline (28 Nov 2026)

- 127 applied migrations; head `20261128140000`; `pendingMigrations()` empty
- Seller `NOT_VAT_REGISTERED`
- 0 APPROVED TELLOYA agreements; 0 APPROVED TELLOYA plans; 0 voice subscriptions; 0 mail-control rows
- Do not replay applied tips; do not apply to Production

## Preconditions before any future hosted DEV seed (separate owner authorisations)

1. Final customer-visible Telloya SA text locked (`ADMIN-TY-R9-07-telloya-paid-service-agreement.md` / TypeScript body) with counsel confirmation of remaining gaps.
2. Exact APPROVED `version_ref` + `commercial_agreement_hash_v1` from that locked body (never invent).
3. Privacy supplement publication decision (or explicit deferral) recorded — provider evidence still pending where marked.
4. Separate written owner authorisation to seed DEV catalogue rows.
5. Migration ledger remains head `20261128140000` with empty pending (R9-06 reconciled).

## Exact proposed catalogue parameters (policy already locked)

| Tier | `amount_minor` | Included minutes | Locations / numbers | `tax_behaviour` (UK path) | Agreement |
| --- | --- | --- | --- | --- | --- |
| Basic | `4900` | 120 | 1 / 1 | `NOT_APPLICABLE` | Shared locked TELLOYA SA |
| Growth | `7900` | 300 | 1 / 1 | `NOT_APPLICABLE` | Same |
| Pro | `12000` | 500 | 1 / 1 | `NOT_APPLICABLE` | Same |
| Guard condition | `999` per confirmed location | n/a | per offer | inherited | Same SA |
| Custom | none seeded | none seeded | quoted | case-approved | Same SA |

Overage: `25` minor/min only with stored opt-in + hard cap (not a catalogue price row). No rollover. Currency `GBP`. Cadence `MONTH`.

## Staging sequence (hosted — future authorisation only)

1. Insert DRAFT `commercial_agreement_versions` TELLOYA row with locked body/hash → stop.
2. Owner/Admin APPROVE agreement (immutable approval path) → stop if hash mismatches.
3. Insert DRAFT Basic/Growth/Pro `plan_versions` citing that `terms_ref` and `NOT_APPLICABLE`.
4. Insert `plan_components` (TELLOYA LOCATION/NUMBER limits = 1) and Guard `commercial_plan_conditions`.
5. APPROVE plans one tier at a time; verify offer command against a named verified GB establishment (synthetic in disposable DB only until authorised).
6. Do **not** seed international eligibility rows.
7. Do **not** set `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED` or call Stripe.
8. Abort/rollback: leave rows DRAFT or RETIRE incorrectly APPROVED via existing Admin retirement — never edit applied SQL; never rewrite APPROVED text.

## Disposable dry-run (this phase)

Automated in `apps/admin/lib/commercial/telloya-r9-07-journey-dry-run.database.test.ts`:

1. Disposable PGlite chain through `migrationHead`
2. Install synthetic TELLOYA agreement + Basic/Growth/Pro/Guard using existing fixture patterns (`NOT_APPLICABLE`, verified GB establishment)
3. Prepare personalised offer from draft / offer command
4. Customer portal accept
5. Checkout prepare path (UK eligible) with injected/fake provider — **no network Stripe**
6. Assert international / missing establishment still fail-closed
7. All fixtures labelled synthetic; zero hosted writes

## Stopping points requiring owner/legal authorisation (not policy re-approvals)

| Gate | What is authorised | What is not |
| --- | --- | --- |
| L1 | Final customer-visible SA text | Re-asking prices/VAT/operator |
| L2 | Privacy supplement publication (or defer) | Inventing provider evidence |
| D1 | DEV seed of DRAFT agreement | Production seed |
| D2 | APPROVE agreement on DEV | Treating draft hash as APPROVED |
| D3 | DEV seed + APPROVE Basic/Growth/Pro/Guard | Custom catalogue prices |
| T1 | Named UK test purchaser + mailbox allowlist + sender | Open mail to arbitrary addresses |
| T2 | Preview `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED=true` | LIVE Stripe; Complete-lane bypass |
| T3 | Real Stripe TEST Checkout for that named subscription | Unscoped TEST or LIVE |

## Future one-person controlled test setup (document only — do not enable)

1. Named verified UK business + GB establishment on DEV.
2. Owner-grant + allowlist recipient for one mailbox; TELLOYA_OFFER still DRAFT until separately approved; mail-control OFF until authorised.
3. Admin Preview with journey flag only if separately authorised.
4. Customer Preview env key `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED=true` for that test only.
5. Fake-provider rehearsal first; real Stripe TEST only with explicit permission.
6. Retell / inbound / usage flags remain OFF.

## Related

- Prior plan: `ADMIN-TY-R9-05-dev-catalogue-staging-plan.md` (precondition #5 corrected in R9-07)
- R8-D-01A draft installer: `telloya-catalogue-proposal.fixture.ts` (local DRAFT/`EXCLUSIVE` — unofferable; not this UK `NOT_APPLICABLE` path)
- Next operator steps after approvals: `ADMIN-TY-R9-07-r9-08-operator-checklist.md`
