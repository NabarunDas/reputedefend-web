# ADMIN-TY-R9-07 — Telloya paid Service Agreement (review package)

**Status:** review-ready source proposal only. Not APPROVED. Not published. Not seeded. Not customer-facing.

**Canonical TypeScript body:** `apps/admin/lib/commercial/telloya-r9-07-review-agreement.ts`  
**Proposed version_ref:** `TELLOYA-REVIEW-2026-11-28`  
**Proposed title:** `Telloya paid Service Agreement`

## Inventory (authoritative vs candidate)

| Artefact | Status | Notes |
| --- | --- | --- |
| Operative omnibus `PS-2026-10-14.2` | Operative for Guided/Managed/Guard quotations (SHA-256 `0a8da28d…c43bc4`) | Shared formation / liability / England-and-Wales pattern may be **reused for counsel**, not silently treated as Telloya SA |
| Service-specific `PS-2026-10-22.*` drafts | `SOLICITOR_REVIEW`, not Telloya | Leave untouched |
| R8-D-01A Telloya SA candidate `TELLOYA-CANDIDATE-2026-11-13` | Incomplete (law/courts/liability omitted) | Superseded as working base by this R9-07 package |
| R9-05 redline | Gap list only | Gaps closed here as **proposals**, still need counsel |
| This R9-07 body | Review candidate | Exact UTF-8 in TypeScript module; draft hashes from disposable tests |

## Already approved — not re-asked

Operator ProfileRelaunch Ltd; Basic/Growth/Pro/Guard/overage prices; UK no UK VAT while not VAT-registered/applicable; international enquiry allowed with country-by-country paid eligibility; monthly GBP; unused minutes expire; period-end cancel.

## Draft hashes (non-operative)

Computed by `telloya-r9-07-review-agreement.test.ts` against the exact module body:

- `body_sha256` = `5813dd8f34da16f8559bbef14e542b6f7000fdfa3b2cbb61a010cc69bfe4660c` (UTF-8 body alone)
- `proposed_content_hash` = `2624086bd940088554d154d9997ae0ebd1261a38a0fc72f9217ab77645a339a2` — `admin_private.commercial_agreement_hash_v1('TELLOYA', version_ref, title, body, cancellation, confirmations jsonb)` on disposable PG only

Final hosted APPROVED `content_hash` is created **only after** owner/legal lock of this exact body. Do not invent APPROVED. Do not copy `PS-2026-10-14.2` hash onto a changed body.

## Remaining gaps before customer-visible publication

See `telloyaR907RemainingGaps` in the TypeScript module: counsel on liability/venue; privacy evidence (roles, transfers, provider settings, AI disclosure); product enforcement (metering, overage stop, self-serve cancel).

## Stop conditions

- Do not mark APPROVED or PUBLISHED.
- Do not insert hosted `commercial_agreement_versions`.
- Do not enable Stripe, mail, Retell, or Vercel D10 from this package.
