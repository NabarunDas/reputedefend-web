# Telloya managed routing DEV deployment — 24 December 2026

Source: PR #641, squash commit cf473c4be3c82645df4e7c1dc33675154f66ef58. User-approved DEV infrastructure change. Production not changed.

## Verified clean DEV ledger

The following migrations were verified on profilerelaunch-clean-dev, each at its canonical Git version. The previous lifecycle migration was already applied.

- 20261224200000 telloya_service_lifecycle_v1 (already present)
- 20261225120000 telloya_managed_routing_admit_v1
- 20261225140000 telloya_managed_routing_settlement_v1
- 20261225160000 telloya_managed_routing_admission_bind_v1

All routing RPCs exist. The three new private tables have RLS and no public anon/authenticated SELECT; the admission and setup RPCs deny direct anon/authenticated execution. ABC Plumbing's Twilio number is refused by managed routing. The Birmingham VoIPline DID remains unassigned; no active managed call admission was created by the verification.

Admin Vercel preview scoped to develop only: TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true and encrypted TELLOYA_MANAGED_ROUTING_INGEST_SECRET created. Existing TELLOYA_INBOUND_ADMISSION_ENABLED remains true. No secret values belong in Git or logs.

## AWS installer correction (operator instructions, not applied)

The existing [voipline-inbound-test] context already has aliases that jump to the numeric canonical extension. Preserve those aliases exactly. Replace only the canonical 441216306954 extension's existing priorities, after secure backup, with priority 1 Goto(telloya-mbn-inbound,441216306954,1). The new context uses _X.; do not Goto it with raw + or T750067 aliases. Load the new context with a top-level #include "extensions_telloya_mbn.conf". Verify all four extension forms resolve to the numeric managed inbound extension. Preserve the working VoIPline trunk, NAT, Retell SIP endpoint, old PoC AGI, audio prompt, and national mobile dial format.

Do not cut over until the reviewed package, secret, Admin HTTPS decision endpoint, and rollback are verified and there are no active calls. The R&D Retell agent is still on its previous prompt/version and must be configured for the new garage only after approved customer preferences. The known DEV webhook is https://dev-hooks.profilerelaunch.com/api/webhooks/retell. No live call or provider verification is claimed.

Reconciled 25 December 2026: canonical DEV is profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam). The four migrations named above, and the later managed-routing files through 20261225240000, are applied on that ledger. Do not replay them. See docs/admin/telloya-canonical-dev-ledger.md. This documentation-only commit was intentionally under apps/admin so the branch-scoped Vercel environment changes received a new deployment. No application logic changed in that commit.
