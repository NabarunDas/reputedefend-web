#!/usr/bin/env bash
# Step 22B read-only CloudShell preflight. Never restores, never writes SQL,
# never starts a backup, never changes AWS configuration.
# Usage:
#   APPROVED_RESTORE_PROJECT_REF=wuruhkqptsrovzjrygkq \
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
SOURCE_REF="cxwwekdzkkjjbiyofrov"
INACTIVE_RESTORE_PROJECT_REF="mguynvowyhupycznwbyd"
CANONICAL_DEV_PROJECT_REF="zxrpyhqjlkkyjphctiam"
LEGACY_DEV_PROJECT_REF="rmzozuiamjcclvtgutgd"
PINNED_RESTORE_PROJECT_NAME="ProfileRelaunch-Restore-22B"
PINNED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"
PINNED_RESTORE_ORG_NAME="ProfileRelaunch-Recovery"
PINNED_RESTORE_REGION="eu-west-2"
APPROVED_PRODUCTION_LEDGER_DIGEST="4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
RPO_LIMIT_SECONDS="14400"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
CLASSIFY_HELPER="$SCRIPT_DIR/classify-production-ledger.py"
INSPECT_HELPER="$SCRIPT_DIR/inspect-backup-sql.py"
RESTORE_SCRIPT="$SCRIPT_DIR/restore-prod-backup-to-sandbox.sh"
RESTORE_WORKFLOW="$REPO_ROOT/.github/workflows/prod-db-restore-rehearsal.yml"

OVERALL="PASS"
BACKUP_ID=""
BACKUP_CREATED=""
RPO_SECONDS=""
SQL_STATUS="BLOCKED"
TLS_STATUS="BLOCKED"
EMPTY_STATUS="BLOCKED"
IAM_STATUS="BLOCKED"
SELECTED_MARKER=""

TMP="$(mktemp -d)"
REPORT="$TMP/report.tsv"
touch "$REPORT"
cleanup() {
  unset PGPASSWORD PGHOST PGPORT PGUSER PGDATABASE PGSSLMODE PGCONNECT_TIMEOUT \
    PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE || true
  rm -rf -- "$TMP"
}
trap cleanup EXIT

gate() {
  local name="$1" status="$2" detail="$3"
  printf '%s\t%s\t%s\n' "$name" "$status" "$detail" >> "$REPORT"
  if [[ "$status" != "PASS" ]]; then
    OVERALL="BLOCKED"
  fi
}

fail_closed() {
  local message="$1"
  echo "STOP: $message" >&2
  OVERALL="BLOCKED"
}

need_tools() {
  local tool
  for tool in aws jq tar sha256sum python3 psql openssl git; do
    command -v "$tool" >/dev/null 2>&1 || {
      fail_closed "Missing prerequisite: $tool"
      gate "prerequisites" "BLOCKED" "missing $tool"
      return 1
    }
  done
  gate "prerequisites" "PASS" "aws jq tar sha256sum python3 psql openssl git"
}

