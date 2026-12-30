#!/usr/bin/env bash
# Reusable operator entry point. No AWS mutations; restore mode requires separate
# owner approval, reviewed backup identity and interactive destination confirmation.
set -euo pipefail
set +x
umask 077
export AWS_PAGER=""
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
stop() { echo "STOP: $1" >&2; exit 2; }
[[ $# == 1 ]] || stop "usage: step-22b-operator.sh preflight|restore|validate"
MODE="$1"
case "$MODE" in preflight|restore|validate) ;; *) stop "unknown mode" ;; esac
for tool in aws jq git psql; do
  command -v "$tool" >/dev/null || stop "missing $tool"
done
[[ "${STEP22B_REVIEWED_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]] || stop "set STEP22B_REVIEWED_COMMIT to independently reviewed SHA"
[[ "$(git -C "$ROOT" rev-parse HEAD)" == "$STEP22B_REVIEWED_COMMIT" ]] || stop "wrong source commit"
[[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" == HEAD ]] || stop "checkout reviewed commit detached"
[[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ]] || stop "dirty checkout"
psql --version | grep -Eq '^psql \(PostgreSQL\) 17\.' || stop "PostgreSQL 17 required; see the operator runbook"
[[ "$(aws sts get-caller-identity --query Arn --output text)" == "arn:aws:iam::337909767363:user/profilerelaunch-recovery-operator" ]] || stop "use the dedicated MFA recovery operator CloudShell, not root or an assumed session"
[[ -r "${STEP22B_SUPABASE_CA_FILE:-$HOME/prod-ca-2021.crt}" ]] || stop "official recovery CA file missing"
export STEP22B_SUPABASE_CA_FILE="${STEP22B_SUPABASE_CA_FILE:-$HOME/prod-ca-2021.crt}"
export STEP22B_EXPECTED_SUPABASE_CA_SHA256=807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa
export APPROVED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos
unset EXPECTED_TARGET_PROJECT_REF
if [[ "$MODE" == restore ]]; then
  [[ "${STEP22B_APPROVED_BACKUP_ID:-}" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || stop "reviewed backup ID required"
  [[ "${STEP22B_APPROVED_ARCHIVE_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || stop "reviewed archive checksum required"
  [[ "${STEP22B_APPROVED_SOURCE_COMMIT:-}" == "$STEP22B_REVIEWED_COMMIT" ]] || stop "restore must use exact preflight-reviewed commit"
fi
ROLE_CREDS="$(aws sts assume-role \
  --role-arn arn:aws:iam::337909767363:role/ProfileRelaunchStep22BRecoveryExecution \
  --role-session-name "step22b-$MODE" --duration-seconds 3600 --output json)"
export AWS_ACCESS_KEY_ID="$(jq -er '.Credentials.AccessKeyId' <<<"$ROLE_CREDS")"
export AWS_SECRET_ACCESS_KEY="$(jq -er '.Credentials.SecretAccessKey' <<<"$ROLE_CREDS")"
export AWS_SESSION_TOKEN="$(jq -er '.Credentials.SessionToken' <<<"$ROLE_CREDS")"
unset ROLE_CREDS
case "$MODE" in
  preflight)
    export STEP22B_REHEARSAL_T0="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    bash "$DIR/step-22b-preflight.sh"
    ;;
  restore)
    bash "$DIR/restore-prod-backup-to-sandbox.sh" "$STEP22B_APPROVED_BACKUP_ID"
    ;;
  validate)
    export STEP22B_VALIDATION_COMMIT="$STEP22B_REVIEWED_COMMIT"
    if [[ -z "${STEP22B_ARCHIVE_REVIEW_FILE:-}"
          && "${STEP22B_APPROVED_BACKUP_ID:-}" =~ ^[0-9]{8}T[0-9]{6}Z$
          && "${STEP22B_APPROVED_ARCHIVE_SHA256:-}" =~ ^[a-f0-9]{64}$ ]] \
       && jq -e --arg id "$STEP22B_APPROVED_BACKUP_ID" --arg sha "$STEP22B_APPROVED_ARCHIVE_SHA256" \
          '.archive_id == $id and .archive_sha256 == $sha and .acl_effect_reviewed == true
           and .matches_live_baseline == true and .policy == "live_production_catalog_2026-12-30"' \
          "$DIR/restore-acl-archive-review.json" >/dev/null; then
      export STEP22B_ARCHIVE_REVIEW_FILE="$DIR/restore-acl-archive-review.json"
    fi
    bash "$DIR/step-22b-post-restore.sh"
    ;;
esac
