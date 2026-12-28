# Telloya canonical DEV ledger (verified 27 December 2026)

Authoritative current-state record. Machine-readable copy: `apps/admin/lib/recovery/canonical-dev.ts`. Historical production evidence remains in `apps/admin/lib/release/readiness.ts` (`supabase.applied-head` evidence) and was not independently re-queried in this review.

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
| Repository canonical versions | 198 |
| Applied repository versions | 196 |
| Latest applied repository version | `20261227140000` |
| Latest repository version | `20261228120000` |
| `pendingMigrations()` | `20261227160000_intake_preserve_customer_identity_v1.sql`, `20261228120000_customer_portal_message_action_status_v1.sql` |
| Applied migration flags | `appliedToDev: true`, `containsDataChange: false`, `safeToReplay: false` for `20261227140000` |
| Hosted canonical DEV ledger entries | 197 |
| Extra hosted entry | `20261223232003` `dev_only_mail_scheduler_extensions` |

`20261227140000_profilerelaunch_experience_v1.sql` is applied once to canonical DEV. Never replay it. Do not apply it to Production. Independently queried on 27 December 2026: `20261227140000` is applied on canonical DEV. Source-only pending files are `20261227160000` and `20261228120000`. Do not apply them without owner approval. Never replay `20261227140000`. Never replay `20261227120000`. `20261226220000_authorization_request_draft_v1.sql` is applied. Do not replay it. Do not apply it to Production. `20261226200000_managed_quote_offer_email_snapshot_v1.sql` was applied once to canonical DEV through the separately approved DEV deployment process. The transient connector-generated version was reconciled to the canonical version. Do not replay it. Do not apply it to Production. `20261226180000_profilerelaunch_recovery_email_origin_v1.sql` was applied once to canonical DEV. Do not replay it. Do not apply it to Production. `20261226010000_telloya_usage_seconds_metering_v1.sql` was applied once to canonical DEV. Do not replay it. Do not apply it to Production. Every applied repository migration version is present in the hosted ledger, including the three historical foundation files. The hosted extra is the only non-repository row. The files previously listed as pending were already applied and must not be replayed:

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

Authorised historical production migration head remains `20261014170000` `evidence_content_sha256_v1`. Production was not independently queried on 25 December 2026.
