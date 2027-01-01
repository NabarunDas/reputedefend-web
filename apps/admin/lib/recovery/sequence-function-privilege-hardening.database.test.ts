import { afterEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { SEQUENCE_FUNCTION_PRIVILEGE_HARDENING } from "./canonical-dev"
import { migrationSql } from "./harness"
import {
  ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL,
  LOW_PRIVILEGE_SEQUENCE_SQL,
  REVIEWED_NONEMPTY_SEARCH_PATH_SQL,
  SEQUENCE_DEFAULT_LEFTOVER_SQL,
  SERVICE_ROLE_PRIVATE_EXECUTE_SQL,
  SERVICE_ROLE_SEQUENCE_GRANT_SQL,
  SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL,
} from "./sequence-function-privileges"

const overlay = migrationSql(SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.filename)

const PRELUDE = `
create role anon noinherit;
create role authenticated noinherit;
create role service_role bypassrls;
create role supabase_admin;
create schema if not exists admin_private;
create schema if not exists extensions;
grant usage on schema public to anon, authenticated, service_role;

create function extensions.gen_random_bytes(n integer) returns bytea
language sql as 'select substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)';

alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to anon, authenticated, service_role;
alter default privileges for role postgres
  grant update on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public
  grant usage, select, update on sequences to anon, authenticated, service_role;

create table public.cases (id int primary key, public_ref text);
create table public.enquiries (id int primary key, public_ref text);

create table public.payment_ledger (
  id bigint generated always as identity primary key,
  note text not null
);
create table public.guard_check_obligation_events (
  id bigint generated always as identity primary key,
  note text not null
);
create table public.provider_connection_events (
  id bigint generated always as identity primary key,
  note text not null
);
create table public.paid_service_agreement_events (
  id bigint generated always as identity primary key,
  note text not null
);

grant usage, select, update on sequence public.payment_ledger_id_seq to anon, authenticated, service_role;
grant usage, select, update on sequence public.guard_check_obligation_events_id_seq to anon, authenticated, service_role;
grant usage, select, update on sequence public.provider_connection_events_id_seq to anon, authenticated, service_role;
grant update on sequence public.paid_service_agreement_events_id_seq to anon, authenticated, service_role;

create function public.set_updated_at() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$ begin return new; end; $$;
create function public.cases_assign_public_ref() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$ begin return new; end; $$;
create function public.create_case_intake_v1(uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, boolean, jsonb, text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$ begin end; $$;
create function public.create_monitoring_request_v1(uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$ begin end; $$;
create function admin_private.enforce_enquiry_ref_immutability() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$ begin return new; end; $$;

create function admin_private.helper_v1() returns integer
language sql set search_path = '' as $$ select 1; $$;
create function admin_private.payment_cron_expression_v1() returns text
language sql set search_path = '' as $$ select '* * * * *'; $$;
grant execute on function admin_private.payment_cron_expression_v1() to service_role;
`

const MEMBERSHIP = `
select count(*)::int as n
from pg_auth_members m
join pg_roles r on r.oid = m.roleid
join pg_roles u on u.oid = m.member
where r.rolname = 'leftover_grantor' and u.rolname = 'authenticated'
`

async function count(db: PGlite, sql: string): Promise<number> {
  return Number((await db.query<{ n: number }>(sql)).rows[0]?.n ?? 0)
}

describe("G-B-09 overlay fail-closed and scope", () => {
  const open: PGlite[] = []

  afterEach(async () => {
    while (open.length) await open.pop()?.close()
  })

  it("clears low-privilege sequence grants, pins search_path, and keeps service_role object grants", async () => {
    const db = new PGlite()
    open.push(db)
    await db.exec(PRELUDE)
    expect(await count(db, LOW_PRIVILEGE_SEQUENCE_SQL)).toBeGreaterThan(0)
    expect(await count(db, SEQUENCE_DEFAULT_LEFTOVER_SQL)).toBeGreaterThan(0)
    expect(await count(db, ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL)).toBeGreaterThan(0)
    expect(await count(db, REVIEWED_NONEMPTY_SEARCH_PATH_SQL)).toBeGreaterThan(0)
    expect(await count(db, SERVICE_ROLE_SEQUENCE_GRANT_SQL)).toBe(4)
    expect(await count(db, SERVICE_ROLE_PRIVATE_EXECUTE_SQL)).toBe(1)
    expect(await count(db, SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL)).toBeGreaterThan(0)

    await db.exec(overlay)

    expect(await count(db, LOW_PRIVILEGE_SEQUENCE_SQL)).toBe(0)
    expect(await count(db, SEQUENCE_DEFAULT_LEFTOVER_SQL)).toBe(0)
    expect(await count(db, ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL)).toBe(0)
    expect(await count(db, REVIEWED_NONEMPTY_SEARCH_PATH_SQL)).toBe(0)
    expect(await count(db, SERVICE_ROLE_SEQUENCE_GRANT_SQL)).toBe(4)
    expect(await count(db, SERVICE_ROLE_PRIVATE_EXECUTE_SQL)).toBe(1)
    expect(await count(db, SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL)).toBeGreaterThan(0)

    const before = Number(
      (await db.query<{ n: string }>("select coalesce(max(id), 0)::text as n from public.payment_ledger")).rows[0]?.n
      ?? "0",
    )
    await db.exec("insert into public.payment_ledger(note) values ('ledger')")
    await db.exec("insert into public.guard_check_obligation_events(note) values ('guard')")
    await db.exec("insert into public.provider_connection_events(note) values ('provider')")
    await db.exec("insert into public.paid_service_agreement_events(note) values ('agreement')")
    const after = Number(
      (await db.query<{ n: string }>("select max(id)::text as n from public.payment_ledger")).rows[0]?.n,
    )
    expect(after).toBeGreaterThan(before)

    const generated = await db.query<{ ref: string }>(
      "select public.generate_case_public_ref('PROFILE_RECOVERY') as ref",
    )
    expect(generated.rows[0]?.ref).toMatch(/^PR-\d{2}-[A-Z2-9]{6}$/)

    await db.exec("set role anon")
    await expect(db.query("select nextval('public.payment_ledger_id_seq')")).rejects.toThrow(/permission denied/i)
    await db.exec("reset role")
  })

  it("fails closed when a Data API role inherits leftover sequence privileges from another role", async () => {
    const db = new PGlite()
    open.push(db)
    await db.exec(PRELUDE)
    await db.exec(`
      create role leftover_grantor nologin;
      grant leftover_grantor to authenticated with inherit true;
      grant update on sequence public.payment_ledger_id_seq to leftover_grantor;
    `)
    expect(await count(db, MEMBERSHIP)).toBe(1)
    expect(await count(db, LOW_PRIVILEGE_SEQUENCE_SQL)).toBeGreaterThan(0)
    await expect(db.exec(overlay)).rejects.toThrow(/g-b09 unresolved low-privilege sequence/i)
    expect(await count(db, MEMBERSHIP)).toBe(1)
    const grantor = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_roles where rolname = 'leftover_grantor'",
    )
    expect(grantor.rows[0]?.n).toBe(1)
  })

  it("defaults later postgres sequences to explicit grants only", async () => {
    const db = new PGlite()
    open.push(db)
    await db.exec(PRELUDE)
    await db.exec(overlay)
    await db.exec("create sequence public.__seq_acl_probe")
    try {
      for (const role of ["anon", "authenticated", "service_role"]) {
        for (const privilege of ["USAGE", "SELECT", "UPDATE"]) {
          const result = await db.query<{ ok: boolean }>(
            "select has_sequence_privilege($1, 'public.__seq_acl_probe', $2) as ok",
            [role, privilege],
          )
          expect(result.rows[0]?.ok).toBe(false)
        }
      }
    } finally {
      await db.exec("drop sequence if exists public.__seq_acl_probe")
    }
  })
})
