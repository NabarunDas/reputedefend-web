# Telloya canonical DEV ledger (verified 31 December 2026)

Authoritative current-state record. Machine-readable copy: `apps/admin/lib/recovery/canonical-dev.ts`. Independently verified Production ledger is `VERIFIED_PRODUCTION` in that module and `docs/admin/production-migration-reconciliation.md`. This document does not authorise applying the missing Production migrations.

This document does not authorise hosted SQL, migrations, provider changes, or Production enablement.

## Canonical DEV project

| Fact | Value |
| --- | --- |
| Project | `profilerelaunch-clean-dev` |
| Reference | `zxrpyhqjlkkyjphctiam` |
| Vercel develop Preview applications | `telloya-marketing`, `profilerelaunch-admin`, `profilerelaunch-customer` |

The original `profilerelaunch-dev` project (`rmzozuiamjcclvtgutgd`) is a legacy DEV project and is not the current target of those three applications. Do not migrate, rename, delete, restore or otherwise modify either hosted Supabase project from this record.

## Repository and hosted ledgers

| Fact | Value |
| --- | --- |
| Repository canonical versions | 207 |
| Applied repository versions | 207 |
| Latest applied repository version | `20270102160000` |
| Latest repository version | `20270102160000` |
| `pendingMigrations()` | empty |
| Applied migration flags | `appliedToDev: true`, `containsDataChange: false`, `safeToReplay: false` for `20270102160000`, `20270102140000`, `20270102120000`, `20270101200000` and `20270101180000`. |
| Hosted canonical DEV ledger entries | 208 |
| Extra hosted entry | `20261223232003` `dev_only_mail_scheduler_extensions` |

`20270102160000_customer_guard_subscription_authority_current_v1.sql` is applied once to canonical DEV. Independently recorded on 2 January 2027 from merged #722 SQL (`afb3adfd6b5bdea0a19061efaac5d0159823e671`). Connector-generated `20270102131412` was aligned to canonical `20270102160000` without SQL replay. Hosted ledger 208 = 207 canonical + DEV-only overlay `20261223232003`. Never replay it. Do not apply it to Production. Merged file 63,165 bytes, SHA-256 `4ee5b306bd482ef45407096285c143f96f03a957d78bfe9a1bdd9f3006d21e42`, MD5 `79314a05fe268ff3cd2dc24556370922`. Git blob `6a310a466135b2436b717be6038c5da0b1d8eb1f`. Independent hosted verification: exact body equality to reviewed SQL for all seven routines (public `customer_portal_guard_command_v1`, `customer_guard_subscription_command_v1`, `customer_action_command_v1`, `guard_record_price_schedule_v1`; private `customer_guard_cached_current_v1`, `customer_guard_subscription_apply_v1`, `accept_guard_price_change_v1`). All postgres-owned, empty `search_path`; public four SECURITY DEFINER and service_role EXECUTE only; private three invoker/no service_role EXECUTE; all seven no PUBLIC/anon/authenticated EXECUTE. Five read-only null-argument calls: portal NULL, OTP Guard and OTP action unavailable, schedule record invalid, cached helper unavailable, no provider fields. Whole-row counts and aggregate fingerprints pre/post identical for command receipts (11), provider operations (14), Guard subscriptions (0), Guard price offers (0), Guard recurring consents (0), payment attempts (1). Security advisor output did not mention any of the seven functions. No real provider calls, production access/write, authenticated hosted replay or E2E. Full-chain synthetic positive/negative coverage is CI evidence, not live Stripe or complete Gate B sign-off. Independently recorded: 111/111 STABLE invalid-session probes across 37 customer_portal functions (54 NULL + 6 exact unauthorized, 0 other responses; together with 51 earlier distinct probes). This is a precise record, not Gate B sign-off. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8307686466.

`20270102140000_customer_payment_retry_authority_current_v1.sql` is applied once to canonical DEV. Independently recorded on 2 January 2027 from merged #720 SQL (`95860ad981918bdaf7cecc895e070821e92634d9`). Connector-generated `20270102103934` was aligned to canonical `20270102140000` without SQL replay. Hosted ledger 207 = 206 canonical + DEV-only overlay `20261223232003`. Never replay it. Do not apply it to Production. Merged file 42,171 bytes, SHA-256 `0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc`, MD5 `f32386e11a43fadb9784887439685446`. Git blob `9b78ba7701791cb5a754613a5197cb504dd21ba8`. Independent hosted verification: exact body equality to reviewed migration for all five routines (the three public portal RPCs, private payment apply and private cached-authority helper). All have empty `search_path`; public three SECURITY DEFINER and service_role execute only (no anon/authenticated execute); private two invoker/no anon/authenticated/service_role execute. Invalid-input reads refused (three public null results, helper unavailable). Payment command receipts 11, provider operations 14, attempts 1: counts and whole-row aggregate fingerprints unchanged pre/post. Security advisory output did not mention any of the five routines. No Stripe/provider calls, live authenticated replay, customer data modifications or Production access/write. Full-chain synthetic regression coverage remains repository evidence, not hosted E2E. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8304968176.

