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
--     postgres IN SCHEMA public and from global (no-schema) postgres defaults
--   * leaves SELECT/INSERT/UPDATE/DELETE unchanged, including legitimate
--     service_role DML where it already exists
--   * does not GRANT anything
--   * does not rewrite role memberships
--   * skips extension-managed tables
--   * fails closed if Data API roles still hold leftover privileges
--     effectively, including via PUBLIC or inherited membership of another
--     role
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
  leftover_n int;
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

  execute format(
    'alter default privileges for role postgres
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
      and not exists (
        select 1
        from pg_depend d
        where d.classid = 'pg_class'::regclass
          and d.objid = c.oid
          and d.deptype = 'e'
      )
  loop
    execute format(
      'revoke %s on table %I.%I from public, anon, authenticated, service_role',
      leftover,
      rec.nsp,
      rec.rel
    );
  end loop;

  select count(*)::int
    into leftover_n
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_roles o on o.oid = c.relowner
  cross join (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and o.rolname = 'postgres'
    and not exists (
      select 1
      from pg_depend d
      where d.classid = 'pg_class'::regclass
        and d.objid = c.oid
        and d.deptype = 'e'
    )
    and (
      has_table_privilege(r.rolname, c.oid, 'TRUNCATE')
      or has_table_privilege(r.rolname, c.oid, 'REFERENCES')
      or has_table_privilege(r.rolname, c.oid, 'TRIGGER')
      or (
        current_setting('server_version_num')::int >= 170000
        and has_table_privilege(r.rolname, c.oid, 'MAINTAIN')
      )
    );

  if leftover_n > 0 then
    raise exception 'g-b15 unresolved leftover table privileges remain (%)', leftover_n;
  end if;

  select count(*)::int
    into leftover_n
  from pg_default_acl d
  join pg_roles o on o.oid = d.defaclrole
  cross join lateral aclexplode(d.defaclacl) a
  left join pg_namespace n on n.oid = d.defaclnamespace
  left join pg_roles g on g.oid = a.grantee
  where o.rolname = 'postgres'
    and d.defaclobjtype = 'r'
    and (d.defaclnamespace = 0 or n.nspname = 'public')
    and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
    and (a.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'));

  if leftover_n > 0 then
    raise exception 'g-b15 unresolved leftover default privileges remain (%)', leftover_n;
  end if;
end
$g_b15$;
