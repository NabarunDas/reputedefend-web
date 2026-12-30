#!/usr/bin/env bash
# Step 22B post-restore validation. SELECT/COPY TO STDOUT and S3 LIST only.
# No restore, provider calls, mutations, object bytes, or personal data output.
set -euo pipefail
set +x
umask 077
export AWS_PAGER=""

ACCOUNT=337909767363
REGION=eu-west-2
ROLE=ProfileRelaunchStep22BRecoveryExecution
REF=mwslcylayvqjiwdldwos
BUCKET=profilerelaunch-evidence-prod-euw2-337909767363
CA_SHA=807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa
LEDGER=4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
stop() { echo "STOP: $1" >&2; exit 2; }

for tool in aws jq python3 psql git openssl timeout; do
  command -v "$tool" >/dev/null || stop "missing $tool"
done
[[ "${APPROVED_RESTORE_PROJECT_REF:-}" == "$REF" ]] || stop "wrong recovery ref"
[[ "${STEP22B_VALIDATION_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]] || stop "reviewed validation commit required"
[[ "$(git -C "$ROOT" rev-parse HEAD)" == "$STEP22B_VALIDATION_COMMIT" ]] || stop "wrong validation commit"
[[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" == HEAD ]] || stop "detached checkout required"
[[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ]] || stop "dirty checkout"
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$ACCOUNT" ]] || stop "wrong account"
caller="$(aws sts get-caller-identity --query Arn --output text)"
[[ "$caller" =~ ^arn:aws:sts::${ACCOUNT}:assumed-role/${ROLE}/[^/]+$ ]] || stop "approved assumed recovery role required"
psql --version | grep -Eq '^psql \(PostgreSQL\) 17\.' || stop "PostgreSQL client 17 required"

TMP="$(mktemp -d)"
trap 'unset PGPASSWORD; rm -rf -- "$TMP"' EXIT
for var in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE; do
  [[ -z "${!var:-}" ]] || stop "inherited libpq routing: $var"
done
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGPASSFILE \
  PGHOST PGPORT PGUSER PGDATABASE PGSSLMODE PGSSLROOTCERT PGCONNECT_TIMEOUT \
  PGPASSWORD PGSSLCERT PGSSLKEY PGSSLCRL PGCHANNELBINDING PGAPPNAME
python3 "$DIR/validate-supabase-ca.py" --file "${STEP22B_SUPABASE_CA_FILE:-}" \
  --expected-sha256 "$CA_SHA" >"$TMP/ca.json" || stop "official CA required"
export PGSSLROOTCERT="$(jq -er .path "$TMP/ca.json")"
echo "Read-only validation: ProfileRelaunch-Restore-22B ($REF)"
IFS= read -r -p "Recovery Session pooler hostname: " host </dev/tty
[[ "$host" =~ ^aws-[0-9]+-eu-west-2\.pooler\.supabase\.com$ ]] || stop "wrong pooler hostname"
timeout 20 openssl s_client -starttls postgres -connect "$host:5432" \
  -servername "$host" -verify_hostname "$host" -verify_return_error \
  -CAfile "$PGSSLROOTCERT" </dev/null >/dev/null 2>&1 || stop "TLS verification failed"
export PGHOST="$host" PGPORT=5432 PGUSER="postgres.$REF" PGDATABASE=postgres
export PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15
IFS= read -r -s -p "Recovery DB password (hidden): " PGPASSWORD </dev/tty
printf '\n' >/dev/tty
[[ -n "$PGPASSWORD" ]] || stop "empty password"
export PGPASSWORD

db() {
  local args=("$@")
  if (( ${#args[@]} == 0 )); then args=(-f -); fi
  psql -X -qAt -v ON_ERROR_STOP=1 -c 'BEGIN READ ONLY' \
    -c 'SET LOCAL statement_timeout = 60000' "${args[@]}" -c 'ROLLBACK' \
    2>"$TMP/sql.err" || stop "read-only SQL failed (private error not printed)"
}
[[ "$(db -c "SELECT current_database() || '|' || (current_setting('server_version_num')::int / 10000) || '|' || current_setting('transaction_read_only')")" == "postgres|17|on" ]] || stop "unexpected database/version/read-only mode"
db -c "SELECT version || '|' || name FROM supabase_migrations.schema_migrations ORDER BY version" >"$TMP/ledger.txt"
python3 "$DIR/classify-production-ledger.py" lines --require-policy current_overlay_baseline \
  --require-digest "$LEDGER" <"$TMP/ledger.txt" >"$TMP/ledger.json" || stop "restored ledger does not match"
# Missing roles must never make privilege predicates evaluate to NULL and
# silently count zero violations. Check existence again inside the aggregate.
[[ "$(db -c "SELECT to_regrole('service_role') IS NOT NULL AND to_regrole('anon') IS NOT NULL AND to_regrole('authenticated') IS NOT NULL")" == t ]] || stop "required Admin RPC roles missing"
db >"$TMP/db.json" <<'SQL'
WITH rpcs AS (
  SELECT p.oid,p.proowner,p.proacl,p.proname,pg_get_function_identity_arguments(p.oid) AS identity_args
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND left(p.proname,6)='admin_' AND p.prokind='f'
),
identity_rpc AS (
  SELECT * FROM rpcs WHERE proname='admin_identity_id_v1' AND identity_args=''
)
SELECT json_build_object(
  'public_tables',(SELECT count(*) FROM pg_tables WHERE schemaname='public'),
  'public_tables_with_rls',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relrowsecurity),
  'auth_users',(SELECT count(*) FROM auth.users),
  'storage_metadata',(SELECT count(*) FROM storage.objects),
  'migration_records',(SELECT count(*) FROM supabase_migrations.schema_migrations),
  'admin_required_roles_present',(SELECT count(*) FROM pg_roles WHERE rolname IN ('service_role','anon','authenticated')),
  'admin_prefixed_rpc_count',(SELECT count(*) FROM rpcs),
  'admin_identity_id_v1_present',(SELECT count(*) FROM identity_rpc),
  'admin_identity_id_v1_service_role',(SELECT count(*) FROM identity_rpc WHERE coalesce(has_function_privilege(to_regrole('service_role')::oid,oid,'EXECUTE'),true)),
  'admin_rpc_service_role_missing',(SELECT count(*) FROM rpcs r WHERE NOT EXISTS (SELECT 1 FROM identity_rpc i WHERE i.oid=r.oid) AND NOT coalesce(has_function_privilege(to_regrole('service_role')::oid,r.oid,'EXECUTE'),false)),
  'admin_rpc_anon_or_authenticated',(SELECT count(*) FROM rpcs WHERE coalesce(has_function_privilege(to_regrole('anon')::oid,oid,'EXECUTE'),true) OR coalesce(has_function_privilege(to_regrole('authenticated')::oid,oid,'EXECUTE'),true)),
  'admin_rpc_unexpected_acl_grantee',(SELECT count(DISTINCT r.oid) FROM rpcs r CROSS JOIN LATERAL aclexplode(coalesce(r.proacl,acldefault('f',r.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee <> r.proowner AND a.grantee IS DISTINCT FROM to_regrole('service_role')::oid),
  'public_function_public_execute',(SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND a.grantee=0),
  'public_function_anon_or_authenticated',(SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname IN ('public','admin_private') AND p.prokind='f' AND a.privilege_type='EXECUTE' AND a.grantee IN (to_regrole('anon')::oid,to_regrole('authenticated')::oid)),
  'admin_private_explicit_public_execute',(SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE n.nspname='admin_private' AND p.prokind='f' AND p.proacl IS NOT NULL AND a.privilege_type='EXECUTE' AND a.grantee=0),
  'admin_private_null_acl_non_invoker',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='admin_private' AND p.prokind='f' AND p.proacl IS NULL AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')),
  'admin_private_null_acl_non_postgres',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles o ON o.oid=p.proowner WHERE n.nspname='admin_private' AND p.prokind='f' AND p.proacl IS NULL AND o.rolname IS DISTINCT FROM 'postgres' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')),
  'admin_private_effective_unauthorised',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='admin_private' AND p.prokind='f' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e') AND ((coalesce(has_schema_privilege(to_regrole('anon')::oid,n.oid,'USAGE'),true) AND coalesce(has_function_privilege(to_regrole('anon')::oid,p.oid,'EXECUTE'),true)) OR (coalesce(has_schema_privilege(to_regrole('authenticated')::oid,n.oid,'USAGE'),true) AND coalesce(has_function_privilege(to_regrole('authenticated')::oid,p.oid,'EXECUTE'),true)))),
  'admin_private_schema_usage_anon',(SELECT CASE WHEN coalesce(has_schema_privilege(to_regrole('anon')::oid,'admin_private','USAGE'),true) THEN 1 ELSE 0 END),
  'admin_private_schema_usage_authenticated',(SELECT CASE WHEN coalesce(has_schema_privilege(to_regrole('authenticated')::oid,'admin_private','USAGE'),true) THEN 1 ELSE 0 END),
  'admin_private_extension_functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='admin_private' AND p.prokind='f' AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')),
  'public_table_anon_or_authenticated_dml',(SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname IN ('public','admin_private') AND c.relkind IN ('r','p') AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE') AND a.grantee IN (to_regrole('anon')::oid,to_regrole('authenticated')::oid)),
  'public_table_anon_or_authenticated_non_dml',(SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname IN ('public','admin_private') AND c.relkind IN ('r','p') AND a.privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN') AND a.grantee IN (to_regrole('anon')::oid,to_regrole('authenticated')::oid)),
  'public_sequence_anon_or_authenticated',(SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('s',c.relowner))) a WHERE n.nspname IN ('public','admin_private') AND c.relkind='S' AND a.privilege_type IN ('USAGE','SELECT','UPDATE') AND a.grantee IN (to_regrole('anon')::oid,to_regrole('authenticated')::oid)),
  'postgres_app_default_acl_forbidden',(SELECT count(*) FROM pg_default_acl d JOIN pg_roles grantor ON grantor.oid=d.defaclrole LEFT JOIN pg_namespace ns ON ns.oid=d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a LEFT JOIN pg_roles g ON g.oid=a.grantee WHERE grantor.rolname='postgres' AND (d.defaclnamespace=0 OR ns.nspname IN ('public','admin_private')) AND ((d.defaclobjtype='r' AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE') AND g.rolname IN ('anon','authenticated','service_role')) OR (d.defaclobjtype='S' AND a.privilege_type IN ('USAGE','SELECT') AND g.rolname IN ('anon','authenticated','service_role')) OR (d.defaclobjtype='f' AND a.privilege_type='EXECUTE' AND (a.grantee=0 OR g.rolname IN ('anon','authenticated','service_role'))))),
  'enabled_direct_http_trigger_candidates',(SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal AND t.tgenabled<>'D' AND (pg_get_triggerdef(t.oid) ~* '(http_request|net[.]http_|http_(get|post|put|patch|delete))' OR pg_get_functiondef(p.oid) ~* '(http_request|net[.]http_|http_(get|post|put|patch|delete))'))
);
SQL
db >"$TMP/private_invoker.json" <<'SQL'
WITH private_invokers AS (
  SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS ident
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_roles o ON o.oid = p.proowner
  WHERE n.nspname = 'admin_private'
    AND p.prokind = 'f'
    AND p.proacl IS NULL
    AND NOT p.prosecdef
    AND o.rolname = 'postgres'
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass
        AND d.objid = p.oid
        AND d.deptype = 'e'
    )
)
SELECT json_build_object(
  'digest', md5(string_agg(ident, E'\n' ORDER BY ident)),
  'identities', coalesce(json_agg(ident ORDER BY ident), '[]'::json)
)
FROM private_invokers;
SQL
case "$(db -c "SELECT to_regclass('cron.job') IS NOT NULL")" in
  t) db -c 'SELECT count(*) FROM cron.job WHERE active' >"$TMP/cron.txt" ;;
  f) printf '0\n' >"$TMP/cron.txt" ;;
  *) stop "cron presence unverified" ;;
esac
case "$(db -c "SELECT to_regclass('net.http_request_queue') IS NOT NULL")" in
  t) db -c 'SELECT count(*) FROM net.http_request_queue' >"$TMP/net.txt" ;;
  f) printf '0\n' >"$TMP/net.txt" ;;
  *) stop "network queue presence unverified" ;;
esac
db >"$TMP/defaults.json" <<'SQL'
SELECT coalesce(json_agg(json_build_object(
  'grantor', grantor.rolname,
  'schema', CASE WHEN d.defaclnamespace = 0 THEN '' ELSE ns.nspname END,
  'objtype', d.defaclobjtype::text,
  'entries', (
    SELECT coalesce(json_agg(json_build_object(
      'grantor', pg_get_userbyid(a.grantor),
      'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege', a.privilege_type,
      'grantable', a.is_grantable
    )), '[]'::json)
    FROM aclexplode(d.defaclacl) a
  )
)), '[]'::json)
FROM pg_default_acl d
JOIN pg_roles grantor ON grantor.oid = d.defaclrole
LEFT JOIN pg_namespace ns ON ns.oid = d.defaclnamespace;
SQL
# Never print keys or customer data. Read only metadata into private temp files.
db -c 'COPY (SELECT storage_bucket, storage_key, content_sha256 IS NOT NULL FROM public.case_document_versions) TO STDOUT WITH CSV' >"$TMP/refs.csv"
if [[ "${STEP22B_APPROVED_BACKUP_ID:-}" =~ ^[0-9]{8}T[0-9]{6}Z$ && "${STEP22B_APPROVED_ARCHIVE_SHA256:-}" =~ ^[a-f0-9]{64}$ ]]; then
  python3 - "$TMP/selected_archive.json" "$STEP22B_APPROVED_BACKUP_ID" "$STEP22B_APPROVED_ARCHIVE_SHA256" \
    "$REF" "$LEDGER" "${STEP22B_APPROVED_SOURCE_COMMIT:-}" <<'PY' || stop "selected archive identity unwritable"
import json, sys
path, archive_id, archive_sha, recovery_ref, ledger, source = sys.argv[1:]
selected = {"archive_id": archive_id, "archive_sha256": archive_sha,
            "recovery_ref": recovery_ref, "ledger_digest": ledger}
if source:
    selected["source_commit"] = source
open(path, "w").write(json.dumps(selected))
PY
fi
if [[ -n "${STEP22B_ARCHIVE_REVIEW_FILE:-}" ]]; then
  cp -- "$STEP22B_ARCHIVE_REVIEW_FILE" "$TMP/archive_review.json" || stop "archive review evidence unreadable"
fi
unset PGPASSWORD
# Explicit service pagination; drop no truncation metadata and never score
# a partial list. The helper writes keys only to the private temporary file.
python3 "$DIR/step-22b-score-post-restore.py" list "$TMP/objects.json" "$BUCKET" "$REGION" || stop "evidence LIST failed or incomplete"
python3 "$DIR/step-22b-score-post-restore.py" "$TMP" "$BUCKET"
