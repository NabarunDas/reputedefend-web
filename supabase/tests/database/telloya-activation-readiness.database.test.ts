/**
 * Disposable activation-readiness checks.
 * This builds a local database from the repository chain. It does not connect
 * to hosted DEV or Production, send mail, or place a call.
 */
import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { applyChain, preparePlatform } from "../../../apps/admin/lib/recovery/harness"

const db = new PGlite()
const adminUser = "a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0a1"
const adminToken = "a".repeat(64)
const challenge = "c".repeat(64)
const ada = "b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1"
const blake = "b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2"
const adaBusiness = "c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1"
const blakeBusiness = "c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2"
const adaLocation = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"
const blakeLocation = "d2d2d2d2-d2d2-42d2-82d2-d2d2d2d2d2d2"
const adaSubscription = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const blakeSubscription = "e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2"
const adaEntitlement = "f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1"
const blakeEntitlement = "f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2"
const plan = "33333333-3333-4333-8333-333333333331"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"

type Result = Record<string, unknown>

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function command(
  subscription: string,
  location: string,
  operation: string,
  environment = "dev",
  version = 1,
  request = randomUUID(),
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7) as result`,
    [adminToken, request, subscription, location, version, environment, operation],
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
      ('${ada}', 'ada.activation@example.com', now()),
      ('${blake}', 'blake.activation@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.customers(id, full_name, email) values
      ('${ada}', 'Ada Activation', 'ada.activation@example.com'),
      ('${blake}', 'Blake Activation', 'blake.activation@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${ada}', 'email', 'ada.activation@example.com', '${adminUser}', 'Verified with the customer before this preview.');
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
      '${plan}', 'TELLOYA', 1, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-ACTIVATION-READINESS'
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
      ('${adaSubscription}', 'VC-26-ACTADA', '${ada}', '${adaBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-READINESS'),
      ('${blakeSubscription}', 'VC-26-ACTBLK', '${blake}', '${blakeBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-READINESS');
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
    insert into public.commercial_payment_evidence(
      subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
    ) values (
      '${adaSubscription}', '${periodStart}', '${periodEnd}', 4900, 'GBP', 'evt_activation_readiness_ada'
    );
    set session_replication_role = origin;
    insert into admin_private.commercial_provider_number_owners(
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values (
      'telloya_voice', '+441632960001', 'dev', '${ada}', '${adaBusiness}', '${adaLocation}', '${adaSubscription}', 'agent_ada_01'
    );
    insert into admin_private.commercial_telephone_provider_configurations(
      environment, e164, agent_ref, agent_version, no_default_inbound_agent,
      backup_routing_disabled, inbound_webhook_configured, outbound_agent_absent,
      telephony, trunk_name, diversion_is_trunk_did, webhook_url, provider_read,
      source, status, approved_by, request_id
    ) values (
      'dev', '+441632960001', 'agent_ada_01', 4, true, true, true, true,
      'custom', 'dev-trunk', true, 'https://example.invalid/api/webhooks/retell', '{}'::jsonb,
      'provider_api_read', 'current', '${adminUser}', '${randomUUID()}'
    );
  `)
  const began = (await rows<{ id: string | null }>(`select public.admin_begin_otp_v1($1) as id`, [challenge]))[0]?.id
  if (began !== adminUser) throw new Error(`admin otp did not start: ${began}`)
  const attempted = (await rows<{ id: string | null }>(`select public.admin_attempt_otp_v1($1) as id`, [challenge]))[0]?.id
  if (attempted !== adminUser) throw new Error("admin otp was not attempted")
  const finished = (await rows<{ ok: boolean }>(`select public.admin_finish_otp_v1($1, $2, $3) as ok`, [challenge, adminToken, adminUser]))[0]?.ok
  if (finished !== true) throw new Error("admin otp did not finish")
}, 180000)

afterAll(async () => { await db.close() })

