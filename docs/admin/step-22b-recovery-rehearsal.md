# Step 22B recovery rehearsal runbook

**DEFERRED. This file is preparation only. It does not run a backup, a
restore, a hosted project activation, or a Production migration.**

Step 22A is complete: the repository chain rebuilds under test, and recovery
reports keep rehearsal execution separate from recovered-state verification.
Step 22B is the first rehearsal against a real restored project plus matching
isolated evidence storage. Final production sign-off cannot be given until
that rehearsal produces evidence.

Issue #672 comment of 29 December 2026 is the binding scope. Hosted inventory
on that date: canonical DEV `zxrpyhqjlkkyjphctiam` ACTIVE_HEALTHY, rollback
DEV `rmzozuiamjcclvtgutgd` ACTIVE_HEALTHY, existing
`ProfileRelaunch-Restore` (`mguynvowyhupycznwbyd`) **INACTIVE**. Production
is outside this environment's MCP credential scope.

Do not restore to canonical DEV, rollback DEV, or Production. The inactive
restore project is **not** an approved or proven-safe Step 22B target.
`.github/workflows/prod-db-restore-rehearsal.yml` and
`scripts/recovery/restore-prod-backup-to-sandbox.sh` keep hosted restore
disabled until a separately approved empty target is provisioned in
source. Matching `mguynvowyhupycznwbyd` does not re-enable it. Actual
Production overlay identity and non-empty data validation on that
protected target remain Step 22B blockers.

The in-memory PGlite Production candidate in
`docs/admin/production-release-candidate.md` is not Step 22B.

Execution-ready plan for owner approval (not executed; no paid resources
created): `docs/admin/step-22b-execution-plan.md`. That plan recommends a
**new empty eu-west-2 throwaway project**, not reactivation of
`mguynvowyhupycznwbyd`.

## What this rehearsal must prove

Approved launch objectives remain RPO ≤ 4 hours and core-service RTO ≤ 4
hours. Step 22B must record elapsed time against those numbers from a fresh
Production backup that includes the overlay, not from the October 11
historical rehearsal.

Evidence required:

1. Fresh Production backup: completed marker, manifest, and archive checksum.
   Manifest must show 42 `schema_migrations` rows, latest
   `20261017114946` `get_help_legacy_country_match_prod_v1`, previous
   canonical `20261014170000`. AWS `ApprovedMigrationHead` still records
   `20261014170000` and omits the overlay; the backup manifest is the source
   of truth for this rehearsal.
2. Independent restore target, empty, not DEV, not Production, not the
   inactive `mguynvowyhupycznwbyd` project unless a later operator approval
   explicitly reactivates and re-approves it.
3. Matching isolated evidence storage: a throwaway bucket and roles, not
   `profilerelaunch-evidence-prod-euw2-337909767363` and not the DEV
   evidence bucket.
4. Outbound mail, webhooks, workers, Stripe, Retell and Guard remain
   inhibited on the restore target for the whole rehearsal.
5. Schema, RLS, grants, Auth aggregate counts and evidence-object
   reconciliation after restore.
6. Abort, forward-fix and restore-from-backup plans, with a named stop.

## Never

- Never modify hosted DEV or Production databases.
- Never apply the Production release candidate during this rehearsal.
- Never insert `schema_migrations` rows by hand.
- Never replay `20261017114946` or copy it into the repository.
- Never add `20261223232003`.
- Never restore over a live project to "see if it works".
- Never point Admin, Customer, Telloya, Stripe, Resend, Retell or Cron at
  the restore project.
- Never resume workers before queue reconciliation.
- Never copy session tokens, storage keys, dump contents or personal data
  into chat, issues or this document.
- Never treat the October 11 rehearsal ID `20261011T183908Z` as the current
  recovery point.
- Never run `supabase db push`, a generic migrate, or SQL from this
  environment against a hosted project.

## Backup verification (do not run from this PR)

Operator-approved CloudShell or the manual workflow
`.github/workflows/prod-db-backup.yml` (`workflow_dispatch` only).

1. Confirm AWS account `337909767363`, backup region `eu-west-2`, bucket
   `profilerelaunch-prod-db-backups-euw2-20261005`.
2. Confirm `PROD_SUPABASE_DB_URL` and the three `AWS_DB_BACKUP_*` GitHub
   variables are present. Do not print them.
3. Dispatch **Production database backup** once. Record backup ID
   (`YYYYMMDDTHHMMSSZ`), started/finished UTC, and elapsed minutes.
4. Verify all four objects exist: archive, SHA-256, manifest, completed
   marker.
5. Download to a private temp directory. Confirm `sha256sum` of the archive
   matches the checksum object, and that the archive has the six expected
   members: `roles.sql`, `schema.sql`, `data.sql`, `history_schema.sql`,
   `history_data.sql`, `manifest.json`.
6. Read the manifest only: `source_project_ref` must be
   `cxwwekdzkkjjbiyofrov`; `ledger_policy` `current_overlay_baseline`;
   `ledger_digest`
   `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`;
   `ledger_row_count` 42; `overlay_version` `20261017114946`;
   `previous_canonical` `20261014170000`; `migration_aligned` true only
   for that overlay identity. Repository HEAD is not the restore
   identity. A historical 41-row canonical backup is a valid archive, not
   a current Step 22B recovery point. Stop if the overlay is missing.
7. Compute the RPO gap from Production write-freeze or backup start to now.
   Stop if the gap exceeds 4 hours without an accepted exception.
8. Delete local copies on exit. Do not paste manifest internals that include
   object keys or connection strings.

