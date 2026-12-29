# Step 22B Production recovery rehearsal — execution plan

**Status: PREPARED FOR OWNER APPROVAL. Not executed.**

This plan is source-only. It does not create Supabase projects, AWS buckets,
IAM roles, paid resources, backups, restores, Production SQL, DEV changes,
or a merge to `main`. Issue #672 remains open. `supabase.recovery-rehearsal`
stays **DEFERRED** until an approved operator run produces evidence.

Coupled wait: the AWS-native backup runner-only update reached
`UPDATE_COMPLETE` on 29 December 2026. The next EventBridge-scheduled backup
(about 00:39 UTC on 30 December) must still prove
`ledger_policy=current_overlay_baseline`, digest
`4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`, 42 rows,
and `migration_aligned=true`. Step 22B restore must not start until that
backup (or a later overlay-complete backup) is accepted.

Related: `docs/admin/step-22b-recovery-rehearsal.md` (runbook),
`scripts/recovery/restore-prod-backup-to-sandbox.sh` (CloudShell restore),
`.github/workflows/prod-db-restore-rehearsal.yml` (hosted restore **disabled**).

## Recommendation

**Create a new empty throwaway Supabase project. Do not reactivate
`ProfileRelaunch-Restore` (`mguynvowyhupycznwbyd`).**

| Option | Verdict |
| --- | --- |
| Existing `mguynvowyhupycznwbyd` (INACTIVE, eu-west-1, DEV org) | **Reject** as Step 22B target |
| New empty project in eu-west-2, not DEV, not Production | **Recommended** |

### Why not the existing project

Live MCP inventory 29 December 2026 (DEV org `mxxxjkofzprqmvzjuzht` only;
Production is a different organisation and is not visible here):

| Project | Ref | Region | Status |
| --- | --- | --- | --- |
| profilerelaunch-clean-dev | `zxrpyhqjlkkyjphctiam` | eu-west-2 | ACTIVE_HEALTHY |
| profilerelaunch-dev | `rmzozuiamjcclvtgutgd` | eu-west-2 | ACTIVE_HEALTHY |
| ProfileRelaunch-Restore | `mguynvowyhupycznwbyd` | eu-west-1 | **INACTIVE** |

1. The 11 October 2026 rehearsal restored Production into this project (102
   public tables, 1 Auth user, 38 ledger rows, head
   `20261004223358`). Pause does not wipe that copy. Resume would present a
   **non-empty** destination. The restore script refuses any non-empty target
   and forbids overwrite.
2. Source already refuse-lists this ref. Matching it does not re-enable
   hosted restore (`APPROVED_RESTORE_PROJECT_REF` / empty
   `EXPECTED_TARGET_PROJECT_REF`).
3. Region `eu-west-1` while the backup bucket, CloudShell, DEV, and evidence
   buckets are `eu-west-2`. The current restore script also hard-requires an
   `eu-west-1` pooler hostname.
4. It lives in the **DEV organisation**. Production data should not be
   resumed onto a paused DEV-org project that already holds an old Production
   copy.
5. Resume cost would be spent on a target the empty-check would then reject.

Leave `mguynvowyhupycznwbyd` paused. Delete it only as a later, separately
approved cleanup of residual Production data, not as a Step 22B prerequisite.

### Recommended new target

After owner approval (not now):

- Name: `ProfileRelaunch-Restore-22B` (exact ref assigned at create time)
- Region: **eu-west-2** (same as backup bucket and CloudShell)
- Organisation: **not** Production `cxwwekdzkkjjbiyofrov`'s org; **not** a
  Vercel-linked project. Prefer a dedicated recovery organisation if the
  owner already has one. If not, a new project in the existing DEV org is
  acceptable **only** with the isolation controls below, because MCP
  `get_cost` for that org quotes **$0/month** for an additional project.
- Postgres 17. Empty: 0 public tables, 0 Auth users, 0 Storage objects, no
  `supabase_migrations.schema_migrations`.
- No custom domain, no Cron, no Auth Site URL on `profilerelaunch.com` /
  `telloya.com`, no SMTP, no third-party secrets.

Do not create it in this preparation. Do not provision, purchase, or
confirm a hosted project from this environment.

## Estimated cost (quoted, not incurred)

| Item | Quote | Notes |
| --- | --- | --- |
| New Supabase project in DEV org `mxxxjkofzprqmvzjuzht` | **$0 / month** (`get_cost` type=project, 29 Dec 2026) | Recurring monthly amount 0. Compute while ACTIVE for a few hours is expected to stay on the org's current plan. Re-quote if the owner creates it in another organisation. |
| Resume of `mguynvowyhupycznwbyd` | Avoid | Would bill while ACTIVE and still fail the empty-target check. |
| Throwaway S3 bucket + IAM roles | ~$0 | IAM is free. Empty bucket + List/Get inventory is cents. |
| GuardDuty on the throwaway bucket | **Do not enable** | Not needed for inventory-only reconciliation; extra spend and a new malware plan. |
| Full copy of Production evidence bytes | Not in the default plan | Only if the owner later approves a byte clone. Then S3 GET/PUT + storage scale with object volume. |
| CloudShell / CodeBuild / EventBridge | $0 incremental | Existing backup path. Restore is CloudShell, read-only S3 on the backup bucket. |

