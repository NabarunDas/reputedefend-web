# Step 22B recovery rehearsal runbook

**CURRENT EXECUTION STATUS (30 Dec 2026, issue #672): isolated logical database restore SUCCESS in 41s; RPO 524s (8m44s); archive-bound ACL fidelity PASS (`review_mode=verified_archive`); combined validate PASS for automatic checks, private invoker digest `177e7b3dde0d79a26d3d7382c59ff6cd` and backup-bound default ACLs; direct PUBLIC/anon/auth EXECUTE counters 0 (narrow check PASS); inherited/per-function RPC still REVIEW_REQUIRED; G-B15 outstanding; cleanup not approved.** Pinned source `012d69ea` (#691 including #690) restored backup `20261230T183912Z` (SHA-256 `f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1`) to `mwslcylayvqjiwdldwos`. Overlay ledger matched; 102 public tables (102 RLS), 1 Auth user, 0 storage metadata, 42 migrations. Public-schema PUBLIC EXECUTE 0; five-group Production/Recovery function catalog match is aggregate only. Committed `restore-acl-archive-review.json` stays `acl_effect_reviewed=false` and is not auto-ingested PASS. External inhibition still REVIEW_REQUIRED. Dashboard/Vercel observations below are dated 30 Dec, not future guarantees. Encrypted Vercel Production/generic-preview bindings and Stripe/Retell/Resend recovery bindings stay REVIEW_REQUIRED, separate from G-B15, evidence bytes and RTO. Evidence bytes NOT_VERIFIED; full-service RTO NOT_VERIFIED. Do not restore again. Historical 12:39 UTC restore to deleted `wuruhkqptsrovzjrygkq` (59s, RPO 9673s) remains on the refused-target list. See the [repeatable CloudShell operator runbook](step-22b-operator-runbook.md). No Production apply, hosted restore, provider activation or cleanup is approved by this documentation.

The preparation-only text below preserves the original scope and historical evidence; earlier DEFERRED references are pre-execution records, not today's database-restore status. Future rehearsals still require their own approvals and reviewed target pin.

Step 22A is complete: the repository chain rebuilds under test, and recovery
reports keep rehearsal execution separate from recovered-state verification.
Step 22B is the first rehearsal against a real restored project, with
database restoration recorded separately from evidence inventory (and from
any later byte-recovery stream). Final production sign-off cannot be given
until that rehearsal produces evidence.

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

Execution-ready plan for owner approval (restore **not executed**):
`docs/admin/step-22b-execution-plan.md`. Restore script hard-pins
`ProfileRelaunch-Restore-22B` (`mwslcylayvqjiwdldwos`) in org
`ProfileRelaunch-Recovery`, eu-west-2. Historical first pin
`wuruhkqptsrovzjrygkq` was permanently deleted and is denylisted.
GitHub-hosted restore stays disabled (`EXPECTED_TARGET_PROJECT_REF` remains
`""`). DEV-org placement is not approved solely because create cost is $0.
Inventory-only evidence; no unused throwaway bucket. Not reactivation of
`mguynvowyhupycznwbyd`.

Proven recovery points (backup only; restore still **DEFERRED**).
**Scheduled backup acceptance: PASS** for independently verified
EventBridge backup **`20261230T063910Z`** (30 December 2026 06:39 UTC,
`created_at_utc=2026-12-30T06:39:10Z`, completed LastModified 06:39:41Z):
42-row digest
`4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`,
`migration_aligned=true`, source Production `cxwwekdzkkjjbiyofrov`, live
pin `0ae62cde`, `previous_backup_age_seconds=10778`,
`previous_backup_gap_over_rpo=false`.

Record separately: EventBridge completed marker **`20261230T033845Z`**
(`completed/20261230T033845Z.json`, LastModified 03:39:15Z). It is not the
independently archive-verified scheduled PASS.

Approved manual overlay-complete backup **`20261230T013339Z`** (01:33 UTC,
CodeBuild `3349a41d-c115-4867-9755-53ff88a4d6ec`) remains a recovery point.
The 00:38 UTC scheduled build failed. **RPO corrected:** 01:33→03:38 ≈ 2.08h;
03:38→06:39 = 10778s (2.99h); no 4h breach. Restore-ref pin is
`mwslcylayvqjiwdldwos` (deleted previous pin `wuruhkqptsrovzjrygkq` is
refused). Restore remains **DEFERRED**. Use the latest
independently verified overlay-complete backup at rehearsal execution
time (last archive-verified: `20261230T063910Z`). Do not restore from this runbook.
Read-only CloudShell preflight is `scripts/recovery/step-22b-preflight.sh`
(one copy-paste command in `docs/admin/step-22b-execution-plan.md`).
TLS uses `openssl s_client -starttls postgres -verify_hostname` and
`PGSSLMODE=verify-full` with `STEP22B_SUPABASE_CA_FILE`. The official
Supabase prod-ca-2021 fingerprint
`807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa` is
mandatory; a subject containing "Supabase" is not authenticity proof.
Never `s_client -showcerts`. `iam:root` and any caller other than
`assumed-role/ProfileRelaunchStep22BRecoveryExecution` are refused before
archive download or recovery DB contact. IAM simulator results are
`SIMULATION_ONLY` and include `s3:prefix` context for `cases/` vs other
prefixes. Identity-policy explicit deny plus ListBucket is
`REVIEW_REQUIRED`, not effective PASS. The dedicated recovery role is
source-only until separately approved; trust is one approved operator
principal, not every non-root account principal.
Restore requires the preflight-bound backup ID, archive SHA-256, and source
commit, plus a clean detached checkout. Verify `git status` manually. Do
not skip source-clean checks. Preflight is not a restore.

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
   inactive `mguynvowyhupycznwbyd` project, in a dedicated recovery-only
   organisation or an independently verified project-scoped access boundary.
3. Evidence **inventory** against live Production object listings is
   distinct from **byte recoverability**. Do not provision an unused
   throwaway bucket or `PutObject` role for inventory-only. A throwaway
   evidence bucket is only for a later, separately approved byte-recovery
   stream.
4. Outbound mail, webhooks, workers, Stripe, Retell, Guard, Auth
   delivery/sign-in, and database-side hooks/cron remain inhibited on the
   restore target for the whole rehearsal.
5. Schema, RLS, grants, Auth aggregate counts (database restoration) and
   evidence-object **inventory** after restore, recorded as separate
   outcomes. Inventory is not a recovered-state PASS and not a full
   service RTO PASS.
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
7. Compute RPO as backup `created_at_utc` versus the rehearsal reference
   incident time T0 (write-freeze if this were cutover). Do not use
   validation-finish time as the RPO stop clock. Record backup age at
   validation separately. Stop if RPO exceeds 4 hours without an accepted
   exception.
8. Delete local copies on exit. Do not paste manifest internals that include
   object keys or connection strings.

A backup that does not include the overlay is not a Step 22B recovery point
for the current Production ledger.

## Restore rehearsal (do not run from this PR)

Use `scripts/recovery/restore-prod-backup-to-sandbox.sh` only after:

- the independent empty restore project `mwslcylayvqjiwdldwos`
  (`ProfileRelaunch-Restore-22B`, org `ProfileRelaunch-Recovery`, eu-west-2)
  is confirmed still empty
- `PINNED_RESTORE_PROJECT_REF` in the restore script equals
  `mwslcylayvqjiwdldwos` and `APPROVED_RESTORE_PROJECT_REF` matches it
  (the environment variable alone is not a sufficient control)
- deleted previous pin `wuruhkqptsrovzjrygkq` remains on the refused-target
  list and is never retargeted
- `.github/workflows/prod-db-restore-rehearsal.yml`
  `EXPECTED_TARGET_PROJECT_REF` remains `""`
- the operator confirms `RESTORE mwslcylayvqjiwdldwos` interactively
- the backup ID is the latest independently verified overlay-complete
  completed marker at execution time
- evidence procedure is inventory-only unless a later byte-recovery stream
  is approved (do not provision an unused throwaway bucket)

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
4. Inhibit outbound/webhooks/workers **and** Auth delivery/sign-in and
   database-side hooks/extensions/cron **before and after** restore: do not
   set `COMMUNICATIONS_SEND_ENABLED`, `STRIPE_LIVE_ACTIVATION`,
   `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`, Retell webhook flags, or Cron.
   Do not attach custom domains. Do not register webhooks. Missing Vercel
   flags are not sufficient.
5. Record **database restore duration** (script start to SUCCESS). Record
   total exercise duration separately. Full service RTO is recorded only if
   product and required evidence bytes are actually available. A `BLOCKED`
   inventory is never a full RTO PASS.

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
9. Reconcile evidence **inventory**: database `case_document_versions`
   versus a read-only listing of live Production evidence. That is
   reference reconciliation, not byte recoverability and not a recovered-state
   PASS. Compare `content_sha256` where present. Zero objects: label
   `NOT_APPLICABLE`. Missing listing: `BLOCKED`, not a pass.
10. Do not apply the Production release candidate onto the restored
    project in this step. Candidate apply is a separately scoped decision
    after backup and restore evidence is accepted.

## Recovery verification

Record, as separate statuses:

- **Rehearsal execution** — did the exercise run correctly, including a
  correctly detected failure.
- **Database restoration** — overlay ledger and aggregates.
- **Evidence inventory** — reference reconciliation only.
- **Recovered-state verification** — `VERIFIED`, `PARTIALLY_VERIFIED`,
  `BLOCKED`, or `NOT_APPLICABLE`. Inventory alone cannot be a recovered-state
  PASS. A `BLOCKED` inventory cannot be a full service RTO PASS.

A correctly executed rehearsal that reports `BLOCKED` is a valid Step 22B
result. It does not become a pass by writing that a later run is planned.

## Data handling

The restore project will hold a copy of Production Auth records and case
metadata. Treat it as Production data:

- Access is operator-only.
- No Preview application, no contractor laptop sync, no chat paste.
- Inventory-only rehearsal does not copy Production evidence bytes.
- Destroy the restore project after evidence is recorded. If a later
  byte-recovery stream created a throwaway bucket, destroy current objects,
  all versions, and delete markers, then the bucket.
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

## Evidence checklist (issue #672, 30 Dec 2026)

| Item | Record |
| --- | --- |
| Operator | Owner/operator CloudShell; independently reviewed on issue #672 |
| Date and time (Europe/London) | 30 December 2026 (replacement restore and same-day archive-review / validate) |
| Backup ID | `20261230T183912Z` |
| Archive checksum verified | `f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1` (`review_mode=verified_archive`) |
| Manifest overlay `20261017114946` present | Yes; 42-row digest `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2` |
| Restore project ref (not DEV, not Production, not unapproved inactive) | `mwslcylayvqjiwdldwos` (`ProfileRelaunch-Restore-22B`) |
| Isolated evidence bucket (only if byte-recovery later approved) | Not created; inventory-only |
| Outbound/webhook/worker/Auth/DB-hook inhibition confirmed | Observed 30 Dec 2026 (not a future guarantee): recovery dashboard Data API/Auth/Edge disabled or absent; readable develop-preview Vercel canonical DEV. Encrypted Production/generic-preview Vercel and Stripe/Retell/Resend recovery bindings REVIEW_REQUIRED |
| Database restore duration | 41 seconds |
| RPO (backup created_at vs rehearsal T0) | 524 seconds (8m44s) |
| Backup age at validation | Same exercise; overlay identity matched |
| Full service RTO (only if service and evidence bytes available) | `NOT_VERIFIED` |
| `schema_migrations` count / latest / previous canonical | 42 / `20261017114946\|get_help_legacy_country_match_prod_v1` / `20261014170000` |
| Public tables / RLS-enabled tables | 102 / 102 |
| Evidence reconciliation status | `PASS_REFERENCE_ONLY` (0 refs, 0 live keys); bytes `NOT_APPLICABLE` / `NOT_VERIFIED` |
| Rehearsal execution | Isolated logical restore SUCCESS |
| Recovered-state verification | Automatic checks PASS; private invoker PASS; backup-bound ACL PASS; overall REVIEW_REQUIRED |
| Outcome | Database recovery and scoped ACL fidelity recorded. Not recovered-state PASS. Cleanup not approved. |

## Related records

- `docs/admin/step-22b-execution-plan.md` — execution plan for approval (dedicated recovery org, inventory-only evidence, RPO/RTO clocks, hard-pinned restore ref; 30 December 2026 backup evidence with scheduled acceptance PASS)
- `docs/admin/production-release-candidate.md` — ordered candidate, not an apply
- `docs/admin/production-migration-reconciliation.md` — Batch 2B classification
- `docs/admin/production-db-restore-rehearsal.md` — historical isolated restore utility
- `docs/admin/database-restore-runbook.md` — Step 22A written procedure
- `docs/admin/production-cutover-readiness.md` — `supabase.recovery-rehearsal` is `ACTION_REQUIRED` until evidence-byte recovery and full-service RTO are verified
