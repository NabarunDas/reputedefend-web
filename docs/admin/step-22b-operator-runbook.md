# Step 22B — repeatable CloudShell operator runbook

This is the source-controlled procedure for ProfileRelaunch disaster recovery
rehearsal. It does not authorise Production SQL, a live cutover, a new backup,
provider activation or a restore. Each actual restore and cleanup needs separate
owner approval. Never use Production or DEV as the destination.

## Current exercise (30 Dec 2026)

Owner/operator terminal evidence, reviewed independently:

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
  dump SQL heuristic is diagnostic only. Backup-bound ACL fidelity stays
  REVIEW_REQUIRED until documented manual review of the selected archive ID,
  checksum and normalized ACL effect against that live snapshot. Do **not**
  restore again without owner approval. The restored copy stays
  REVIEW_REQUIRED until a separately approved re-restore with that
  correction.
- Evidence bytes and full-service RTO are **not verified**. Do not infer them
  from the 59-second database duration. Do not delete recovery resources before
  final evidence is recorded and cleanup is separately approved.

## Replacement destination (30 Dec 2026, after #690)

Owner-approved previous Recovery project `wuruhkqptsrovzjrygkq` was
**permanently deleted** and replaced. Keep that ref in the historical
exercise above and on the refused-target list. Do not retarget it.

Replacement, owner-provisioned, restore **not** executed from this pin:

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
and fail-closed guards are unchanged. No DEV, Production, AWS, `main` or
hosted SQL change. Do **not** restore until separately approved.

## Setup and source binding

Use the dedicated MFA console operator in eu-west-2 CloudShell, never root for
preflight, restore or validation. Root/admin may inspect IAM separately read-only.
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

### Exact CloudShell commands after the pin PR merges (do not restore yet)

Preflight, restore and validate all use the dedicated MFA operator in
eu-west-2 CloudShell. The wrapper pins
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
bash scripts/recovery/step-22b-operator.sh validate
```

This pins the same recovery destination and TLS CA, executes queries within
read-only transactions, verifies the restored 42-row ledger including the classifier report, counts public/RLS
tables, requires all three service_role/anon/authenticated roles to exist, verifies the public `admin_*` RPC grants (owner/system ownership excluded
from explicit-grant check; remaining scope must be manually reconciled). Public
`admin_*` RPCs must grant EXECUTE to `service_role` except the exact
`public.admin_identity_id_v1()` exception, which must remain revoked from
`service_role` and must not receive additional access. Counts
direct PUBLIC EXECUTE, anon/authenticated function ACLs, table DML, and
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
`full_service_rto=NOT_VERIFIED` by design. Manually confirm no recovery project
bindings to Vercel/Stripe/Retell/Resend, no Auth redirects/signups/SMTP/hooks,
no Edge Functions/webhooks/scheduled jobs or Realtime clients, before **and**
after restoration. Review full Admin RPC scope against source, not just prefix
test. If there are any unexpected results, stop and review. Record results
in #672 and the recovery rehearsal runbook before separate cleanup approval.
The offline regression suite runs as a required step in the existing GitHub
Actions verify job; it includes missing-role, missing-ledger, destination
default-ACL inheritance vs dump object ACLs (local PostgreSQL), and multi-page /
truncated-inventory fail-closed cases.

## 4. Cleanup after evidence acceptance and separate owner approval

Delete only the explicitly provisioned recovery project, temporary recovery role
stack/operator (including their exercise-only access), and private local logs
under the retention policy. Keep the old inactive restore target untouched.
Do not delete or update Production or DEV buckets, backup runner, EventBridge,
or IAM roles. Record cleanup evidence and leave the recovery org only if desired.

Related: [execution plan](step-22b-execution-plan.md),
[rehearsal runbook](step-22b-recovery-rehearsal.md), issue #672.