`20270102120000_customer_evidence_begin_receipt_current_v1.sql` is applied once to canonical DEV. Independently recorded on 2 January 2027 from merged #718 SQL (`3f59148723abd84e2578af0d017adcdfaa1dccdc`). Connector-generated `20270102010325` was aligned to canonical `20270102120000` without SQL replay. Hosted ledger 206 = 205 canonical + DEV-only overlay `20261223232003`. Never replay it. Do not apply it to Production. Merged file 27,874 bytes, SHA-256 `2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33`, MD5 `2116e905dd63095ebeffaa9d8b43464d`. Hosted function bodies match merged SQL: helper 5,528 characters MD5 `0f0f17b12e3cda3805d608a45fd72ca8`; `customer_evidence_begin_v1` 6,332 characters MD5 `f2e7287c12ecbeff7546de89c652d0ee`; `customer_evidence_begin_v2` 6,630 characters MD5 `fcc93dddcb4f62a1d25c48d8a29c43d1`; `customer_portal_evidence_begin_v1` 6,270 characters MD5 `ca9468fc10bf7cf6954b290c6ccc442e`. Independently evaluated the actual private current-authority helper on 4 historical stale successful begin receipts: 4/4 refused, 0 success, 0 storage authority returned. Helper-level state-check verification, not live authenticated HTTP replay. Pre/post fingerprints identical for receipts (8), versions (6), documents (6), requests (4), document events (35). Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8295337112.

`20270101200000_monitoring_preserve_customer_identity_v1.sql` is applied once to canonical DEV. Independently recorded on 2 January 2027 from merged #716 SQL (`782c160d`). Connector-generated `20270102000741` was aligned to canonical `20270101200000` without SQL replay. Hosted ledger 205 = 204 canonical + DEV-only overlay `20261223232003`. Never replay it. Do not apply it to Production. It does not enable `MONITORING_PERSISTENCE_ENABLED`. Production `MONITORING_PERSISTENCE_ENABLED` is UNVERIFIED (27 visible Vercel names; hidden Production entries possible; secrets not read). Do not enable monitoring persistence. Merged file 15,669 bytes, SHA-256 `9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8`, MD5 `6d1adf8bc9a08d969de8e75a0135a959`. Hosted function body 10,474 characters, MD5 `59251d878f2838db8ab92b5414788176`. The overlay also aligns `communications_invitation_case_check` with `communications_exactly_one_parent` so a new monitoring receipt can attach to `monitoring_request_id` without a `case_id`. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8294326487.

`20270101180000_sequence_function_privilege_hardening_v1.sql` is applied once to canonical DEV. Independently recorded on 1 January 2027 from merged #713 SQL (`da9abf41bbe768181ad9f179bfd913b15ccdf798`). Connector-generated `20270101174016` was aligned to canonical `20270101180000` without SQL replay. Hosted ledger 204 = 203 canonical + DEV-only overlay `20261223232003`. Never replay it. Do not apply it to Production. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8287017639.

`20261231230000_telloya_customer_email_copy_draft_v1.sql` is applied once to canonical DEV. Independently recorded on 1 January 2027 from merged #706 SQL (`f7d8b39ef73598ee2400aa267aeb7d3189054f79`). Connector-generated `20270101003535` was aligned to canonical `20261231230000` without SQL replay. Hosted ledger 203 = 202 canonical + DEV-only overlay `20261223232003`. All seven new catalogue templates were later approved in DEV via the admin settings UI; 13 earlier catalogue rows were unchanged. Older DRAFT rows remain DRAFT. Never replay it. Do not apply it to Production.

