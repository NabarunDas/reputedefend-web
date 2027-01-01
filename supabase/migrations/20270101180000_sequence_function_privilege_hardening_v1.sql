-- Gate B G-B-09 follow-up: remove leftover Data API sequence privileges,
-- close the postgres UPDATE default-privilege gap that
-- 20261004223358_data_api_default_privileges_hardening_v1 left on sequences,
-- revoke unnecessary PUBLIC EXECUTE on admin_private functions, and pin the
-- remaining non-empty SECURITY DEFINER search_paths to empty.
--
-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20270101180000. Do not reset sequences. Do not GRANT. Do not
-- rewrite role memberships. Do not modify supabase_admin defaults, auth, or
-- storage. Preserve postgres owner rights and existing service_role object
-- grants, including service_role sequence privileges on
-- payment_ledger_id_seq, guard_check_obligation_events_id_seq,
-- provider_connection_events_id_seq and paid_service_agreement_events_id_seq
-- and the ten explicit admin_private service_role EXECUTE grants.
--
-- Backward compatible: payment ledger, paid-service agreement events, Guard
-- obligation events and provider connection events continue to insert through
-- owner-mediated SECURITY DEFINER paths. Identity sequences are not restarted.

alter default privileges for role postgres in schema public
  revoke usage, select, update on sequences from public, anon, authenticated, service_role;

alter default privileges for role postgres
  revoke usage, select, update on sequences from public, anon, authenticated, service_role;

alter default privileges for role postgres in schema admin_private
  revoke usage, select, update on sequences from public, anon, authenticated, service_role;

alter default privileges for role postgres
  revoke execute on functions from public;

alter default privileges for role postgres in schema admin_private
  revoke execute on functions from public, anon, authenticated;

revoke usage, select, update on all sequences in schema public
  from public, anon, authenticated;

revoke usage, select, update on all sequences in schema admin_private
  from public, anon, authenticated;

revoke all on all functions in schema admin_private
  from public, anon, authenticated;

create or replace function public.generate_case_public_ref(p_case_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  prefix text;
  yy text;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  token text;
  candidate text;
  i integer;
  attempts integer := 0;
begin
  if p_case_type = 'PROFILE_RECOVERY' then
    prefix := 'PR';
  elsif p_case_type = 'REVIEW_PROTECTION' then
    prefix := 'RV';
  else
    raise exception 'unsupported case_type';
  end if;

  yy := to_char(timezone('utc', now()), 'YY');

  loop
    attempts := attempts + 1;
    if attempts > 20 then
      raise exception 'could not generate a unique public case reference';
    end if;

    bytes := extensions.gen_random_bytes(6);
    token := '';
    for i in 0..5 loop
      token := token || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
    end loop;

    candidate := prefix || '-' || yy || '-' || token;

    exit when not exists (
      select 1
      from public.cases
      where public_ref = candidate
    );
  end loop;

  return candidate;
end;
$$;

create or replace function public.generate_enquiry_public_ref(p_source text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  prefix text := 'TY';
  yy text;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  token text;
  candidate text;
  i integer;
  attempts integer := 0;
begin
  if p_source <> 'telloya' then
    return null;
  end if;

  yy := to_char(timezone('utc', now()), 'YY');

  loop
    attempts := attempts + 1;
    if attempts > 20 then
      raise exception 'could not generate a unique enquiry reference';
    end if;

    bytes := extensions.gen_random_bytes(6);
    token := '';
    for i in 0..5 loop
      token := token || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
    end loop;

    candidate := prefix || '-' || yy || '-' || token;

    exit when not exists (
      select 1
      from public.enquiries
      where public_ref = candidate
    );
  end loop;

  return candidate;
end;
$$;

do $g_b09_seq$
declare
  leftover_n int;
begin
  if to_regprocedure('public.set_updated_at()') is not null then
    execute 'alter function public.set_updated_at() set search_path = ''''';
  end if;
  if to_regprocedure('public.cases_assign_public_ref()') is not null then
    execute 'alter function public.cases_assign_public_ref() set search_path = ''''';
  end if;
  if to_regprocedure('public.create_case_intake_v1(uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, boolean, jsonb, text)') is not null then
    execute $alter$
      alter function public.create_case_intake_v1(uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, boolean, jsonb, text)
        set search_path = ''
    $alter$;
  end if;
  if to_regprocedure('public.create_monitoring_request_v1(uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text)') is not null then
    execute $alter$
      alter function public.create_monitoring_request_v1(uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text)
        set search_path = ''
    $alter$;
  end if;
  if to_regprocedure('admin_private.enforce_enquiry_ref_immutability()') is not null then
    execute 'alter function admin_private.enforce_enquiry_ref_immutability() set search_path = ''''';
  end if;

  select count(*)::int
    into leftover_n
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_roles o on o.oid = c.relowner
  cross join (values ('anon'), ('authenticated')) as r(rolname)
  where n.nspname in ('public', 'admin_private')
    and c.relkind = 'S'
    and o.rolname = 'postgres'
    and not exists (
      select 1
      from pg_depend d
      where d.classid = 'pg_class'::regclass
        and d.objid = c.oid
        and d.deptype = 'e'
    )
    and (
      has_sequence_privilege(r.rolname, c.oid, 'USAGE')
      or has_sequence_privilege(r.rolname, c.oid, 'SELECT')
      or has_sequence_privilege(r.rolname, c.oid, 'UPDATE')
    );

  if leftover_n > 0 then
    raise exception 'g-b09 unresolved low-privilege sequence privileges remain (%)', leftover_n;
  end if;

  select count(*)::int
    into leftover_n
  from pg_default_acl d
  join pg_roles o on o.oid = d.defaclrole
  cross join lateral aclexplode(d.defaclacl) a
  left join pg_namespace n on n.oid = d.defaclnamespace
  left join pg_roles g on g.oid = a.grantee
  where o.rolname = 'postgres'
    and d.defaclobjtype = 'S'
    and (d.defaclnamespace = 0 or n.nspname in ('public', 'admin_private'))
    and a.privilege_type in ('USAGE', 'SELECT', 'UPDATE')
    and (a.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'));

  if leftover_n > 0 then
    raise exception 'g-b09 unresolved leftover sequence default privileges remain (%)', leftover_n;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'admin_private') then
    select count(*)::int
      into leftover_n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
    left join pg_roles g on g.oid = a.grantee
    where n.nspname = 'admin_private'
      and p.prokind = 'f'
      and a.privilege_type = 'EXECUTE'
      and (a.grantee = 0 or g.rolname in ('anon', 'authenticated'));

    if leftover_n > 0 then
      raise exception 'g-b09 unresolved admin_private PUBLIC execute grants remain (%)', leftover_n;
    end if;
  end if;

  select count(*)::int
    into leftover_n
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
    and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""'];

  if leftover_n > 0 then
    raise exception 'g-b09 unresolved non-empty function search_path remain (%)', leftover_n;
  end if;
end
$g_b09_seq$;
