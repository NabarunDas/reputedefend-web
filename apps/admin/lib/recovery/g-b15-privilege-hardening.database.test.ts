import { afterEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import {
  G_B15_DEFAULT_LEFTOVER_SQL,
  G_B15_DIRECT_TABLE_LEFTOVER_SQL,
  G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL,
  G_B15_SERVICE_ROLE_DML_SQL,
} from "./g-b15-privileges"
import { migrationSql } from "./harness"
import { PUBLIC_TABLE_PRIVILEGE_HARDENING } from "./canonical-dev"

const overlay = migrationSql(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)

const PRELUDE = `
create role anon noinherit;
create role authenticated noinherit;
create role service_role bypassrls;
create role supabase_admin;
grant usage on schema public to anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  grant all on tables to postgres;
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant truncate, references, trigger on tables to public;
alter default privileges for role postgres
  grant truncate, references, trigger on tables to public, anon, authenticated, service_role;

alter default privileges for role supabase_admin in schema public
  grant all on tables to anon, authenticated, service_role;

create table public.cases (id int primary key, status text);
alter table public.cases owner to postgres;
revoke all on table public.cases from public;
grant all on table public.cases to postgres;
grant all on table public.cases to anon, authenticated, service_role;
revoke select, insert, update, delete on table public.cases from anon, authenticated;
grant truncate, references, trigger on table public.cases to public;
`

async function count(db: PGlite, sql: string): Promise<number> {
  return Number((await db.query<{ n: number }>(sql)).rows[0]?.n ?? 0)
}

async function attachExtensionTable(db: PGlite): Promise<void> {
  await db.exec(`
    create table public.g_b15_ext_table (id int primary key);
    alter table public.g_b15_ext_table owner to postgres;
    revoke all on table public.g_b15_ext_table from public;
    grant truncate, references, trigger on table public.g_b15_ext_table to anon, authenticated, service_role;
  `)
  try {
    await db.exec("alter extension plpgsql add table public.g_b15_ext_table")
  } catch {
    await db.exec(`
      insert into pg_depend (classid, objid, objsubid, refclassid, refobjid, refobjsubid, deptype)
      select 'pg_class'::regclass, 'public.g_b15_ext_table'::regclass, 0,
             'pg_extension'::regclass, e.oid, 0, 'e'
      from pg_extension e
      where e.extname = 'plpgsql'
        and not exists (
          select 1 from pg_depend d
          where d.classid = 'pg_class'::regclass
            and d.objid = 'public.g_b15_ext_table'::regclass
            and d.deptype = 'e'
        )
    `)
  }
}

const EXT_LEFTOVERS = `
select count(*)::int as n
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
left join pg_roles g on g.oid = a.grantee
where n.nspname = 'public' and c.relname = 'g_b15_ext_table'
  and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')
  and (a.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'))
`

const MEMBERSHIP = `
select count(*)::int as n
from pg_auth_members m
join pg_roles r on r.oid = m.roleid
join pg_roles u on u.oid = m.member
where r.rolname = 'leftover_grantor' and u.rolname = 'authenticated'
`

describe("G-B15 overlay fail-closed and scope", () => {
  const open: PGlite[] = []

  afterEach(async () => {
    while (open.length) await open.pop()?.close()
  })

  it("clears PUBLIC and global leftovers, skips extension tables, and keeps service_role DML", async () => {
    const db = new PGlite()
    open.push(db)
    await db.exec(PRELUDE)
    await attachExtensionTable(db)
    expect(await count(db, G_B15_DIRECT_TABLE_LEFTOVER_SQL)).toBeGreaterThan(0)
    expect(await count(db, G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL)).toBeGreaterThan(0)
    expect(await count(db, G_B15_DEFAULT_LEFTOVER_SQL)).toBeGreaterThan(0)
    expect(await count(db, EXT_LEFTOVERS)).toBeGreaterThan(0)
    await db.exec(overlay)
    expect(await count(db, G_B15_DIRECT_TABLE_LEFTOVER_SQL)).toBe(0)
    expect(await count(db, G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL)).toBe(0)
    expect(await count(db, G_B15_DEFAULT_LEFTOVER_SQL)).toBe(0)
    expect(await count(db, G_B15_SERVICE_ROLE_DML_SQL)).toBe(1)
    expect(await count(db, EXT_LEFTOVERS)).toBeGreaterThan(0)
  })

  it("fails closed when a Data API role inherits leftover privileges from another role", async () => {
    const db = new PGlite()
    open.push(db)
    await db.exec(PRELUDE)
    await db.exec(`
      create role leftover_grantor nologin;
      grant leftover_grantor to authenticated with inherit true;
      grant truncate, references, trigger on table public.cases to leftover_grantor;
    `)
    expect(await count(db, MEMBERSHIP)).toBe(1)
    expect(await count(db, G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL)).toBeGreaterThan(0)
    await expect(db.exec(overlay)).rejects.toThrow(/g-b15 unresolved leftover/i)
    expect(await count(db, MEMBERSHIP)).toBe(1)
    expect(await count(db, G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL)).toBeGreaterThan(0)
    const grantor = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_roles where rolname = 'leftover_grantor'",
    )
    expect(grantor.rows[0]?.n).toBe(1)
  })
})
