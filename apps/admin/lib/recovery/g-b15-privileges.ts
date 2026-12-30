/**
 * Effective-privilege probes for Gate B G-B15.
 * has_table_privilege includes PUBLIC grants and inherited role membership.
 * aclexplode counts direct ACL entries. Tests use both.
 */

export const G_B15_LEFTOVER_PRIVILEGES = [
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
  "MAINTAIN",
] as const

/** Direct leftover ACL entries on postgres-owned public tables. */
export const G_B15_DIRECT_TABLE_LEFTOVER_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
join pg_roles g on g.oid = a.grantee
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and o.rolname = 'postgres'
  and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
  and g.rolname in ('anon', 'authenticated', 'service_role')
`

/** Effective leftovers, including PUBLIC and inherited grants. */
export const G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
cross join (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and o.rolname = 'postgres'
  and (
    has_table_privilege(r.rolname, c.oid, 'TRUNCATE')
    or has_table_privilege(r.rolname, c.oid, 'REFERENCES')
    or has_table_privilege(r.rolname, c.oid, 'TRIGGER')
    or (
      current_setting('server_version_num')::int >= 170000
      and has_table_privilege(r.rolname, c.oid, 'MAINTAIN')
    )
  )
`

/** postgres-in-public table default leftovers for Data API roles. */
export const G_B15_DEFAULT_LEFTOVER_SQL = `
select count(*)::int as n
from pg_default_acl d
join pg_namespace n on n.oid = d.defaclnamespace
join pg_roles o on o.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) a
join pg_roles g on g.oid = a.grantee
where n.nspname = 'public'
  and o.rolname = 'postgres'
  and d.defaclobjtype = 'r'
  and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
  and g.rolname in ('anon', 'authenticated', 'service_role')
`

export const G_B15_SERVICE_ROLE_DML_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and o.rolname = 'postgres'
  and has_table_privilege('service_role', c.oid, 'SELECT')
`

export const G_B15_SUPABASE_ADMIN_DEFAULT_SQL = `
select count(*)::int as n
from pg_default_acl d
join pg_namespace n on n.oid = d.defaclnamespace
join pg_roles o on o.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) a
join pg_roles g on g.oid = a.grantee
where n.nspname = 'public'
  and o.rolname = 'supabase_admin'
  and d.defaclobjtype = 'r'
  and g.rolname in ('anon', 'authenticated', 'service_role')
`
