# Batch 2B — Production migration reconciliation

Source-only record. Machine-readable copy:
`apps/admin/lib/recovery/production-manifest.ts`.

This document does **not** authorise hosted SQL, environment-variable changes,
service activation, or a merge to `main`. It does not apply any Production
migration.

## Verified Production baseline (28 December 2026)

| Fact | Value |
| --- | --- |
| Project | ProfileRelaunch-prod |
| Reference | `cxwwekdzkkjjbiyofrov` |
| Recorded `schema_migrations` rows | 42 |
| Canonical repository versions on Production | 41, through `20261014170000` `evidence_content_sha256_v1` |
| Latest row | `20261017114946` `get_help_legacy_country_match_prod_v1` |
| That latest row in `supabase/migrations` | No. Preserve it. Do not replay it. Do not copy it into the repository chain. |
| Previous canonical | `20261014170000` `evidence_content_sha256_v1` |
| Target canonical DEV head | `20261228140000` |
| AWS `ApprovedMigrationHead` | `20261014170000` (omits the production-specific row) |
| DEV-only infrastructure `20261223232003` | Must not be added |

`validateMigrationHistory` remains DEV-chain shaped. A correct 42-row
Production transcription is therefore `diverged` there
(`applied_not_in_remote` for the 158 missing canonical versions). Use
`validateProductionBaseline` for this ledger. `mayApplyProductionMigrations`
always returns false.

## Classification of the 199 canonical versions

Every repository version is classified exactly once. None is authorised to
apply in this change.

| Classification | Rule |
| --- | --- |
| `already_on_production` | Version `<= 20261014170000` (41 files) |
| `environment_specific` | `20261017113702` DEV country-match. Production already has `20261017114946`. |
| `dev_only` | Recovered DEV-HISTORY-01 statements, DEV workers, and DEV mail/payment infrastructure listed in `PRODUCTION_DEV_ONLY_VERSIONS` (14 files). |
| `manual_review` | Remaining missing files that contain DML outside a function body, top-level `DROP TABLE` (`20261113120000`), or replace `public.create_case_intake_v1` (`20261227160000`). |
| `production_applicable` | Remaining missing additive schema. Not authorised to apply in Batch 2B. |

Non-repository ledger notes (`PRODUCTION_NON_REPOSITORY_LEDGER`):

- `production_specific_preserved` — `20261017114946` `get_help_legacy_country_match_prod_v1`
- `excluded_dev_infrastructure` — `20261223232003` `dev_only_mail_scheduler_extensions`

Counts are asserted by `productionClassificationCounts()`.

## Hazards

| Kind | Versions | Meaning |
| --- | --- | --- |
| Ordering dependency | `20261014170000`, `20261017114946` | Future applies must start after the preserved overlay. Do not insert versions between those two rows. |
| Migration conflict | `20261017113702`, `20261227160000` | Do not apply the DEV country-match file. A later `CREATE OR REPLACE` of `public.create_case_intake_v1` must keep `public._intake_country_key` comparisons already present on Production. |
| Destructive operation | `20261113120000` | Top-level `DROP TABLE` of Telloya offer-mail test tables. Production does not have those DEV tables; the file still needs a reviewed restatement. |
| Environment-specific data | `20261017114946` | The Production country-match statement does not rewrite stored `location.country` values. Do not run a DEV data backfill against Production. |

## Preflight (before any future apply)

1. Confirm the target is ProfileRelaunch-prod (`cxwwekdzkkjjbiyofrov`).
2. Confirm `schema_migrations` has 42 rows, latest `20261017114946`
   `get_help_legacy_country_match_prod_v1`, previous canonical
   `20261014170000` `evidence_content_sha256_v1`.
3. Confirm `20261223232003` is absent.
4. Run `validateProductionBaseline` against that transcription. `clean` does
   not authorise an apply.
5. Confirm `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` is false, Production
   outbound mail remains disabled, and billing and other automation flags
   remain off.
6. Stop if any candidate is proposed in this Batch 2B change.

`PRODUCTION_PREFLIGHT.authorisedToApply` is false.

## Backup requirements

The approved recovery objectives still apply. The current AWS
`ApprovedMigrationHead` is `20261014170000` and therefore omits the
production-specific row.

Before any future Production apply: take a new Production backup that records
42 `schema_migrations` rows, latest `20261017114946`
`get_help_legacy_country_match_prod_v1`, and previous canonical
`20261014170000`. Do not apply any missing migration until that backup has
passed completed-marker, manifest, and archive checksum checks.

## Recovery strategy

- Restore from the last verified backup.
- Do not replay applied migrations.
- Do not insert `schema_migrations` rows by hand.
- Preserve `20261017114946`.
- Exclude `20261223232003`.
- Re-run `validateProductionBaseline` after restore.

## Post-reconciliation checks

These checks confirm Production is unchanged by this source-only change:

- Production `schema_migrations` row count is 42.
- Latest version is `20261017114946` `get_help_legacy_country_match_prod_v1`.
- Previous canonical version is `20261014170000` `evidence_content_sha256_v1`.
- `20261223232003` is absent.
- `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` is false and no Production payment cron exists.
- Production outbound mail remains disabled: `COMMUNICATIONS_SEND_ENABLED` unset, no Production mail cron.
- Billing and other automation flags remain off.
- `pendingMigrations()` in the repository remains empty.

A later apply would need a new checklist. This change does not write that
checklist as an authorisation to apply.

## Automation that stays disabled

| Control | State |
| --- | --- |
| Billing | Disabled |
| Payment scheduling | `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED = false` |
| Outbound email | Disabled |
| Other automation | Disabled |
| This change applies migrations | No |
| This change changes Production environment variables | No |
| This change activates services | No |
| This change merges to `main` | No |
