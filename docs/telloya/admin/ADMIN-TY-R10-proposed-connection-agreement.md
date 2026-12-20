# Proposed Telloya connection agreements — owner approval required

Status: **PROPOSED_FOR_OWNER_APPROVAL**. Not in force. Do not insert as `APPROVED`. Do not change `TELLOYA-REVIEW-2026-11-28-B`. Do not alter already accepted agreements. Do not weaken required consent.

Live customers continue to accept the approved 28 November 2026 agreement, including `forwarding_duty`. The proposal page and server-side confirmation validation still require the exact approved keys until a replacement is approved and named on a new issued offer.

Proposed version refs:

- Existing-number: `TELLOYA-REVIEW-2026-12-20-EXISTING-PROPOSED`
- Managed Business Number: `TELLOYA-REVIEW-2026-12-20-MBN-PROPOSED`

The wording lives in `lib/commercial/telloya-proposed-connection-agreement.ts`. It covers:

- Standard plan prices: Basic £49, Growth £79, Pro £120
- Optional Relaunch Guard at £9.99 per confirmed location
- Optional Managed Business Number at £9.99 with 1,000 mobile routing minutes
- Separate AI receptionist minutes and mobile routing minutes
- Fallback to the AI receptionist once the mobile routing allowance is exhausted
- Optional AI receptionist overage does not purchase additional mobile routing minutes
- Existing-number customers still configure call forwarding with their telephone provider only when Telloya asks
- Managed Business Number customers do not configure call forwarding

A replacement may be published only after owner approval of one or both versions and a later additive migration that names the approved version on new offers.