A backup that does not include the overlay is not a Step 22B recovery point
for the current Production ledger.

## Restore rehearsal (do not run from this PR)

Use `scripts/recovery/restore-prod-backup-to-sandbox.sh` only after:

- an independent empty restore project is approved
- the script pin `EXPECTED_TARGET_PROJECT_REF` matches that project
- the operator confirms the project ID interactively
- isolated evidence storage is provisioned and unused by live apps

Sequence:

1. Freeze writes on Production only if this rehearsal is also the cutover
   backup. A preparation rehearsal uses the latest completed backup without
   changing Production.
2. Confirm the restore project is empty (no user schemas, no Auth users, no
   Storage objects). The script already refuses a non-empty destination.
   Do not disable that check.
3. Restore roles (omit the unsupported `GRANT SET ON PARAMETER
   "log_min_messages"` line if the roles file still has it), then schema and
   data in one transaction, then migration history in a second transaction.
   Stop at the first error. A failed history transaction can leave data
   committed; do not rerun blindly.
4. Inhibit outbound/webhooks/workers: do not set
   `COMMUNICATIONS_SEND_ENABLED`, `STRIPE_LIVE_ACTIVATION`,
   `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`, Retell webhook flags, or Cron.
   Do not attach custom domains. Do not register webhooks.
5. Record elapsed restore time. Compare with RTO ≤ 4 hours.

## Migration validation after restore (still not an apply)

1. Count `schema_migrations` rows. Expect 42.
2. Latest must be `20261017114946` `get_help_legacy_country_match_prod_v1`.
3. Previous canonical must be `20261014170000`.
4. `20261223232003` must be absent.
5. Run `validateProductionBaseline` against that transcription. `clean`
   does not authorise an apply.
6. Count public tables and RLS-enabled public tables; they must match.
7. Confirm `service_role` is the only executor of Admin RPCs; record
   aggregate grant counts, not grant text dumps of customer data.
8. Auth user count is an aggregate only.
9. Reconcile evidence: database `case_document_versions` versus the
   isolated evidence bucket. Structural match is not byte proof; compare
   `content_sha256` where present. A missing inventory is `BLOCKED`, not
   a pass.
10. Do not apply the Production release candidate onto the restored
    project in this step. Candidate apply is a separately scoped decision
    after backup and restore evidence is accepted.

## Recovery verification

Record, as separate statuses:

- **Rehearsal execution** — did the exercise run correctly, including a
  correctly detected failure.
- **Recovered-state verification** — `VERIFIED`, `PARTIALLY_VERIFIED`,
  `BLOCKED`, or `NOT_APPLICABLE`.

A correctly executed rehearsal that reports `BLOCKED` is a valid Step 22B
result. It does not become a pass by writing that a later run is planned.

## Data handling

The restore project will hold a copy of Production Auth records and case
metadata. Treat it as Production data:

- Access is operator-only.
- No Preview application, no contractor laptop sync, no chat paste.
- Isolated evidence copies stay in the throwaway bucket.
- Destroy the restore project and throwaway bucket after evidence is
  recorded, under the same data-retention rules as Production backups.
- Diagnostic logs remain 0600 in CloudShell until handled. Do not commit
  them.

## Abort, forward fix, restore plan

| Path | When | What happens | What it does not reverse |
| --- | --- | --- | --- |
| Abort | Any backup/restore check fails, overlay missing, wrong project ref, non-empty target, secret leakage, or RPO/RTO exception unaccepted | Stop. Leave Production untouched. Delete local temp files. Do not retry a half-applied restore | Time spent; any committed restore-target data if the history transaction failed after data commit |
| Forward fix | Restore target has a documented, reviewed defect that does not touch Production (for example the known roles.sql logging-parameter grant) | Apply only the reviewed workaround already in the restore script | Does not fix Production. Does not authorise extra SQL |
| Restore Production from backup | Only if a later, separately approved Production apply has already started and must be undone | Restore Production from the overlay-complete backup taken immediately before that apply. Re-run `validateProductionBaseline`. Keep workers off | Evidence objects written after the backup; provider-side Stripe/Resend/Retell events; DNS |

There is no Production apply in this preparation. The restore-Production
path is recorded so Step 22B evidence includes it; it is not armed.

## Evidence checklist (blank until an approved operator run)

| Item | Record |
| --- | --- |
| Operator | |
| Date and time (Europe/London) | |
| Backup ID | |
| Archive checksum verified | |
| Manifest overlay `20261017114946` present | |
| Restore project ref (not DEV, not Production, not unapproved inactive) | |
| Isolated evidence bucket | |
| Outbound/webhook/worker inhibition confirmed | |
| Restore elapsed minutes | |
| RPO gap | |
| RTO elapsed | |
| `schema_migrations` count / latest / previous canonical | |
| Public tables / RLS-enabled tables | |
| Evidence reconciliation status | |
| Rehearsal execution | |
| Recovered-state verification | |
| Outcome | not performed |

## Related records

- `docs/admin/step-22b-execution-plan.md` — 29 December 2026 execution plan for approval (new project, isolation, cost, cleanup)
- `docs/admin/production-release-candidate.md` — ordered candidate, not an apply
- `docs/admin/production-migration-reconciliation.md` — Batch 2B classification
- `docs/admin/production-db-restore-rehearsal.md` — historical isolated restore utility
- `docs/admin/database-restore-runbook.md` — Step 22A written procedure
- `docs/admin/production-cutover-readiness.md` — `supabase.recovery-rehearsal` stays `DEFERRED`
