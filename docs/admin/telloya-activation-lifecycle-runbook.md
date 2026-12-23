# Telloya paid entitlement lifecycle and activation confirmation v3

Source-only. Do not apply `20261223210000_telloya_activation_lifecycle_v1.sql` to hosted DEV or Production from this PR. Do not merge, change provider routing, invent payment dates, mark forwarding as verified, or send activation mail.

## Root cause

`admin_commercial_begin_setup_v1` creates TELLOYA entitlements as `PENDING`. Payment settlement writes `commercial_payment_evidence` and advances the subscription period. No application path copied that verified period onto the entitlement, so a paid ACTIVE/BILLABLE subscription could remain `PENDING`. DEV operational prerequisites then returned `{"ok":false,"unmet":["entitlement"]}`.

Eligibility is still not LIVE. Production remains closed because it has no named grants.

## Change summary

- `admin_private.telloya_apply_paid_entitlement_v1` copies matching `commercial_payment_evidence` period dates onto PENDING or ELIGIBLE TELLOYA entitlements for that customer, business and location. The event request is a derived UUID so it does not collide with begin-setup receipts. Dates come only from stored evidence.
- Triggers apply after a PENDING entitlement event and after payment evidence is recorded. Evaluate, release, welcome, recover and DEV grant also apply before they read eligibility, so existing paid DEV records such as ABC Plumbing are corrected on the next authorised command.
- Activation commands return the named unmet requirement, including expired or revoked DEV grants. Unsuccessful and expired grants cannot admit calls. Admin can revoke or expire an open grant while the location hold is still closed.
- `TELLOYA_ACTIVATION_CONFIRMATION` v3 stays DRAFT. Versions 1 and 2 are unchanged. The composer emits one greeting, one business/location line, one closing, forest `#10261F`, CTA `#0A6E3C`, and an environment-correct dashboard link. DEV wording does not claim a live telephone service or verified forwarding.

## Migration

File: `supabase/migrations/20261223210000_telloya_activation_lifecycle_v1.sql`  
`appliedToDev`: false. Contains DML (DRAFT activation template v3). Safe to replay: false.

Do not apply to hosted DEV or Production from this PR.
