#!/usr/bin/env bash
# SEC-01: Restore a reviewed production logical backup into the dedicated,
# empty ProfileRelaunch-Restore-22B Supabase project. Never use for PROD or DEV.
# Usage: bash scripts/recovery/restore-prod-backup-to-sandbox.sh YYYYMMDDTHHMMSSZ
set -euo pipefail
set +x
umask 077
export AWS_PAGER=""

if [[ $# -ne 1 || ! "$1" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
  echo "STOP: Supply one UTC backup ID (YYYYMMDDTHHMMSSZ)" >&2
  exit 2
fi

REGION="eu-west-2"
ACCOUNT="337909767363"
BUCKET="profilerelaunch-prod-db-backups-euw2-20261005"
SOURCE_REF="cxwwekdzkkjjbiyofrov"
INACTIVE_RESTORE_PROJECT_REF="mguynvowyhupycznwbyd"
DELETED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"
CANONICAL_DEV_PROJECT_REF="zxrpyhqjlkkyjphctiam"
LEGACY_DEV_PROJECT_REF="rmzozuiamjcclvtgutgd"
# Hard-pin. Env APPROVED_RESTORE_PROJECT_REF must equal this constant; env
# alone is not a sufficient control. Do not restore to Production, either
# DEV project, the inactive historical restore project, or the permanently
# deleted previous Restore-22B project.
PINNED_RESTORE_PROJECT_NAME="ProfileRelaunch-Restore-22B"
PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"
PINNED_RESTORE_ORG_NAME="ProfileRelaunch-Recovery"
PINNED_RESTORE_REGION="eu-west-2"
APPROVED_PRODUCTION_LEDGER_DIGEST="4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
APPROVED_RECOVERY_ROLE="ProfileRelaunchStep22BRecoveryExecution"
PINNED_SUPABASE_CA_SHA256="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLASSIFY_HELPER="$SCRIPT_DIR/classify-production-ledger.py"
SCORE_HELPER="$SCRIPT_DIR/step-22b-score-post-restore.py"
NEUTRALIZE_DEFAULT_ACLS="$SCRIPT_DIR/neutralize-restore-default-acls.sql"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
ID="$1"
BACKUP_DAY="$(printf '%s' "$ID" | cut -c1-4)/$(printf '%s' "$ID" | cut -c5-6)/$(printf '%s' "$ID" | cut -c7-8)"
PREFIX="backups/$BACKUP_DAY/$ID"
ARCHIVE="profilerelaunch-prod-db-$ID.tar.gz"

for tool in aws jq tar sha256sum python3 psql openssl timeout git; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "STOP: Missing prerequisite: $tool" >&2
    exit 2
  }
done
if [[ ! -f "$NEUTRALIZE_DEFAULT_ACLS" ]]; then
  echo "STOP: Missing destination default-ACL neutralization SQL" >&2
  exit 2
fi

APPROVED="${APPROVED_RESTORE_PROJECT_REF:-}"
if [[ "$APPROVED" != "$PINNED_RESTORE_PROJECT_REF" ]]; then
  echo "STOP: APPROVED_RESTORE_PROJECT_REF must equal the source-pinned restore ref $PINNED_RESTORE_PROJECT_REF. Env var alone is not a sufficient control. $INACTIVE_RESTORE_PROJECT_REF and $DELETED_RESTORE_PROJECT_REF are not approved." >&2
  exit 2
fi
for denied in "$SOURCE_REF" "$CANONICAL_DEV_PROJECT_REF" "$LEGACY_DEV_PROJECT_REF" "$INACTIVE_RESTORE_PROJECT_REF" "$DELETED_RESTORE_PROJECT_REF"; do
  if [[ "$PINNED_RESTORE_PROJECT_REF" == "$denied" || "$APPROVED" == "$denied" ]]; then
    echo "STOP: Restore target is not an approved empty throwaway project" >&2
    exit 2
  fi
done
RESTORE_REF="$PINNED_RESTORE_PROJECT_REF"
EXPECTED_TARGET_PROJECT_REF="$RESTORE_REF"
APPROVED_ID="${STEP22B_APPROVED_BACKUP_ID:-}"
APPROVED_SHA="${STEP22B_APPROVED_ARCHIVE_SHA256:-}"
if [[ "$APPROVED_ID" != "$ID" ]]; then
  echo "STOP: Restore ID must equal STEP22B_APPROVED_BACKUP_ID from a reviewed preflight" >&2
  exit 2
fi
if [[ ! "$APPROVED_SHA" =~ ^[0-9a-f]{64}$ ]]; then
  echo "STOP: STEP22B_APPROVED_ARCHIVE_SHA256 from reviewed preflight is required" >&2
  exit 2
fi
APPROVED_COMMIT="${STEP22B_APPROVED_SOURCE_COMMIT:-}"
if [[ ! "$APPROVED_COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
  echo "STOP: STEP22B_APPROVED_SOURCE_COMMIT from reviewed preflight is required" >&2
  exit 2
fi
HEAD_COMMIT="$(git -C "$REPO_ROOT" rev-parse HEAD)" || {
  echo "STOP: git rev-parse HEAD failed" >&2
  exit 2
}
if [[ "$APPROVED_COMMIT" != "$HEAD_COMMIT" ]]; then
  echo "STOP: HEAD must equal STEP22B_APPROVED_SOURCE_COMMIT from reviewed preflight" >&2
  exit 2
fi
HEAD_NAME="$(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD)" || {
  echo "STOP: git rev-parse --abbrev-ref HEAD failed" >&2
  exit 2
}
if [[ "$HEAD_NAME" != "HEAD" ]]; then
  echo "STOP: Restore must run from a clean detached checkout of the reviewed commit" >&2
  exit 2
fi
if ! SOURCE_DIRTY="$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no -- \
  scripts/recovery \
  infra/aws/step-22b-recovery-execution-role.yaml \
  .github/workflows/prod-db-restore-rehearsal.yml \
  docs/admin/step-22b-execution-plan.md \
  docs/admin/step-22b-recovery-rehearsal.md)"; then
  echo "STOP: git status failed; cannot bind reviewed source" >&2
  exit 2
fi
if [[ -n "$SOURCE_DIRTY" ]]; then
  echo "STOP: Working tree is dirty; HEAD does not bind reviewed source" >&2
  exit 2
fi

TMP="$(mktemp -d)"
LOG="$(mktemp "$HOME/sec01-restore-$ID-XXXXXX.log")"
START="$(date +%s)"
cleanup() {
  unset PGPASSWORD PGHOST PGPORT PGUSER PGDATABASE PGSSLMODE PGCONNECT_TIMEOUT \
    PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE \
    PGSSLROOTCERT PGCHANNELBINDING PGSSLCERT PGSSLKEY PGSSLCRL PGAPPNAME || true
  rm -rf -- "$TMP"
}
trap cleanup EXIT

echo "=== 1. Verify AWS account and PostgreSQL client ==="
test "$(aws sts get-caller-identity --query Account --output text)" = "$ACCOUNT" || {
  echo "STOP: Wrong AWS account" >&2
  exit 2
}
CALLER_ARN="$(aws sts get-caller-identity --query Arn --output text)" || {
  echo "STOP: Cannot read caller ARN" >&2
  exit 2
}
if [[ "$CALLER_ARN" == "arn:aws:iam::${ACCOUNT}:root" ]]; then
  echo "STOP: iam:root is refused; assume ${APPROVED_RECOVERY_ROLE} from the approved operator principal after separate IAM approval" >&2
  exit 2
fi
if [[ ! "$CALLER_ARN" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/${APPROVED_RECOVERY_ROLE}/[^/]+$ ]]; then
  echo "STOP: Caller must be assumed-role/${APPROVED_RECOVERY_ROLE} before any Production archive download or recovery DB contact" >&2
  exit 2
fi
psql --version | grep -Eq '^psql \(PostgreSQL\) 17\.' || {
  echo "STOP: PostgreSQL client 17 required" >&2
  exit 2
}
echo "PASS: Account and PostgreSQL 17 verified"

echo "=== 2. Download original backup from private S3 ==="
aws s3 cp "s3://$BUCKET/$PREFIX/$ARCHIVE" "$TMP/$ARCHIVE" \
  --region "$REGION" --only-show-errors
aws s3 cp "s3://$BUCKET/$PREFIX/$ARCHIVE.sha256" "$TMP/expected.sha256" \
  --region "$REGION" --only-show-errors
aws s3 cp "s3://$BUCKET/$PREFIX/manifest.json" "$TMP/manifest.json" \
  --region "$REGION" --only-show-errors
aws s3 cp "s3://$BUCKET/completed/$ID.json" "$TMP/completed.json" \
  --region "$REGION" --only-show-errors

echo "=== 3. Verify archive integrity and Production origin ==="
EXPECTED="$(tr -d '[:space:]' < "$TMP/expected.sha256")"
ACTUAL="$(sha256sum "$TMP/$ARCHIVE" | awk '{print $1}')"
if [[ ! "$EXPECTED" =~ ^[0-9a-f]{64}$ || "$ACTUAL" != "$EXPECTED" ]]; then
  echo "STOP: Archive SHA-256 mismatch" >&2
  exit 2
fi
if [[ "$ACTUAL" != "$APPROVED_SHA" ]]; then
  echo "STOP: Archive SHA-256 is not the preflight-approved hash" >&2
  exit 2
fi
cmp -s "$TMP/manifest.json" "$TMP/completed.json" || {
  echo "STOP: Completion marker differs from manifest" >&2
  exit 2
}
jq -e --arg id "$ID" --arg source "$SOURCE_REF" --arg digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" '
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
' "$TMP/manifest.json" >/dev/null || {
  echo "STOP: Unexpected manifest, overlay ledger mismatch or RPO gap" >&2
  exit 2
}
EXPECTED_HEAD="$(jq -r '.database_migration_head' "$TMP/manifest.json")"

printf '%s\n' roles.sql schema.sql data.sql history_schema.sql \
  history_data.sql manifest.json | sort > "$TMP/expected-files"
tar -tzf "$TMP/$ARCHIVE" | sort > "$TMP/actual-files"
diff -q "$TMP/expected-files" "$TMP/actual-files" || {
  echo "STOP: Archive member list mismatch" >&2
  exit 2
}
tar -xzf "$TMP/$ARCHIVE" -C "$TMP"
cmp -s "$TMP/manifest.json" "$TMP/completed.json" || {
  echo "STOP: Manifest inside archive differs from completed marker" >&2
  exit 2
}
for file in roles.sql schema.sql data.sql history_schema.sql history_data.sql; do
  test -s "$TMP/$file" || {
    echo "STOP: Missing or empty $file" >&2
    exit 2
  }
done
python3 "$CLASSIFY_HELPER" copy "$TMP/history_data.sql" \
  --require-policy current_overlay_baseline \
  --require-digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" >/dev/null || {
  echo "STOP: Archive history_data.sql ledger is not the approved overlay baseline" >&2
  exit 2
}
copy_digest="$(python3 "$CLASSIFY_HELPER" copy "$TMP/history_data.sql" | jq -r '.digest')"
manifest_digest="$(jq -r '.ledger_digest' "$TMP/manifest.json")"
if [[ "$copy_digest" != "$manifest_digest" ]]; then
  echo "STOP: Archive history_data.sql ledger does not match the manifest digest" >&2
  exit 2
fi
echo "PASS: SHA-256, six archive members, overlay ledger, manifest and source verified"
python3 "$SCORE_HELPER" dump-acl "$TMP/schema.sql" >>"$LOG" || true
echo "REVIEW_REQUIRED: dump default-ACL heuristic is diagnostic only and is not backup-time proof. Manual review of the selected archive ID, checksum and normalized ACL effect against the live Production catalog snapshot is required before backup-bound fidelity PASS."

echo "=== 4. Apply reviewed managed-role workaround in temporary copy ==="
python3 - "$TMP/roles.sql" "$TMP/roles-restore.sql" <<'PY'
from pathlib import Path
import re
import sys

lines = Path(sys.argv[1]).read_text().splitlines(keepends=True)
if len(lines) != 15:
    raise SystemExit("STOP: roles.sql changed; review before adapting workaround")

statement = lines[12].strip()
pattern = (
    r'GRANT\s+SET\s+ON\s+PARAMETER\s+'
    r'"log_min_messages"\s+TO\s+[^;\r\n]+;'
)
if not re.fullmatch(pattern, statement, re.IGNORECASE):
    raise SystemExit("STOP: Expected quoted log_min_messages grant not found")
if sum("log_min_messages" in line.lower() for line in lines) != 1:
    raise SystemExit("STOP: Unexpected extra logging-parameter references")

lines[12] = "-- Omitted unsupported Supabase-managed logging-parameter grant\n"
Path(sys.argv[2]).write_text("".join(lines))
print("PASS: One unsupported GRANT SET omitted; all other lines preserved")
PY

echo "=== 5. Connect only to the dedicated disposable Restore project ==="
for var in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE; do
  if [[ -n "${!var:-}" ]]; then
    echo "STOP: Inherited libpq routing variable $var could redirect the restore" >&2
    exit 2
  fi
done
for var in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE \
  PGHOST PGPORT PGSSLMODE PGSSLROOTCERT PGCHANNELBINDING PGSSLCERT PGSSLKEY PGSSLCRL \
  PGPASSWORD PGUSER PGDATABASE PGCONNECT_TIMEOUT PGAPPNAME; do
  unset "$var" || true
done
echo "Approved destination: $PINNED_RESTORE_PROJECT_NAME ($RESTORE_REF), $PINNED_RESTORE_REGION, org $PINNED_RESTORE_ORG_NAME"
echo "Enter the Session pooler hostname from THAT project's Supabase Connect panel."
IFS= read -r -p "Restore pooler hostname: " RESTORE_HOST < /dev/tty
if [[ ! "$RESTORE_HOST" =~ ^aws-[0-9]+-eu-west-2\.pooler\.supabase\.com$ ]]; then
  echo "STOP: Unexpected pooler hostname" >&2
  exit 2
fi
python3 "$SCRIPT_DIR/validate-supabase-ca.py" \
  --file "${STEP22B_SUPABASE_CA_FILE:-}" \
  --expected-sha256 "${STEP22B_EXPECTED_SUPABASE_CA_SHA256:-$PINNED_SUPABASE_CA_SHA256}" \
  >"$TMP/ca.json" || {
  echo "STOP: Official recovery-project Supabase CA is required (do not use openssl s_client -showcerts; never disable TLS verification)" >&2
  exit 2
}
CA_FILE="$(jq -r '.path' "$TMP/ca.json")"
CA_SHA="$(jq -r '.sha256' "$TMP/ca.json")"
if [[ -z "$CA_FILE" || -z "$CA_SHA" ]]; then
  echo "STOP: Supabase CA validation produced no fingerprint" >&2
  exit 2
fi
if ! timeout 20 openssl s_client \
  -starttls postgres \
  -connect "${RESTORE_HOST}:5432" \
  -servername "$RESTORE_HOST" \
  -verify_hostname "$RESTORE_HOST" \
  -verify_return_error \
  -CAfile "$CA_FILE" \
  </dev/null >/dev/null 2>/dev/null; then
  echo "STOP: TLS endpoint identity check failed; database not contacted" >&2
  exit 2
fi
export PGHOST="$RESTORE_HOST"
export PGPORT="5432"
export PGUSER="postgres.$RESTORE_REF"
export PGDATABASE="postgres"
export PGSSLMODE="verify-full"
export PGSSLROOTCERT="$CA_FILE"
export PGCONNECT_TIMEOUT="15"
echo "PASS: TLS verify-full with operator-supplied Supabase CA sha256=$CA_SHA"
if [[ -n "${PGHOSTADDR:-}" || -n "${PGSERVICE:-}" || -n "${PGOPTIONS:-}" ]]; then
  echo "STOP: Inherited libpq routing could redirect the restore" >&2
  exit 2
fi
IFS= read -r -s -p "Restore DB password (hidden): " PGPASSWORD < /dev/tty
printf '\n' > /dev/tty
export PGPASSWORD
if [[ -z "$PGPASSWORD" ]]; then
  echo "STOP: Empty restore password" >&2
  exit 2
fi

echo "=== 6. Fail closed unless the destination is empty ==="
CHECK="$(psql -X -qAt -v ON_ERROR_STOP=1 -c "
  SELECT current_database() || '|' ||
    (current_setting('server_version_num')::integer / 10000)::text || '|' ||
    (SELECT count(*) FROM pg_catalog.pg_tables
     WHERE schemaname='public')::text || '|' ||
    (SELECT count(*) FROM auth.users)::text || '|' ||
    (SELECT count(*) FROM storage.objects)::text || '|' ||
    (to_regclass('supabase_migrations.schema_migrations') IS NOT NULL)::text;
" 2>/dev/null)" || {
  echo "STOP: Connection or destination preflight failed" >&2
  exit 2
}
if [[ "$CHECK" != "postgres|17|0|0|0|false" ]]; then
  echo "STOP: Target is not empty. Never overwrite a previously restored copy." >&2
  exit 2
fi
echo "PASS: Empty, dedicated PostgreSQL 17 recovery target"

echo "This operation writes ONLY to project $RESTORE_REF and may restore personal data."
IFS= read -r -p "Type RESTORE $RESTORE_REF to proceed: " CONFIRM < /dev/tty
if [[ "$CONFIRM" != "RESTORE $RESTORE_REF" ]]; then
  echo "STOP: Operator did not confirm the destination" >&2
  exit 2
fi

echo "=== 7. Restore roles, neutralize destination default ACLs, schema and data in one transaction ==="
if ! psql -X -q -v ON_ERROR_STOP=1 --single-transaction \
  --file "$TMP/roles-restore.sql" \
  --file "$NEUTRALIZE_DEFAULT_ACLS" \
  --file "$TMP/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$TMP/data.sql" > "$LOG" 2>&1; then
  echo "FAIL: Main restore transaction failed. Do NOT blindly retry." >&2
  echo "Inspect the private CloudShell log (may contain sensitive SQL)." >&2
  exit 1
fi
echo "PASS: Main restore completed"

echo "=== 8. Restore migration history in a separate transaction ==="
if ! psql -X -q -v ON_ERROR_STOP=1 --single-transaction \
  --file "$TMP/history_schema.sql" \
  --file "$TMP/history_data.sql" >> "$LOG" 2>&1; then
  echo "FAIL: Migration-history restore failed; main restore may be committed." >&2
  echo "Do NOT retry until the recovery target has been inspected." >&2
  exit 1
fi
echo "PASS: Migration history restored"

echo "=== 9. Verify restored migration head and counts ==="
RESTORED_HEAD="$(psql -X -qAt -v ON_ERROR_STOP=1 -c "
  SELECT version || '|' || name
  FROM supabase_migrations.schema_migrations
  ORDER BY version DESC LIMIT 1;
")"
if [[ "$RESTORED_HEAD" != "$EXPECTED_HEAD" || "$RESTORED_HEAD" != "20261017114946|get_help_legacy_country_match_prod_v1" ]]; then
  echo "FAIL: Restored migration head differs from the approved overlay baseline" >&2
  exit 1
fi
RESTORED_LEDGER="$(
  psql -X -qAt -v ON_ERROR_STOP=1 -c "
    SELECT version || '|' || name
    FROM supabase_migrations.schema_migrations
    ORDER BY version;
  "
)"
python3 "$CLASSIFY_HELPER" lines --require-policy current_overlay_baseline --require-digest "$APPROVED_PRODUCTION_LEDGER_DIGEST" <<<"$RESTORED_LEDGER" >/dev/null || {
  echo "FAIL: Restored ledger identity is not the approved 42-row overlay baseline" >&2
  exit 1
}
echo "PASS: Migration head and overlay ledger identity matched"
psql -X -qAt -v ON_ERROR_STOP=1 -F ' | ' -c "
  SELECT 'Public tables', count(*)::text FROM pg_catalog.pg_tables
    WHERE schemaname='public'
  UNION ALL SELECT 'Public tables with RLS', count(*)::text
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n
      ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relrowsecurity
  UNION ALL SELECT 'Auth users', count(*)::text FROM auth.users
  UNION ALL SELECT 'Storage metadata', count(*)::text FROM storage.objects
  UNION ALL SELECT 'Migration records', count(*)::text
    FROM supabase_migrations.schema_migrations;
"

echo "Restore script elapsed seconds: $(($(date +%s) - START))"
echo "SUCCESS: SEC-01 isolated logical database restore completed"
echo "Backup ID: $ID; target ref: $RESTORE_REF; SQL workaround: one grant omitted"
echo "Original S3 archive unchanged; DEV and PROD were not restore destinations"
echo "Temporary SQL files are removed on exit"