describe("closed Telloya activation readiness", () => {
  it("keeps the live constraint and evaluates one subscription without opening a release", async () => {
    expect(await rows<{ name: string | null }>(
      "select conname as name from pg_constraint where conname = 'service_provisions_live_closed'",
    )).toEqual([{ name: "service_provisions_live_closed" }])
    const evaluated = await command(adaSubscription, adaLocation, "evaluate")
    expect(evaluated).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
      queued: false,
      delivered: false,
      checks: {
        payment: "met",
        entitlement: "met",
        providerConfiguration: "met",
        numberOwnership: "met",
        forwardingVerification: "outstanding",
        operationalRelease: "closed",
        liveConstraint: "present",
        privacyControls: "present",
      },
    })
    const other = await command(blakeSubscription, blakeLocation, "evaluate")
    expect(other).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
      checks: {
        payment: "outstanding",
        entitlement: "met",
        providerConfiguration: "outstanding",
        numberOwnership: "outstanding",
        forwardingVerification: "outstanding",
        operationalRelease: "closed",
      },
    })
    const production = await command(adaSubscription, adaLocation, "evaluate", "production")
    expect(production).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
      checks: {
        providerConfiguration: "unverified",
        numberOwnership: "outstanding",
        forwardingVerification: "outstanding",
        operationalRelease: "closed",
      },
    })
    expect(await command(adaSubscription, blakeLocation, "evaluate")).toMatchObject({
      status: "denied",
      reason: "cross_tenant",
      live: false,
      activationPermitted: false,
    })
    expect(await command(adaSubscription, adaLocation, "evaluate", "dev", 2)).toMatchObject({
      status: "conflict",
      reason: "version",
      live: false,
      activationPermitted: false,
    })
    expect(await rows<{ n: number }>("select count(*)::int as n from admin_private.commercial_operational_releases")).toEqual([{ n: 0 }])
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
    expect(await rows<{ n: number }>("select count(*)::int as n from public.service_provisions where state = 'LIVE'")).toEqual([{ n: 0 }])
  })

  it("replays one request, then requires a fresh admin sign-in", async () => {
    const request = randomUUID()
    const first = await command(adaSubscription, adaLocation, "evaluate", "dev", 1, request)
    const second = await command(adaSubscription, adaLocation, "evaluate", "dev", 1, request)
    expect(second).toEqual(first)
    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await command(adaSubscription, adaLocation, "evaluate")).toMatchObject({
      status: "reauth_required",
      live: false,
      activationPermitted: false,
    })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])
  })

  it("suspends and recovers one location without a release or a live provision", async () => {
    const suspended = await command(adaSubscription, adaLocation, "suspend")
    expect(suspended).toMatchObject({ status: "suspended", live: false, activationPermitted: false })
    const adaStatus = await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [ada],
    )
    expect(adaStatus).toEqual([{ service_status: "suspended" }])
    const blakeStatus = await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [blake],
    )
    expect(blakeStatus[0]?.service_status).not.toBe("suspended")
    expect(await rows<{ next_action: string }>(
      `select admin_private.customer_portal_telloya_next_action_v1('suspended', 'High Street') as next_action`,
    )).toEqual([{
      next_action: "This Telloya service is suspended. Contact ProfileRelaunch if you need help.",
    }])
    const recovered = await command(adaSubscription, adaLocation, "recover")
    expect(recovered).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
      checks: { operationalRelease: "closed", forwardingVerification: "outstanding" },
    })
    expect((await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [ada],
    ))[0]?.service_status).not.toBe("suspended")
    expect(await rows<{ n: number }>("select count(*)::int as n from admin_private.commercial_operational_releases")).toEqual([{ n: 0 }])
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
  })

  it("previews the draft activation welcome and does not send it", async () => {
    const beforeMail = (await rows<{ n: number }>("select count(*)::int as n from public.communications"))[0]?.n
    const preview = await command(adaSubscription, adaLocation, "welcome")
    expect(preview).toMatchObject({
      status: "draft",
      live: false,
      activationPermitted: false,
      queued: false,
      delivered: false,
      recipientVerified: true,
      templateKey: "TELLOYA_ACTIVATION_CONFIRMATION",
      templateStatus: "DRAFT",
    })
    expect(preview).not.toHaveProperty("recipient")
    expect(JSON.stringify(preview)).not.toContain("ada.activation@example.com")
    const request = randomUUID()
    expect(await command(adaSubscription, adaLocation, "welcome", "dev", 1, request)).toMatchObject({ status: "draft", queued: false, delivered: false })
    expect(await command(adaSubscription, adaLocation, "welcome", "dev", 1, request)).toMatchObject({ status: "draft", queued: false, delivered: false })
    expect(await command(blakeSubscription, blakeLocation, "welcome")).toMatchObject({
      status: "denied",
      reason: "recipient_unverified",
      queued: false,
      delivered: false,
      recipientVerified: false,
      live: false,
    })
    expect(await rows<{ n: number }>("select count(*)::int as n from public.communications")).toEqual([{ n: beforeMail }])
    expect(await rows<{ status: string }>(
      `select status from admin_private.communication_templates
       where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'`,
    )).toEqual([{ status: "DRAFT" }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where status = 'SENT' or delivery_status = 'delivered'",
    )).toEqual([{ n: 0 }])
  })
})
