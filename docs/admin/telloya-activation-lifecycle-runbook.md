# Telloya paid entitlement lifecycle and activation confirmation v3

Historical PR instruction: this file was source-only at authoring. Independently verified applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`) on 25 December 2026. Do not replay. Do not apply to Production. Do not change provider routing, invent payment dates, mark forwarding as verified, or send activation mail. See `docs/admin/telloya-canonical-dev-ledger.md`.

## Root cause

`admin_commercial_begin_setup_v1` creates TELLOYA entitlements as `PENDING`. Payment settlement writes `commercial_payment_evidence` and then updates `commercial_subscriptions.current_period_*`. An AFTER INSERT trigger on evidence ran before that period update, so the subscription still had the previous state/period and eligibility did not renew. DEV operational prerequisites then returned `{"ok":false,"unmet":["entitlement"]}`.

The public activation wrapper also applied entitlement before the closed command validated the Admin session, request, version and location. HTTP only checks token format before that RPC.

The v3 composer built `This note is for ABC Plumbing at ABC Plumbing.` when those names matched, then rejected the mail. Successfully activated DEV copy also appended the contradictory closed sentence `Live answering stays off.`

Eligibility is still not LIVE. Production remains closed because it has no named grants.

## Change summary

- `admin_private.telloya_apply_paid_entitlement_v1` copies matching `commercial_payment_evidence` period dates onto PENDING or ELIGIBLE TELLOYA entitlements. Unexpected errors are not swallowed. Dates come only from stored evidence.
- Apply runs after settlement updates the current period, in the same transaction (AFTER UPDATE on `commercial_subscriptions`). It does not run from the evidence INSERT. PENDING entitlement events still apply after begin-setup when payment is already settled.
- Authorised activation and grant commands apply entitlement only after session, request identity, version and customer/location checks. Invalid, revoked, stale and conflicting requests do not write entitlement rows or events.
- Activation commands return the named unmet requirement, including expired or revoked DEV grants. Unsuccessful and expired grants cannot admit calls.
- `TELLOYA_ACTIVATION_CONFIRMATION` v3 stays DRAFT. Versions 1 and 2 are unchanged. Template selection is bound to environment and activation state: inactive draft uses v1, authorised DEV direct-dial testing uses v3, production uses v2. Queue validation accepts the v3 DEV sentence and does not require the closed live-answering sentence.
- The composer emits one greeting, one deduplicated place line (identical or overlapping business/location names), one closing, forest `#10261F`, CTA `#0A6E3C`, and an environment-correct dashboard link. DEV testing copy does not claim a live telephone service, verified forwarding, or that live answering stays off.

## Migration

File: `supabase/migrations/20261223210000_telloya_activation_lifecycle_v1.sql`  
Size: 62108 bytes  
MD5: `4f767c9dcf7ace6c7479b132acf67806`  
SHA-256: `d4a2b568084eda15d064efceb3f9931ccac668c7075b739b428b67076ef28ffa`  
`appliedToDev`: true. Contains DML (DRAFT activation template v3). Safe to replay: false. Applied once to canonical DEV. Do not replay. Do not apply to Production.
