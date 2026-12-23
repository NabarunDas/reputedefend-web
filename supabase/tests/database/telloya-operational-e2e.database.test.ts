/**
 * Disposable DEV operational-grant, LIVE isolation, and mail-hold checks.
 * Builds a local database from the repository chain. It does not connect
 * to hosted DEV or Production, send mail, or place a call.
 */
import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { applyChain, preparePlatform } from "../../../apps/admin/lib/recovery/harness"

const db = new PGlite()
const adminUser = "a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0e1"
const adminToken = "e".repeat(64)
const challenge = "f".repeat(64)
const ada = "b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1e1"
const blake = "b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2e2"
const adaBusiness = "c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1e1"
const blakeBusiness = "c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2e2"
const adaLocation = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1e1"
const blakeLocation = "d2d2d2d2-d2d2-42d2-82b2-d2d2d2d2d2e2"
const adaSubscription = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const blakeSubscription = "e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2"
const adaEntitlement = "f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1e1"
const blakeEntitlement = "f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2e2"
const plan = "33333333-3333-4333-8333-3333333333e1"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"

type Result = Record<string, unknown>

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function grant(
  subscription: string,
  location: string,
  operation: string,
  payload: Record<string, unknown> | null = { admissionMode: "direct_dial", note: "Disposable grant." },
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_dev_operational_grant_v1($1, $2, $3, $4, $5, $6) as result`,
    [adminToken, randomUUID(), subscription, location, operation, payload ? JSON.stringify(payload) : null],
  ))[0]?.result
  if (!result) throw new Error("grant command returned no row")
  return result
}

async function activation(
  subscription: string,
  location: string,
  operation: string,
  environment = "dev",
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7, $8) as result`,
    [adminToken, randomUUID(), subscription, location, 1, environment, operation, null],
  ))[0]?.result
  if (!result) throw new Error("activation command returned no row")
  return result
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${adminUser}', 'admin@profilerelaunch.com', now()),
      ('${ada}', 'ada.e2e@example.com', now()),
      ('${blake}', 'blake.e2e@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.customers(id, full_name, email) values
      ('${ada}', 'Ada E2E', 'ada.e2e@example.com'),
      ('${blake}', 'Blake E2E', 'blake.e2e@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${ada}', 'email', 'ada.e2e@example.com', '${adminUser}', 'Verified with the customer before this grant.');
    insert into public.businesses(id, display_name) values
      ('${adaBusiness}', 'Harbour Bakery'),
      ('${blakeBusiness}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${adaLocation}', '${adaBusiness}', 'GB', 'High Street'),
      ('${blakeLocation}', '${blakeBusiness}', 'GB', 'Other Street');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${ada}', '${adaBusiness}', 'verified', now(), '${adminUser}', 'Membership verified for Harbour Bakery.'),
      ('${blake}', '${blakeBusiness}', 'verified', now(), '${adminUser}', 'Membership verified for Other Bakery.');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
      on conflict (code) do nothing;
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values (
      '${plan}', 'TELLOYA', 91, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-OPERATIONAL-E2E'
    );
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', 1, 'LOCATION');
    update public.plan_versions
      set status = 'APPROVED', approved_by = '${adminUser}', approved_at = now()
      where id = '${plan}';
    insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values
      ('${adaSubscription}', 'VC-26-E2EADA', '${ada}', '${adaBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPERATIONAL-E2E'),
      ('${blakeSubscription}', 'VC-26-E2EBLK', '${blake}', '${blakeBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPERATIONAL-E2E');
    set session_replication_role = replica;
    update public.commercial_subscriptions
      set state = 'ACTIVE', current_period_start = '${periodStart}', current_period_end = '${periodEnd}'
      where id in ('${adaSubscription}', '${blakeSubscription}');
    insert into public.product_entitlements(
      id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state,
      eligible_from, eligible_to
    ) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${adaSubscription}', 'ELIGIBLE', '${periodStart}', '${periodEnd}'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${blakeSubscription}', 'ELIGIBLE', '${periodStart}', '${periodEnd}');
    insert into public.service_provisions(entitlement_id, business_id, location_id, state) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'TEST_REQUIRED'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'TEST_REQUIRED');
    set session_replication_role = origin;
  `)
  const began = (await rows<{ id: string | null }>(`select public.admin_begin_otp_v1($1) as id`, [challenge]))[0]?.id
  if (began !== adminUser) throw new Error(`admin otp did not start: ${began}`)
  const attempted = (await rows<{ id: string | null }>(`select public.admin_attempt_otp_v1($1) as id`, [challenge]))[0]?.id
  if (attempted !== adminUser) throw new Error("admin otp was not attempted")
  const finished = (await rows<{ ok: boolean }>(`select public.admin_finish_otp_v1($1, $2, $3) as ok`, [challenge, adminToken, adminUser]))[0]?.ok
  if (finished !== true) throw new Error("admin otp did not finish")
}, 180000)

afterAll(async () => { await db.close() })

describe("DEV operational grant and mail hold", () => {
  it("keeps LIVE closed without a named grant, including replica inserts", async () => {
    await expect(db.exec(`
      update public.service_provisions
      set state = 'LIVE', live_at = now()
      where entitlement_id = '${adaEntitlement}'
    `)).rejects.toThrow(/service_provisions_live_closed/)
    await expect(db.exec(`
      set session_replication_role = replica;
      update public.service_provisions
      set state = 'LIVE', live_at = now()
      where entitlement_id = '${adaEntitlement}';
    `)).rejects.toThrow(/service_provisions_live_closed/)
    await db.exec("set session_replication_role = origin")
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      live: false,
    })
  })

  it("grants direct-dial LIVE on DEV only for the named location", async () => {
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
      admissionMode: "direct_dial",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "evaluate")).toMatchObject({
      granted: true,
      open: true,
      admissionMode: "direct_dial",
    })
    expect(await grant(blakeSubscription, blakeLocation, "evaluate")).toMatchObject({
      granted: false,
      open: false,
    })
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      reason: "wrong_environment",
      live: false,
    })
    await db.exec("set session_replication_role = replica")
    await expect(db.exec(`
      update public.service_provisions
      set state = 'LIVE', live_at = now()
      where entitlement_id = '${blakeEntitlement}'
    `)).rejects.toThrow(/service_provisions_live_closed/)
    await db.exec("set session_replication_role = origin")
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [blakeEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
    await db.exec(`
      set session_replication_role = replica;
      update public.service_provisions
      set state = 'LIVE', live_at = now()
      where entitlement_id = '${adaEntitlement}';
      set session_replication_role = origin;
    `)
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "LIVE" }])
    expect(await grant(adaSubscription, adaLocation, "revoke", { note: "Disposable revoke." })).toMatchObject({
      status: "revoked",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "SUSPENDED" }])
    await expect(db.exec(`
      update public.service_provisions
      set state = 'LIVE', live_at = now(), suspended_at = null, suspension_reason = null
      where entitlement_id = '${adaEntitlement}'
    `)).rejects.toThrow(/service_provisions_live_closed/)
  })

  it("holds legacy queued mail and pauses dispatch without an allowlist", async () => {
    const heldId = randomUUID()
    await db.exec(`
      insert into admin_private.dev_mail_legacy_hold(communication_id, reason)
      values ('${heldId}', 'Held at DEV mail parity apply. Queued before permanent automatic dispatch.');
    `)
    expect((await rows<{ reason: string | null }>(
      "select admin_private.dev_mail_dispatch_block_reason_v1($1) as reason",
      [heldId],
    ))[0]?.reason).toBe("legacy_hold")
    expect((await rows<{ ok: boolean }>(
      "select admin_private.dev_mail_dispatch_gate_ok_v1($1) as ok",
      [randomUUID()],
    ))[0]?.ok).toBe(true)
    expect((await rows<{ permitted: boolean }>(
      `select admin_private.telloya_offer_mail_test_recipient_permitted_v1($1, admin_private.normalize_email_v1($2)) as permitted`,
      [ada, "ada.e2e@example.com"],
    ))[0]?.permitted).toBe(true)
    expect(await rows<{ result: Result }>(
      "select public.admin_dev_mail_emergency_pause_v1($1, $2, $3, $4) as result",
      [adminToken, randomUUID(), "pause", "Disposable emergency pause."],
    )).toEqual([{ result: { status: "paused", paused: true } }])
    expect((await rows<{ reason: string | null }>(
      "select admin_private.dev_mail_dispatch_block_reason_v1($1) as reason",
      [randomUUID()],
    ))[0]?.reason).toBe("mail_paused")
    expect(await rows<{ result: Result }>(
      "select public.admin_dev_mail_emergency_pause_v1($1, $2, $3, $4) as result",
      [adminToken, randomUUID(), "resume", "Disposable resume."],
    )).toEqual([{ result: { status: "resumed", paused: false } }])
  })
})
