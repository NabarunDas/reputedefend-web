/**
 * Effective-privilege probes for Gate B G-B15.
 * has_table_privilege includes PUBLIC grants and inherited role membership.
 * aclexplode counts direct ACL entries, including PUBLIC (grantee 0).
 * Default-ACL probes include schema public and global (defaclnamespace 0).
 * Extension-managed tables (pg_depend deptype 'e') are out of scope.
 */

export const G_B15_LEFTOVER_PRIVILEGES = [
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
  "MAINTAIN",
] as const

/** Pinned SHA-256 of scripts/recovery/restore-acl-default-baseline.json. */
export const G_B15_PINNED_RESTORE_ACL_BASELINE_SHA256 =
  "36b2f67812d0cd7fc0b9f5bd99d8ce38b40c0ea56417afd15452d8840fe6951f"

const APPLICATION_TABLE = `
  n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and o.rolname = 'postgres'
  and not exists (
    select 1
    from pg_depend d
    where d.classid = 'pg_class'::regclass
      and d.objid = c.oid
      and d.deptype = 'e'
  )
`

const PUBLIC_OR_DATA_API = `
  (a.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'))
`

/** Direct leftover ACL entries on postgres-owned application public tables. */
export const G_B15_DIRECT_TABLE_LEFTOVER_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
left join pg_roles g on g.oid = a.grantee
where ${APPLICATION_TABLE}
  and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
  and ${PUBLIC_OR_DATA_API}
`

/** Effective leftovers, including PUBLIC and inherited grants. */
export const G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
cross join (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
where ${APPLICATION_TABLE}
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

/** postgres table default leftovers for PUBLIC and Data API roles. */
export const G_B15_DEFAULT_LEFTOVER_SQL = `
select count(*)::int as n
from pg_default_acl d
join pg_roles o on o.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) a
left join pg_namespace n on n.oid = d.defaclnamespace
left join pg_roles g on g.oid = a.grantee
where o.rolname = 'postgres'
  and d.defaclobjtype = 'r'
  and (d.defaclnamespace = 0 or n.nspname = 'public')
  and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
  and ${PUBLIC_OR_DATA_API}
`

export const G_B15_SERVICE_ROLE_DML_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
where ${APPLICATION_TABLE}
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
