/**
 * Effective-privilege probes for the G-B-09 sequence and private-function overlay.
 * has_sequence_privilege includes PUBLIC grants and inherited role membership.
 * Default-ACL probes include schema public, admin_private and global
 * (defaclnamespace 0). Extension-managed sequences are out of scope.
 * supabase_admin defaults are observed, not modified.
 */

import { SEQUENCE_FUNCTION_PRIVILEGE_HARDENING } from "./canonical-dev"

export { SEQUENCE_FUNCTION_PRIVILEGE_HARDENING }

export const REVIEWED_NONEMPTY_SEARCH_PATH_FUNCTIONS = [
  "public.set_updated_at",
  "public.cases_assign_public_ref",
  "public.generate_case_public_ref",
  "public.generate_enquiry_public_ref",
  "public.create_case_intake_v1",
  "public.create_monitoring_request_v1",
  "admin_private.enforce_enquiry_ref_immutability",
] as const

export const SERVICE_ROLE_SEQUENCE_OBJECTS = [
  "public.payment_ledger_id_seq",
  "public.guard_check_obligation_events_id_seq",
  "public.provider_connection_events_id_seq",
  "public.paid_service_agreement_events_id_seq",
] as const

const APPLICATION_SEQUENCE = `
  n.nspname in ('public', 'admin_private')
  and c.relkind = 'S'
  and o.rolname = 'postgres'
  and not exists (
    select 1
    from pg_depend d
    where d.classid = 'pg_class'::regclass
      and d.objid = c.oid
      and d.deptype = 'e'
  )
`

/** Effective anon/authenticated sequence privileges, including PUBLIC and inherited grants. */
export const LOW_PRIVILEGE_SEQUENCE_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles o on o.oid = c.relowner
cross join (values ('anon'), ('authenticated')) as r(rolname)
where ${APPLICATION_SEQUENCE}
  and (
    has_sequence_privilege(r.rolname, c.oid, 'USAGE')
    or has_sequence_privilege(r.rolname, c.oid, 'SELECT')
    or has_sequence_privilege(r.rolname, c.oid, 'UPDATE')
  )
`

/** postgres sequence default leftovers for PUBLIC and Data API roles. */
export const SEQUENCE_DEFAULT_LEFTOVER_SQL = `
select count(*)::int as n
from pg_default_acl d
join pg_roles o on o.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) a
left join pg_namespace n on n.oid = d.defaclnamespace
left join pg_roles g on g.oid = a.grantee
where o.rolname = 'postgres'
  and d.defaclobjtype = 'S'
  and (d.defaclnamespace = 0 or n.nspname in ('public', 'admin_private'))
  and a.privilege_type in ('USAGE', 'SELECT', 'UPDATE')
  and (a.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'))
`

export const ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL = `
select count(*)::int as n
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
left join pg_roles g on g.oid = a.grantee
where n.nspname = 'admin_private'
  and p.prokind = 'f'
  and a.privilege_type = 'EXECUTE'
  and (a.grantee = 0 or g.rolname in ('anon', 'authenticated'))
`

export const REVIEWED_NONEMPTY_SEARCH_PATH_SQL = `
select count(*)::int as n
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where (
    (n.nspname = 'public' and p.proname in (
      'set_updated_at',
      'cases_assign_public_ref',
      'generate_case_public_ref',
      'generate_enquiry_public_ref',
      'create_case_intake_v1',
      'create_monitoring_request_v1'
    ))
    or (n.nspname = 'admin_private' and p.proname = 'enforce_enquiry_ref_immutability')
  )
  and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
`

export const SERVICE_ROLE_SEQUENCE_GRANT_SQL = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'payment_ledger_id_seq',
    'guard_check_obligation_events_id_seq',
    'provider_connection_events_id_seq',
    'paid_service_agreement_events_id_seq'
  )
  and has_sequence_privilege('service_role', c.oid, 'UPDATE')
`

export const SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL = `
select count(*)::int as n
from pg_default_acl d
join pg_namespace n on n.oid = d.defaclnamespace
join pg_roles o on o.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) a
join pg_roles g on g.oid = a.grantee
where n.nspname = 'public'
  and o.rolname = 'supabase_admin'
  and d.defaclobjtype = 'S'
  and g.rolname in ('anon', 'authenticated', 'service_role')
`

export const SERVICE_ROLE_PRIVATE_EXECUTE_SQL = `
select count(*)::int as n
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
join pg_roles g on g.oid = a.grantee
where n.nspname = 'admin_private'
  and p.prokind = 'f'
  and a.privilege_type = 'EXECUTE'
  and g.rolname = 'service_role'
`