Do not purchase Pro, add a payment method, or enable a paid Supabase add-on
for this rehearsal unless a later quote shows Free/Micro cannot restore the
logical dump. October 11 restored in 61 seconds on the previous project;
that is not a reason to upgrade.

## Isolation design

Treat the restore project as **Production data in a disposable cell**.

| Boundary | Required setting |
| --- | --- |
| Supabase | New ref only. Never DEV `zxrpyhqjlkkyjphctiam` / `rmzozuiamjcclvtgutgd`, never Production `cxwwekdzkkjjbiyofrov`, never `mguynvowyhupycznwbyd`. |
| Vercel | **No** project, Preview, or Production env var points at the restore URL or service role. |
| Auth | Site URL `http://127.0.0.1:9` (or leave default localhost). Redirect URLs empty. Sign-ups disabled. No Production/DEV redirect allowlist. |
| Email | No custom SMTP. Do not put Resend keys on this project. |
| Stripe | No Stripe keys, webhooks, or Cron. `STRIPE_LIVE_ACTIVATION` unset. |
| Retell / telephony | No Retell keys, numbers, or webhooks. DEV workspace `org_uHC8IrjtrZ0Xk4Dl` and Production workspace `org_ac0HdsWQidq2UTNC` stay unbound to this project. |
| Workers | No GitHub workflow_dispatch against this ref. No `COMMUNICATIONS_SEND_ENABLED`, `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`, Guard automation flags. |
| AWS evidence | New bucket and roles, below. Not `profilerelaunch-evidence-prod-euw2-337909767363`, not `profilerelaunch-evidence-dev-01`. |
| GitHub restore workflow | Keep `EXPECTED_TARGET_PROJECT_REF: ""`. First rehearsal is CloudShell, not Actions (avoids storing the restore DB URL in GitHub secrets). |
| Source pin | After the ref exists, a **separate** source PR may set `APPROVED_RESTORE_PROJECT_REF` for one operator session. Matching the inactive historical ref remains forbidden. |
| Pooler hostname | Current script requires `aws-[0-9]+-eu-west-1.pooler.supabase.com`. An eu-west-2 target needs a reviewed hostname-regex update in that same source PR. |

## Isolated evidence bucket and IAM (prepare now, create after approval)

Proposed names (not created):

- Bucket: `profilerelaunch-evidence-restore-22b-euw2-337909767363`
- Region: eu-west-2
- Role: `ProfileRelaunchRestore22BEvidence` (CloudShell / operator assume only)
- **No** Vercel OIDC trust. Preview must not assume this role.

Bucket controls (same shape as Production evidence, minus CORS and GuardDuty):

- AES256, BucketOwnerEnforced
- All four public-access-block flags
- Versioning Enabled
- Deny insecure transport
- Lifecycle: expire objects in 7 days; delete the bucket after closeout
- Tags: `Application=ProfileRelaunch`, `Environment=restore-22b`, `DataClass=production-copy`

IAM (least privilege):

- Restore role: `s3:ListBucket` / `s3:GetObject` / `s3:PutObject` **only** on the throwaway bucket
- **No** `s3:DeleteObject` on Production or DEV evidence
- Optional separate read-only inventory role: `s3:ListBucket` + `s3:GetObject` + `s3:GetObjectTagging` on Production evidence `cases/*` for reconciliation
- Backup restore continues to use the existing backup-bucket read path; do not grant the restore-evidence role access to `profilerelaunch-prod-db-backups-euw2-20261005` beyond what CloudShell already has

**Default evidence procedure:** do **not** copy Production object bytes into the
throwaway bucket. Reconcile restored `case_document_versions` (counts,
`storage_bucket`, `storage_key`, `content_sha256` where present) against a
read-only Production evidence **inventory**. A missing inventory is `BLOCKED`,
not a pass. Byte clone is a later, separately approved stream.

## Restore validation and data integrity

Use `scripts/recovery/restore-prod-backup-to-sandbox.sh` from reviewed
`develop` (`e83bbe69` or later) in CloudShell:

1. Backup ID must be the accepted overlay-complete backup (not
   `20261011T183908Z`, not a 41-row historical archive).
2. Script checks: account `337909767363`, PostgreSQL 17 client, archive
   SHA-256, completed marker = manifest, six members, `history_data.sql`
   COPY digest `4d5649d3…`, source `cxwwekdzkkjjbiyofrov`.
3. `roles.sql` workaround: omit the single unsupported
   `GRANT SET ON PARAMETER "log_min_messages"` line. If `roles.sql` is no
   longer 15 lines, **stop** for a reviewed workaround. Do not improvise.
4. Destination empty-check: `postgres|17|0|0|0|false`.
5. Operator types `RESTORE <new-ref>`.
6. Transaction 1: roles + schema + data. Transaction 2: migration history.
   Do not retry a half-applied restore.
