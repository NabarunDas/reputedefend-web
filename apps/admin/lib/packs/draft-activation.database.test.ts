/**
 * Direct RPC coverage for the pack-create activation gate. Nothing here
 * connects to a live database, publishes a pack, or submits to Google.
 */
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"

const db = new PGlite()
const admin = "11111111-1111-4111-8111-111111111111"
const customer = "22222222-2222-4222-8222-222222222222"
const business = "33333333-3333-4333-8333-333333333333"
const location = "44444444-4444-4444-8444-444444444444"
const token = "b".repeat(64)

type Json = {
  status?: string
  reason?: string
  id?: string
  packStatus?: string
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

async function insertCase(reference: string, stage: string) {
  const id = randomUUID()
  await db.query(
    `insert into public.cases(
      id, public_ref, case_type, customer_id, business_id, location_id, issue_description,
      information_accurate_at, privacy_accepted_at, service_track, work_stage
    ) values ($1,$2,'PROFILE_RECOVERY',$3,$4,$5,'Profile suspended', now(), now(), 'MANAGED', $6)`,
    [id, reference, customer, business, location, stage],
  )
  return id
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values ('${admin}', 'admin@profilerelaunch.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${customer}', 'Alex', 'alex@example.com');
    insert into public.businesses(id, display_name) values ('${business}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values ('${location}', '${business}', 'UK', 'High Street');
  `)
}, 180000)

afterAll(async () => { await db.close() })

describe("pack draft activation RPC gate", () => {
  it("is source-only and does not name a live case", () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261226230000_pack_draft_activation_gate_v1.sql", import.meta.url), "utf8")
    expect(sql).toContain("pack_create_locked")
    expect(sql).toContain("Do not apply to Production")
    expect(sql).not.toContain("RV-26-KVCR8E")
    expect(sql).not.toContain("RV-26-QATEST")
  })

  it("denies create before PREPARATION and allows it after activation", async () => {
    const early = await insertCase("PR-26-PKGATE", "AUTHORIZATION_REQUIRED")
    const denied = await rpc<Json>("admin_prepared_pack_command_v1", [
      token, randomUUID(), early, null, null, "create", {},
    ])
    expect(denied).toEqual({ status: "denied", reason: "pack_create_locked" })
    expect((await db.query<{ n: number }>(
      "select count(*)::int as n from public.case_prepared_packs where case_id = $1",
      [early],
    )).rows[0].n).toBe(0)

    const intake = await insertCase("PR-26-PKSTRT", "INITIAL_REVIEW")
    expect(await rpc<Json>("admin_prepared_pack_command_v1", [
      token, randomUUID(), intake, null, null, "create", {},
    ])).toEqual({ status: "denied", reason: "pack_create_locked" })

    const ready = await insertCase("PR-26-PKPREP", "PREPARATION")
    const created = await rpc<Json>("admin_prepared_pack_command_v1", [
      token, randomUUID(), ready, null, null, "create", {},
    ])
    expect(created).toMatchObject({ status: "success", packStatus: "DRAFT" })
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/i)
  })
})
