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
APPROVED_SOURCE_SHA="${APPROVED_SOURCE_SHA:-}"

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

# B1: rely on the validator process exit status (not empty command-substitution stdout).
url_json="$(mktemp)"
trap 'rm -f "$url_json"' EXIT
if ! printf '%s' "$CLEAN_DEV_SUPABASE_DB_URL" | node "$ROOT/scripts/ops-dev-r2-url.mjs" --stdin >"$url_json"; then
  echo "Refused: database URL failed clean-dev host/user/ssl checks."
  cat "$url_json" || true
  exit 2
fi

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
if ! grep -q -- '--skip-vault' /tmp/ops-dev-r2-db-push-help.txt; then
  echo "Refused: pinned CLI db push help has no --skip-vault."
  exit 2
fi

# B2: catalog-only. Do not name supabase_migrations.schema_migrations here.
preflight_catalog() {
  psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -t -A -F $'\t' -c "
select
  (select count(*)::int
     from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE') as public_tables,
  coalesce((
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'supabase_migrations'
       and c.relname = 'schema_migrations'
       and c.relkind = 'r'
  ), 0) as migration_ledger_present,
  coalesce((
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth'
       and c.relname = 'users'
       and c.relkind = 'r'
  ), 0) as auth_users_table_present;
"
}

auth_user_count() {
  psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -t -A -c "select count(*)::int from auth.users;"
}

ledger_present() {
  psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -t -A -c "
select coalesce((
  select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'supabase_migrations'
     and c.relname = 'schema_migrations'
     and c.relkind = 'r'
), 0);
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
  present="$(ledger_present | tr -d '[:space:]')"
  if [[ "$present" != "1" ]]; then
    echo "Refused: migration ledger table is absent."
    exit 2
  fi
  ledger="$(postflight_ledger | tr -d '[:space:]')"
  echo "ledger=$ledger"
  if [[ "$ledger" != "${EXPECTED_COUNT}${EXPECTED_HEAD}" ]]; then
    echo "Refused: hosted ledger is not 130 / $EXPECTED_HEAD."
    exit 2
  fi
  echo "verify-ledger ok. Catalogue restore is a later operator phase."
  exit 0
fi

catalog="$(preflight_catalog | tr -d '\r')"
public_tables="$(printf '%s' "$catalog" | cut -f1 | tr -d '[:space:]')"
migration_present="$(printf '%s' "$catalog" | cut -f2 | tr -d '[:space:]')"
auth_present="$(printf '%s' "$catalog" | cut -f3 | tr -d '[:space:]')"
if [[ "$auth_present" == "1" ]]; then
  auth_users="$(auth_user_count | tr -d '[:space:]')"
else
  auth_users="0"
fi
echo "preflight public_tables=$public_tables migration_ledger_present=$migration_present auth_users=$auth_users"
if [[ "$public_tables" != "0" || "$migration_present" != "0" || "$auth_users" != "0" ]]; then
  echo "Refused: clean DEV is not empty (public tables / migration ledger / auth users)."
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

: "${APPROVED_SOURCE_SHA:?Missing APPROVED_SOURCE_SHA. Set the GitHub environment value to the reviewed tip SHA before apply.}"
if [[ "$SOURCE_SHA" != "$APPROVED_SOURCE_SHA" ]]; then
  echo "Refused: source_sha is not the operator-approved SHA."
  exit 2
fi

echo "Operator-authorised apply to zxrpyhqjlkkyjphctiam via --db-url only."
supabase db push --include-all --skip-vault --yes --workdir "$ROOT" --db-url "$CLEAN_DEV_SUPABASE_DB_URL"

present="$(ledger_present | tr -d '[:space:]')"
if [[ "$present" != "1" ]]; then
  echo "Refused: migration ledger table missing after apply."
  exit 2
fi
ledger="$(postflight_ledger | tr -d '[:space:]')"
echo "ledger=$ledger"
if [[ "$ledger" != "${EXPECTED_COUNT}${EXPECTED_HEAD}" ]]; then
  echo "Refused: postflight ledger is not 130 / $EXPECTED_HEAD."
  exit 2
fi
echo "Migration apply postflight ok. Approved catalogue restore is NOT included. Stripe/Resend/Retell stay off. Rollback DEV is untouched."
