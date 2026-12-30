-- Gate B G-B15: revoke leftover public-table privileges that
-- 20261004223358_data_api_default_privileges_hardening_v1 did not remove.
--
-- That overlay revoked SELECT/INSERT/UPDATE/DELETE on future postgres-created
-- public tables. It left TRUNCATE, REFERENCES, TRIGGER and (on PostgreSQL 17)
-- MAINTAIN on both the default ACL and on existing application-owned public
-- tables. TRUNCATE is table-level and is not stopped by RLS.
--
-- This overlay:
--   * revokes those leftover privileges on postgres-owned ordinary and
--     partitioned tables in schema public from PUBLIC, anon, authenticated
--     and service_role
--   * revokes the same leftovers from future default privileges FOR ROLE
--     postgres IN SCHEMA public
--   * leaves SELECT/INSERT/UPDATE/DELETE unchanged, including legitimate
--     service_role DML where it already exists
--   * does not GRANT anything
--
-- supabase_admin default privileges, Supabase-managed roles, and the auth /
-- storage schemas are reviewed separately and are not modified here.
--
-- PostgreSQL 17 MAINTAIN is not a privilege on PostgreSQL 16. Revoke it only
-- when the server advertises it. REVOKE of a privilege a grantee does not
-- hold is a no-op.
--
-- Backward compatible: existing RPCs, RLS policies, payments, agreements and
-- customer journeys do not depend on Data API TRUNCATE/REFERENCES/TRIGGER/
-- MAINTAIN. Do not apply this file to hosted canonical DEV or Production
-- from this source-only change.

do $g_b15$
declare
  leftover text;
  rec record;
begin
  leftover := 'TRUNCATE, REFERENCES, TRIGGER';
  if current_setting('server_version_num')::int >= 170000 then
    leftover := leftover || ', MAINTAIN';
  end if;

  execute format(
    'alter default privileges for role postgres in schema public
       revoke %s on tables from public, anon, authenticated, service_role',
    leftover
  );

  for rec in
    select n.nspname as nsp, c.relname as rel
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_roles o on o.oid = c.relowner
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and o.rolname = 'postgres'
  loop
    execute format(
      'revoke %s on table %I.%I from public, anon, authenticated, service_role',
      leftover,
      rec.nsp,
      rec.rel
    );
  end loop;
end
$g_b15$;
