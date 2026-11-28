# ADMIN-TY-R8-D-01A — Wording and evidence still requiring confirmation

Short list only. Prices, Guard, overage opt-in/cap, no rollover, monthly renewal, period-end cancellation policy, structured lead retention, and GBP international enquiry pricing remain **already owner-approved** and are not re-asked.

| # | Item | Needed from | Notes |
| --- | --- | --- | --- |
| 1 | Final Telloya Service Agreement text (candidate `TELLOYA-CANDIDATE-2026-11-13`) | Owner + legal | Candidate in `ADMIN-TY-R8-D-01A-telloya-service-agreement-candidate.md`. Not published. |
| 2 | Liability cap, availability remedies, service credits | Owner + legal | Omitted from candidate on purpose. |
| 3 | Governing law and courts | Owner + legal | Not stated in `legalIdentity`; do not invent. |
| 4 | Consumer cooling-off / statutory refund wording if any | Legal | Business membership flow; still needs counsel. |
| 5 | Partial-minute overage rounding before any charge | Owner (+ accountant if priced) | Status `REVIEW_BEFORE_CHARGE`; not implemented as automatic billing. |
| 6 | Call-stop when included minutes exhausted / at overage cap | Owner + engineering evidence | Policy intent exists; live stop not claimed until verified. |
| 7 | Telloya privacy supplement publication | Owner + legal | Candidate in `ADMIN-TY-R8-D-01A-telloya-privacy-supplement-candidate.md`. |
| 8 | Controller/processor roles for caller data; rights-request routing | Legal | Open in 05d-01 drafts. |
| 9 | Provider data-storage setting and training terms for this account | Provider evidence + owner | `PROVIDER_VERIFICATION_REQUIRED`. |
| 10 | International transfers / subprocessor schedule for Telloya | Legal + ops | Do not invent countries or safeguards. |
| 11 | Encode UK not-VAT-registered seller policy into APPROVED plan/subscription rows | Owner + ops after policy | **Owner policy approved (R9-04A):** no UK VAT while unregistered and applicable. Still need hosted encode; SQL still requires `NOT_APPLICABLE` until seeded. Not a fresh policy question. |
| 12 | International subscription tax / payment eligibility per country | Accountant + legal + owner | **Policy approved:** welcome in principle; each country reviewed before paid order. Source fence (R9-05) fail-closes paid Checkout with `country_not_eligible` until durable per-country records exist. |
| 13 | Named DEV test recipient mailbox + verified membership on test business | Owner | Required before controlled send; allowlist + real verification. |
| 14 | Exact DEV test-email permission (mail-control + allowlist enable) | Owner | Global mail switch alone is insufficient. |
| 15 | Branch-specific trusted `CUSTOMER_ORIGIN` for portal links in test | Owner / ops | Preview origin must match allowlisted queue rules. |
| 16 | App/provider sender and reply-to identity for delivery test | Ops | Domain `profilerelaunch.com` already verified on Resend; still confirm configured sender before activation. |

**Not required again:** Basic/Growth/Pro/Guard prices; one location/number standard rule; sender domain verification as a greenfield task; building a second commercial system.
