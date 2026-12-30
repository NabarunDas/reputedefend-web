#!/usr/bin/env bash
# Step 22B read-only CloudShell preflight. Never restores, never writes SQL,
# never starts a backup, never changes AWS configuration.
# Usage:
#   APPROVED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos \
#   STEP22B_REHEARSAL_T0=YYYY-MM-DDTHH:MM:SSZ \
#   bash scripts/recovery/step-22b-preflight.sh
set -euo pipefail
set +x
umask 077
export AWS_PAGER=""

REGION="eu-west-2"
ACCOUNT="337909767363"
BUCKET="profilerelaunch-prod-db-backups-euw2-20261005"
EVIDENCE_BUCKET="profilerelaunch-evidence-prod-euw2-337909767363"
EVIDENCE_PREFIX="cases/"
SOURCE_REF="cxwwekdzkkjjbiyofrov"
INACTIVE_RESTORE_PROJECT_REF="mguynvowyhupycznwbyd"
DELETED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"
CANONICAL_DEV_PROJECT_REF="zxrpyhqjlkkyjphctiam"
LEGACY_DEV_PROJECT_REF="rmzozuiamjcclvtgutgd"
PINNED_RESTORE_PROJECT_NAME="ProfileRelaunch-Restore-22B"
PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"
PINNED_RESTORE_ORG_NAME="ProfileRelaunch-Recovery"
PINNED_RESTORE_REGION="eu-west-2"
APPROVED_PRODUCTION_LEDGER_DIGEST="4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
APPROVED_RECOVERY_ROLE="ProfileRelaunchStep22BRecoveryExecution"
PINNED_SUPABASE_CA_SHA256="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
RPO_LIMIT_SECONDS="14400"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
CLASSIFY_HELPER="$SCRIPT_DIR/classify-production-ledger.py"
INSPECT_HELPER="$SCRIPT_DIR/inspect-backup-sql.py"
RESTORE_SCRIPT="$SCRIPT_DIR/restore-prod-backup-to-sandbox.sh"
RESTORE_WORKFLOW="$REPO_ROOT/.github/workflows/prod-db-restore-rehearsal.yml"
ROUTING_VARS=(PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE PGHOST PGPORT PGSSLMODE PGSSLROOTCERT PGCHANNELBINDING PGSSLCERT PGSSLKEY PGSSLCRL)

OVERALL="PASS"
BACKUP_ID=""
BACKUP_CREATED=""
RPO_SECONDS=""
ARCHIVE_SHA=""
SOURCE_COMMIT=""
SQL_STATUS="BLOCKED"
TLS_STATUS="BLOCKED"
CA_SHA=""
EMPTY_STATUS="BLOCKED"
IAM_SIM_STATUS="BLOCKED"
IAM_EFFECTIVE_STATUS="BLOCKED"

TMP="$(mktemp -d)"
REPORT="$TMP/report.tsv"
touch "$REPORT"
cleanup() {
  unset PGPASSWORD PGUSER PGDATABASE PGCONNECT_TIMEOUT || true
  for var in "${ROUTING_VARS[@]}"; do
    unset "$var" || true
  done
  rm -rf -- "$TMP"
}
trap cleanup EXIT

gate() {
  local name="$1" status="$2" detail="$3"
  printf '%s\t%s\t%s\n' "$name" "$status" "$detail" >> "$REPORT"
  if [[ "$status" == "PASS" || "$status" == "SIMULATION_ONLY" ]]; then
    return
  fi
  if [[ "$status" == "REVIEW_REQUIRED" ]]; then
    if [[ "$OVERALL" == "PASS" ]]; then
      OVERALL="REVIEW_REQUIRED"
    fi
    return
  fi
  OVERALL="BLOCKED"
}

fail_closed() {
  echo "STOP: $1" >&2
  OVERALL="BLOCKED"
}

