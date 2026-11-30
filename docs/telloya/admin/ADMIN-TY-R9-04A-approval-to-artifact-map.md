# ADMIN-TY-R9-04A — Approval-to-artifact map

**Purpose:** Map owner-approved commercial *policy* to repository evidence, and separate that from missing versioned customer-facing documents or hosted activation. Does not invent hashes, solicitor sign-off, or APPROVED database rows.

**Baseline tip at authoring:** draft PR #487 after R9-04A; historical note — as of ADMIN-TY-R9-06, DEV applied head `20261128140000` (127); `pendingMigrations()` empty; tips applied once (do not replay; not Production).

## Policy already approved — do not re-ask

| Policy | Evidence in repo | Hosted / published status |
| --- | --- | --- |
| ProfileRelaunch Ltd operates Telloya | `telloyaOwnerApprovedPolicy` / catalogue proposal; candidate SA supplier block; marketing `legalIdentity` | Company identity published on marketing pages; **not** a paid Telloya SA row |
| Basic £49 / Growth £79 / Pro £120; Guard £9.99/location; overage £0.25 with opt-in+cap; monthly GBP renew; unused minutes expire; period-end cancel | `telloyaOwnerApprovedPolicy`, `apps/telloya/lib/pricing.ts`, R8-D-00 §1 | 0 APPROVED TELLOYA `plan_versions` on DEV |
| UK not-VAT-registered: no UK VAT added while unregistered and treatment applies | Owner confirmation 2026-11-28 (this issue); `telloyaTaxDecision.ukNotVatRegisteredPolicy` | `productionTaxBehaviour` still **null**; SQL still gates offers on `NOT_APPLICABLE` until seeded |
| International enquiries welcome; eligibility/tax country-by-country | Same owner confirmation; R8-D-00 §1 international row | No per-country eligibility table seeded |
| Existing ProfileRelaunch agreement framework (Guided/Managed/Guard / omnibus) | Shared `commercial_agreement_versions` mechanisms; published company terms/privacy on marketing | **Not** a Telloya-specific paid SA |

## Document / version gaps (technical activation)

| Need | Artifact | Status |
| --- | --- | --- |
| Paid Telloya Service Agreement (customer-facing) | `ADMIN-TY-R8-D-01A-telloya-service-agreement-candidate.md` (`TELLOYA-CANDIDATE-2026-11-13`); redline `ADMIN-TY-R9-05-telloya-paid-agreement-redline.md` | Candidate **NOT APPROVED / NOT PUBLISHED**; redline lists omitted law/courts/liability for counsel |
| Telloya privacy supplement | `ADMIN-TY-R8-D-01A-telloya-privacy-supplement-candidate.md` | Candidate **NOT APPROVED / NOT PUBLISHED**; controller/processor and transfers open |
| DEV catalogue staging plan | `ADMIN-TY-R9-05-dev-catalogue-staging-plan.md` | Plan only — no hosted seed |
| Wording still needing counsel | `ADMIN-TY-R8-D-01A-unresolved-confirmations.md` rows 1–10 | Legal text / provider verification — not owner commercial-price policy |
| Hosted APPROVED TELLOYA agreement version | `commercial_agreement_versions` | 0 TELLOYA APPROVED on DEV |
| Hosted APPROVED Basic/Growth/Pro (+ Guard conditions) | `plan_versions` / conditions | 0 on DEV |
| Marketing website legal pages | Telloya/ProfileRelaunch terms & privacy routes | Company website legal ≠ approved paid Telloya SA |
| Draft agreement constant | `telloyaDraftAgreement.versionRef` `TELLOYA-DRAFT-2026-11-1` | Draft marker; not customer-approved |

## Tax: policy vs encode

| Layer | State |
| --- | --- |
| Owner UK VAT policy | Approved: no UK VAT while not VAT-registered and applicable |
| International | Policy: country review required — not a blanket UK exemption |
| Code `telloyaTaxDecision.productionTaxBehaviour` | `null` (technical pending) |
| Offer/settlement SQL | Still requires `tax_behaviour = NOT_APPLICABLE` for eligible commercial path |
| Cross-border paid order | Blocked until country-specific approval + encoded tax |
| Telloya prepare country fence (R9-05) | Source-only `20261128140000`: verified establishment + seller VAT + `NOT_APPLICABLE`; international → `country_not_eligible` |

## Checkout activation (D10)

| Gate | State |
| --- | --- |
| `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED` | Absent / not `true` (this phase) |
| Portal product gate | Telloya TEST refused without D10; Telloya LIVE refused; Complete lane preserved |
| `startTelloyaCheckout` | Still `not_created` |
| Real Stripe TEST/LIVE calls | Not authorised in this phase |

## What a later DEV Stripe TEST needs (separate authorisation)

1. Hosted APPROVED Telloya SA version + catalogue citing agreed tax encode for UK-eligible cases.
2. Country eligibility for any non-UK test customer.
3. Explicit `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED=true` on the Customer Preview only after owner sign-off.
4. Existing payment-lane Preview pins (`PAYMENTS_PROVIDER_MODE=stripe_test`, secrets, webhook). Still no LIVE for Telloya.
