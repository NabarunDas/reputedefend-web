# Telloya operational inbound caller contract

Historical PR instruction: this file was source-only at authoring. Independently verified applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`) on 25 December 2026. Do not replay. Do not apply to Production. Do not change provider routing. See `docs/admin/telloya-canonical-dev-ledger.md`.

## Root cause

`apps/admin/lib/commercial/inbound-admission.ts` builds `InboundReservationPayload.approvedCallerE164` from the signed `call_inbound.from_number`. `public.commercial_operational_reserve_inbound_v1` compared `p_payload ->> 'fromNumber'`, so the authorised-caller check received NULL and denied a matching DEV grant as Busy / rejected.

ABC Plumbing VC-26-W6WUPJ was LIVE and ELIGIBLE with a valid named DEV grant. The 24 December Twilio call returned Busy with duration zero. The webhook recorded `call_inbound` as rejected/denied. No operational admission, usage event, or enquiry was created.

## Change summary

- New source-only migration replaces `commercial_operational_reserve_inbound_v1` so the authorised caller is `approvedCallerE164`, matching `commercial_telephone_reserve_inbound_v1` and the webhook parser.
- Caller, customer, location, allocated number, agent, grant expiry, and environment checks stay strict. Open controlled telephone tests still take precedence.
- Webhook diagnostics record the allowlisted admission refusal reason (`unauthorised_caller`, `grant_expired`, `operational_release_closed`, and the rest of the allowlist) instead of only `denied`. Caller numbers, raw bodies, and secrets are not logged.
- Tests build operational payloads through `inboundReservationFromWebhook` / `inboundWebhookCallBody`. A signed PostgREST integration covers admission, later call events, usage, enquiry creation, missing and unauthorised callers, expired grants, production activation, and preserved controlled telephone testing.

## Migration

File: `supabase/migrations/20261224120000_telloya_operational_inbound_caller_v1.sql`  
Size: 9232 bytes  
MD5: `625134d24f83c345a53758cff2fa4cbc`  
SHA-256: `4fd303fbb4126985cfb2f3702f80b684dff452e406ffcb9c180dc6cd93505f23`  
`appliedToDev`: true. Schema only. Safe to replay: false. Applied once to canonical DEV. Do not replay. Do not apply to Production.
