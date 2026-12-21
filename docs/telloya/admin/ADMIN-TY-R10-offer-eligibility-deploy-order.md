# Customer offer eligibility — migration and application deploy order

`20261220200000_customer_offer_eligibility_managed_number_v1.sql` is source-only until applied. Do not apply it to Production with this change. Do not replay earlier migrations. Do not resend or rewrite the existing DEV offer.

## Order

1. **Apply the SQL** to the target database (DEV only, after owner approval of this file). That replaces onboarding eligibility with `commercial_offer_classify_v1`, adds Managed Business Number to offer services, binds invitation continue to the redeemed request through `public.customer_portal_invitation_offer_ref_v1`, and accepts **both** the old email wording (`Managed Business Number included at …`) and the corrected display wording (`Included at …`) in `telloya_offer_body_reason_v1`.
2. **Then deploy the Customer application** that calls `customer_portal_invitation_offer_ref_v1` and uses the corrected proposal copy.

## Why this order

- Invitation continue fails closed to `/portal` if the application deploys first: the new RPC is missing, so the customer is not sent to another customer's offer or to an unrelated request. They can still open a proposal from My Products after sign-in.
- Email validation that still sees queued or stored bodies with the old Managed Business Number sentence needs the dual-wording `body_reason` change **before** a later validation or resend of those bodies. New compose already stores the corrected `Included at` form. This change does not resend mail.

Admin application deploy can follow the Customer deploy. Catalogue prices, Stripe, telephony, the existing DEV offer, and the live approved agreement are unchanged.

`20261220210000_telloya_connection_agreement_v1.sql` is a later source-only file. Do not apply it with this eligibility change. Do not apply it to Production. When it is applied later, it inserts `TELLOYA-REVIEW-2026-12-20-C` and clones currently effective Telloya plans that still name `-B`. Issued offers keep their snapshotted terms.
