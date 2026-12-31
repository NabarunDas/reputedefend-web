# Step 22B — repeatable CloudShell operator runbook

This is the source-controlled procedure for ProfileRelaunch disaster recovery
rehearsal. It does not authorise Production SQL, a live cutover, a new backup,
provider activation or a restore. Each actual restore and cleanup needs separate
owner approval. Never use Production or DEV as the destination.

## Current exercise (30 Dec 2026) — replacement restore

Owner-approved isolated restore to `ProfileRelaunch-Restore-22B`
(`mwslcylayvqjiwdldwos`) from pinned source
`012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d` (#691, includes #690). Do **not**
modify Production, DEV, or the restored sandbox. Do **not** restore again.

- Approved backup: `20261230T183912Z`; archive checksum
  `f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1`.
- Production 42-row overlay digest
  `4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2`.
- RPO at T0: 524 seconds (8 minutes 44 seconds), within 14400s.
- Restore script reported **SUCCESS in 41 seconds**: 102 public tables, 102
  with RLS, 1 Auth user, 0 storage metadata, 42 migrations and matching ledger.
  ACL neutralisation applied in the same transaction before schema; known
  managed-role grant omission only. TLS verify-full, PostgreSQL 17.12.
- Isolated logical database recovery **VERIFIED** (issue #672, 30 Dec 2026).
  Do **not** restore again.
- Post-restore validate on reviewed develop `b687992807a6d74cccfbb6577af22f39558d807c`
  with saved verified-archive evidence: `database_automatic_checks=PASS`,
  `restored_ledger=PASS`, `private_invoker.status=PASS` (digest
  `177e7b3dde0d79a26d3d7382c59ff6cd`), `default_acl.backup_bound_fidelity=PASS`.
  91 admin RPCs, 0 anon/authenticated effective RPC access, 0 unexpected ACL
  grantees, correct `admin_identity_id_v1` service_role exception, 0 direct
  Data API function/table/sequence grants, 0 forbidden default ACLs, 0
  recovery-catalog existing-table anon/auth non-DML rows, 0 cron/pg_net/HTTP
  trigger candidates. Inventory `PASS_REFERENCE_ONLY` (0 references, 0 live
  keys, bytes `NOT_APPLICABLE`). `database_writes=false`,
  `evidence_bytes_read=false`.
- Archive-bound ACL fidelity **PASS** from CloudShell
  `step-22b-operator.sh archive-review` (issue #672): `review_mode=verified_archive`,
  `archive_bytes_verified=true`, six scoped statements, forbidden/unexpected/
  missing/grant-option/unsupported all 0. DDL SHA-256 only:
  schema.sql `555a39c8b3d4107eda2e50df826a6e1d74ae48d002f26e8efc07a1960bca5158`,
  roles.sql `168a95a9c745af5ed4679751f90419ac9dc434240a213b03e32a06d5664c2308`,
  history_schema.sql `ae56295c7e66a8b46ab50df6f00cf57f7866f2478a17fbe3910d9def39e836ab`.
  Data/history_data were not extracted. The committed
  `scripts/recovery/restore-acl-archive-review.json` identity pin stays
  `acl_effect_reviewed=false` and is **not** auto-ingested as PASS.
- Non-admin **direct** PUBLIC EXECUTE and direct anon/authenticated EXECUTE
  counters were 0 on 30 Dec 2026 (issue #672). That **narrow check is PASS
  only**. Effective inherited grants and per-function RPC purpose/allowlist
  remain `REVIEW_REQUIRED`. A five-group Production/Recovery catalog match
  (admin_private explicit ACL invoker 240 PUBLIC=0; explicit ACL definer 19
  PUBLIC=0; NULL ACL invoker 155 PUBLIC=155 via `acldefault('f')`; public
  explicit ACL invoker 3 PUBLIC=0; public explicit ACL definer 196 PUBLIC=0)
  is aggregate only, not a full RPC inventory. Admin prefix 91 is live-scored.
  Do **not** whitelist a count of 155. Do **not** REVOKE or restore again.
- External inhibition remains `REVIEW_REQUIRED`. **Observed 30 Dec 2026**
  (not a future guarantee): recovery dashboard Data API disabled; sign-up /
  anonymous / sign-in providers disabled; no Auth hooks, custom SMTP or
  deployed Edge Functions; integrations are disabled Data API and Vault only;
  DEV-scoped MCP did not list the recovery ref; readable Vercel
  develop-preview `SUPABASE_URL` values were canonical DEV
  `zxrpyhqjlkkyjphctiam`. Encrypted Production/generic-preview bindings were
  **not independently verified**. Stripe/Retell/Resend recovery bindings stay
  `REVIEW_REQUIRED`, separate from G-B15, evidence bytes and RTO.
- Gate B **G-B15** remains an outstanding **hosted** Production security
  finding (default leftovers `TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN`;
  recovery existing-table metric 0 is not live Production proof). Overlay
  `20261230120000_public_table_privilege_hardening_v1.sql` is applied once to
  canonical DEV. Never replay it. It is **not** applied to hosted Production.
  Historical
  `restore-acl-default-baseline.json` for backup `20261230T183912Z` is
  unchanged. Evidence bytes and full-service RTO remain **not verified**.
  Cleanup is **not approved**. Overall `REVIEW_REQUIRED`.

### Previous exercise (30 Dec 2026, 12:39 UTC backup)

Owner/operator terminal evidence, reviewed independently. Kept as historical
record. That destination `wuruhkqptsrovzjrygkq` was later permanently deleted.

- Source/restore commit: `2d71fb7186a57023785fb4a5fae6dbe3452f835e` (#688).
- Approved backup: `20261230T123911Z` (12:39:11 UTC); archive checksum
  `a1895f187b3c7f637e44847225d65259c448d597afc58ee5db04b6e249791768`.
- T0: 15:20:24 UTC; RPO 9673 seconds (2h 41m 13s), within 14400s.
- Preflight: checksum/manifest, 42-row overlay identity, 112 reviewed SQL
  findings, TLS verify-full, PG17, isolated empty project all PASS.
- IAM simulation remains SIMULATION_ONLY. Independently reviewed actual role
  trust, all inline policies (no attachments), unconditional evidence-object
  denies, restricted LIST prefix, no bucket grants (TLS-only deny), ownership
  enforced, no regional or multi-region APs, standalone AWS account. Approved
  session did not add a session policy. Evidence LIST succeeded with KeyCount 0.
  Effective inventory-only IAM review accepted manually; no object-byte probes.
- Owner approved isolated restore with provider inhibition retained.
- Restore script reported SUCCESS in 59 seconds; public tables 102, RLS 102,
  Auth users 1, storage metadata 0, migration rows 42 and exact overlay identity.
  Main and history transactions succeeded. One known unsupported managed-role
  grant omitted in temporary copy. Original S3 archive unchanged.
- **Database restoration execution: VERIFIED.** First post-restore pass is
  **REVIEW_REQUIRED** for ACL fidelity. Independent hosted SQL (not PUBLIC
  EXECUTE) showed Production vs Recovery: PUBLIC EXECUTE 0/0; direct anon RPC
  ACL 0/91; direct authenticated RPC ACL 0/91; service_role EXECUTE 90/91;
  tables with anon/authenticated DML 0/102; sequences with anon/authenticated
  privileges 0/15. Cause: empty-Supabase `ALTER DEFAULT PRIVILEGES` at CREATE
  time; `pg_dump` emits ACLs relative to `acldefault()`, so it never REVOKE
  those destination grants. Overlay `20261004223358` only changes future
  defaults. Do not GRANT/REVOKE on the live sandbox to force PASS. Source-only
  correction is `scripts/recovery/neutralize-restore-default-acls.sql` applied
  after roles and before schema. Neutralize revokes dest Data API/PUBLIC
  defaults only; never REVOKE ALL FROM postgres owner just to drop a row.
  Post-restore scoring may report `LIVE_BASELINE_MATCH_ONLY` when restored
  defaults match
  `scripts/recovery/restore-acl-default-baseline.json` (24 entries: 12 owner
  grants, 12 Data API table leftovers). That is not backup-time proof. The
  dump SQL heuristic is diagnostic only. Backup-bound ACL fidelity for the
  replacement restore is recorded in
  `scripts/recovery/restore-acl-archive-review.json`. Do **not**
  restore again without owner approval.
- Evidence bytes and full-service RTO are **not verified**. Do not infer them
  from the 59-second database duration. Do not delete recovery resources before
  final evidence is recorded and cleanup is separately approved.

## Replacement destination (30 Dec 2026, after #690)

Owner-approved previous Recovery project `wuruhkqptsrovzjrygkq` was
**permanently deleted** and replaced. Keep that ref in the historical
exercise above and on the refused-target list. Do not retarget it.

Replacement, owner-provisioned. Restore of `20261230T183912Z` **succeeded**
in 41 seconds on this pin (RPO 8m44s). Do **not** restore again:

| Field | Value |
| --- | --- |
| Name | `ProfileRelaunch-Restore-22B` |
| Project ref | `mwslcylayvqjiwdldwos` |
| Organisation | `ProfileRelaunch-Recovery` |
| Region | eu-west-2 |
| Plan | Free |
| Health | Healthy; public schema empty; zero Auth users; Data API disabled; signup disabled; localhost-only redirects |

Active hard-pin is `PINNED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos` in
restore, preflight, operator and post-restore validation. Hosted Actions
`EXPECTED_TARGET_PROJECT_REF` remains `""`. PR #690 ACL fidelity
corrections, TLS verify-full, exact destination checks, least-privilege IAM
and fail-closed guards are unchanged. Public-schema PUBLIC EXECUTE remains
required 0; private `admin_private` NULL-ACL invoker functions are scored
against digest `177e7b3dde0d79a26d3d7382c59ff6cd` plus zero effective
unauthorised access, not a count of 155. No DEV, Production, AWS, `main` or
hosted SQL change. Do **not** restore again.

## Setup and source binding

Use the dedicated MFA console operator in eu-west-2 CloudShell, never root for
preflight, restore, validation or archive-review. Root/admin may inspect IAM separately read-only.
The operator has no permanent access key. The wrapper obtains temporary credentials
inside its own shell process, does not print them, and sets a source-pinned ref.
The operator must use the recovery project's official CA saved to
`~/prod-ca-2021.crt`; the official fingerprint is validated by the underlying scripts.
Download it from that project's Database Settings SSL panel, not from the wire.

CloudShell system packages are ephemeral between sessions. Check:

    psql --version

If the installed AL2023 client is PostgreSQL 16 (conflicting files prevent
side-by-side installation), replace it **in CloudShell only**:

    sudo dnf swap -y postgresql16 postgresql17
    hash -r
    psql --version

Expect version 17.x, and leave the session open. Stop if swap fails or the client
is another major. Do not change the deployed Supabase server version.

For each run, first independently review the exact source commit (including CI).
After the replacement-pin PR merges to `develop`, fetch that merge SHA and
detach. Replace the placeholder with the independently reviewed full SHA
before running. A clean detached checkout is mandatory. No force-reset or
unreviewed latest branch.

Download the official SSL certificate from **this** project's Database
Settings SSL panel (`mwslcylayvqjiwdldwos`), not the deleted project and
not from the wire. Save it to `~/prod-ca-2021.crt`.

If a future rehearsal creates a new database project after cleanup, a separate
source PR must re-pin the exact new approved isolated project ref and re-review
permissions; changing an environment variable alone is not enough.

### Exact CloudShell commands (do not restore again)

Preflight, restore, validate and archive-review all use the dedicated MFA
operator in eu-west-2 CloudShell. The wrapper pins
`APPROVED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos` and refuses
`wuruhkqptsrovzjrygkq`. Hosted Actions restore stays disabled.

**Bind source (required before every mode):**

```bash
cd ~/reputedefend-web
git fetch origin develop
export STEP22B_REVIEWED_COMMIT=<REVIEWED_FULL_COMMIT_SHA>
git checkout --detach "$STEP22B_REVIEWED_COMMIT"
git rev-parse HEAD
git status --porcelain
export STEP22B_SUPABASE_CA_FILE="$HOME/prod-ca-2021.crt"
psql --version
```

Expect PostgreSQL 17.x. Stop if the checkout is dirty, attached to a
branch, or not the reviewed SHA.

## 1. Read-only preflight (before an approved restore)

Does **not** restore. Does **not** write SQL.

```bash
bash scripts/recovery/step-22b-operator.sh preflight
```

Prompt for the recovery Session pooler hostname of
`ProfileRelaunch-Restore-22B` (`mwslcylayvqjiwdldwos`) from its Connect
panel and its database password. Hostname must match
`aws-[0-9]+-eu-west-2.pooler.supabase.com`. The wrapper sets T0 at
execution; the preflight selects the latest eligible completed overlay
backup. Only submit the redacted report. Reserve `bound_backup_id`,
`bound_archive_sha256`, and `bound_source_commit` exactly. Confirm
database/provider inhibition in the execution plan; manually review IAM
identity and resource controls if the report says REVIEW_REQUIRED.
Do not run the restore from a blocked preflight.

## 2. Independently approved isolated restore (write to recovery project only)

Do **not** run this block until owner restore approval. Use the same exact
reviewed preflight commit. Do not reuse old example backup IDs. Set each
from the accepted report:

```bash
export STEP22B_APPROVED_BACKUP_ID=<BOUND_BACKUP_ID>
export STEP22B_APPROVED_ARCHIVE_SHA256=<BOUND_ARCHIVE_SHA256>
export STEP22B_APPROVED_SOURCE_COMMIT=<BOUND_SOURCE_COMMIT>
bash scripts/recovery/step-22b-operator.sh restore
```

Enter recovery hostname/password; type `RESTORE mwslcylayvqjiwdldwos` only
after verifying the script names that approved recovery target. Never
confirm `RESTORE wuruhkqptsrovzjrygkq`. If any transaction fails, **do not
blindly retry**. The 0600 diagnostic log may contain private SQL and must
never be pasted into chat or issues.

## 3. Post-restore validation — read-only

Use the independently reviewed commit containing the validator (can differ
from the historical restore commit; record both). Does **not** restore.

```bash
export STEP22B_APPROVED_BACKUP_ID=20261230T183912Z
export STEP22B_APPROVED_ARCHIVE_SHA256=f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1
export STEP22B_APPROVED_SOURCE_COMMIT=012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d
bash scripts/recovery/step-22b-operator.sh validate
```

Do **not** restore again. The committed
`scripts/recovery/restore-acl-archive-review.json` is an identity pin
(`REVIEW_REQUIRED`). It is not auto-ingested as PASS.

### Archive-SHA-bound ACL-effect review (read-only; does not restore)

Reusable CloudShell command. Assumes `ProfileRelaunchStep22BRecoveryExecution`
from the dedicated MFA operator, downloads only the pinned archive, verifies
SHA-256 `f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1`,
and passes the tar.gz to `review-archive-acl.py --archive`. Python hashes
those bytes against the pin and reads only `roles.sql` / `schema.sql` /
`history_schema.sql` in memory. It never extracts `data.sql`, never accepts
an extracted-directory bypass, and prints redacted JSON. `--sql` / `--dir`
are local diagnostics and cannot emit backup-bound PASS. The command does
**not** restore, contact the recovery database, or require the CA file. Bind
source first (detached reviewed commit), then:

```bash
bash scripts/recovery/step-22b-operator.sh archive-review
```

The command is hard-pinned to backup `20261230T183912Z`, restore source
`012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d`, recovery ref
`mwslcylayvqjiwdldwos` and overlay digest `4d5649d3…`. It replays dump
`ALTER DEFAULT PRIVILEGES` GRANT/REVOKE (including ownership, `WITH GRANT
OPTION`, and unexpected privileges) against
`scripts/recovery/restore-acl-default-baseline.json`. Unsupported statements
(`ON TYPES`/`SCHEMAS`/`ROUTINES`, `GRANT OPTION FOR`, `CASCADE`, missing
`FOR ROLE`, leftover tokens, global defaults without `IN SCHEMA`, nested
comments that cannot be modelled, disallowed psql meta-commands) fail closed
as `BLOCKED`. Output is counts, identity pins, `schema_sql_sha256`,
`review_mode=verified_archive` and `archive_bytes_sha256` only. Never paste
dump SQL, credentials or personal data.

The dump SQL heuristic (`archive-review-stub`) remains diagnostic-only and
cannot claim backup-bound PASS. Caller-supplied `--sql` / `--dir` fixtures
are also diagnostic-only (`status=DIAGNOSTIC`). If the archive-review
command reports `status=PASS`, `review_mode=verified_archive`,
`archive_bytes_verified=true`, `acl_effect_reviewed=true` and
`matches_live_baseline=true`, save that JSON privately and:

```bash
export STEP22B_ARCHIVE_REVIEW_FILE=/path/to/operator-local-archive-review.json
```

Caller-populated booleans without those bindings and live
private/default/object-ACL fidelity still score `REVIEW_REQUIRED`. The
committed `restore-acl-archive-review.json` identity pin stays
`acl_effect_reviewed=false`. Operator PASS for this exercise is recorded in
issue #672 (30 Dec 2026); do not copy that private JSON into the repository.

Outstanding hosted Production residual (Gate B **G-B15**, not a restore defect):
public-table default ACL leftovers `TRUNCATE`, `REFERENCES`, `TRIGGER` and
`MAINTAIN` for `anon` / `authenticated` / `service_role`. Source overlay
`20261230120000_public_table_privilege_hardening_v1.sql` revokes those leftovers
on postgres-owned public application tables and postgres table defaults (schema
public and global), including PUBLIC, without revoking `service_role` DML,
without rewriting unrelated role memberships, and without modifying
`supabase_admin` or Supabase-managed schemas. Extension-managed tables are
skipped. Unresolved effective leftovers, including a Data API role inheriting
them from another role, fail closed. It is applied once to canonical DEV.
Never replay it. It is not applied to hosted Production from this source-only
change. Independently verified on DEV: 149 application tables retain RLS;
effective unnecessary privileges are zero for anon, authenticated and
service_role; legitimate service_role DML is unchanged. Recovery-catalog existing-table
metric `public_table_anon_or_authenticated_non_dml` was 0 and is not
independent live Production proof. Do not infer severity from the default
snapshot. Direct PUBLIC/anon/authenticated EXECUTE counters 0 is a narrow dated
check only. Historical `restore-acl-default-baseline.json` is pinned by SHA-256
and unchanged. Per-function RPC scope remains `REVIEW_REQUIRED`. Stripe/Retell/Resend recovery bindings,
encrypted Vercel Production/generic-preview URLs, evidence bytes and
full-service RTO stay separate `REVIEW_REQUIRED` / `NOT_VERIFIED` items. Historical
`restore-acl-default-baseline.json` is unchanged.

This pins the same recovery destination and TLS CA, executes queries within
read-only transactions, verifies the restored 42-row ledger including the classifier report, counts public/RLS
tables, requires all three service_role/anon/authenticated roles to exist, verifies the public `admin_*` RPC grants (owner/system ownership excluded
from explicit-grant check; remaining scope must be manually reconciled). Public
`admin_*` RPCs must grant EXECUTE to `service_role` except the exact
`public.admin_identity_id_v1()` exception, which must remain revoked from
`service_role` and must not receive additional access. Counts
direct PUBLIC EXECUTE on **public-schema** functions (exposed RPCs; required
0), exact `admin_private` NULL-ACL invoker identities (digest
`177e7b3dde0d79a26d3d7382c59ff6cd`, not a count whitelist) plus zero effective
unauthorised access (`has_schema_privilege` USAGE **and**
`has_function_privilege` EXECUTE for anon/authenticated), anon/authenticated
function ACLs, table DML, and
sequence privileges via `aclexplode` (sequence fallback `acldefault('s', ...)`,
destination default-privilege inheritance, not only PUBLIC EXECUTE), counts
visible active cron jobs and pending pg_net requests, and flags enabled direct
HTTP trigger candidates. This is not a proof of no indirect outbound function
paths or managed Auth/Vercel/Edge configuration. External inhibition remains a
manual review. The operator also compares the restored
`case_document_versions.storage_bucket/storage_key` references to a full
paginated live S3 `cases/` LIST and counts rows with `content_sha256` present.
The validator explicitly follows each S3 service continuation token, validates
page counts and truncation metadata, rejects repeated/missing tokens or keys,
and will only score a confirmed complete final page. A partial or failed LIST
never yields PASS_REFERENCE_ONLY.
No keys, personal data, dump text or evidence bytes are printed. Private
temporary files are removed on exit. A missing listing, nonzero reference
mismatch or unexpected bucket/prefix is review-required. Live S3 may have
changed since backup; do not modify either source to force a match.
No byte checksum can be verified from a LIST; nonempty inventory is
reference-only, never a byte-recovery PASS.

The report retains `external_inhibition_and_rpc_scope=REVIEW_REQUIRED` and
`full_service_rto=NOT_VERIFIED` by design. Those reusable validators do not
ingest dated #672 observations. Issue #672 (30 Dec 2026) records, as
documentation only: recovery dashboard Auth/Edge disabled or absent that
day; readable develop-preview Supabase canonical DEV; Production/generic-preview
Vercel values and Stripe/Retell/Resend recovery bindings unverified.
Direct `public_function_public_execute` and
`public_function_anon_or_authenticated` counters 0 is the narrow EXECUTE
check only — not prefix `admin_*` alone, not inherited grants, and not a
per-function allowlist. If there are any unexpected results, stop and
review. Record results in #672 before separate cleanup approval. Do not
restore again.
The offline regression suite runs as a required step in the existing GitHub
Actions verify job; it includes missing-role, missing-ledger, destination
default-ACL inheritance vs dump object ACLs (local PostgreSQL), and multi-page /
truncated-inventory fail-closed cases.

## 4. Cleanup checklist (not approved — do not execute)

Separate owner approval is required. This list does **not** authorise
deletion. Do not restore again, modify hosted Production/DEV SQL, change AWS
backup/IAM infrastructure, or merge to `main` as part of cleanup.

Before approval, confirm:

- [ ] Isolated logical restore and archive-bound ACL evidence recorded in
      issue #672 and this runbook (done 30 Dec 2026).
- [ ] No Vercel develop-preview `SUPABASE_URL` points at recovery
      `mwslcylayvqjiwdldwos` (readable Preview values were canonical DEV).
- [ ] Encrypted Production/generic-preview bindings reviewed or accepted as
      residual before deleting the recovery project.
- [ ] Stripe, Retell and Resend have no recovery-project webhook, key or
      workspace binding (still `REVIEW_REQUIRED` until observed).
- [ ] Private CloudShell `STEP22B_ARCHIVE_REVIEW_FILE` and 0600 diagnostic
      logs identified for retention-policy deletion.

When owner-approved, and only then:

- [ ] Delete recovery project `ProfileRelaunch-Restore-22B`
      (`mwslcylayvqjiwdldwos`) only. Do not delete canonical DEV, rollback
      DEV, Production, or inactive historical `mguynvowyhupycznwbyd`.
- [ ] Do not retarget refused refs `wuruhkqptsrovzjrygkq` or
      `mguynvowyhupycznwbyd`.
- [ ] Remove exercise-only operator session credentials and private local
      logs under the retention policy. Do not paste dump SQL, passwords or
      personal data into tickets.
- [ ] Keep Production/DEV evidence buckets, backup runner, EventBridge
      schedule and standing IAM roles. Do not delete
      `ProfileRelaunchStep22BRecoveryExecution` until cleanup evidence is
      recorded, then only if a later exercise will mint a replacement.
- [ ] Leave organisation `ProfileRelaunch-Recovery` (`bcvazinlyggivnbehova`)
      unless the owner separately asks to close it.
- [ ] Record deletion evidence on issue #672 (project ref, time, operator).
      Cleanup is not a recovered-state PASS and does not close Gate A/B.

Related: [execution plan](step-22b-execution-plan.md),
[rehearsal runbook](step-22b-recovery-rehearsal.md), issue #672.
