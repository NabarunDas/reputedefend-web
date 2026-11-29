#!/usr/bin/env bash
# Operator/GitHub hosted path for OPS-DEV-R2. Never print secret values.
set -euo pipefail

EXPECTED_REF="zxrpyhqjlkkyjphctiam"
PINNED_CLI="2.119.0"
EXPECTED_COUNT="130"
EXPECTED_HEAD="20261128140000"
ROOT="${GITHUB_WORKSPACE:-$(cd "$(dirname "$0")/.." && pwd)}"
PHASE="${PHASE:-dry-run}"
AUTHORISE="${AUTHORISE_PROJECT_REF:-}"
SOURCE_SHA="${SOURCE_SHA:-}"
CONFIRM_DRY_RUN="${CONFIRM_DRY_RUN_REVIEWED:-false}"
APPLY_MIGRATIONS="${APPLY_MIGRATIONS:-false}"

cd "$ROOT"

if [[ "$AUTHORISE" != "$EXPECTED_REF" ]]; then
  echo "Refused: authorise_project_ref is not profilerelaunch-clean-dev."
  exit 2
fi

if [[ ! "$SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Refused: source_sha must be 40 lowercase hex characters."
  exit 2
fi

got="$(git rev-parse HEAD)"
if [[ "$got" != "$SOURCE_SHA" ]]; then
  echo "Refused: checked-out SHA does not match source_sha."
  exit 2
fi

files="$(find supabase/migrations -maxdepth 1 -name '*.sql' | wc -l | tr -d ' ')"
head_file="$(find supabase/migrations -maxdepth 1 -name '*.sql' | sort | tail -n 1)"
head_version="$(basename "$head_file" | cut -c1-14)"
if [[ "$files" != "$EXPECTED_COUNT" || "$head_version" != "$EXPECTED_HEAD" ]]; then
  echo "Refused: source inventory is $files files head $head_version, expected $EXPECTED_COUNT / $EXPECTED_HEAD."
  exit 2
fi

: "${CLEAN_DEV_SUPABASE_DB_URL:?Missing CLEAN_DEV_SUPABASE_DB_URL}"

printf '%s' "$CLEAN_DEV_SUPABASE_DB_URL" | node "$ROOT/scripts/ops-dev-r2-url.mjs" --stdin >/tmp/ops-dev-r2-url.json
if [[ "$(node -e 'const fs=require("fs"); const j=JSON.parse(fs.readFileSync("/tmp/ops-dev-r2-url.json","utf8")); process.exit(j.ok?0:2)')" -ne 0 ]]; then
  echo "Refused: database URL failed clean-dev host/user/ssl checks."
  cat /tmp/ops-dev-r2-url.json
  exit 2
fi
rm -f /tmp/ops-dev-r2-url.json

if ! command -v supabase >/dev/null; then
  echo "Refused: supabase CLI is not installed."
  exit 2
fi
cli_version="$(supabase --version)"
if [[ "$cli_version" != *"$PINNED_CLI"* ]]; then
  echo "Refused: supabase CLI is '$cli_version', expected $PINNED_CLI."
  exit 2
fi
supabase db push --help >/tmp/ops-dev-r2-db-push-help.txt
if ! grep -q -- '--db-url' /tmp/ops-dev-r2-db-push-help.txt; then
  echo "Refused: pinned CLI db push help has no --db-url."
  exit 2
fi

preflight() {
  psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -t -A -F $'\t' -c "
select
  (select count(*)::int from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') as public_tables,
  case when to_regclass('supabase_migrations.schema_migrations') is null then 0
       else (select count(*)::int from supabase_migrations.schema_migrations) end as migration_rows,
  case when to_regclass('auth.users') is null then 0
       else (select count(*)::int from auth.users) end as auth_users;
"
}

postflight_ledger() {
  psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -t -A -F $'\t' -c "
select
  (select count(*)::int from supabase_migrations.schema_migrations) as migration_rows,
  (select version from supabase_migrations.schema_migrations order by version desc limit 1) as head;
"
}

if [[ "$PHASE" == "restore" || "$PHASE" == "approved-config-restore" ]]; then
  echo "Refused: approved-configuration restore is not a GitHub Actions phase. Bind Admin first, then run the operator restore documented in docs/ops/OPS-DEV-R2-clean-deploy.md."
  exit 2
fi

if [[ "$PHASE" == "verify-ledger" ]]; then
  ledger="$(postflight_ledger | tr -d '[:space:]')"
  echo "ledger=$ledger"
  if [[ "$ledger" != "${EXPECTED_COUNT}${EXPECTED_HEAD}" ]]; then
    echo "Refused: hosted ledger is not 130 / $EXPECTED_HEAD."
    exit 2
  fi
  echo "verify-ledger ok. Catalogue restore is a later operator phase."
  exit 0
fi

rows="$(preflight | tr -d '[:space:]')"
echo "preflight=$rows"
if [[ "$rows" != "000" ]]; then
  echo "Refused: clean DEV is not empty (public tables / migrations / auth users)."
  exit 2
fi

echo "Mandatory dry-run (no apply):"
supabase db push --include-all --skip-vault --dry-run --yes --workdir "$ROOT" --db-url "$CLEAN_DEV_SUPABASE_DB_URL"

if [[ "$PHASE" != "apply" ]]; then
  echo "Dry-run complete. profilerelaunch-dev is untouched. Catalogue was not restored."
  exit 0
fi

if [[ "$APPLY_MIGRATIONS" != "true" || "$CONFIRM_DRY_RUN_REVIEWED" != "true" ]]; then
  echo "Refused: apply requires phase=apply, apply_migrations=true, and confirm_dry_run_reviewed=true after reviewing dry-run output."
  exit 2
fi

echo "Operator-authorised apply to zxrpyhqjlkkyjphctiam via --db-url only."
supabase db push --include-all --skip-vault --yes --workdir "$ROOT" --db-url "$CLEAN_DEV_SUPABASE_DB_URL"

ledger="$(postflight_ledger | tr -d '[:space:]')"
echo "ledger=$ledger"
if [[ "$ledger" != "${EXPECTED_COUNT}${EXPECTED_HEAD}" ]]; then
  echo "Refused: postflight ledger is not 130 / $EXPECTED_HEAD."
  exit 2
fi
echo "Migration apply postflight ok. Approved catalogue restore is NOT included. Stripe/Resend/Retell stay off. Rollback DEV is untouched."