clean_libpq() {
  unset PGHOST PGPORT PGUSER PGDATABASE PGSSLMODE PGCONNECT_TIMEOUT PGPASSWORD \
    PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE \
    PGAPPNAME PGCHANNELBINDING PGSSLCERT PGSSLKEY PGSSLROOTCERT PGSSLCRL || true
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

echo "=== Step 22B read-only preflight (does not restore) ==="

need_tools || true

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
    for denied in "$SOURCE_REF" "$CANONICAL_DEV_PROJECT_REF" "$LEGACY_DEV_PROJECT_REF" "$INACTIVE_RESTORE_PROJECT_REF"; do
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
if [[ ! "$T0" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]; then
  fail_closed "STEP22B_REHEARSAL_T0 must be UTC YYYY-MM-DDTHH:MM:SSZ"
  gate "rehearsal_t0" "BLOCKED" "missing or invalid T0"
  T0_EPOCH=""
else
  T0_EPOCH="$(iso_to_epoch "$T0" 2>/dev/null || true)"
  if [[ -z "$T0_EPOCH" ]]; then
    fail_closed "STEP22B_REHEARSAL_T0 could not be parsed"
    gate "rehearsal_t0" "BLOCKED" "unparsed T0"
  else
    gate "rehearsal_t0" "PASS" "$T0"
  fi
fi

psql --version 2>/dev/null | grep -Eq '^psql \(PostgreSQL\) 17\.' || {
  fail_closed "PostgreSQL client 17 required"
  gate "psql_client" "BLOCKED" "not psql 17"
}
if psql --version 2>/dev/null | grep -Eq '^psql \(PostgreSQL\) 17\.'; then
  gate "psql_client" "PASS" "psql 17"
fi

ACCOUNT_SEEN=""
if [[ "$PIN_OK" == "yes" ]]; then
  ACCOUNT_SEEN="$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)"
  if [[ "$ACCOUNT_SEEN" != "$ACCOUNT" ]]; then
    fail_closed "Wrong AWS account"
    gate "aws_account" "BLOCKED" "expected $ACCOUNT"
  else
    gate "aws_account" "PASS" "$ACCOUNT"
  fi
else
  gate "aws_account" "BLOCKED" "skipped restore-ref pin"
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

if [[ "$ACCOUNT_SEEN" == "$ACCOUNT" ]]; then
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
      SELECTED_MARKER="completed/$BACKUP_ID.json"
      gate "backup_selection" "PASS" "$BACKUP_ID"
    fi
  fi
else
  gate "backup_selection" "BLOCKED" "skipped wrong account"
fi

verify_archive() {
  local id="$1"
  local day prefix archive
  day="$(printf '%s' "$id" | cut -c1-4)/$(printf '%s' "$id" | cut -c5-6)/$(printf '%s' "$id" | cut -c7-8)"
  prefix="backups/$day/$id"
  archive="profilerelaunch-prod-db-$id.tar.gz"
  aws s3 cp "s3://$BUCKET/$prefix/$archive" "$TMP/$archive" --region "$REGION" --only-show-errors
  aws s3 cp "s3://$BUCKET/$prefix/$archive.sha256" "$TMP/expected.sha256" --region "$REGION" --only-show-errors
  aws s3 cp "s3://$BUCKET/$prefix/manifest.json" "$TMP/manifest.json" --region "$REGION" --only-show-errors
  EXPECTED="$(tr -d '[:space:]' < "$TMP/expected.sha256")"
  ACTUAL="$(sha256sum "$TMP/$archive" | awk '{print $1}')"
  if [[ ! "$EXPECTED" =~ ^[0-9a-f]{64}$ || "$ACTUAL" != "$EXPECTED" ]]; then
    echo "checksum"
    return 1
  fi
  cmp -s "$TMP/manifest.json" "$TMP/completed.json" || {
    echo "manifest-completed-mismatch"
    return 1
  }
  printf '%s\n' roles.sql schema.sql data.sql history_schema.sql history_data.sql manifest.json | sort > "$TMP/expected-files"
  tar -tzf "$TMP/$archive" | sort > "$TMP/actual-files"
  diff -q "$TMP/expected-files" "$TMP/actual-files" >/dev/null || {
    echo "members"
    return 1
  }
  tar -xzf "$TMP/$archive" -C "$TMP"
  for file in roles.sql schema.sql data.sql history_schema.sql history_data.sql; do
    test -s "$TMP/$file" || {
      echo "empty-$file"
      return 1
    }
  done
  python3 "$CLASSIFY_HELPER" copy "$TMP/history_data.sql" \
    --require-policy current_overlay_baseline \
    --require-digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" >/dev/null || {
    echo "ledger"
    return 1
  }
  return 0
}

if [[ -n "$BACKUP_ID" ]]; then
  if VERIFY_ERROR="$(verify_archive "$BACKUP_ID")"; then
    gate "backup_checksum_manifest" "PASS" "sha256 members manifest"
    COPY_DIGEST="$(python3 "$CLASSIFY_HELPER" copy "$TMP/history_data.sql" | jq -r '.digest')"
    if [[ "$COPY_DIGEST" != "$APPROVED_PRODUCTION_LEDGER_DIGEST" ]]; then
      fail_closed "history_data.sql digest mismatch"
      gate "ledger_digest" "BLOCKED" "copy digest mismatch"
    else
      gate "ledger_digest" "PASS" "$APPROVED_PRODUCTION_LEDGER_DIGEST 42 rows"
    fi
    BACKUP_CREATED="$(jq -r '.created_at_utc' "$TMP/manifest.json")"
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
  else
    fail_closed "Backup archive verification failed"
    gate "backup_checksum_manifest" "BLOCKED" "${VERIFY_ERROR:-verify failed}"
    gate "ledger_digest" "BLOCKED" "archive not verified"
    gate "rpo_vs_t0" "BLOCKED" "archive not verified"
  fi
else
  gate "backup_checksum_manifest" "BLOCKED" "no backup selected"
  gate "ledger_digest" "BLOCKED" "no backup selected"
  gate "rpo_vs_t0" "BLOCKED" "no backup selected"
fi

if [[ -f "$TMP/schema.sql" ]]; then
  set +e
  python3 "$INSPECT_HELPER" --dir "$TMP" > "$TMP/sql-inspect.json"
  INSPECT_RC=$?
  set -e
  SQL_STATUS="$(jq -r '.status' "$TMP/sql-inspect.json" 2>/dev/null || echo BLOCKED)"
  UNREVIEWED_COUNT="$(jq -r '.unreviewed | length' "$TMP/sql-inspect.json" 2>/dev/null || echo 1)"
  REVIEWED_COUNT="$(jq -r '.reviewed | length' "$TMP/sql-inspect.json" 2>/dev/null || echo 0)"
  if [[ "$INSPECT_RC" -eq 0 && "$SQL_STATUS" == "PASS" && "$UNREVIEWED_COUNT" == "0" ]]; then
    gate "sql_inspection" "PASS" "reviewed=$REVIEWED_COUNT unreviewed=0"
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
PY
    gate "sql_inspection" "BLOCKED" "unreviewed=$UNREVIEWED_COUNT reviewed=$REVIEWED_COUNT"
  fi
else
  gate "sql_inspection" "BLOCKED" "dump members not extracted"
fi

PROVIDED_PASSWORD="${PGPASSWORD:-}"
clean_libpq
if [[ -n "$PROVIDED_PASSWORD" ]]; then
  export PGPASSWORD="$PROVIDED_PASSWORD"
fi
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
  if echo | openssl s_client -connect "${RESTORE_HOST}:5432" -servername "$RESTORE_HOST" -verify_return_error >/dev/null 2>"$TMP/tls.err"; then
    TLS_STATUS="PASS"
    gate "tls_endpoint" "PASS" "$RESTORE_HOST:5432 verify_return_error"
  else
    fail_closed "TLS endpoint identity check failed"
    gate "tls_endpoint" "BLOCKED" "openssl verify_return_error"
  fi
  export PGHOST="$RESTORE_HOST"
  export PGPORT="5432"
  export PGUSER="postgres.$PINNED_RESTORE_PROJECT_REF"
  export PGDATABASE="postgres"
  export PGSSLMODE="require"
  export PGCONNECT_TIMEOUT="15"
  if [[ -z "${PGPASSWORD:-}" && -t 0 && -r /dev/tty ]]; then
    IFS= read -r -s -p "Restore DB password (hidden, used for SELECT empty-check only): " PGPASSWORD < /dev/tty
    printf '\n' > /dev/tty
    export PGPASSWORD
  fi
  if [[ "${PGSSLMODE:-}" != "require" || -n "${PGHOSTADDR:-}" || -n "${PGSERVICE:-}" ]]; then
    fail_closed "libpq settings are not clean TLS-required Session pooler values"
    gate "libpq_settings" "BLOCKED" "polluted libpq"
  else
    gate "libpq_settings" "PASS" "PGSSLMODE=require PGPORT=5432 PGUSER=postgres.$PINNED_RESTORE_PROJECT_REF"
  fi
  if [[ -z "${PGPASSWORD:-}" ]]; then
    fail_closed "Empty restore password; empty-target SELECT not run"
    gate "empty_target" "BLOCKED" "no password"
  else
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

# Inventory-only evidence IAM: simulate ListBucket allowed and GetObject denied.
# Never GetObject, HeadObject, or copy evidence object bytes.
iam_inventory() {
  local caller_arn policy_arn sim
  caller_arn="$(aws sts get-caller-identity --query Arn --output text)"
  if [[ "$caller_arn" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/(.+)/([^/]+)$ ]]; then
    policy_arn="arn:aws:iam::${ACCOUNT}:role/${BASH_REMATCH[1]}"
  elif [[ "$caller_arn" =~ ^arn:aws:iam::${ACCOUNT}:user/ ]]; then
    policy_arn="$caller_arn"
  else
    echo "caller-arn"
    return 1
  fi
  if ! aws iam simulate-principal-policy \
    --policy-source-arn "$policy_arn" \
    --action-names s3:ListBucket s3:GetObject s3:PutObject s3:DeleteObject \
    --resource-arns "arn:aws:s3:::$EVIDENCE_BUCKET" "arn:aws:s3:::$EVIDENCE_BUCKET/*" \
    --output json > "$TMP/iam-sim.json"; then
    echo "simulate"
    return 1
  fi
  python3 - "$TMP/iam-sim.json" "$EVIDENCE_BUCKET" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
bucket = sys.argv[2]
bucket_arn = f"arn:aws:s3:::{bucket}"
object_arn = f"arn:aws:s3:::{bucket}/*"
results = data.get("EvaluationResults") or []

def decision(action, resource):
    for item in results:
        if item.get("EvalActionName") == action and item.get("EvalResourceName") == resource:
            return (item.get("EvalDecision") or "").lower()
    return ""

list_ok = decision("s3:ListBucket", bucket_arn) == "allowed"
get_obj = decision("s3:GetObject", object_arn)
put_obj = decision("s3:PutObject", object_arn)
del_obj = decision("s3:DeleteObject", object_arn)
denied = {"explicitdeny", "implicitdeny"}
if not list_ok:
    raise SystemExit("list-not-allowed")
if get_obj not in denied:
    raise SystemExit("get-object-not-denied")
if put_obj not in denied or del_obj not in denied:
    raise SystemExit("write-not-denied")
print("ok")
PY
}

list_evidence_count() {
  python3 - "$EVIDENCE_BUCKET" "$REGION" <<'PY'
import json, subprocess, sys
bucket, region = sys.argv[1], sys.argv[2]
raw = subprocess.check_output(
    [
        "aws", "s3api", "list-objects-v2",
        "--bucket", bucket,
        "--region", region,
        "--max-keys", "1",
        "--output", "json",
    ],
    text=True,
)
payload = json.loads(raw or "{}")
# KeyCount only. Never print object keys.
print(int(payload.get("KeyCount") or 0))
PY
}

if [[ "$ACCOUNT_SEEN" == "$ACCOUNT" ]]; then
  set +e
  IAM_DETAIL="$(iam_inventory 2>"$TMP/iam.err")"
  IAM_RC=$?
  set -e
  if [[ "$IAM_RC" -ne 0 || "$IAM_DETAIL" != "ok" ]]; then
    fail_closed "Inventory-only evidence IAM could not be proven"
    IAM_STATUS="BLOCKED"
    gate "s3_inventory_iam" "BLOCKED" "${IAM_DETAIL:-iam-sim-failed}"
  else
    set +e
    KEY_COUNT="$(list_evidence_count 2>"$TMP/list.err")"
    LIST_RC=$?
    set -e
    if [[ "$LIST_RC" -ne 0 ]]; then
      fail_closed "Evidence ListBucket failed"
      gate "s3_inventory_iam" "BLOCKED" "list-objects failed"
    else
      IAM_STATUS="PASS"
      gate "s3_inventory_iam" "PASS" "ListBucket allowed; GetObject/PutObject/DeleteObject denied; KeyCount=$KEY_COUNT"
    fi
  fi
else
  gate "s3_inventory_iam" "BLOCKED" "skipped wrong account"
fi

echo
echo "=== STEP 22B PREFLIGHT REPORT ==="
echo "recovery_project: $PINNED_RESTORE_PROJECT_NAME $PINNED_RESTORE_PROJECT_REF org $PINNED_RESTORE_ORG_NAME region $PINNED_RESTORE_REGION"
echo "backup_id: ${BACKUP_ID:-none}"
echo "backup_created_at_utc: ${BACKUP_CREATED:-none}"
echo "rehearsal_t0: ${T0:-none}"
echo "rpo_seconds: ${RPO_SECONDS:-none}"
echo "sql_inspection: $SQL_STATUS"
echo "tls_endpoint: $TLS_STATUS"
echo "empty_target: $EMPTY_STATUS"
echo "s3_inventory_iam: $IAM_STATUS"
echo "hosted_restore: disabled"
echo "restore_executed: no"
echo "database_writes: no"
echo "evidence_bytes_read: no"
echo "--- gates ---"
while IFS=$'\t' read -r name status detail; do
  printf '  %-28s %-8s %s\n' "$name" "$status" "$detail"
done < "$REPORT"
echo "OVERALL: $OVERALL"
if [[ "$OVERALL" != "PASS" ]]; then
  echo "BLOCKED is a valid preflight result. Do not restore. Do not paste dump SQL."
  exit 2
fi
echo "PASS: read-only preflight only. Restore remains separately authorised."
exit 0
