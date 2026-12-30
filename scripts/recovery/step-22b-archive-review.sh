#!/usr/bin/env bash
# Step 22B read-only CloudShell archive ACL review. Never restores, never
# writes SQL, never reads evidence object bytes, never prints dump SQL.
# Caller must already be assumed-role/ProfileRelaunchStep22BRecoveryExecution.
set -euo pipefail
set +x
umask 077
export AWS_PAGER=""

REGION="eu-west-2"
ACCOUNT="337909767363"
BUCKET="profilerelaunch-prod-db-backups-euw2-20261005"
APPROVED_RECOVERY_ROLE="ProfileRelaunchStep22BRecoveryExecution"
PINNED_ARCHIVE_ID="20261230T183912Z"
PINNED_ARCHIVE_SHA256="f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1"
PINNED_RESTORE_SOURCE="012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d"
PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REVIEW_HELPER="$SCRIPT_DIR/review-archive-acl.py"

stop() { echo "STOP: $1" >&2; exit 2; }

for tool in aws jq tar sha256sum python3 git; do
  command -v "$tool" >/dev/null || stop "missing $tool"
done
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$ACCOUNT" ]] || stop "wrong AWS account"
caller="$(aws sts get-caller-identity --query Arn --output text)"
[[ "$caller" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/${APPROVED_RECOVERY_ROLE}/[^/]+$ ]] || stop "approved assumed recovery role required"

BACKUP_ID="${STEP22B_APPROVED_BACKUP_ID:-$PINNED_ARCHIVE_ID}"
ARCHIVE_SHA="${STEP22B_APPROVED_ARCHIVE_SHA256:-$PINNED_ARCHIVE_SHA256}"
SOURCE_COMMIT="${STEP22B_APPROVED_SOURCE_COMMIT:-$PINNED_RESTORE_SOURCE}"
[[ "$BACKUP_ID" == "$PINNED_ARCHIVE_ID" ]] || stop "archive review is bound to $PINNED_ARCHIVE_ID"
[[ "$ARCHIVE_SHA" == "$PINNED_ARCHIVE_SHA256" ]] || stop "archive SHA-256 pin mismatch"
[[ "$SOURCE_COMMIT" == "$PINNED_RESTORE_SOURCE" ]] || stop "restore source pin mismatch"
[[ "${APPROVED_RESTORE_PROJECT_REF:-$PINNED_RESTORE_PROJECT_REF}" == "$PINNED_RESTORE_PROJECT_REF" ]] || stop "wrong recovery ref"

TMP="$(mktemp -d)"
cleanup() { rm -rf -- "$TMP"; }
trap cleanup EXIT

if [[ -n "${STEP22B_ARCHIVE_REVIEW_DIR:-}" ]]; then
  [[ -d "$STEP22B_ARCHIVE_REVIEW_DIR" ]] || stop "archive review directory missing"
  EXTRACT="$STEP22B_ARCHIVE_REVIEW_DIR"
else
  day="$(printf '%s' "$BACKUP_ID" | cut -c1-4)/$(printf '%s' "$BACKUP_ID" | cut -c5-6)/$(printf '%s' "$BACKUP_ID" | cut -c7-8)"
  prefix="backups/$day/$BACKUP_ID"
  archive="profilerelaunch-prod-db-$BACKUP_ID.tar.gz"
  aws s3 cp "s3://$BUCKET/$prefix/$archive" "$TMP/$archive" --region "$REGION" --only-show-errors \
    || stop "archive download failed"
  aws s3 cp "s3://$BUCKET/$prefix/$archive.sha256" "$TMP/expected.sha256" --region "$REGION" --only-show-errors \
    || stop "checksum download failed"
  expected="$(tr -d '[:space:]' < "$TMP/expected.sha256")"
  actual="$(sha256sum "$TMP/$archive" | awk '{print $1}')"
  [[ "$expected" == "$PINNED_ARCHIVE_SHA256" && "$actual" == "$PINNED_ARCHIVE_SHA256" ]] || stop "archive checksum mismatch"
  python3 - "$TMP/$archive" "$TMP/extract" <<'PY' || stop "unsafe archive members"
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
  EXTRACT="$TMP/extract"
  rm -f -- "$TMP/$archive" "$TMP/expected.sha256"
  rm -f -- "$EXTRACT/data.sql" "$EXTRACT/history_data.sql"
fi

python3 "$REVIEW_HELPER" \
  --dir "$EXTRACT" \
  --archive-id "$BACKUP_ID" \
  --archive-sha256 "$ARCHIVE_SHA" \
  --source-commit "$SOURCE_COMMIT"
