# Step 22B Production recovery rehearsal — execution plan

**Status: ISOLATED LOGICAL RESTORE AND ARCHIVE-BOUND ACL REVIEW EXECUTED
(issue #672, 30 Dec 2026). Evidence-byte recovery, full-service RTO and
cleanup remain outstanding. Not a recovered-state PASS.**

This plan is source-only. It does not create Supabase organisations or
projects, AWS buckets, IAM roles, paid resources, backups, restores,
Production SQL, DEV changes, or a merge to `main`. Issue #672 remains
open. `supabase.recovery-rehearsal` is **ACTION_REQUIRED**: the isolated
database restore and archive-bound ACL review produced evidence; evidence
objects recovered together and core-service RTO are still unproven. A
correctly executed rehearsal that reports `BLOCKED` or `REVIEW_REQUIRED`
is a valid Step 22B result. It is not a recovered-state **PASS**.

Coupled wait: the AWS-native backup runner-only update (PR #682, commit
`0ae62cde8d3906aac7cfc19a8a0ecbff8e8c9956`) reached `UPDATE_COMPLETE` on
30 December 2026. Live AWS pins stay on that commit and runner script SHA
`e33862c82a5b78af436a9a2d31e5f3b2de249c48aaf967b3339aaf8ee8d8001c` until a
**later approved** runner-only update. This source PR does **not** change
those live pins.

**Scheduled backup acceptance: PASS** for independently verified
overlay-complete EventBridge backup `20261230T063910Z`. Replacement restore
of `20261230T183912Z` to `mwslcylayvqjiwdldwos` is **VERIFIED** (41s, RPO
524s) with archive-bound ACL **PASS**. This source does **not** execute a
further restore, change live AWS pins, or modify DEV or Production.
Cleanup, evidence-byte recovery and full-service RTO remain outstanding.

### Backup evidence (30 December 2026)

Record these three completed markers **separately**. Do not collapse them.
The 03:38 listing is not the independently archive-verified scheduled PASS.

| Backup ID | Kind | Evidence |
| --- | --- | --- |
| `20261230T013339Z` | Approved manual | Independently verified overlay-complete. CodeBuild `3349a41d-c115-4867-9755-53ff88a4d6ec` **SUCCEEDED** 01:33–01:34 UTC. Archive checksum OK; completed marker matches manifest; six members; source `cxwwekdzkkjjbiyofrov`; digest `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`; 42 rows; `ledger_policy=current_overlay_baseline`; `migration_aligned=true`; head `20261017114946\|get_help_legacy_country_match_prod_v1`; one quoted PostgreSQL 17 COPY. Previous marker `20261229T213916Z` age 14024s (3.90h); `previous_backup_gap_over_rpo=false`. |
| `20261230T033845Z` | EventBridge completed marker | Recorded separately. Object `completed/20261230T033845Z.json` LastModified 03:39:15Z. Newest-first CodeBuild listing is consistent with `45f326f5-d289-48e8-8fd1-106da7d00e7d`. **Not** independently archive-checksum-verified here: the scheduled helper scored only the latest marker. Not a recovered-state PASS. |
| `20261230T063910Z` | EventBridge scheduled | Independently verified **PASS** (`pass=true`) at 08:05 UTC. Completed LastModified 06:39:41Z; `created_at_utc=2026-12-30T06:39:10Z`. Newest-first CodeBuild listing is consistent with `a2b6a4bd-764a-493f-ab3d-fe62ac6da058`. Same overlay digest, 42 rows, `migration_aligned=true`, Production source, live pin `0ae62cde`. `previous_backup_age_seconds=10778` (~2.99h) versus the 03:38 completed marker; `previous_backup_gap_over_rpo=false`. |

**RPO (corrected):** 01:33:39 → 03:38:45 ≈ 2.08h; 03:38:45 → 06:39:10 = 10778s (2.99h). **No 4h RPO breach.** An earlier reading that skipped the 03:38 completed marker and treated 01:33→06:39 as a 5.09h gap was wrong. The scheduled helper listed only `sort_by(Contents,&LastModified)[-1]`.

The 00:38 UTC scheduled build `aa52c7a1-8a5c-43ad-bac4-37f8a6ac80b7`
**FAILED** (quoted pg_dump 17 COPY vs the previous unquoted classifier). That
classifier gap is closed in source by PR #682. This source PR additionally
rejects multiple `schema_migrations` COPY blocks, including unexpected
blocks after a valid ledger.

Step 22B restore must not start until the owner-approval asks at the end of
this file are accepted. The overlay-complete scheduled-backup wait is
**PASS**. Restore is still not authorised.

Related: `docs/admin/step-22b-recovery-rehearsal.md` (runbook),
`scripts/recovery/step-22b-preflight.sh` (read-only CloudShell preflight),
`scripts/recovery/restore-prod-backup-to-sandbox.sh` (CloudShell restore),
`.github/workflows/prod-db-restore-rehearsal.yml` (hosted restore **disabled**).

## Recommendation

**Create a new empty throwaway project in a dedicated owner/recovery-only
organisation (or an independently verified project-scoped access boundary).
Do not reactivate `ProfileRelaunch-Restore` (`mguynvowyhupycznwbyd`).
Do not place the restore project in the DEV organisation solely because
create cost there is $0.**

| Option | Verdict |
| --- | --- |
| Existing `mguynvowyhupycznwbyd` (INACTIVE, eu-west-1, DEV org) | **Reject** as Step 22B target. Leave paused. |
| New empty project in DEV org `mxxxjkofzprqmvzjuzht` because `get_cost` is $0 | **Reject** as placement. The quote is not an access boundary. |
| New empty project in a dedicated recovery-only organisation, eu-west-2, with least-privilege confirmed before provision | **Recommended** |
| New empty project in DEV org only after an independently verified project-scoped access boundary (DEV MCP/management credential cannot reach restored Auth/case records) | Acceptable **only** if that boundary is evidenced in writing before provision |

### Why not the existing project

Live MCP inventory 29 December 2026 (DEV org `mxxxjkofzprqmvzjuzht` only;
Production is a different organisation and is not visible here):

| Project | Ref | Region | Status |
| --- | --- | --- | --- |
| profilerelaunch-clean-dev | `zxrpyhqjlkkyjphctiam` | eu-west-2 | ACTIVE_HEALTHY |
| profilerelaunch-dev | `rmzozuiamjcclvtgutgd` | eu-west-2 | ACTIVE_HEALTHY |
| ProfileRelaunch-Restore | `mguynvowyhupycznwbyd` | eu-west-1 | **INACTIVE** |

1. The 11 October 2026 rehearsal restored Production into this project (102
   public tables, 1 Auth user). Pause does not wipe that copy. Resume would
   present a **non-empty** destination. The restore script refuses any
   non-empty target and forbids overwrite.
2. Source already refuse-lists this ref. Matching it does not re-enable
   hosted restore (`APPROVED_RESTORE_PROJECT_REF` / empty
   `EXPECTED_TARGET_PROJECT_REF`).
3. Region `eu-west-1` while the backup bucket, CloudShell, DEV, and evidence
   buckets are `eu-west-2`.
4. It lives in the **DEV organisation**. Production data must not be resumed
   onto a paused DEV-org project that already holds an old Production copy.
5. Resume cost would be spent on a target the empty-check would then reject.

Leave `mguynvowyhupycznwbyd` paused. Delete it only as a later, separately
approved cleanup of residual Production data, not as a Step 22B
prerequisite.

### Production data access boundary

The DEV organisation-wide MCP/management credential already lists every
project in `ProfileRelaunch-Dev`. A new project in that org does **not** by
itself prevent DEV credentials or DEV operators from reaching restored
Production Auth users and case records.

Required before any provision:

1. Owner creates (or names) a **dedicated recovery-only organisation** that
   this DEV MCP token cannot list, **or** documents an independently
   verified project-scoped access boundary (scoped token / membership) that
   excludes DEV operators and the current MCP credential.
2. Least-privilege confirmation: who can list the org, who can open the
   project, who can obtain the database password, and that Vercel/GitHub
   Actions cannot. Record names, not secrets.
3. Fresh **non-binding** `get_cost` for **that** organisation id. Do not
   reuse the DEV-org $0 quote as approval to put Production data there.

This environment's MCP credential currently sees **one** organisation:
`ProfileRelaunch-Dev` (`mxxxjkofzprqmvzjuzht`, plan **Free**). No dedicated
recovery organisation is visible here, so MCP `get_cost` cannot bind a
dedicated-org figure until the owner creates that organisation and supplies
its id. Public-list estimate for that missing org is in the cost table
below; it is non-binding.

Do not create the organisation or project in this preparation. Do not
provision, purchase, or confirm a hosted project from this environment.
This pin PR records an owner-provisioned target; it does not restore.

### Approved restore target (pinned in source; restore not executed)

Owner-provisioned. Hard-pinned in `scripts/recovery/restore-prod-backup-to-sandbox.sh`.
Not Production, not either DEV project, not `mguynvowyhupycznwbyd`.
Previous owner-approved Recovery project `wuruhkqptsrovzjrygkq` was
permanently deleted (30 Dec 2026). Keep that ref in historical evidence
and on the refused-target list; do not retarget it.

| Field | Value |
| --- | --- |
| Name | `ProfileRelaunch-Restore-22B` |
| Project ref | `mwslcylayvqjiwdldwos` |
| Organisation | `ProfileRelaunch-Recovery` |
| Region | **eu-west-2** |
| Plan | Free |
| PostgreSQL | **17** (client 17.x required; empty-check `postgres\|17\|0\|0\|0\|false`) |
| Hosted restore | `.github/workflows/prod-db-restore-rehearsal.yml` `EXPECTED_TARGET_PROJECT_REF` remains `""` |
| Health (owner-reported, 30 Dec 2026) | Healthy; public schema empty; zero Auth users; Data API disabled; signup disabled; localhost-only redirects |

- No custom domain, no Cron, no Auth Site URL on `profilerelaunch.com` /
  `telloya.com`, no SMTP, no third-party secrets, Data API disabled
- Confirm empty immediately before restore: 0 public tables, 0 Auth users,
  0 Storage objects, no `supabase_migrations.schema_migrations`

## Estimated cost (quoted, not incurred)

Non-binding. Nothing below authorises provision. MCP `get_cost` is org-specific
and can bind a dedicated recovery organisation only after that org exists.

**Dedicated restricted recovery cell (recommended placement):** new organisation
with **owner-only** membership (no DEV operators, no current DEV MCP token),
one empty eu-west-2 project, hours-long rehearsal then pause/delete.

| Item | Estimate | Source | Notes |
| --- | --- | --- | --- |
| Same cell in DEV org `mxxxjkofzprqmvzjuzht` | **$0 / month** | MCP `get_cost` type=project, 29 Dec 2026 (re-quoted); org plan **Free** | **Not a placement approval.** DEV MCP already lists every project in this org. |
| Dedicated recovery org, **Free** plan, owner-only | **$0 / month** public list | supabase.com/pricing and org-based billing (docs updated 18 Dec 2026). Free: $0, two active projects across Owner/Admin orgs, paused projects excluded, pause after 1 week idle, 500 MB database / 1 GB Storage included | **Preferred rehearsal spend** if membership is restricted to the owner. MCP `get_cost` still required on the new org id before provision. Free does **not** by itself provide Team-plan project-scoped tokens; restriction is membership. |
| Dedicated recovery org, **Pro** plan | **$25 / month** public list org fee | supabase.com/pricing Pro $25. Example invoice on that page: $25 plan + compute − $10 compute credit | Use if Free 500 MB database cannot restore the dump. Spend cap on by default. Not required solely for access isolation. |
| Dedicated recovery org, **Team** plan | **$599 / month** public list | supabase.com/pricing Team $599; docs list project-scoped and read-only access | **Not required** for this rehearsal if the org has no DEV members and the DEV MCP token is never added. Do not buy Team only to obtain scoping. |
| Resume of `mguynvowyhupycznwbyd` | Avoid | Would bill while ACTIVE and still fail the empty-target check | Leave paused. |
| New S3 bucket + PutObject role for inventory-only | **Do not create** | — | Inventory does not need a destination bucket. |
| Inventory LIST on existing Production evidence | Cents | eu-west-2 S3 LIST ~$0.0053 / 1,000 requests (public list); IAM free | Operator-only `s3:ListBucket`. No `s3:GetObject`. |
| GuardDuty on a throwaway bucket | **Do not enable** | — | No throwaway bucket in the default plan. |
| Isolated byte-recovery copy (later, if approved) | ~$0.024 / GB-month + PUT/GET | eu-west-2 S3 Standard public list; quote after inventory object count | Separate plan. No byte clone now. |
| CloudShell / CodeBuild / EventBridge | $0 incremental | Existing backup path | Restore is CloudShell, read-only S3 on the backup bucket. |

October 11 restored a Production dump in 61 seconds on a Free-plan project;
that suggests Free disk is likely enough for the logical restore, but it is
**not** this rehearsal's RTO and does not skip the post-org `get_cost`. Do
not purchase Pro, Team, a payment method, or a paid add-on unless that later
bound quote shows Free cannot restore the dump.

## Isolation design

Treat the restore project as **Production data in a disposable cell**.

| Boundary | Required setting |
| --- | --- |
| Supabase org | Dedicated recovery-only org, or independently verified project-scoped access. DEV org is not approved by the $0 quote. |
| Supabase project | Only `mwslcylayvqjiwdldwos`. Never DEV `zxrpyhqjlkkyjphctiam` / `rmzozuiamjcclvtgutgd`, never Production `cxwwekdzkkjjbiyofrov`, never inactive `mguynvowyhupycznwbyd`, never deleted `wuruhkqptsrovzjrygkq`. |
| Vercel | **No** project, Preview, or Production env var points at the restore URL or service role. |
| Auth | Site URL `http://127.0.0.1:9` (or leave default localhost). Redirect URLs empty. Sign-ups disabled. Confirm **before and after** restore: no SMTP, no Auth hooks, no Production/DEV redirect allowlist, sign-in delivery inhibited. |
| Email | No custom SMTP. Do not put Resend keys on this project. |
| Stripe | No Stripe keys, webhooks, or Cron. `STRIPE_LIVE_ACTIVATION` unset. |
| Retell / telephony | No Retell keys, numbers, or webhooks. DEV workspace `org_uHC8IrjtrZ0Xk4Dl` and Production workspace `org_ac0HdsWQidq2UTNC` stay unbound to this project. |
| Workers | No GitHub workflow_dispatch against this ref. No `COMMUNICATIONS_SEND_ENABLED`, `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`, Guard automation flags. |
| Database-side | Before and after restore: no `pg_cron` jobs enabled, no `pg_net` / http triggers, no Database Webhooks, no Edge Functions, no Realtime connected clients. Review the dump privately for executable side effects and embedded secrets **before** restore. Do not paste dump contents. |
| Network | Operator-only CloudShell. No public app. Restore DB URL is never stored in GitHub secrets. |
| AWS evidence | **No new bucket for inventory-only.** Do not reuse Production or DEV evidence buckets as write targets. |
| GitHub restore workflow | Keep `EXPECTED_TARGET_PROJECT_REF: ""`. First rehearsal is CloudShell, not Actions. |
| Source pin | `PINNED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos` (`ProfileRelaunch-Restore-22B`, org `ProfileRelaunch-Recovery`). `APPROVED_RESTORE_PROJECT_REF` must equal that constant and is **not** a sufficient control alone. Deleted previous pin `wuruhkqptsrovzjrygkq` is denylisted. |
| Pooler hostname | `aws-[0-9]+-eu-west-2.pooler.supabase.com`, `PGSSLMODE=verify-full`, TLS `starttls postgres` + hostname verification with an operator-supplied official Supabase CA from **ProfileRelaunch-Restore-22B** Database Settings SSL (`STEP22B_SUPABASE_CA_FILE`). The DER SHA-256 must equal the independently verified official pin `807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa`. A subject containing "Supabase" is not proof of authenticity. Missing or mismatched fingerprints are rejected. System CA bundle is not sufficient (certificate error 19). Never disable verification or trust a cert taken from `openssl s_client -showcerts`. Denylist and empty-target check preserved. Caller must be `assumed-role/ProfileRelaunchStep22BRecoveryExecution` from the approved operator principal before any Production archive download or recovery DB contact. |

## Evidence outcomes (distinct; neither is a full PASS by itself)

Record **two** statuses. Do not collapse them.

| Outcome | What it proves | What it does not prove |
| --- | --- | --- |
| **Database restoration** | Overlay ledger, schema/RLS/grant aggregates, Auth/storage **counts**, restore script SUCCESS | Object-byte recoverability; serving the product; core-service RTO |
| **Evidence inventory** | Reference reconciliation of restored `case_document_versions` keys / `content_sha256` (where present) against a **read-only listing** of live Production evidence | Recoverability of object bytes; full core-service RTO; recovered-state PASS |

**No full Step 22B recovered-state PASS from inventory.** Inventory against
live S3 is reference reconciliation only.

- If restored `storage.objects` count is **0** and the listing is empty:
  demonstrate zero via aggregates; label evidence-byte checks
  `NOT_APPLICABLE`.
- If the inventory is **nonempty**: database restoration may still
  `VERIFIED` on ledger/aggregates; evidence-bytes stay `NOT_VERIFIED`.
  Prepare the separately approved byte-recovery plan below. Do **not**
  copy bytes now.
- A missing or failed listing is `BLOCKED`, not a pass.
- A `BLOCKED` inventory is **never** a full RTO PASS.

### Inventory-only access (default; no unused bucket)

Do **not** provision a throwaway evidence bucket or a `PutObject` role for
this rehearsal. There is no destination for bytes.

Operator-only CloudShell in account `337909767363`:

- **Refuse `iam:root`.** Preflight and restore fail closed if the caller ARN
  is `arn:aws:iam::337909767363:root`.
- Dedicated role (source only, **not created by this PR**):
  `infra/aws/step-22b-recovery-execution-role.yaml` →
  `ProfileRelaunchStep22BRecoveryExecution`. After **separate IAM approval**,
  create the role and assume it from a non-root session. Do not apply the
  template until that approval exists.
- Backup: `s3:ListBucket` + `s3:GetObject` on
  `profilerelaunch-prod-db-backups-euw2-20261005` `backups/` and `completed/`
  only. Backup Put/Delete denied.
- Evidence: `s3:ListBucket` on
  `profilerelaunch-evidence-prod-euw2-337909767363` prefix `cases/` only.
  Unconditional explicit **Deny** of Get/Head/Put/Delete (and versioned
  equivalents) on evidence objects.
- IAM `simulate-principal-policy` is **SIMULATION_ONLY**, not effective
  least-privilege proof. Effective inventory-only stays **REVIEW_REQUIRED**
  until independently evidenced (identity documents, ListBucket KeyCount,
  plus resource/session/SCP/access-point review). Never Get/Head/Put/Delete
  objects to test permissions.
- **No** Vercel OIDC, **no** write on Production or DEV evidence.

If listing IAM does not already exist, add that **list-only** operator role
in a separately approved AWS change — still no bucket create.

### Byte-recovery / hash validation (prepared, not approved, not executed)

Use only if inventory is nonempty **and** the owner later approves this
stream. No byte clone now.

| Item | Plan (later) |
| --- | --- |
| Recovery source | Versioned objects in Production evidence bucket (current version unless a named version id is approved). Not the logical SQL dump (it has no bytes). |
| Destination | New throwaway bucket `profilerelaunch-evidence-restore-22b-euw2-337909767363` created only in that later stream; AES256, BucketOwnerEnforced, public-access block, versioning, deny insecure transport, 7-day expire, delete after closeout including **all object versions and delete markers**. No GuardDuty unless a later quote requires scan. |
| Scope | Smallest set that proves required recovery (hash match on a reviewed sample or on all keys if the owner requires full). |
| Read / scan | Operator-only GetObject into the throwaway bucket; quarantine prefix; no Vercel OIDC; no public ACL. Compare `content_sha256` / ETag. |
| Cost / retention | Quote GET/PUT + storage + optional malware plan **after** object count is known from inventory. Retain ≤ 7 days then destroy versions and the bucket. |
| Result labels | Byte recoverability `VERIFIED` / `PARTIALLY_VERIFIED` / `BLOCKED` — still distinct from database restoration and from full service RTO. |

## Restore validation and data integrity

Restore is **not** authorised by this document. Sequence after overlay
backup acceptance, org/cost/least-privilege approval, and this pin PR:

1. This source PR **hard-pins** `mwslcylayvqjiwdldwos` in
   `scripts/recovery/restore-prod-backup-to-sandbox.sh` (constant
   `PINNED_RESTORE_PROJECT_REF`, not only
   `APPROVED_RESTORE_PROJECT_REF`). Pooler regex is **eu-west-2**.
   `PGSSLMODE=verify-full` with `STEP22B_SUPABASE_CA_FILE`. Denylist
   (`cxwwekdzkkjjbiyofrov`, `zxrpyhqjlkkyjphctiam`, `rmzozuiamjcclvtgutgd`,
   `mguynvowyhupycznwbyd`, deleted previous pin `wuruhkqptsrovzjrygkq`)
   and empty-target check `postgres|17|0|0|0|false` are preserved. Do
   **not** set `.github/workflows/prod-db-restore-rehearsal.yml`
   `EXPECTED_TARGET_PROJECT_REF`; it remains `""`.
2. Private dump review (CloudShell, not chat): `roles.sql` / `schema.sql`
   for triggers, `pg_cron`, `pg_net`, http, Database Webhooks, extensions,
   and secret-shaped literals. Overlay source comparison classifies
   `CREATE TRIGGER … EXECUTE FUNCTION` against the 42-row overlay catalog
   (97 trigger function identities; 0 overlay `CREATE FUNCTION` bodies with
   plpgsql `EXECUTE`). Apply-time `DO $$` blocks are not expected in the
   dump. Unmatched trigger functions and plpgsql `EXECUTE` stay **BLOCKED**.
   Constraint triggers, `REFERENCING`, `FROM`-referenced tables, and
   `INITIALLY IMMEDIATE`/`DEFERRED` stay **BLOCKED** for manual review.
   Do not blanket-allowlist dynamic SQL. If plpgsql `EXECUTE` remains, run
   `scripts/recovery/review-backup-sql-local.py` on CloudShell only (hashes
   and function identities; never paste dump SQL). If `roles.sql` is no
   longer 15 lines, **stop** for a reviewed workaround. Do not improvise.
3. Backup ID must be the **latest independently verified eligible**
   overlay-complete completed marker **at rehearsal execution time** (not
   `20261011T183908Z`, not a 41-row historical archive). Last independently
   archive-verified recovery point is `20261230T063910Z`; re-list `completed/`
   immediately before restore and use a newer overlay-complete marker if one
   exists.
4. Script checks: account `337909767363`, PostgreSQL 17 client, archive
   SHA-256, completed marker = manifest, six members, `history_data.sql`
   COPY digest `4d5649d3…`, source `cxwwekdzkkjjbiyofrov`.
5. Inhibition **before** restore (Auth delivery/sign-in, SMTP, hooks,
   Cron, extensions as above) **and** re-check **after** restore (restored
   rows may re-enable database-side side effects).
6. Operator types `RESTORE <pinned-ref>`.
7. Transaction 1: roles + neutralize destination `ALTER DEFAULT PRIVILEGES`
   for restore creator `postgres` in `public`/`admin_private` **and** postgres
   global defaults (`defaclnamespace=0`) via
   `scripts/recovery/neutralize-restore-default-acls.sql` + schema + data.
   Reset dest extras relative to acldefault: REVOKE PUBLIC and Data API roles
   only. Never REVOKE ALL FROM the postgres owner/grantor just to erase a
   catalog row; dump replay keeps owner grants. Empty dest `{}` rows stay
   visible. Global defaults are additive: neutralizing Data API globals is
   required so public CREATE does not inherit dest grants, and it also changes
   postgres-created objects in schemas with no schema-specific default.
   Schema-specific managed defaults (`postgres` IN SCHEMA `auth`,
   `supabase_admin` anywhere) are not modified. Do not claim managed schemas
   are universally unaffected. Dump SQL inspection is diagnostic only. A live
   catalog match is `LIVE_BASELINE_MATCH_ONLY`. Archive-bound fidelity for
   `20261230T183912Z` stays REVIEW_REQUIRED until CloudShell
   `step-22b-operator.sh archive-review` completes a read-only SHA-bound dump
   ACL-effect review (redacted JSON; fail closed on unsupported statements).
   The committed identity pin is not PASS.
   Transaction 2: migration history. Do not retry a half-applied restore.
   Do not restore again without owner approval. The replacement restore of
   `20261230T183912Z` applied neutralization before schema.
8. Post-restore aggregates only (no row dumps, no emails, no tokens):

| Check | Pass condition |
| --- | --- |
| `schema_migrations` count | 42 |
| Latest | `20261017114946\|get_help_legacy_country_match_prod_v1` |
| Previous canonical | `20261014170000` |
| `20261223232003` | absent |
| Ledger digest | `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2` |
| Public tables vs RLS-enabled public tables | counts equal |
| Admin RPC execute | `service_role` on every public `admin_*` function except exact `admin_identity_id_v1()` (must not gain EXECUTE) |
| PUBLIC EXECUTE on public-schema functions (`aclexplode`) | 0 (exposed RPCs). Do not treat `admin_private` NULL-ACL invoker PUBLIC EXECUTE via `acldefault('f')` as the same metric |
| Private `admin_private` NULL-ACL invoker identities | Exact digest `177e7b3dde0d79a26d3d7382c59ff6cd`; not a count whitelist of 155. Zero effective anon/authenticated access (schema USAGE **and** function EXECUTE) |
| Direct anon/authenticated EXECUTE on public functions | 0 |
| Direct anon/authenticated DML on public tables | 0 |
| Direct anon/authenticated privileges on public sequences | 0 |
| Postgres application default ACLs | Live catalog match vs `scripts/recovery/restore-acl-default-baseline.json` scores `LIVE_BASELINE_MATCH_ONLY` (24 entries: 12 owner, 12 Data API table leftovers including TRUNCATE/REFERENCES/TRIGGER/MAINTAIN). Dump SQL heuristic and `--sql`/`--dir` fixtures are diagnostic only. Issue #672 records operator archive-review PASS for `20261230T183912Z` (`review_mode=verified_archive`, six scoped statements). Combined validate then scored `backup_bound_fidelity=PASS`. `restore-acl-archive-review.json` remains an identity pin with `acl_effect_reviewed=false`, not auto-ingested PASS. Default leftovers remain outstanding Production security residual Gate B G-B15. Recovery existing-table non-DML count 0 is not live Production proof. |
| Auth users | count only |
| Storage.objects | count only (logical backup has no evidence bytes) |
| Evidence inventory | distinct status; nonempty does not yield recovered-state PASS |
| Overlay functions | optional: compare `prosrc` SHA-256 to the 29 December hosted pins; do not invoke |

`validateProductionBaseline` against the transcribed ledger. `clean` does
not authorise a Production apply.

## CloudShell preflight (read-only; does not restore)

Operator CloudShell, account `337909767363`, region `eu-west-2`. PostgreSQL
17 client required. Do **not** run the restore script until restore is
separately approved. Do not `start-build`, update the backup stack, write
SQL, read evidence object bytes, or paste dump SQL.

`scripts/recovery/step-22b-preflight.sh` selects the latest eligible
overlay-complete Production backup, verifies checksum, manifest, 42-row
ledger digest `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`
and RPO versus rehearsal T0 (≤ 4 hours), inspects dump SQL privately with
`scripts/recovery/inspect-backup-sql.py`
(redacted findings only; fail closed on unreviewed outbound calls, scheduled
jobs and provider secrets), verifies recovery project
`mwslcylayvqjiwdldwos`, TLS endpoint identity (`-starttls postgres`,
`-verify_hostname`, operator-supplied official Supabase CA,
`PGSSLMODE=verify-full`), empty PostgreSQL 17 target
`postgres|17|0|0|0|false`, and inventory-only evidence IAM. `iam:root` is
refused. IAM simulator results are labelled `SIMULATION_ONLY` and are not
effective least-privilege proof. Identity-policy unconditional explicit deny
plus ListBucket is `REVIEW_REQUIRED`, not PASS: resource/session/SCP/access-point
grants are unproven and need a separately evidenced restricted principal
(`ProfileRelaunchStep22BRecoveryExecution` after separate IAM approval). No
evidence object Get/Head/Put/Delete. It prints one consolidated **PASS** /
**BLOCKED** report. **BLOCKED** is a valid preflight result. It is not a
restore and not a recovered-state PASS.

Eligible restore identity: `source_project_ref=cxwwekdzkkjjbiyofrov`,
digest `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`,
42 rows, `migration_aligned=true`, `previous_backup_gap_over_rpo=false`.
Last independently archive-verified backup is `20261230T063910Z`. The
script uses that ID **or a newer overlay-complete completed marker** at
execution time.

### One copy-paste CloudShell command

Paste the whole block. It does not restore. T0 is “now” (preparation
rehearsal, no write-freeze). The script then prompts for the Session pooler
hostname of `ProfileRelaunch-Restore-22B` and the database password (hidden;
SELECT empty-check only).

Use the operator wrapper after this pin PR merges to `develop`. Exact
copy-paste blocks (preflight, restore, validate) are in
`docs/admin/step-22b-operator-runbook.md`. Do not restore from this plan.

```bash
set -euo pipefail
cd ~
if [[ ! -d reputedefend-web/.git ]]; then git clone https://github.com/NabarunDas/reputedefend-web.git reputedefend-web; fi
cd reputedefend-web
git fetch origin develop
export STEP22B_REVIEWED_COMMIT=<REVIEWED_FULL_COMMIT_SHA>
git checkout --detach "$STEP22B_REVIEWED_COMMIT"
git rev-parse HEAD
git status --porcelain
# Caller must be assumed-role/ProfileRelaunchStep22BRecoveryExecution from the
# approved operator principal. iam:root and CloudShellRole are refused before
# any Production archive download.
# Download the official SSL certificate from ProfileRelaunch-Restore-22B
# (mwslcylayvqjiwdldwos) Database Settings → SSL. Do not use s_client -showcerts.
export STEP22B_SUPABASE_CA_FILE="$HOME/prod-ca-2021.crt"
export STEP22B_EXPECTED_SUPABASE_CA_SHA256=807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa
bash scripts/recovery/step-22b-operator.sh preflight
```

The wrapper sets `APPROVED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos` and
`STEP22B_REHEARSAL_T0` at execution. Deleted previous pin
`wuruhkqptsrovzjrygkq` is refused. Paste the redacted
**OVERALL** line plus gate names and `tls_ca_sha256` into #672. Do not paste
dump SQL, passwords, pooler hostnames, CA files, or evidence object keys.

Trigger inspection canonicalises equivalent `OR` event order (`INSERT`,
`DELETE`, `UPDATE`, `TRUNCATE`) and independently verified pg_dump
`WHEN` deparse for overlay `IS DISTINCT FROM` / `AND` / `OR` expressions.
`IN` → `ANY (ARRAY[...::text])` is only the independently verified
text-typed `cases_revoke_case_access` / `NEW.status IN ('CLOSED','CANCELLED')`
expression. `UPDATE OF` column sets stay distinct from `UPDATE`. Unknown
WHEN expressions and unverified column types are not rewritten.

If `sql_inspection` is BLOCKED with `dynamic_execute` / unmatched trigger
functions, on CloudShell only:

```bash
python3 scripts/recovery/review-backup-sql-local.py --archive "$HOME/private-extract-do-not-commit.tar.gz"
python3 scripts/recovery/review-trigger-definitions-local.py --archive "$HOME/private-extract-do-not-commit.tar.gz"
```

Those print MATCH/MISMATCH hashes, trigger identities, and mismatch
categories. They never print dump SQL. Format candidates
(`format_schema_qualification`) are **not** an allowlist and **not** a
restore authorisation. `when_expression_unverified` and `dump_only` stay
BLOCKED until independently reviewed.

If `s3_inventory_iam_simulation` is BLOCKED with `list-not-allowed`, on
CloudShell only, already assumed as `ProfileRelaunchStep22BRecoveryExecution`:

```bash
python3 scripts/recovery/diagnose-iam-simulation-local.py
```

That runs one `SimulatePrincipalPolicy` action/resource pair at a time and
reports `EvalDecision`, matched statement SIDs, and `MissingContextValues`.
It does not GetObject, change IAM, or treat simulation as effective
inventory-only proof.

Archive-bound default-ACL review (read-only; does not restore or contact the
recovery database). Bind source first, then:

```bash
bash scripts/recovery/step-22b-operator.sh archive-review
```

Pinned to backup `20261230T183912Z` / SHA-256 `f98dbd19…` / restore source
`012d69ea`. Output is redacted JSON. Unsupported `ALTER DEFAULT PRIVILEGES`
fails closed. Do not paste dump SQL.

When restore is separately approved (still CloudShell, not Actions). Use the
preflight `bound_backup_id`, `bound_archive_sha256`, and `bound_source_commit`.
Detached checkout must be clean (`git status --porcelain` empty on recovery
scripts). Verify `git rev-parse HEAD` and `git status` manually. Do not skip
those checks:

```bash
export STEP22B_APPROVED_BACKUP_ID=<bound_backup_id from reviewed preflight>
export STEP22B_APPROVED_ARCHIVE_SHA256=<bound_archive_sha256 from reviewed preflight>
export STEP22B_APPROVED_SOURCE_COMMIT=<bound_source_commit from reviewed preflight>
bash scripts/recovery/step-22b-operator.sh restore
# Type: RESTORE mwslcylayvqjiwdldwos
# Pooler host must match aws-[0-9]+-eu-west-2.pooler.supabase.com
```

## RPO / RTO measurement

Launch objectives remain RPO ≤ 4 hours and core-service RTO ≤ 4 hours.
Clocks below are **not interchangeable**.

| Clock | Start | Stop | Use |
| --- | --- | --- | --- |
| **RPO** | Backup `created_at_utc` (recoverable point) | Rehearsal **reference incident time** (declared T0; write-freeze if this were cutover). **Not** validation-finish time | Compare gap to ≤ 4 hours |
| **Backup age at validation** | Same `created_at_utc` | Operator finishes validation | Record separately; useful, not the RPO definition |
| **Database restore duration** | Operator starts the CloudShell restore script | Script SUCCESS + ledger checks | Database-only; contributes to RTO, is not full service RTO |
| **Total exercise duration** | First approved provisioning/readiness action for this rehearsal | Last recorded check (including inventory) | Operational elapsed time; not automatically RTO |
| **Full service RTO** | Same incident T0 as RPO (or the approved fail-over start) | Product **and** required evidence bytes are actually available | Record **only** if service/evidence availability is demonstrated. Inventory-only or `BLOCKED` inventory is **never** a full RTO PASS |

Do not freeze Production writes for a preparation rehearsal. Use the latest
overlay-complete completed marker without changing Production. October 11's
61s is **not** this rehearsal's RTO.

## Inhibition confirmation (before and after restore)

Operator checklist, names only. Missing Vercel flags are not sufficient.

- [ ] Restore project is outside the DEV MCP/management credential, or the
      project-scoped boundary is recorded
- [ ] No Vercel env var contains the new project ref
- [ ] Restore Auth: no Production/DEV Site URL or Redirect URL; sign-ups
      disabled; no SMTP; Auth hooks empty — checked **before and after**
      restore
- [ ] Restore project has no Database Webhooks, no Cron, no Edge Functions
- [ ] After restore: `pg_cron` / `pg_net` / http triggers remain disabled
- [ ] `COMMUNICATIONS_SEND_ENABLED` unset
- [ ] `STRIPE_LIVE_ACTIVATION` unset
- [ ] `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` unset
- [ ] No Retell / telephony env on any app pointing here
- [ ] No provider secrets or callbacks on the restore project
- [ ] GitHub restore workflow still `EXPECTED_TARGET_PROJECT_REF: ""`
- [ ] Restore script constant equals the approved ref (pin PR merged)
- [ ] Inventory IAM is list-only (no `s3:GetObject` payload read) unless a
      later byte-recovery stream is approved
- [ ] No unused throwaway bucket / `PutObject` role exists from this plan

## Cleanup (after evidence is recorded)

1. Delete CloudShell temp files (script trap already removes SQL). Handle
   the 0600 diagnostic log under Production retention; do not paste it.
2. If a throwaway evidence bucket was **never** created, skip bucket
   delete. If a later byte-recovery stream created one, empty **current
   objects, all noncurrent versions, and delete markers**, then delete the
   bucket. Verify the bucket and role ARNs are gone.
3. Delete any list-only inventory policy/role created solely for this
   rehearsal, after recording that Production/DEV buckets and the backup
   stack still exist unchanged.
4. Pause, then delete, `ProfileRelaunch-Restore-22B`. Verify the dedicated
   recovery org holds no residual project (or leave the empty org for the
   owner).
5. Leave `mguynvowyhupycznwbyd` paused pending a later residual-data
   decision.
6. Do not change DEV, Production, backup stack, EventBridge schedule, or
   live account IAM beyond deleting the resources this rehearsal created.

## Execution sequence (only after this plan is approved)

| Phase | Who | Action | Stop if |
| --- | --- | --- | --- |
| 0 | Scheduled backup acceptance **PASS** | Independently verified overlay-complete `20261230T063910Z`; manual `20261230T013339Z` remains a recovery point; 03:38 completed marker `20261230T033845Z` recorded separately; RPO gaps under 4h | Manifest lacks 42-row overlay digest |
| 1 | Owner | Approve this plan, including **dedicated recovery org** (or evidenced project-scoped boundary) and **inventory-only / no unused bucket** | DEV-org placement chosen only because $0; cost or boundary rejected |
| 2 | Owner | Create dedicated recovery org if needed; fresh `get_cost` on **that** id; confirm least-privilege | Quote missing; DEV MCP can still list the new org |
| 3 | Owner | Create empty eu-west-2 project; record ref; do not attach Vercel | Project not empty or wrong org/region |
| 4 | Restore-ref pin PR | Historical: first hard-pin `wuruhkqptsrovzjrygkq`. That project was later permanently deleted and is now denylisted. Replacement pin is `mwslcylayvqjiwdldwos`; eu-west-2 pooler; TLS; denylist + empty-check preserved; GitHub `EXPECTED_TARGET_PROJECT_REF` remains `""` | Env-only pin; eu-west-1 pooler; hosted workflow enabled |
| 4b | Operator CloudShell | Run `scripts/recovery/step-22b-preflight.sh` (one copy-paste command). Record PASS or BLOCKED. Do not restore. | Unreviewed SQL findings; RPO > 4h vs T0; non-empty target; GetObject allowed on evidence |
| 5 | Operator CloudShell | After a **PASS** preflight and separate restore approval: private dump already reviewed by the preflight, then restore with the pinned script | Empty-check fail; overlay digest fail; roles.sql shape change; executable side effects unreviewed |
| 6 | Operator | Aggregates, inventory listing, RPO vs T0, restore duration, inhibition re-check | Any outbound path found; inventory treated as full PASS |
| 7 | Operator | Fill the evidence table in `step-22b-recovery-rehearsal.md`; comment on #672 | Secrets or dump SQL in the comment; single PASS covering bytes + RTO |
| 8 | Operator | Cleanup of **newly created** resources only; verify deletion including versions | Production or DEV resources in the delete list |

## Abort / forward-fix / restore-Production

Unchanged from `docs/admin/step-22b-recovery-rehearsal.md`. Restore-Production
is recorded, not armed. This rehearsal is not a Production apply.

## Owner approval asks

Approve or reject each line:

1. **Reject** `mguynvowyhupycznwbyd` as the Step 22B target; leave it paused
   pending separately approved retention cleanup.
2. **Place** `ProfileRelaunch-Restore-22B` in a dedicated recovery-only
   organisation (or an independently verified project-scoped access
   boundary). Do **not** approve DEV-org placement solely because
   `get_cost` is $0/month.
3. **Quote** `get_cost` on that recovery organisation before provision;
   confirm least-privilege (DEV MCP/operators cannot read restored
   Production Auth/case records).
4. Evidence: **inventory-only** now; **no** unused throwaway bucket or
   `PutObject` role; nonempty inventory does **not** yield recovered-state
   PASS and requires a later approved byte-recovery plan. **No byte clone
   now.**
5. Restore only with the source-pinned ref `mwslcylayvqjiwdldwos` (env var
   alone is insufficient), eu-west-2 pooler + TLS, denylist and empty-check
   preserved. Deleted previous pin `wuruhkqptsrovzjrygkq` is refused. First
   restore of this replacement project: **CloudShell**. Use the latest
   independently verified overlay-complete backup at execution time.
   `EXPECTED_TARGET_PROJECT_REF` remains `""`. Do **not** restore until
   separately approved.
6. Do **not** modify DEV, Production SQL, backup schedule, or `main`.

Until those are approved, nothing in this file is authorised to provision or
restore.