`20261231120000_telloya_enquiry_review_historical_access_v1.sql` is applied once to canonical DEV. Never replay it. Do not apply it to Production. Independently verified on 31 December 2026: hosted ledger 202 entries comprising 201 applied canonical migrations and one existing DEV-only infrastructure entry. All 149 application tables retain RLS. Effective unnecessary privileges are zero for anon, authenticated and service_role. Legitimate service_role SELECT/INSERT/UPDATE/DELETE permissions are unchanged. `20261230120000_public_table_privilege_hardening_v1.sql` is applied once to canonical DEV. Never replay it. Do not apply it to Production. Never replay `20261230120000`. Never replay `20261231120000`. `20261228140000_customer_portal_evidence_message_status_v1.sql` is applied once to canonical DEV. Never replay it. Do not apply it to Production. Independently queried on 28 December 2026: `20261228140000` was the hosted applied head on canonical DEV. Never replay `20261228140000`. Never replay `20261228120000`. Never replay `20261227160000`. Never replay `20261227140000`. Never replay `20261227120000`. `20261226220000_authorization_request_draft_v1.sql` is applied. Do not replay it. Do not apply it to Production. `20261226200000_managed_quote_offer_email_snapshot_v1.sql` was applied once to canonical DEV through the separately approved DEV deployment process. The transient connector-generated version was reconciled to the canonical version. Do not replay it. Do not apply it to Production. `20261226180000_profilerelaunch_recovery_email_origin_v1.sql` was applied once to canonical DEV. Do not replay it. Do not apply it to Production. `20261226010000_telloya_usage_seconds_metering_v1.sql` was applied once to canonical DEV. Do not replay it. Do not apply it to Production. Every applied repository migration version is present in the hosted ledger, including the three historical foundation files. The hosted extra is the only non-repository row. The files previously listed as pending were already applied and must not be replayed:

- `20261224200000`
- `20261225120000`
- `20261225140000`
- `20261225160000`
- `20261225180000`
- `20261225200000`
- `20261225220000`
- `20261225240000`
- `20261226010000`
- `20261226180000`
- `20261226200000`
- `20261226220000`
- `20261226230000`
- `20261227120000`
- `20261227140000`
- `20261227160000`
- `20261228120000`
- `20261228140000`
- `20261230120000`

## Verified live remaining-seconds calculations

Independently verified on canonical DEV after the apply, without rewriting historical usage rows:

| Surface | Used | Remaining |
| --- | ---: | ---: |
| AI receptionist | 100 seconds | 7,100 seconds |
| AI receptionist | 181 seconds | 7,019 seconds |
| Mobile routing | 15 seconds | 59,985 seconds |

## DEV-only infrastructure provenance

Hosted version `20261223232003` is not a repository migration. Read-only inspection of `supabase_migrations.schema_migrations` on canonical DEV showed two statements:

```sql
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
```

Purpose: enable the reviewed five-minute mail recovery job. Do not add this entry to the production migration chain simply to make the counts match. Do not replay it.

## DEV email scheduler

Independently verified on 25 December 2026:

| Fact | Value |
| --- | --- |
| `pg_cron` | enabled |
| `pg_net` | enabled |
| Job | `dev-mail-dispatch-recovery` |
| Schedule | `*/5 * * * *` |
| Status | Active |
| Last five recorded executions | 19:55–20:15 UTC, all succeeded |

Vercel develop Preview:

- `DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED=true`
- `COMMUNICATIONS_SEND_ENABLED=true`
- `JOB_PROVIDER_MODE=production`

Successful cron execution does not prove delivery of every queued email. Do not recreate or reschedule the DEV job. Do not confuse this active DEV scheduler with a disabled production mail schedule. Production email configuration is unchanged.

## DEV telephony and CAPTCHA

Admin develop Preview `TELLOYA_INBOUND_ADMISSION_ENABLED=true` is verified. The three DEV Turnstile widgets were configured and owner-tested. After testing, all three develop Preview flags were set to false and the applications were redeployed:

- `TELLOYA_TURNSTILE_ENABLED=false`
- `ADMIN_TURNSTILE_ENABLED=false`
- `CUSTOMER_TURNSTILE_ENABLED=false`

That is intentional routine DEV testing configuration, not an outstanding implementation defect. Production admission, Turnstile and provider settings remain separate release decisions.

## Production

Independently verified on 28 December 2026 against ProfileRelaunch-prod (`cxwwekdzkkjjbiyofrov`):

| Fact | Value |
| --- | --- |
| Recorded migrations | 42 |
| Canonical repository versions | 41, through `20261014170000` `evidence_content_sha256_v1` |
| Latest row | `20261017114946` `get_help_legacy_country_match_prod_v1` (not in `supabase/migrations`; preserve it) |
| AWS `ApprovedMigrationHead` | `20261014170000` (omits the production-specific row) |
| Target canonical DEV head | `20261231120000` |
| DEV-only infrastructure | `20261223232003` must not be added |

This Batch 2B change classifies the 160 missing canonical versions and does not apply them. Overlay `20261231120000` is applied once to canonical DEV. Never replay it. Overlay `20261230120000` is applied once to canonical DEV. Never replay it. Do not apply either overlay to Production. Production remains unchanged. Billing, payment scheduling, outbound email, and other automation stay disabled. See `docs/admin/production-migration-reconciliation.md`.
