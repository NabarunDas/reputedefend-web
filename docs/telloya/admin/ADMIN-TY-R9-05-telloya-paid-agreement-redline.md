# ADMIN-TY-R9-05 — Telloya paid-agreement redline (review-ready)

**Status:** review candidate only. Not approved. Not published. Not a customer-facing contract. Does not invent solicitor sign-off, version hashes, signatures, or provider storage/training proof.

**Purpose:** Identify the exact wording still missing from `TELLOYA-CANDIDATE-2026-11-13` and the privacy supplement, reuse ProfileRelaunch company framework where appropriate, and leave commercial/tax *policy* closed (already owner-approved — do not re-ask).

**Companion:** `ADMIN-TY-R9-04A-approval-to-artifact-map.md`, `ADMIN-TY-R8-D-01A-telloya-service-agreement-candidate.md`, `ADMIN-TY-R8-D-01A-telloya-privacy-supplement-candidate.md`, `ADMIN-TY-R8-D-01A-unresolved-confirmations.md`.

## Already approved — not being re-asked

- Operator: ProfileRelaunch Ltd (company 17520826) trading Telloya.
- Prices: Basic £49 / Growth £79 / Pro £120; Guard £9.99 per location; overage £0.25/min with opt-in + hard cap; monthly GBP; unused minutes expire; period-end cancel.
- UK seller not VAT-registered: no UK VAT added while that status remains valid and applicable.
- International enquiries welcome; paid eligibility/tax reviewed country-by-country (temporary absence of durable per-country records keeps paid Checkout closed).

## Reusable ProfileRelaunch framework (source)

Existing Guided/Managed/Guard / omnibus agreement work already carries shared formation, authority, tax presentation, confidentiality, IP, complaints, ending, and England-and-Wales law language (see `docs/customer/customer-quote-01.md` / `customer-quote-02.md` summaries). Those texts are **not** automatically a paid Telloya Service Agreement. Reuse is proposed as a redline base for counsel, not as silent publication.

## Missing exact Telloya paid-agreement wording

| Clause | Candidate state | Proposed redline direction (requires counsel) | Must not invent |
| --- | --- | --- | --- |
| Governing law | Omitted | Propose England and Wales law, consistent with company framework | Do not publish without counsel confirmation |
| Courts / disputes | Omitted | Propose courts of England and Wales (or agreed ADR) | Venue inventing forbidden |
| Liability cap | Omitted | Reuse company pattern: preserve non-excludable rights; discuss cap at greater of a fixed floor or multiple of fees for the service order — exact figures need counsel | No fake numbers |
| Availability / remedies | Soft only | Define outage causes already listed; service credits remain open | No invented SLA schedule |
| Consumer cooling-off | Omitted | Business-membership flow; counsel to confirm any consumer wording if B2C ever appears | Do not assume B2C |
| Version reference | `TELLOYA-CANDIDATE-2026-11-13` | Final APPROVED `version_ref` only after counsel + owner | No fake APPROVED hash |
| Content hash | Not computed for approval | Compute `commercial_agreement_hash_v1` only on final locked body | Staging only after lock |

## Missing privacy / technical records

| Topic | Candidate state | Needed before publication |
| --- | --- | --- |
| Controller vs processor for caller data | Explicitly open | Counsel decision + routing of rights requests |
| International transfers / subprocessors | Open | Named list + safeguards; no invented countries |
| Provider storage / training settings | `PROVIDER_VERIFICATION_REQUIRED` | Account evidence for this Retell/voice account |
| AI disclosure before lead capture | Policy intent | Live configuration evidence |
| Relationship to company privacy notice | Stated as supplement | Publication order authorised separately |

## Technical records (not legal approval)

| Record | Source-only / DEV status |
| --- | --- |
| Purchaser-country Checkout fence | Migration `20261128140000` applied once to DEV (ADMIN-TY-R9-06); `appliedToDev: true`; do not replay; not applied to Production |
| UK eligible path | Verified GB establishment + `seller_vat_status_v1() = NOT_VAT_REGISTERED` + acceptance `NOT_APPLICABLE` |
| International paid Checkout | Fail-closed `country_not_eligible` until durable per-country decision rows exist |
| Hosted TELLOYA APPROVED agreements / plans | Still **0** on DEV — not created in this phase |

## Stop conditions

- Do not mark this redline APPROVED or PUBLISHED.
- Do not seed `commercial_agreement_versions` or `plan_versions` from this document.
- Do not request re-approval of prices, operator identity, UK VAT policy, or international country-review policy.