7. Post-restore aggregates only (no row dumps, no emails, no tokens):

| Check | Pass condition |
| --- | --- |
| `schema_migrations` count | 42 |
| Latest | `20261017114946\|get_help_legacy_country_match_prod_v1` |
| Previous canonical | `20261014170000` |
| `20261223232003` | absent |
| Ledger digest | `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2` |
| Public tables vs RLS-enabled public tables | counts equal |
| Admin RPC execute | `service_role` only (aggregate grant counts) |
| Auth users | count only |
| Storage.objects | count only (logical backup has no evidence bytes) |
| Evidence inventory | keys/`content_sha256` vs Production listing; else `BLOCKED` |
| Overlay functions | optional: compare `prosrc` SHA-256 to the 29 December hosted pins; do not invoke |

`validateProductionBaseline` against the transcribed ledger. `clean` does
not authorise a Production apply.

## RPO / RTO measurement

| Clock | Start | Stop | Objective |
| --- | --- | --- | --- |
| RPO | Production backup `created_at_utc` (or write-freeze if this were cutover) | Restore validation complete | ≤ 4 hours |
| RTO (database) | Operator starts CloudShell restore script | Script SUCCESS + ledger checks | Contribute to ≤ 4 hours core-service RTO |
| RTO (full) | Same start | Evidence inventory reconciled **or** explicitly `BLOCKED` | Record both numbers. October 11's 61s is **not** this rehearsal's RTO. |

Do not freeze Production writes for a preparation rehearsal. Use the latest
overlay-complete completed marker without changing Production.

## Inhibition confirmation (before restore)

Operator checklist, names only:

- [ ] No Vercel env var contains the new project ref
- [ ] Restore Auth has no Production/DEV Site URL or Redirect URL
- [ ] Restore project has no SMTP, no hooks, no Cron
- [ ] `COMMUNICATIONS_SEND_ENABLED` unset
- [ ] `STRIPE_LIVE_ACTIVATION` unset
- [ ] `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` unset
- [ ] No Retell / telephony env on any app pointing here
- [ ] GitHub restore workflow still `EXPECTED_TARGET_PROJECT_REF: ""`
- [ ] Throwaway evidence role has no Vercel OIDC trust

## Cleanup (after evidence is recorded)

1. Delete CloudShell temp files (script trap already removes SQL). Handle
   the 0600 diagnostic log under Production retention; do not paste it.
2. Empty and delete the throwaway evidence bucket.
3. Delete the restore IAM role.
4. Pause, then delete, `ProfileRelaunch-Restore-22B`.
5. Leave `mguynvowyhupycznwbyd` paused pending a later residual-data decision.
6. Do not change DEV, Production, backup stack, or EventBridge schedule.

## Execution sequence (only after this plan is approved)

| Phase | Who | Action | Stop if |
| --- | --- | --- | --- |
| 0 | Already in flight | Overlay-complete scheduled backup after runner update | Manifest lacks 42-row overlay digest |
| 1 | Owner | Approve this plan, including **new project** and **no byte clone** | Cost or org choice rejected |
| 2 | Owner | Create empty eu-west-2 project; record ref; do not attach Vercel | Project not empty or wrong org/region |
| 3 | Owner | Create throwaway bucket + IAM from the names above | Bucket name collision; role can write Production evidence |
| 4 | Source PR | Hostname regex for eu-west-2; document the new ref as the only approved throwaway; do **not** bake the ref into GitHub Actions yet | Regex would also accept DEV/PROD hosts |
| 5 | Operator CloudShell | `APPROVED_RESTORE_PROJECT_REF=<new-ref> bash scripts/recovery/restore-prod-backup-to-sandbox.sh <backup-id>` | Empty-check fail; overlay digest fail; roles.sql shape change |
| 6 | Operator | Aggregates, inventory, RPO/RTO, inhibition re-check | Any outbound path found |
| 7 | Operator | Fill the evidence table in `step-22b-recovery-rehearsal.md`; comment on #672 | Secrets or dump SQL in the comment |
| 8 | Operator | Cleanup | Production or DEV resources in the delete list |

## Abort / forward-fix / restore-Production

Unchanged from `docs/admin/step-22b-recovery-rehearsal.md`. Restore-Production
is recorded, not armed. This rehearsal is not a Production apply.

## Owner approval asks

Approve or reject each line:

1. **Reject** `mguynvowyhupycznwbyd` as the Step 22B target.
2. **Create** a new empty `ProfileRelaunch-Restore-22B` in eu-west-2 after
   overlay-complete backup evidence exists. Quoted DEV-org create cost **$0/month**.
3. **Create** throwaway evidence bucket/role in account `337909767363`;
   **no** Vercel OIDC; **no** GuardDuty on that bucket.
4. Evidence procedure: **inventory-only** (no Production byte clone) unless
   you later approve a second stream.
5. First restore: **CloudShell**, not GitHub Actions.
6. Do **not** modify DEV, Production SQL, backup schedule, or `main`.

Until those are approved, nothing in this file is authorised to provision or
restore.