trusted_ca() {
  local candidate
  for candidate in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
    if [[ -r "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

clean_libpq_routing() {
  local var
  for var in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE; do
    if [[ -n "${!var:-}" ]]; then
      echo "inherited-$var"
      return 1
    fi
  done
  for var in "${ROUTING_VARS[@]}" PGPASSWORD PGUSER PGDATABASE PGCONNECT_TIMEOUT PGAPPNAME; do
    unset "$var" || true
  done
  return 0
}

iso_to_epoch() {
  python3 - "$1" <<'PY'
import sys
from datetime import datetime, timezone
raw = sys.argv[1].strip()
if raw.endswith("Z"):
    raw = raw[:-1] + "+00:00"
stamp = datetime.fromisoformat(raw)
if stamp.tzinfo is None:
    raise SystemExit("timestamp is missing timezone")
print(int(stamp.astimezone(timezone.utc).timestamp()))
PY
}

need_tools() {
  local tool
  for tool in aws jq tar sha256sum python3 psql openssl git timeout; do
    command -v "$tool" >/dev/null 2>&1 || {
      fail_closed "Missing prerequisite: $tool"
      gate "prerequisites" "BLOCKED" "missing $tool"
      return 1
    }
  done
  gate "prerequisites" "PASS" "aws jq tar sha256sum python3 psql openssl git timeout"
}

echo "=== Step 22B read-only preflight (does not restore) ==="

need_tools || true
SOURCE_COMMIT="$(git -C "$REPO_ROOT" rev-parse HEAD 2>/dev/null || true)"
set +e
SOURCE_DIRTY="$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no -- \
  scripts/recovery \
  infra/aws/step-22b-recovery-execution-role.yaml \
  .github/workflows/prod-db-restore-rehearsal.yml \
  docs/admin/step-22b-execution-plan.md \
  docs/admin/step-22b-recovery-rehearsal.md)"
SOURCE_STATUS_RC=$?
HEAD_NAME="$(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null)"
HEAD_NAME_RC=$?
set -e
if [[ -z "$SOURCE_COMMIT" ]]; then
  fail_closed "Cannot bind preflight to a reviewed source commit"
  gate "source_commit" "BLOCKED" "git rev-parse failed"
elif [[ "$SOURCE_STATUS_RC" -ne 0 ]]; then
  fail_closed "git status failed; cannot bind reviewed source"
  gate "source_commit" "BLOCKED" "git status failed"
elif [[ -n "$SOURCE_DIRTY" ]]; then
  fail_closed "Working tree is dirty; HEAD does not bind reviewed source"
  gate "source_commit" "BLOCKED" "dirty working tree $SOURCE_COMMIT"
elif [[ "$HEAD_NAME_RC" -ne 0 || "$HEAD_NAME" != "HEAD" ]]; then
  fail_closed "Preflight must run from a clean detached checkout of the reviewed commit"
  gate "source_commit" "BLOCKED" "not detached HEAD ($HEAD_NAME)"
else
  gate "source_commit" "PASS" "$SOURCE_COMMIT detached clean"
fi

PIN_OK="no"
APPROVED="${APPROVED_RESTORE_PROJECT_REF:-}"
if [[ "$APPROVED" != "$PINNED_RESTORE_PROJECT_REF" ]]; then
  fail_closed "APPROVED_RESTORE_PROJECT_REF must equal the source-pinned restore ref $PINNED_RESTORE_PROJECT_REF"
  gate "restore_ref_pin" "BLOCKED" "env does not match $PINNED_RESTORE_PROJECT_REF"
else
  PINNED_IN_SCRIPT="$(grep -h '^PINNED_RESTORE_PROJECT_REF=' "$RESTORE_SCRIPT" | head -n 1 || true)"
  if [[ "$PINNED_IN_SCRIPT" != "PINNED_RESTORE_PROJECT_REF=\"$PINNED_RESTORE_PROJECT_REF\"" ]]; then
    fail_closed "Restore script pin is not $PINNED_RESTORE_PROJECT_REF"
    gate "restore_ref_pin" "BLOCKED" "script pin mismatch"
  else
    DENIED_HIT="no"
    for denied in "$SOURCE_REF" "$CANONICAL_DEV_PROJECT_REF" "$LEGACY_DEV_PROJECT_REF" "$INACTIVE_RESTORE_PROJECT_REF" "$DELETED_RESTORE_PROJECT_REF"; do
      if [[ "$PINNED_RESTORE_PROJECT_REF" == "$denied" || "$APPROVED" == "$denied" ]]; then
        DENIED_HIT="yes"
      fi
    done
    if [[ "$DENIED_HIT" == "yes" ]]; then
      fail_closed "Restore target is denylisted"
      gate "restore_ref_pin" "BLOCKED" "denylist"
    else
      PIN_OK="yes"
      gate "restore_ref_pin" "PASS" "$PINNED_RESTORE_PROJECT_NAME $PINNED_RESTORE_PROJECT_REF $PINNED_RESTORE_ORG_NAME $PINNED_RESTORE_REGION"
    fi
  fi
fi

if [[ ! -f "$RESTORE_WORKFLOW" ]]; then
  fail_closed "Restore workflow missing"
  gate "hosted_restore_disabled" "BLOCKED" "missing workflow"
else
  if grep -Eq 'EXPECTED_TARGET_PROJECT_REF:[[:space:]]*""' "$RESTORE_WORKFLOW" \
    && ! grep -Eq "EXPECTED_TARGET_PROJECT_REF:[[:space:]]*\"$PINNED_RESTORE_PROJECT_REF\"" "$RESTORE_WORKFLOW"; then
    gate "hosted_restore_disabled" "PASS" "EXPECTED_TARGET_PROJECT_REF empty"
  else
    fail_closed "GitHub-hosted restore is not disabled"
    gate "hosted_restore_disabled" "BLOCKED" "workflow pin"
  fi
fi

T0="${STEP22B_REHEARSAL_T0:-}"
T0_EPOCH=""
if [[ ! "$T0" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]; then
  fail_closed "STEP22B_REHEARSAL_T0 must be UTC YYYY-MM-DDTHH:MM:SSZ"
  gate "rehearsal_t0" "BLOCKED" "missing or invalid T0"
else
  T0_EPOCH="$(iso_to_epoch "$T0" 2>/dev/null || true)"
  if [[ -z "$T0_EPOCH" ]]; then
    fail_closed "STEP22B_REHEARSAL_T0 could not be parsed"
    gate "rehearsal_t0" "BLOCKED" "unparsed T0"
  else
    gate "rehearsal_t0" "PASS" "$T0"
  fi
fi

PSQL_OK="no"
psql --version 2>/dev/null | grep -Eq '^psql \(PostgreSQL\) 17\.' || {
  fail_closed "PostgreSQL client 17 required"
  gate "psql_client" "BLOCKED" "not psql 17"
}
if psql --version 2>/dev/null | grep -Eq '^psql \(PostgreSQL\) 17\.'; then
  PSQL_OK="yes"
  PSQL_VER="$(psql --version 2>/dev/null | head -n 1)"
  gate "psql_client" "PASS" "$PSQL_VER"
fi

ACCOUNT_SEEN=""
CALLER_OK="no"
CALLER_ARN=""
if [[ "$PIN_OK" == "yes" ]]; then
  ACCOUNT_SEEN="$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)"
  CALLER_ARN="$(aws sts get-caller-identity --query Arn --output text 2>/dev/null || true)"
  if [[ "$ACCOUNT_SEEN" != "$ACCOUNT" ]]; then
    fail_closed "Wrong AWS account"
    gate "aws_account" "BLOCKED" "expected $ACCOUNT"
    gate "iam_caller" "BLOCKED" "skipped wrong account"
  else
    gate "aws_account" "PASS" "$ACCOUNT"
    if [[ "$CALLER_ARN" == "arn:aws:iam::${ACCOUNT}:root" ]]; then
      fail_closed "iam:root is refused; assume ${APPROVED_RECOVERY_ROLE} from the approved operator principal after separate IAM approval"
      gate "iam_caller" "BLOCKED" "iam:root"
    elif [[ "$CALLER_ARN" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/${APPROVED_RECOVERY_ROLE}/[^/]+$ ]]; then
      CALLER_OK="yes"
      gate "iam_caller" "PASS" "assumed ${APPROVED_RECOVERY_ROLE}; effective inventory-only still REVIEW_REQUIRED"
    else
      fail_closed "Caller must be assumed-role/${APPROVED_RECOVERY_ROLE} from the approved operator principal; CloudShellRole and other principals are refused"
      gate "iam_caller" "BLOCKED" "unapproved-caller"
    fi
  fi
else
  gate "aws_account" "BLOCKED" "skipped restore-ref pin"
  gate "iam_caller" "BLOCKED" "skipped restore-ref pin"
fi

select_backup() {
  python3 - "$BUCKET" "$REGION" "$TMP/completed-list.json" <<'PY'
import json, subprocess, sys
bucket, region, out = sys.argv[1], sys.argv[2], sys.argv[3]
raw = subprocess.check_output(
    ["aws", "s3api", "list-objects-v2", "--bucket", bucket, "--prefix", "completed/", "--region", region, "--output", "json"],
    text=True,
)
payload = json.loads(raw or "{}")
contents = payload.get("Contents") or []
contents.sort(key=lambda item: item.get("LastModified") or "", reverse=True)
keys = []
for item in contents:
    key = item.get("Key") or ""
    name = key.rsplit("/", 1)[-1]
    if key.startswith("completed/") and name.endswith(".json") and name[:-5].count("T") == 1:
        stamp = name[:-5]
        if len(stamp) == 16 and stamp[8] == "T" and stamp.endswith("Z"):
            keys.append(stamp)
json.dump(keys, open(out, "w"))
PY
}

if [[ "$ACCOUNT_SEEN" == "$ACCOUNT" && "$CALLER_OK" == "yes" ]]; then
  if ! select_backup; then
    fail_closed "Could not list completed backup markers"
    gate "backup_selection" "BLOCKED" "list completed/ failed"
  else
    python3 - "$TMP/completed-list.json" "$TMP/backup-ids.txt" <<'PY'
import json, sys
keys = json.load(open(sys.argv[1]))
open(sys.argv[2], "w").write("\n".join(keys) + ("\n" if keys else ""))
PY
    ELIGIBLE=""
    while IFS= read -r candidate; do
      [[ -n "$candidate" ]] || continue
      if ! aws s3 cp "s3://$BUCKET/completed/$candidate.json" "$TMP/candidate.json" --region "$REGION" --only-show-errors; then
        continue
      fi
      if jq -e --arg id "$candidate" --arg source "$SOURCE_REF" --arg digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" '
        .backup_format == "profilerelaunch-logical-v1" and
        .backup_id == $id and
        .source_project_ref == $source and
        .ledger_policy == "current_overlay_baseline" and
        .ledger_digest == $digest and
        .ledger_row_count == 42 and
        .overlay_version == "20261017114946" and
        .previous_canonical == "20261014170000" and
        .migration_aligned == true and
        .previous_backup_gap_over_rpo == false and
        (.database_migration_head | type == "string" and
          test("^20261017114946[|]get_help_legacy_country_match_prod_v1$"))
      ' "$TMP/candidate.json" >/dev/null; then
        ELIGIBLE="$candidate"
        cp "$TMP/candidate.json" "$TMP/completed.json"
        break
      fi
    done < "$TMP/backup-ids.txt"
    if [[ -z "$ELIGIBLE" ]]; then
      fail_closed "No overlay-complete eligible completed marker"
      gate "backup_selection" "BLOCKED" "no eligible completed marker"
    else
      BACKUP_ID="$ELIGIBLE"
      gate "backup_selection" "PASS" "$BACKUP_ID"
    fi
  fi
else
  gate "backup_selection" "BLOCKED" "skipped unapproved caller or account"
fi

verify_archive() {
  local id="$1"
  local day prefix archive expected actual
  day="$(printf '%s' "$id" | cut -c1-4)/$(printf '%s' "$id" | cut -c5-6)/$(printf '%s' "$id" | cut -c7-8)"
  prefix="backups/$day/$id"
  archive="profilerelaunch-prod-db-$id.tar.gz"
  aws s3 cp "s3://$BUCKET/$prefix/$archive" "$TMP/$archive" --region "$REGION" --only-show-errors \
    || { echo "download-archive"; return 1; }
  aws s3 cp "s3://$BUCKET/$prefix/$archive.sha256" "$TMP/expected.sha256" --region "$REGION" --only-show-errors \
    || { echo "download-checksum"; return 1; }
  aws s3 cp "s3://$BUCKET/$prefix/manifest.json" "$TMP/s3-manifest.json" --region "$REGION" --only-show-errors \
    || { echo "download-manifest"; return 1; }
  expected="$(tr -d '[:space:]' < "$TMP/expected.sha256")"
  actual="$(sha256sum "$TMP/$archive" | awk '{print $1}')"
  if [[ ! "$expected" =~ ^[0-9a-f]{64}$ || "$actual" != "$expected" ]]; then
    echo "checksum"
    return 1
  fi
  ARCHIVE_SHA="$actual"
  cmp -s "$TMP/s3-manifest.json" "$TMP/completed.json" || { echo "manifest-completed-mismatch"; return 1; }
  python3 - "$TMP/$archive" "$TMP/extract" <<'PY' || { echo "unsafe-tar"; return 1; }
import tarfile, sys
from pathlib import Path
archive, dest = sys.argv[1], Path(sys.argv[2])
allowed = {
    "roles.sql", "schema.sql", "data.sql",
    "history_schema.sql", "history_data.sql", "manifest.json",
}
dest.mkdir(parents=True, exist_ok=True)
with tarfile.open(archive, "r:gz") as tar:
    names = []
    for member in tar.getmembers():
        if (
            member.name not in allowed
            or member.issym()
            or member.islnk()
            or not member.isfile()
            or "/" in member.name
            or member.name.startswith(".")
        ):
            raise SystemExit("unsafe-member")
        names.append(member.name)
    if sorted(names) != sorted(allowed):
        raise SystemExit("members")
    try:
        tar.extractall(dest, filter="data")
    except TypeError:
        tar.extractall(dest)
PY
  for file in roles.sql schema.sql data.sql history_schema.sql history_data.sql manifest.json; do
    if [[ ! -f "$TMP/extract/$file" || -L "$TMP/extract/$file" || ! -s "$TMP/extract/$file" ]]; then
      echo "empty-$file"
      return 1
    fi
  done
  cmp -s "$TMP/extract/manifest.json" "$TMP/completed.json" || { echo "inner-manifest-mismatch"; return 1; }
  cmp -s "$TMP/extract/manifest.json" "$TMP/s3-manifest.json" || { echo "inner-s3-manifest-mismatch"; return 1; }
  python3 "$CLASSIFY_HELPER" copy "$TMP/extract/history_data.sql" \
    --require-policy current_overlay_baseline \
    --require-digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" >/dev/null \
    || { echo "ledger"; return 1; }
  return 0
}

ARCHIVE_OK="no"
if [[ -n "$BACKUP_ID" ]]; then
  set +e
  verify_archive "$BACKUP_ID" > "$TMP/verify.reason"
  VERIFY_RC=$?
  set -e
  VERIFY_ERROR="$(tr -d '\n' < "$TMP/verify.reason" 2>/dev/null || true)"
  if [[ "$VERIFY_RC" -ne 0 ]]; then
    fail_closed "Backup archive verification failed"
    gate "backup_checksum_manifest" "BLOCKED" "${VERIFY_ERROR:-verify failed}"
    gate "ledger_digest" "BLOCKED" "archive not verified"
    gate "rpo_vs_t0" "BLOCKED" "archive not verified"
  else
    ARCHIVE_OK="yes"
    gate "backup_checksum_manifest" "PASS" "id=$BACKUP_ID sha256=$ARCHIVE_SHA commit=$SOURCE_COMMIT"
    COPY_DIGEST="$(python3 "$CLASSIFY_HELPER" copy "$TMP/extract/history_data.sql" | jq -r '.digest')"
    if [[ "$COPY_DIGEST" != "$APPROVED_PRODUCTION_LEDGER_DIGEST" ]]; then
      fail_closed "history_data.sql digest mismatch"
      gate "ledger_digest" "BLOCKED" "copy digest mismatch"
    else
      gate "ledger_digest" "PASS" "$APPROVED_PRODUCTION_LEDGER_DIGEST 42 rows"
    fi
    BACKUP_CREATED="$(jq -r '.created_at_utc' "$TMP/extract/manifest.json")"
    if [[ -n "$T0_EPOCH" && "$BACKUP_CREATED" != "null" && -n "$BACKUP_CREATED" ]]; then
      CREATED_EPOCH="$(iso_to_epoch "$BACKUP_CREATED" 2>/dev/null || true)"
      if [[ -z "$CREATED_EPOCH" ]]; then
        gate "rpo_vs_t0" "BLOCKED" "created_at_utc unparsed"
      else
        RPO_SECONDS="$((T0_EPOCH - CREATED_EPOCH))"
        if (( RPO_SECONDS < 0 )); then
          gate "rpo_vs_t0" "BLOCKED" "backup created_at is after T0"
        elif (( RPO_SECONDS > RPO_LIMIT_SECONDS )); then
          gate "rpo_vs_t0" "BLOCKED" "${RPO_SECONDS}s exceeds ${RPO_LIMIT_SECONDS}s"
        else
          gate "rpo_vs_t0" "PASS" "${RPO_SECONDS}s vs T0 ${T0} (limit ${RPO_LIMIT_SECONDS}s)"
        fi
      fi
    else
      gate "rpo_vs_t0" "BLOCKED" "missing created_at_utc or T0"
    fi
  fi
else
  gate "backup_checksum_manifest" "BLOCKED" "no backup selected"
  gate "ledger_digest" "BLOCKED" "no backup selected"
  gate "rpo_vs_t0" "BLOCKED" "no backup selected"
fi

if [[ "$ARCHIVE_OK" == "yes" ]]; then
  set +e
  python3 "$INSPECT_HELPER" --dir "$TMP/extract" > "$TMP/sql-inspect.json"
  INSPECT_RC=$?
  set -e
  SQL_STATUS="$(jq -r '.status' "$TMP/sql-inspect.json" 2>/dev/null || echo BLOCKED)"
  UNREVIEWED_COUNT="$(jq -r '.unreviewed | length' "$TMP/sql-inspect.json" 2>/dev/null || echo 1)"
  REQUIRED_COUNT="$(jq -r '.review_required | length' "$TMP/sql-inspect.json" 2>/dev/null || echo 1)"
  REVIEWED_COUNT="$(jq -r '.reviewed | length' "$TMP/sql-inspect.json" 2>/dev/null || echo 0)"
  if [[ "$INSPECT_RC" -eq 0 && "$SQL_STATUS" == "PASS" && "$UNREVIEWED_COUNT" == "0" && "$REQUIRED_COUNT" == "0" ]]; then
    gate "sql_inspection" "PASS" "reviewed=$REVIEWED_COUNT unreviewed=0 review_required=0"
  else
    SQL_STATUS="BLOCKED"
    python3 - "$TMP/sql-inspect.json" <<'PY' >&2
import json, sys
data = json.load(open(sys.argv[1]))
print("SQL inspection findings (redacted; no dump text):", flush=True)
for item in data.get("reviewed") or []:
    print(f"  REVIEWED {item['file']}:{item['line']} {item['category']}/{item['id']}", flush=True)
for item in data.get("unreviewed") or []:
    print(f"  UNREVIEWED {item['file']}:{item['line']} {item['category']}/{item['id']}", flush=True)
for item in data.get("review_required") or []:
    print(f"  REVIEW_REQUIRED {item['file']}:{item['line']} {item['category']}/{item['id']}", flush=True)
PY
    gate "sql_inspection" "BLOCKED" "unreviewed=$UNREVIEWED_COUNT review_required=$REQUIRED_COUNT reviewed=$REVIEWED_COUNT"
  fi
else
  gate "sql_inspection" "BLOCKED" "dump members not extracted"
fi

CONNECT_OK="no"
if [[ "$PIN_OK" == "yes" && "$ACCOUNT_SEEN" == "$ACCOUNT" && "$CALLER_OK" == "yes" && "$PSQL_OK" == "yes" ]]; then
  PROVIDED_PASSWORD="${PGPASSWORD:-}"
  set +e
  clean_libpq_routing >"$TMP/routing.err"
  ROUTING_RC=$?
  set -e
  ROUTING_ERR="$(tr -d '\n' < "$TMP/routing.err" 2>/dev/null || true)"
  if [[ "$ROUTING_RC" -ne 0 ]]; then
    fail_closed "Inherited libpq routing could redirect the Session pooler"
    gate "libpq_settings" "BLOCKED" "${ROUTING_ERR:-polluted}"
    gate "tls_endpoint" "BLOCKED" "libpq routing not clean"
    gate "empty_target" "BLOCKED" "skipped unclean libpq"
  else
    RESTORE_HOST="${STEP22B_RESTORE_POOLER_HOST:-}"
    if [[ -z "$RESTORE_HOST" && -t 0 && -r /dev/tty ]]; then
      echo "Approved destination: $PINNED_RESTORE_PROJECT_NAME ($PINNED_RESTORE_PROJECT_REF), $PINNED_RESTORE_REGION, org $PINNED_RESTORE_ORG_NAME"
      echo "Enter the Session pooler hostname from THAT project's Supabase Connect panel."
      IFS= read -r -p "Restore pooler hostname: " RESTORE_HOST < /dev/tty
    fi
    if [[ ! "$RESTORE_HOST" =~ ^aws-[0-9]+-eu-west-2\.pooler\.supabase\.com$ ]]; then
      fail_closed "Unexpected pooler hostname"
      gate "tls_endpoint" "BLOCKED" "hostname rejected"
      gate "libpq_settings" "BLOCKED" "hostname rejected"
      gate "empty_target" "BLOCKED" "hostname rejected"
    else
      python3 "$SCRIPT_DIR/validate-supabase-ca.py" \
        --file "${STEP22B_SUPABASE_CA_FILE:-}" \
        --expected-sha256 "${STEP22B_EXPECTED_SUPABASE_CA_SHA256:-$PINNED_SUPABASE_CA_SHA256}" \
        >"$TMP/ca.json" 2>"$TMP/ca.err" || true
      CA_OK="$(jq -r '.ok // false' "$TMP/ca.json" 2>/dev/null || echo false)"
      CA_REASON="$(jq -r '.reason // empty' "$TMP/ca.json" 2>/dev/null || true)"
      CA_SHA="$(jq -r '.sha256 // empty' "$TMP/ca.json" 2>/dev/null || true)"
      CA_FILE="$(jq -r '.path // empty' "$TMP/ca.json" 2>/dev/null || true)"
      if [[ "$CA_OK" != "true" || -z "$CA_FILE" ]]; then
        fail_closed "Official recovery-project Supabase CA is required (system CA is not trusted for this pooler; do not use openssl s_client -showcerts)"
        gate "tls_endpoint" "BLOCKED" "supabase-ca ${CA_REASON:-missing} STEP22B_SUPABASE_CA_FILE"
        gate "libpq_settings" "BLOCKED" "supabase CA not validated"
        gate "empty_target" "BLOCKED" "TLS not verified; database not contacted"
      elif ! timeout 20 openssl s_client \
        -starttls postgres \
        -connect "${RESTORE_HOST}:5432" \
        -servername "$RESTORE_HOST" \
        -verify_hostname "$RESTORE_HOST" \
        -verify_return_error \
        -CAfile "$CA_FILE" \
        </dev/null >/dev/null 2>"$TMP/tls.err"; then
        TLS_ERR="$(tr '\n' ' ' < "$TMP/tls.err" 2>/dev/null | tr -s ' ' | cut -c1-180)"
        fail_closed "TLS endpoint identity check failed"
        gate "tls_endpoint" "BLOCKED" "openssl starttls postgres verify_hostname ca_sha256=${CA_SHA:-none} ${TLS_ERR}"
        gate "libpq_settings" "BLOCKED" "TLS failed"
        gate "empty_target" "BLOCKED" "TLS failed; database not contacted"
      else
        TLS_STATUS="PASS"
        gate "tls_endpoint" "PASS" "$RESTORE_HOST:5432 starttls postgres verify_hostname verify-full ca_sha256=$CA_SHA"
        export PGHOST="$RESTORE_HOST"
        export PGPORT="5432"
        export PGUSER="postgres.$PINNED_RESTORE_PROJECT_REF"
        export PGDATABASE="postgres"
        export PGSSLMODE="verify-full"
        export PGSSLROOTCERT="$CA_FILE"
        export PGCONNECT_TIMEOUT="15"
        if [[ -n "${PGHOSTADDR:-}" || -n "${PGSERVICE:-}" || -n "${PGOPTIONS:-}" ]]; then
          fail_closed "libpq routing variables remain set after TLS verification"
          gate "libpq_settings" "BLOCKED" "routing leftover"
          gate "empty_target" "BLOCKED" "skipped leftover routing"
        else
          gate "libpq_settings" "PASS" "PGSSLMODE=verify-full PGSSLROOTCERT=operator-supabase-ca ca_sha256=$CA_SHA PGPORT=5432 PGUSER=postgres.$PINNED_RESTORE_PROJECT_REF"
          CONNECT_OK="yes"
        fi
      fi
    fi
  fi
else
  gate "tls_endpoint" "BLOCKED" "skipped pin/account/psql gate"
  gate "libpq_settings" "BLOCKED" "skipped pin/account/psql gate"
  gate "empty_target" "BLOCKED" "skipped pin/account/psql gate"
fi

if [[ "$CONNECT_OK" == "yes" && "$TLS_STATUS" == "PASS" ]]; then
  if [[ -z "${PROVIDED_PASSWORD:-}" && -t 0 && -r /dev/tty ]]; then
    IFS= read -r -s -p "Restore DB password (hidden, used for SELECT empty-check only): " PROVIDED_PASSWORD < /dev/tty
    printf '\n' > /dev/tty
  fi
  if [[ -z "${PROVIDED_PASSWORD:-}" ]]; then
    fail_closed "Empty restore password; empty-target SELECT not run"
    gate "empty_target" "BLOCKED" "no password"
  else
    export PGPASSWORD="$PROVIDED_PASSWORD"
    set +e
    CHECK="$(psql -X -qAt -v ON_ERROR_STOP=1 -c "
      SELECT current_database() || '|' ||
        (current_setting('server_version_num')::integer / 10000)::text || '|' ||
        (SELECT count(*) FROM pg_catalog.pg_tables
         WHERE schemaname='public')::text || '|' ||
        (SELECT count(*) FROM auth.users)::text || '|' ||
        (SELECT count(*) FROM storage.objects)::text || '|' ||
        (to_regclass('supabase_migrations.schema_migrations') IS NOT NULL)::text;
    " 2>/dev/null)"
    PSQL_RC=$?
    set -e
    unset PGPASSWORD || true
    if [[ "$PSQL_RC" -ne 0 ]]; then
      fail_closed "Connection or destination empty-check failed"
      gate "empty_target" "BLOCKED" "psql SELECT failed"
    elif [[ "$CHECK" != "postgres|17|0|0|0|false" ]]; then
      fail_closed "Target is not empty PostgreSQL 17"
      gate "empty_target" "BLOCKED" "not postgres|17|0|0|0|false"
    else
      EMPTY_STATUS="PASS"
      gate "empty_target" "PASS" "postgres|17|0|0|0|false"
    fi
  fi
fi

# IAM simulator is not effective least-privilege proof.
# Never GetObject, HeadObject, or copy evidence object bytes.
# Never Get/Head/Put/Delete objects to test permissions.
# Simulation and identity-policy documents are recorded separately.
iam_simulation() {
  local caller_arn policy_arn
  caller_arn="$(aws sts get-caller-identity --query Arn --output text)" || return 1
  if [[ "$caller_arn" == "arn:aws:iam::${ACCOUNT}:root" ]]; then
    echo "iam-root"
    return 1
  fi
  if [[ "$caller_arn" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/${APPROVED_RECOVERY_ROLE}/[^/]+$ ]]; then
    policy_arn="arn:aws:iam::${ACCOUNT}:role/${APPROVED_RECOVERY_ROLE}"
  else
    echo "unapproved-caller"
    return 1
  fi
  printf '%s\n' "$policy_arn" > "$TMP/inventory-principal.txt"
  python3 - "$policy_arn" "$EVIDENCE_BUCKET" "$EVIDENCE_PREFIX" "$TMP" <<'PY'
import json, subprocess, sys
policy_arn, bucket, prefix, tmp = sys.argv[1:]
object_actions = [
    "s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:DeleteObject",
    "s3:DeleteObjectVersion", "s3:RestoreObject", "s3:ReplicateObject", "s3:PutObjectAcl",
]
bucket_arn = f"arn:aws:s3:::{bucket}"
object_resources = [f"{bucket_arn}/*", f"{bucket_arn}/{prefix}*"]
denied = {"explicitdeny", "implicitdeny"}

def simulate(name, actions, resources, context=None):
    payload = {
        "PolicySourceArn": policy_arn,
        "ActionNames": actions,
        "ResourceArns": resources,
    }
    if context:
        entries = context if isinstance(context, list) else [context]
        payload["ContextEntries"] = [
            {"ContextKeyName": key, "ContextKeyValues": [value], "ContextKeyType": "string"}
            for key, value in entries
        ]
    cmd = [
        "aws", "iam", "simulate-principal-policy",
        "--cli-input-json", json.dumps(payload, separators=(",", ":")),
        "--output", "json",
    ]
    raw = subprocess.check_output(cmd, text=True)
    open(f"{tmp}/iam-sim-{name}.json", "w").write(raw)
    return json.loads(raw or "{}")

def decision(data, action, resource):
    for item in data.get("EvaluationResults") or []:
        if (item.get("EvalActionName") or "").lower() != action.lower():
            continue
        if item.get("EvalResourceName") == resource:
            return (item.get("EvalDecision") or "").lower()
        for spec in item.get("ResourceSpecificResults") or []:
            if spec.get("EvalResourceName") == resource:
                return (spec.get("EvalResourceDecision") or spec.get("EvalDecision") or "").lower()
    return ""

def missing_context(data):
    keys = []
    for item in data.get("EvaluationResults") or []:
        keys.extend(item.get("MissingContextValues") or [])
        for spec in item.get("ResourceSpecificResults") or []:
            keys.extend(spec.get("MissingContextValues") or [])
    return [key for key in keys if key]

def objects_denied(data):
    for action in object_actions:
        for resource in object_resources:
            if decision(data, action, resource) not in denied:
                return False
    return True

def fail(reason):
    print(reason)
    raise SystemExit(reason)

# One action/resource class per call so ListBucket decisions are not
# collapsed into a mixed-resource cartesian product.
list_cases = simulate("list-cases", ["s3:ListBucket"], [bucket_arn], ("s3:prefix", prefix))
list_decision = decision(list_cases, "s3:ListBucket", bucket_arn)
if list_decision != "allowed":
    missing = missing_context(list_cases)
    if missing:
        fail("list-not-allowed:missing-context:" + ",".join(missing))
    if not list_decision:
        fail("list-not-allowed:missing-evaluation")
    fail("list-not-allowed:" + list_decision)

list_other = simulate("list-other", ["s3:ListBucket"], [bucket_arn], ("s3:prefix", "other/"))
other_decision = decision(list_other, "s3:ListBucket", bucket_arn)
if other_decision not in denied:
    fail("other-prefix-not-denied" if other_decision else "other-prefix-not-denied:missing-evaluation")

objects = simulate("objects", object_actions, object_resources, None)
if not objects_denied(objects):
    fail("object-action-not-denied")

location = simulate("location", ["s3:GetBucketLocation"], [bucket_arn], None)
if decision(location, "s3:GetBucketLocation", bucket_arn) != "allowed":
    fail("get-bucket-location-not-allowed")
print("ok")
PY
}

iam_effective_documents() {
  python3 - "$ACCOUNT" "$EVIDENCE_BUCKET" "$EVIDENCE_PREFIX" "$TMP/inventory-principal.txt" "$TMP/iam-docs.json" <<'PY'
import json, subprocess, sys
account, bucket, prefix, principal_file, out = sys.argv[1:]
principal = open(principal_file).read().strip()
docs = []

def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout

def as_doc(value):
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, dict):
        raise SystemExit("policy-document-shape")
    return value

if ":role/" in principal:
    role = principal.split(":role/", 1)[1]
    attached = json.loads(run(["aws", "iam", "list-attached-role-policies", "--role-name", role, "--output", "json"]))
    for item in attached.get("AttachedPolicies") or []:
        arn = item["PolicyArn"]
        meta = json.loads(run(["aws", "iam", "get-policy", "--policy-arn", arn, "--output", "json"]))
        version = meta["Policy"]["DefaultVersionId"]
        body = json.loads(run(["aws", "iam", "get-policy-version", "--policy-arn", arn, "--version-id", version, "--output", "json"]))
        docs.append(as_doc(body["PolicyVersion"]["Document"]))
    inline = json.loads(run(["aws", "iam", "list-role-policies", "--role-name", role, "--output", "json"]))
    for name in inline.get("PolicyNames") or []:
        body = json.loads(run(["aws", "iam", "get-role-policy", "--role-name", role, "--policy-name", name, "--output", "json"]))
        docs.append(as_doc(body["PolicyDocument"]))
elif ":user/" in principal:
    user = principal.split(":user/", 1)[1]
    attached = json.loads(run(["aws", "iam", "list-attached-user-policies", "--user-name", user, "--output", "json"]))
    for item in attached.get("AttachedPolicies") or []:
        arn = item["PolicyArn"]
        meta = json.loads(run(["aws", "iam", "get-policy", "--policy-arn", arn, "--output", "json"]))
        version = meta["Policy"]["DefaultVersionId"]
        body = json.loads(run(["aws", "iam", "get-policy-version", "--policy-arn", arn, "--version-id", version, "--output", "json"]))
        docs.append(as_doc(body["PolicyVersion"]["Document"]))
    inline = json.loads(run(["aws", "iam", "list-user-policies", "--user-name", user, "--output", "json"]))
    for name in inline.get("PolicyNames") or []:
        body = json.loads(run(["aws", "iam", "get-user-policy", "--user-name", user, "--policy-name", name, "--output", "json"]))
        docs.append(as_doc(body["PolicyDocument"]))
    groups = json.loads(run(["aws", "iam", "list-groups-for-user", "--user-name", user, "--output", "json"]))
    for group in groups.get("Groups") or []:
        gname = group["GroupName"]
        gatt = json.loads(run(["aws", "iam", "list-attached-group-policies", "--group-name", gname, "--output", "json"]))
        for item in gatt.get("AttachedPolicies") or []:
            arn = item["PolicyArn"]
            meta = json.loads(run(["aws", "iam", "get-policy", "--policy-arn", arn, "--output", "json"]))
            version = meta["Policy"]["DefaultVersionId"]
            body = json.loads(run(["aws", "iam", "get-policy-version", "--policy-arn", arn, "--version-id", version, "--output", "json"]))
            docs.append(as_doc(body["PolicyVersion"]["Document"]))
        ginline = json.loads(run(["aws", "iam", "list-group-policies", "--group-name", gname, "--output", "json"]))
        for name in ginline.get("PolicyNames") or []:
            body = json.loads(run(["aws", "iam", "get-group-policy", "--group-name", gname, "--policy-name", name, "--output", "json"]))
            docs.append(as_doc(body["PolicyDocument"]))
else:
    raise SystemExit("principal-kind")
if not docs:
    raise SystemExit("no-identity-policy")

forbidden = {
    "s3:getobject", "s3:getobjectversion", "s3:putobject", "s3:deleteobject",
    "s3:deleteobjectversion", "s3:restoreobject", "s3:replicateobject", "s3:putobjectacl",
}
object_resources = (
    f"arn:aws:s3:::{bucket}/*",
    f"arn:aws:s3:::{bucket}/{prefix}*",
    "*",
)

def covers_objects(resources):
    return any(
        r in object_resources
        or r.endswith(f":{bucket}/*")
        or r.endswith(f":{bucket}/{prefix}*")
        for r in resources
    )

list_ok = False
denied_actions = set()
for doc in docs:
    statements = doc.get("Statement")
    if isinstance(statements, dict):
        statements = [statements]
    for stmt in statements or []:
        if stmt.get("NotAction") is not None or stmt.get("NotResource") is not None:
            raise SystemExit("notaction-notresource")
        effect = (stmt.get("Effect") or "").lower()
        actions = stmt.get("Action") or []
        resources = stmt.get("Resource") or []
        if isinstance(actions, str):
            actions = [actions]
        if isinstance(resources, str):
            resources = [resources]
        actions_l = [a.lower() for a in actions]
        if effect == "allow" and "s3:listbucket" in actions_l:
            if any(r == f"arn:aws:s3:::{bucket}" or r == "*" for r in resources):
                list_ok = True
        if effect == "allow":
            for action in actions_l:
                if action in forbidden or action == "s3:*" or action == "*":
                    if covers_objects(resources):
                        raise SystemExit("identity-policy-allows-object-io")
        if effect == "deny" and not stmt.get("Condition") and covers_objects(resources):
            if "*" in actions_l or "s3:*" in actions_l:
                denied_actions.update(forbidden)
            denied_actions.update(a for a in actions_l if a in forbidden)
json.dump({"principal": principal, "list_ok": list_ok, "documents": len(docs), "explicit_deny": sorted(denied_actions)}, open(out, "w"))
if not list_ok:
    raise SystemExit("list-not-in-identity-policy")
if denied_actions != forbidden:
    raise SystemExit("missing-unconditional-object-deny")
print("review_required")
PY
}

list_evidence_count() {
  python3 - "$EVIDENCE_BUCKET" "$REGION" "$EVIDENCE_PREFIX" <<'PY'
import json, subprocess, sys
bucket, region, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
raw = subprocess.check_output(
    [
        "aws", "s3api", "list-objects-v2",
        "--bucket", bucket,
        "--prefix", prefix,
        "--region", region,
        "--max-keys", "1",
        "--output", "json",
    ],
    text=True,
)
payload = json.loads(raw or "{}")
print(int(payload.get("KeyCount") or 0))
PY
}

if [[ "$CALLER_OK" == "yes" ]]; then
  set +e
  IAM_DETAIL="$(iam_simulation 2>"$TMP/iam.err")"
  IAM_RC=$?
  set -e
  if [[ "$IAM_RC" -ne 0 || "$IAM_DETAIL" != "ok" ]]; then
    fail_closed "Inventory IAM simulation could not deny object read/write"
    IAM_SIM_STATUS="BLOCKED"
    gate "s3_inventory_iam_simulation" "BLOCKED" "${IAM_DETAIL:-iam-sim-failed}"
    gate "s3_inventory_effective" "BLOCKED" "simulation is not effective proof"
  else
    IAM_SIM_STATUS="SIMULATION_ONLY"
    gate "s3_inventory_iam_simulation" "SIMULATION_ONLY" "identity-policy simulator only; not SCP/session/resource proof"
    set +e
    EFFECTIVE="$(iam_effective_documents 2>"$TMP/iam-docs.err")"
    EFF_RC=$?
    set -e
    if [[ "$EFF_RC" -ne 0 || ( "$EFFECTIVE" != "ok" && "$EFFECTIVE" != "review_required" ) ]]; then
      fail_closed "Actual identity-policy documents do not prove inventory-only access"
      IAM_EFFECTIVE_STATUS="BLOCKED"
      gate "s3_inventory_effective" "BLOCKED" "read identity policies; simulator is not sufficient"
    else
      set +e
      KEY_COUNT="$(list_evidence_count 2>"$TMP/list.err")"
      LIST_RC=$?
      set -e
      if [[ "$LIST_RC" -ne 0 ]]; then
        fail_closed "Evidence ListBucket failed"
        gate "s3_inventory_effective" "BLOCKED" "list-objects failed"
      else
        IAM_EFFECTIVE_STATUS="REVIEW_REQUIRED"
        gate "s3_inventory_effective" "REVIEW_REQUIRED" "identity unconditional explicit deny + ListBucket KeyCount=$KEY_COUNT; resource/session/SCP/access-point unproven; separately evidenced restricted principal required"
      fi
    fi
  fi
else
  IAM_SIM_STATUS="BLOCKED"
  IAM_EFFECTIVE_STATUS="BLOCKED"
  gate "s3_inventory_iam_simulation" "BLOCKED" "skipped unapproved caller"
  gate "s3_inventory_effective" "BLOCKED" "skipped unapproved caller"
fi

echo
echo "=== STEP 22B PREFLIGHT REPORT ==="
echo "recovery_project: $PINNED_RESTORE_PROJECT_NAME $PINNED_RESTORE_PROJECT_REF org $PINNED_RESTORE_ORG_NAME region $PINNED_RESTORE_REGION"
echo "bound_source_commit: ${SOURCE_COMMIT:-none}"
echo "bound_backup_id: ${BACKUP_ID:-none}"
echo "bound_archive_sha256: ${ARCHIVE_SHA:-none}"
echo "backup_created_at_utc: ${BACKUP_CREATED:-none}"
echo "rehearsal_t0: ${T0:-none}"
echo "rpo_seconds: ${RPO_SECONDS:-none}"
echo "sql_inspection: $SQL_STATUS"
echo "tls_endpoint: $TLS_STATUS"
echo "tls_ca_sha256: ${CA_SHA:-none}"
echo "empty_target: $EMPTY_STATUS"
echo "s3_inventory_iam_simulation: $IAM_SIM_STATUS"
echo "s3_inventory_effective: $IAM_EFFECTIVE_STATUS"
echo "hosted_restore: disabled"
echo "restore_executed: no"
echo "database_writes: no"
echo "evidence_bytes_read: no"
echo "--- gates ---"
while IFS=$'\t' read -r name status detail; do
  printf '  %-32s %-16s %s\n' "$name" "$status" "$detail"
done < "$REPORT"
echo "OVERALL: $OVERALL"
if [[ "$OVERALL" == "PASS" ]]; then
  echo "PASS: read-only preflight only. Restore remains separately authorised."
  exit 0
fi
echo "BLOCKED or REVIEW_REQUIRED is a valid preflight result. Do not restore. Do not paste dump SQL."
exit 2
