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
| Target canonical DEV head | `20261230120000` |
| AWS `ApprovedMigrationHead` | `20261014170000` (omits the production-specific row) |
| DEV-only infrastructure `20261223232003` | Must not be added |

`validateMigrationHistory` remains DEV-chain shaped. A correct 42-row
Production transcription is therefore `diverged` there
(`applied_not_in_remote` for the 159 missing canonical versions). A complete
DEV ledger plus the Production overlay is also `diverged`
(`production_apply_not_authorised`). `mayApplyMigrations` is false whenever
`environmentKind` is `production`. Use `validateProductionBaseline` for this
ledger. `mayApplyProductionMigrations` always returns false.

## Classification of the 200 canonical versions

Every repository version is classified exactly once. None is authorised to
apply in this change.

| Classification | Rule |
| --- | --- |
| `already_on_production` | Version `<= 20261014170000` (41 files) |
| `environment_specific` | `20261017113702` DEV country-match. Production already has `20261017114946`. |
| `prerequisite_restatement` | COM-13A/13B, COM-14A, PAY-ENV-01 (`20261014234000`, `20261015013000`, `20261015140000`, `20261015153000`). Required functionality. Original versions are earlier than the overlay, so restate after it as reserved `20261017120000`–`20261017120300`. Do not skip them because `containsDataChange` is true. |
| `recovered_business_schema` | Recovered DEV-HISTORY-01 SQL that creates production objects, classified from SQL not `_dev_` filenames: `20261016175917`, `20261017111446`, `20261017215625`, `20261019163645`. `20261019163645` creates `public.case_assessments`; apply the pinned original SQL before `20261024233701` or `20261030130000`. |
| `dev_only` | True DEV workers and test infrastructure in `PRODUCTION_DEV_ONLY_VERSIONS` (8 files). |
| `manual_review` | Unreviewed DML, top-level `DROP TABLE` (`20261113120000`), or replace `public.create_case_intake_v1` (`20261227160000`). Named required DML is `prerequisite_restatement`, not this bucket. |
| `production_applicable` | Remaining missing additive schema. Not authorised to apply in Batch 2B. |

Non-repository ledger notes (`PRODUCTION_NON_REPOSITORY_LEDGER`):

- `production_specific_preserved` — `20261017114946` `get_help_legacy_country_match_prod_v1`
- `excluded_dev_infrastructure` — `20261223232003` `dev_only_mail_scheduler_extensions`

Counts are asserted by `productionClassificationCounts()`. SHA-256 values are
pinned in `PRODUCTION_PINNED_CHECKSUMS`. SQL object dependencies are pinned in
`PRODUCTION_SQL_DEPENDENCIES`. Future apply order is `PRODUCTION_DEPENDENCY_ORDER`.
None of those steps is authorised in this change.

Reserved Production restatement versions (not repository files, not applied):

| Source | SHA-256 | Reserved Production version |
| --- | --- | --- |
| `20261014234000_paid_service_acceptance_v1.sql` | `ed84be1e49691de8bb9ef5b09a74f020ce0005ef2db11aac0aa56c240cb0f357` | `20261017120000` `paid_service_acceptance_prod_v1` |
| `20261015013000_paid_service_acceptance_gate_v1.sql` | `07574cbafe371bfedeb1a3ab0f7a21f16773a0a52febc8d97ca8cfc31ac36b19` | `20261017120100` `paid_service_acceptance_gate_prod_v1` |
| `20261015140000_commercial_eligibility_gate_v1.sql` | `a14121f741b2c1dbd5f0e980a401c3f33419fcd77f269f4e8b6eb2c60d2e95d1` | `20261017120200` `commercial_eligibility_gate_prod_v1` |
| `20261015153000_payment_lane_isolation_v1.sql` | `9bbd0fd9eee9cc3502a85cad3bdcd948023a621a09010108d15ad057bdc3e6d1` | `20261017120300` `payment_lane_isolation_prod_v1` |

`20261019163645` SHA-256 `59cf85ef08606b940c2387a84b6bb8ba0a823769f605096b7bb7b055c7618c7c`.
`20261030130000` SHA-256 `52a683ec10ee90607bd2c27a5c6c954704ace404a2c9610071a26788530327cd`.

## Hazards

| Kind | Versions | Meaning |
| --- | --- | --- |
| Ordering dependency | `20261014170000`, `20261017114946` | Preserve the overlay. Do not apply the original four prerequisite version numbers, and do not skip those files. Restate them after the overlay, then apply `20261019163645` before `20261024233701` / `20261030130000`. |
| Migration conflict | `20261017113702`, `20261227160000` | Do not apply the DEV country-match file. A later `CREATE OR REPLACE` of `public.create_case_intake_v1` must keep `public._intake_country_key` comparisons already present on Production. |
| Destructive operation | `20261113120000` | Top-level `DROP TABLE IF EXISTS` of Telloya offer-mail test tables. The Production candidate restates this file as `CREATE TABLE IF NOT EXISTS` and removes the drops. An empty rehearsal baseline is not evidence of hosted table absence. Still not authorised on hosted Production. |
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
- `pendingMigrations()` is empty. `20261230120000_public_table_privilege_hardening_v1.sql` is applied once to canonical DEV. Never replay it. Do not apply it to Production.

A later apply would need a new checklist. This change does not write that
checklist as an authorisation to apply.

The 29 December 2026 Production release candidate derived from this
manifest is `docs/admin/production-release-candidate.md`. It still does
not authorise a hosted apply. Isolated Step 22B logical restore and
archive-bound ACL review are recorded in
`docs/admin/step-22b-recovery-rehearsal.md` and issue #672. Evidence-byte
recovery, full-service RTO and cleanup remain outstanding. G-B15 overlay
`20261230120000_public_table_privilege_hardening_v1.sql` is applied once to
canonical DEV. Never replay it. Hosted Production leftovers remain outstanding
until an authorised apply. Historical
`scripts/recovery/restore-acl-default-baseline.json` is unchanged. Do not restore
again from this reconciliation.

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
