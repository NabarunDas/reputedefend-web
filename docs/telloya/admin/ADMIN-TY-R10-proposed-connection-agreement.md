# Proposed Telloya connection agreements — owner approval required

Status: **PROPOSED_FOR_OWNER_APPROVAL**. Not in force. Do not insert as `APPROVED`. Do not change `TELLOYA-REVIEW-2026-11-28-B`. Do not alter already accepted agreements. Do not weaken required consent.

Live customers continue to accept the approved 28 November 2026 agreement, including `forwarding_duty`. The proposal page and server-side confirmation validation still require the exact approved keys until a replacement is approved and named on a new issued offer.

These drafts are a **minimal redline** of the approved hosted agreement `TELLOYA-REVIEW-2026-11-28-B`. The in-repo source of that wording is `lib/commercial/telloya-approved-agreement-fixture.ts`. Before owner approval, compare the redline against the hosted `commercial_agreement_versions` row for `-B`; do not treat the structural fixture as a substitute for that hosted check. Unrelated contractual terms are left unchanged.

Proposed version refs:

- Existing-number: `TELLOYA-REVIEW-2026-12-20-EXISTING-PROPOSED`
- Managed Business Number: `TELLOYA-REVIEW-2026-12-20-MBN-PROPOSED`

The wording lives in `lib/commercial/telloya-proposed-connection-agreement.ts`. The Managed Business Number redline covers:

- Optional Managed Business Number at £9.99 with 1,000 mobile routing minutes
- Separate AI receptionist minutes and mobile routing minutes
- The customer's existing mobile rings first; Telloya answers if they cannot
- Calls route directly to the AI receptionist once the mobile routing allowance is exhausted, subject to the AI receptionist allowance
- Optional AI receptionist overage does not purchase additional mobile routing minutes
- Managed Business Number customers do not configure call forwarding

The existing-number redline only records that the offer keeps the customer's existing telephone number and names the proposed version. Forwarding duty stays as approved.

A replacement may be published only after owner approval of one or both versions and a later additive migration that names the approved version on new offers.
