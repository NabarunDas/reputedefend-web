/**
 * Disposable paid-entitlement lifecycle checks.
 * Starts from a normally purchased PENDING entitlement plus matching payment
 * evidence. It does not connect to hosted DEV or Production, send mail, invent
 * payment dates, or mark forwarding as verified.
 */
import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import {
  renderTelloyaActivationConfirmation,
  TELLOYA_ACTIVATION_DEV_SENTENCE,
  TELLOYA_ACTIVATION_LIVE_SENTENCE,
} from "../../../lib/email/telloya-activation"
import { inboundReservationFromWebhook } from "../../../apps/admin/lib/commercial/inbound-admission"
import { applyChain, preparePlatform } from "../../../apps/admin/lib/recovery/harness"

const db = new PGlite()
const adminUser = "a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0c1"
const adminToken = "c".repeat(64)
const challenge = "d".repeat(64)
const ada = "b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1c1"
const blake = "b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2c2"
const adaBusiness = "c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1"
const blakeBusiness = "c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2"
const adaLocation = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1c1"
const blakeLocation = "d2d2d2d2-d2d2-42b2-82b2-d2d2d2d2d2c2"
const adaSubscription = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1c1"
const blakeSubscription = "e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2c2"
const adaEntitlement = "f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1c1"
const blakeEntitlement = "f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2c2"
const plan = "33333333-3333-4333-8333-3333333333c1"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const caller = "+447700900123"
const allocated = "+441632960011"
const agent = "agent_ada_lifecycle"

type Result = Record<string, unknown>

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function activation(
  subscription: string,
  location: string,
  operation: string,
  environment = "dev",
  version = 1,
  payload: Record<string, unknown> | null = null,
  extras: { token?: string; request?: string } = {},
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7, $8) as result`,
    [
      extras.token ?? adminToken,
      extras.request ?? randomUUID(),
      subscription,
      location,
      version,
      environment,
      operation,
      payload ? JSON.stringify(payload) : null,
    ],
  ))[0]?.result
  if (!result) throw new Error("activation command returned no row")
  return result
}

async function grant(
  subscription: string,
  location: string,
  operation: string,
  payload: Record<string, unknown> | null = {
    admissionMode: "direct_dial",
    note: "Authorised DEV operational testing. Direct dial. No forwarding evidence.",
    authorisedFromE164: caller,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  },
  extras: { token?: string; request?: string; version?: number } = {},
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_dev_operational_grant_v1($1, $2, $3, $4, $5, $6, $7) as result`,
    [
      extras.token ?? adminToken,
      extras.request ?? randomUUID(),
      subscription,
      location,
      extras.version ?? 1,
      operation,
      payload ? JSON.stringify(payload) : null,
    ],
  ))[0]?.result
  if (!result) throw new Error("grant command returned no row")
  return result
}

async function entitlementEvents(id: string) {
  return rows<{ n: number }>(
    `select count(*)::int as n from public.entitlement_events where entitlement_id = $1`,
    [id],
  )
}

async function inbound(ref: string, extras: Record<string, unknown> = {}): Promise<Result> {
  const rest = { ...extras }
  const fromNumber = "fromNumber" in rest
    ? (rest.fromNumber as string | null | undefined)
    : caller
  delete rest.fromNumber
  delete rest.approvedCallerE164
  const payload = inboundReservationFromWebhook({
    environment: "dev",
    fromNumber: fromNumber ?? null,
    toNumber: allocated,
    nowMs: Date.parse("2026-12-23T21:00:00.000Z"),
    callId: ref,
  })
  const result = (await rows<{ result: Result }>(
    `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
    [JSON.stringify({
      ...payload,
      now: "2026-12-23T21:00:00.000Z",
      bodySha256: "a".repeat(64),
      ...rest,
    })],
  ))[0]?.result
  if (!result) throw new Error("inbound returned no row")
  return result
}

function requirement(result: Result, id: string): Result | undefined {
  const requirements = result.requirements
  if (!Array.isArray(requirements)) return undefined
  return requirements.find(item => item && typeof item === "object" && (item as Result).id === id) as Result | undefined
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${adminUser}', 'admin@profilerelaunch.com', now()),
      ('${ada}', 'ada.lifecycle@example.com', now()),
      ('${blake}', 'blake.lifecycle@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.customers(id, full_name, email) values
      ('${ada}', 'Ada Lifecycle', 'ada.lifecycle@example.com'),
      ('${blake}', 'Blake Lifecycle', 'blake.lifecycle@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${ada}', 'email', 'ada.lifecycle@example.com', '${adminUser}', 'Verified with the customer before this preview.');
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
      '${plan}', 'TELLOYA', 92, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-ACTIVATION-LIFECYCLE'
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
      ('${adaSubscription}', 'VC-26-KFYADA', '${ada}', '${adaBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-LIFECYCLE'),
      ('${blakeSubscription}', 'VC-26-KFYBLK', '${blake}', '${blakeBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-LIFECYCLE');
    insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
      values
        ('${adaSubscription}', 'TELLOYA', 1, 1),
        ('${blakeSubscription}', 'TELLOYA', 1, 1);
    set session_replication_role = replica;
    update public.commercial_subscriptions
      set state = 'ACTIVE', current_period_start = '${periodStart}', current_period_end = '${periodEnd}'
      where id in ('${adaSubscription}', '${blakeSubscription}');
    insert into public.product_entitlements(
      id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state
    ) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${adaSubscription}', 'PENDING'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${blakeSubscription}', 'PENDING');
    insert into public.service_provisions(entitlement_id, business_id, location_id, state) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'READY_FOR_PROVIDER_VERIFICATION'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'READY_FOR_PROVIDER_VERIFICATION');
    insert into public.commercial_payment_evidence(
      subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
    ) values (
      '${adaSubscription}', '${periodStart}', '${periodEnd}', 4900, 'GBP', 'evt_activation_lifecycle_ada'
    );
    insert into admin_private.commercial_provider_number_owners(
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values (
      'telloya_voice', '${allocated}', 'dev', '${ada}', '${adaBusiness}', '${adaLocation}', '${adaSubscription}', '${agent}'
    );
    insert into admin_private.commercial_telephone_provider_configurations(
      environment, e164, agent_ref, agent_version, no_default_inbound_agent,
      backup_routing_disabled, inbound_webhook_configured, outbound_agent_absent,
      telephony, trunk_name, diversion_is_trunk_did, webhook_url, provider_read,
      source, status, approved_by, request_id
    ) values (
      'dev', '${allocated}', '${agent}', 4, true, true, true, true,
      'custom', 'dev-trunk', true, 'https://example.invalid/api/webhooks/retell', '{}'::jsonb,
      'provider_api_read', 'current', '${adminUser}', gen_random_uuid()
    );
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

describe("paid Telloya entitlement lifecycle", () => {
  it("keeps a paid PENDING entitlement ineligible until the verified period is applied", async () => {
    expect(await rows<{ state: string; eligible_from: string | null; eligible_to: string | null }>(
      "select state, eligible_from::text, eligible_to::text from public.product_entitlements where id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "PENDING", eligible_from: null, eligible_to: null }])
    const before = (await rows<{ result: Result }>(
      "select admin_private.telloya_dev_direct_dial_prerequisites_v1($1, $2) as result",
      [adaSubscription, adaLocation],
    ))[0]?.result
    expect(before).toMatchObject({ ok: false })
    expect(before?.unmet).toEqual(expect.arrayContaining(["entitlement"]))
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
  })

  it("does not change entitlement records for invalid, revoked, stale or conflicting requests", async () => {
    const beforeEvents = (await entitlementEvents(adaEntitlement))[0]?.n
    expect(await activation(adaSubscription, adaLocation, "evaluate", "dev", 1, null, { token: "0".repeat(64) })).toMatchObject({
      status: "unauthorized",
    })
    expect(await grant(adaSubscription, adaLocation, "grant", null, { token: "0".repeat(64) })).toMatchObject({
      status: "unauthorized",
    })
    await db.query(`update public.admin_sessions set revoked_at = now() where token_hash = $1`, [adminToken])
    expect(await activation(adaSubscription, adaLocation, "evaluate")).toMatchObject({ status: "unauthorized" })
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({ status: "unauthorized" })
    await db.query(`update public.admin_sessions set revoked_at = null where token_hash = $1`, [adminToken])
    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await activation(adaSubscription, adaLocation, "evaluate")).toMatchObject({
      status: "reauth_required",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "reauth_required",
      live: false,
    })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])
    expect(await activation(adaSubscription, adaLocation, "evaluate", "dev", 99)).toMatchObject({
      status: "conflict",
      reason: "version",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant", undefined, { version: 99 })).toMatchObject({
      status: "conflict",
      live: false,
    })
    expect(await activation(adaSubscription, blakeLocation, "evaluate")).toMatchObject({
      status: "denied",
      reason: "cross_tenant",
      live: false,
    })
    expect(await grant(adaSubscription, blakeLocation, "grant")).toMatchObject({
      status: "denied",
      live: false,
    })
    const request = randomUUID()
    expect(await activation(adaSubscription, adaLocation, "evaluate", "dev", 99, null, { request })).toMatchObject({
      status: "conflict",
      reason: "version",
    })
    expect(await activation(adaSubscription, adaLocation, "welcome", "dev", 1, null, { request })).toMatchObject({
      status: "conflict",
    })
    const grantRequest = randomUUID()
    expect(await grant(adaSubscription, adaLocation, "grant", undefined, { request: grantRequest, version: 99 })).toMatchObject({
      status: "conflict",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant", undefined, { request: grantRequest, version: 1 })).toMatchObject({
      status: "conflict",
    })
    expect(await activation(adaSubscription, adaLocation, "nope")).toMatchObject({
      status: "invalid",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "nope")).toMatchObject({
      status: "invalid",
    })
    expect(await grant(adaSubscription, adaLocation, "grant", {
      admissionMode: "direct_dial",
      note: "",
      authorisedFromE164: caller,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    })).toMatchObject({
      status: "invalid",
      reason: "note",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.product_entitlements where id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "PENDING" }])
    expect(await entitlementEvents(adaEntitlement)).toEqual([{ n: beforeEvents }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from public.entitlement_events
       where entitlement_id = $1 and to_state = 'ELIGIBLE'`,
      [adaEntitlement],
    )).toEqual([{ n: 0 }])
  })

  it("applies ELIGIBLE from matching payment evidence without activating the service", async () => {
    const evaluated = await activation(adaSubscription, adaLocation, "evaluate")
    expect(evaluated).toMatchObject({ status: "closed", live: false, activationPermitted: false })
    expect(requirement(evaluated, "entitlement")?.status).not.toBe("outstanding")
    expect(requirement(evaluated, "dev_grant")?.status).toBe("outstanding")
    expect(String(requirement(evaluated, "dev_grant")?.explanation)).toMatch(/cannot admit calls/)
    expect(await rows<{ state: string }>(
      "select state from public.product_entitlements where id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "ELIGIBLE" }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from public.entitlement_events
       where entitlement_id = $1 and to_state = 'ELIGIBLE' and reason = 'verified_paid_period'`,
      [adaEntitlement],
    )).toEqual([{ n: 1 }])
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
    const replay = await activation(adaSubscription, adaLocation, "evaluate")
    expect(replay).toMatchObject({ status: "closed", live: false })
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from public.entitlement_events
       where entitlement_id = $1 and to_state = 'ELIGIBLE'`,
      [adaEntitlement],
    )).toEqual([{ n: 1 }])
  })

  it("does not apply entitlement from mismatched payment evidence or the wrong location", async () => {
    expect(await activation(adaSubscription, blakeLocation, "evaluate")).toMatchObject({
      status: "denied",
      reason: "cross_tenant",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.product_entitlements where id = $1",
      [blakeEntitlement],
    )).toEqual([{ state: "PENDING" }])
    const denied = await activation(blakeSubscription, blakeLocation, "evaluate")
    expect(requirement(denied, "entitlement")?.status).toBe("outstanding")
    expect(String(requirement(denied, "entitlement")?.explanation)).toMatch(/eligible Telloya entitlement/)
    expect(await rows<{ state: string }>(
      "select state from public.product_entitlements where id = $1",
      [blakeEntitlement],
    )).toEqual([{ state: "PENDING" }])
  })

  it("names the outstanding requirement and leaves provision unchanged when DEV release is refused", async () => {
    const refused = await activation(adaSubscription, adaLocation, "release")
    expect(refused).toMatchObject({
      status: "denied",
      live: false,
    })
    expect(["live_constraint_present", "prerequisites_outstanding"]).toContain(refused.reason)
    expect(typeof refused.unmetRequirement).toBe("string")
    expect(String(refused.nextAction ?? requirement(refused, String(refused.unmetRequirement))?.explanation).length).toBeGreaterThan(20)
    expect(requirement(refused, "dev_grant")?.status).toBe("outstanding")
    expect(String(requirement(refused, "dev_grant")?.explanation)).toMatch(/cannot admit calls/)
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      reason: "wrong_environment",
      live: false,
    })
  })

  it("blocks Managed Business Number release without recording a forwarding test", async () => {
    await db.exec(`
      insert into admin_private.commercial_offer_managed_number (
        subscription_id, amount_minor, routing_minutes, connection_method
      ) values (
        '${adaSubscription}', 999, 1000, 'managed_business_number'
      )
      on conflict (subscription_id) do nothing;
    `)
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "denied",
      reason: "managed_connection_unverified",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
    await db.exec(`delete from admin_private.commercial_offer_managed_number where subscription_id = '${adaSubscription}'`)
  })

  it("grants authorised DEV testing from the paid PENDING journey, then revokes admission", async () => {
    const hours = JSON.stringify([
      { breaks: [], closed: false, closes: "17:30", day: "monday", opens: "09:00" },
      { breaks: [], closed: false, closes: "17:30", day: "tuesday", opens: "09:00" },
      { breaks: [], closed: false, closes: "17:30", day: "wednesday", opens: "09:00" },
      { breaks: [], closed: false, closes: "17:30", day: "thursday", opens: "09:00" },
      { breaks: [], closed: false, closes: "17:30", day: "friday", opens: "09:00" },
      { breaks: [], closed: true, closes: null, day: "saturday", opens: null },
      { breaks: [], closed: true, closes: null, day: "sunday", opens: null },
    ])
    const onboarding = randomUUID()
    const preference = randomUUID()
    const configuration = randomUUID()
    const allocation = randomUUID()
    const instruction = randomUUID()
    const intent = randomUUID()
    const binding = randomUUID()
    const agreement = randomUUID()
    const conditions = randomUUID()
    const instructionText = `${"Forward unanswered calls to the allocated Telloya number for this location. ".repeat(4)}This is fixture text, not production forwarding evidence.`
    await db.exec(`
      set session_replication_role = replica;
      insert into public.onboarding_requests(
        id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
      ) values (
        '${onboarding}', '${ada}', '${adaBusiness}', 'ada.lifecycle@example.com', 'TELLOYA', 'VOICE', 'READY', '${adaSubscription}'
      );
      insert into admin_private.commercial_location_preferences(
        id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        version, status, timezone, opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details,
        callback_instructions, callback_windows, urgent_rules, direct_contact_rules, voice_presentation, accent,
        spoken_language, additional_languages, confirmation_source, attestation, customer_confirmed_at, recorded_by, request_id
      ) values (
        '${preference}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${onboarding}', '${adaLocation}', '${adaEntitlement}',
        1, 'CONFIRMED', 'Europe/London', '${hours.replaceAll("'", "''")}'::jsonb,
        'No exceptional hours are agreed.', 'Take a message and say the business is closed.',
        'Thank you for calling Harbour Bakery.', '["Caller name"]'::jsonb,
        'Offer a callback only inside the stated windows.', '[]'::jsonb,
        'There is no emergency cover. Take a message for the next working day.',
        'Pass the caller to the business only when they ask for a person.',
        'no_preference', 'British', 'en-GB', '[]'::jsonb, 'telephone',
        'The customer confirmed these preferences by telephone.', now(), '${adminUser}', gen_random_uuid()
      );
      insert into admin_private.commercial_location_configurations(
        id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        preference_id, preference_version, version, business_name, location_name, timezone, opening_hours,
        exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
        urgent_rules, direct_contact_rules, voice_presentation, accent, spoken_language, additional_languages,
        provider, environment, agent_ref, provider_revision, configuration_fingerprint, chosen_voice, chosen_language,
        verification_basis, attestation, recorded_by, request_id
      ) values (
        '${configuration}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${onboarding}', '${adaLocation}', '${adaEntitlement}',
        '${preference}', 1, 1, 'Harbour Bakery', 'High Street', 'Europe/London', '${hours.replaceAll("'", "''")}'::jsonb,
        'No exceptional hours are agreed.', 'Take a message and say the business is closed.',
        'Thank you for calling Harbour Bakery.', '["Caller name"]'::jsonb,
        'Offer a callback only inside the stated windows.', '[]'::jsonb,
        'There is no emergency cover. Take a message for the next working day.',
        'Pass the caller to the business only when they ask for a person.',
        'female', 'British', 'en-GB', '[]'::jsonb,
        'telloya_voice', 'dev', '${agent}', 'rev-0004', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Jenny', 'en-GB',
        'OPERATOR_ATTESTED', 'Operator attested this published receptionist configuration.', '${adminUser}', gen_random_uuid()
      );
      insert into admin_private.commercial_provider_agent_owners(
        provider, agent_ref, environment, customer_id, business_id, location_id, subscription_id
      ) values (
        'telloya_voice', '${agent}', 'dev', '${ada}', '${adaBusiness}', '${adaLocation}', '${adaSubscription}'
      );
      insert into admin_private.commercial_location_allocations(
        id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        configuration_id, configuration_version, preference_version, version, provider, environment, agent_ref,
        provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
      ) values (
        '${allocation}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${onboarding}', '${adaLocation}', '${adaEntitlement}',
        '${configuration}', 1, 1, 1, 'telloya_voice', 'dev', '${agent}', 'rev-0004', '${allocated}',
        'alloc_lifecycle_ada_01', 'OPERATOR_ATTESTED', 'Operator attested this number allocation for DEV testing.',
        '${adminUser}', gen_random_uuid()
      );
      insert into admin_private.commercial_forwarding_instructions(
        id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        allocation_id, allocation_version, configuration_version, preference_version, version, e164, forwarding_mode,
        carrier_known, instruction_text, instruction_revision, status, verification_basis, attestation, recorded_by, request_id
      ) values (
        '${instruction}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${onboarding}', '${adaLocation}', '${adaEntitlement}',
        '${allocation}', 1, 1, 1, 1, '${allocated}', 'UNANSWERED', false,
        '${instructionText.replaceAll("'", "''")}', 'rev-0001', 'DRAFT', 'OPERATOR_ATTESTED',
        'Fixture instruction for QA evidence only. Not production forwarding.', '${adminUser}', gen_random_uuid()
      );
      insert into admin_private.commercial_agent_test_intents(
        id, subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id, configuration_id,
        configuration_version, agent_ref, provider_revision, environment, window_starts_at, window_ends_at, test_session_ref
      ) values (
        '${intent}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaEntitlement}', '${adaLocation}', '${adminUser}',
        '${configuration}', 1, '${agent}', 'rev-0004', 'dev', now() - interval '10 minutes', now() + interval '50 minutes', 'TS-26-ABCDEF12'
      );
      insert into admin_private.commercial_agent_test_bindings(id, intent_id, provider_call_id, bound_at)
        values ('${binding}', '${intent}', 'call_qa_ada_lifecycle', now());
      insert into admin_private.commercial_agent_test_evidence(
        subscription_id, customer_id, business_id, entitlement_id, location_id, configuration_id, configuration_version,
        environment, agent_ref, allocation_id, allocation_version, instruction_id, instruction_version, provider_call_id,
        test_intent_id, test_binding_id, test_session_ref, test_scope, outcome, provider_status, call_status,
        qa, verified_at, verifier_id, evidence_source, attestation, request_id, version
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaEntitlement}', '${adaLocation}', '${configuration}', 1,
        'dev', '${agent}', '${allocation}', 1, '${instruction}', 1, 'call_qa_ada_lifecycle',
        '${intent}', '${binding}', 'TS-26-ABCDEF12', 'AGENT_DIRECT', 'VERIFIED_PASSED', 'retrieved', 'ended',
        '{"passed":true}'::jsonb, now(), '${adminUser}', 'PROVIDER_RETRIEVAL',
        'Current QA passed for this location and configuration version.', gen_random_uuid(), 1
      );
      insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaLocation}', 1, 'accepted', gen_random_uuid()
      );
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '${agreement}', 'TELLOYA', 'TELLOYA-ACTIVATION-LIFECYCLE', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        admin_private.commercial_agreement_hash_v1(
          'TELLOYA', 'TELLOYA-ACTIVATION-LIFECYCLE', 'Telloya service agreement',
          'This agreement covers the named Telloya service for the selected locations only.',
          'Cancel in writing before the next billing date.',
          '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
        ),
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
        'APPROVED', '${adminUser}', now()
      );
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '${conditions}', '${plan}', 'BASIC', 'Basic', 120, false, 4900, null, 25,
        admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, null, 25),
        'APPROVED', '${adminUser}', now()
      );
      insert into public.commercial_offer_acceptances(
        request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
        agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
        agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
        cadence, subscription_record_version, recurring_consent_at,
        plan_tier, included_minutes, minutes_rollover, base_amount_minor,
        guard_included, guard_quantity, overage_permitted, overage_rate_minor, overage_opt_in,
        overage_cap_minor, overage_consent_at, conditions_id, conditions_record_version,
        confirmations, email_snapshot, actor_customer_id, auth_user_id
      )
      select
        '${adaEntitlement}'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
        agreement.id, agreement.version_ref, agreement.content_hash, agreement.title,
        agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
        sub.cadence_snapshot, sub.record_version, now(),
        'Basic', 120, false, 4900,
        false, 0, true, 25, false,
        null, null, conditions.id, conditions.record_version,
        '{"business_authority":true}'::jsonb, 'ada.lifecycle@example.com', sub.customer_id, '${ada}'
      from public.commercial_subscriptions sub
      join public.commercial_agreement_versions agreement on agreement.id = '${agreement}'
      join public.commercial_plan_conditions conditions on conditions.id = '${conditions}'
      where sub.id = '${adaSubscription}';
      set session_replication_role = origin;
    `)
    expect(await inbound("call_lifecycle_missing_grant")).toMatchObject({
      status: "denied",
      billable: false,
    })
    expect(await grant(blakeSubscription, blakeLocation, "grant")).toMatchObject({
      status: "denied",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
      admissionMode: "direct_dial",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "live",
      live: true,
      admissionMode: "direct_dial",
    })
    expect(await inbound("call_lifecycle_ok")).toMatchObject({ status: "admitted", billable: true })
    const liveManaged = (await rows<{ result: Result }>(
      "select public.admin_telloya_managed_services_v1($1) as result",
      [adminToken],
    ))[0]?.result
    const liveItems = Array.isArray(liveManaged?.items) ? liveManaged.items as Result[] : []
    expect(liveItems.some(item => item.reference === "VC-26-KFYADA" && item.operationalStatus === "active")).toBe(true)
    expect(liveItems.some(item => item.reference === "VC-26-KFYBLK")).toBe(false)
    await db.exec(`
      set session_replication_role = replica;
      insert into admin_private.commercial_setup_preference_reviews (
        subscription_id, customer_id, business_id, onboarding_request_id,
        review_version, record_version, status,
        questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
        answers, uncertainty, location_overrides, completeness
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', gen_random_uuid(),
        1, 1, 'confirmed', 1, 1, 1,
        '{"receptionist":{"receptionistName":"Suzzane"}}'::jsonb,
        '{}'::jsonb, '[]'::jsonb, '{}'::jsonb
      );
      set session_replication_role = origin;
    `)
    const preview = await activation(adaSubscription, adaLocation, "welcome")
    expect(preview).toMatchObject({
      templateStatus: "DRAFT",
      templateVersion: 3,
      activationState: "dev_testing",
      queued: false,
      delivered: false,
      live: true,
      receptionistName: "Suzzane",
    })
    expect(String(preview.templateBody)).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    const rendered = renderTelloyaActivationConfirmation({
      customerName: String(preview.customerName),
      businessName: String(preview.businessName),
      locationName: String(preview.locationName),
      receptionistName: String(preview.receptionistName),
      recipient: String(preview.recipient),
      templateSubject: String(preview.templateSubject),
      templateBody: String(preview.templateBody),
      templateVersion: Number(preview.templateVersion),
      lane: "dev",
      activationState: "dev_testing",
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.text).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(rendered?.text).not.toContain("Live answering stays off.")
    expect(rendered?.text).not.toContain(TELLOYA_ACTIVATION_LIVE_SENTENCE)
    expect(rendered?.html).toContain("TELLOYA_ACTIVATION_CONFIRMATION")
    expect(rendered?.html).toContain("#10261F")
    expect(rendered?.html).toContain("#0A6E3C")
    expect(rendered?.text.match(/Hello Ada Lifecycle,/g)).toEqual(["Hello Ada Lifecycle,"])
    expect(rendered?.text).toContain("Your AI receptionist is Suzzane.")
    expect(rendered?.text.match(/Harbour Bakery/g)).toEqual(["Harbour Bakery"])
    expect(rendered?.text.match(/High Street/g)).toEqual(["High Street"])
    expect(rendered?.text.match(/Kind regards,/g)).toEqual(["Kind regards,"])
    await db.exec(`
      update admin_private.communication_templates
      set status = 'APPROVED',
          approval_source = 'ADMIN',
          approved_by = '${adminUser}',
          approved_at = now(),
          record_version = record_version + 1
      where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' and version = 3
    `)
    const queued = await activation(adaSubscription, adaLocation, "welcome_queue", "dev", 1, {
      renderedText: rendered!.text,
      renderedHtml: rendered!.html,
    })
    expect(queued).toMatchObject({
      status: "queued",
      queued: true,
      delivered: false,
      templateVersion: 3,
      activationState: "dev_testing",
    })
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' and template_version = 3 and lifecycle = 'QUEUED'`,
    )).toEqual([{ n: 1 }])
    expect((await rows<{ ok: boolean }>(
      "select admin_private.dev_mail_dispatch_gate_ok_v1($1) as ok",
      [randomUUID()],
    ))[0]?.ok).toBe(true)
    expect(await grant(adaSubscription, adaLocation, "revoke", { note: "Disposable revoke." })).toMatchObject({
      status: "revoked",
      live: false,
    })
    expect(await inbound("call_lifecycle_revoked", { providerCallRef: "call_lifecycle_revoked", bodySha256: "b".repeat(64) })).toMatchObject({
      status: "denied",
      billable: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "expire", { note: "Disposable expiry." })).toMatchObject({
      status: "expired",
      live: false,
    })
    expect(await inbound("call_lifecycle_expired", { providerCallRef: "call_lifecycle_expired", bodySha256: "c".repeat(64) })).toMatchObject({
      status: "denied",
      billable: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "SUSPENDED" }])
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      reason: "wrong_environment",
      live: false,
    })
    const managed = (await rows<{ result: Result }>(
      "select public.admin_telloya_managed_services_v1($1) as result",
      [adminToken],
    ))[0]?.result
    expect(managed?.status).toBe("ready")
    const managedItems = Array.isArray(managed?.items) ? managed.items as Result[] : []
    expect(managedItems.some(item => item.reference === "VC-26-KFYADA" && item.operationalStatus === "suspended")).toBe(true)
    expect(managedItems.some(item => item.reference === "VC-26-KFYBLK")).toBe(false)
  })

  it("does not expire DEV grants without the verified DEV identity, and keeps confirmed delivery ahead of stale intents", async () => {
    expect((await rows<{ n: number }>(
      "select admin_private.telloya_dev_operational_grant_enforce_due_v1() as n",
    ))[0]?.n).toBe(0)
    await db.exec("delete from admin_private.telloya_dev_database_identity")
    try {
      expect((await rows<{ n: number }>(
        "select admin_private.telloya_dev_operational_grant_enforce_due_v1() as n",
      ))[0]?.n).toBe(0)
      expect((await rows<{ n: number }>(
        "select admin_private.telloya_dev_operational_grant_enforce_due_for_customer_v1($1) as n",
        [ada],
      ))[0]?.n).toBe(0)
    } finally {
      await db.exec(`
        insert into admin_private.telloya_dev_database_identity (singleton, project_ref)
        values (true, 'zxrpyhqjlkkyjphctiam')
        on conflict (singleton) do nothing
      `)
    }
    const leadId = randomUUID()
    const communicationId = randomUUID()
    await db.exec(`
      set session_replication_role = replica;
      insert into public.telloya_voice_leads (
        id, environment, business_id, location_id, provider_call_ref, summary,
        incomplete, call_status, finalised, finalised_by, provider_error, created_at
      ) values (
        '${leadId}', 'dev', '${adaBusiness}', '${adaLocation}', 'call_outbox_status',
        'Caller asked about a cake.', false, 'completed', true, 'analysis', false, now()
      );
      insert into public.telloya_voice_notification_outbox (
        lead_id, idempotency_key, delivery_status
      ) values (
        '${leadId}', 'lead_dev_${leadId}_call_outbox_status-business', 'pending'
      );
      insert into public.communications (
        id, customer_id, business_id, commercial_subscription_id, channel, communication_type, direction,
        recipient, subject, body_text, status, lifecycle, delivery_status, template_key, template_version,
        content_version, record_version, content_locked, sender_address
      ) values (
        '${communicationId}', '${ada}', '${adaBusiness}', '${adaSubscription}', 'EMAIL', 'TELLOYA_ENQUIRY_CAPTURED', 'OUTBOUND',
        'ada.lifecycle@example.com', 'New Telloya enquiry — Harbour Bakery', 'Open this enquiry.',
        'PENDING', 'QUEUED', 'NONE', 'TELLOYA_ENQUIRY_CAPTURED', 1, 1, 1, true, 'support@profilerelaunch.com'
      );
      insert into admin_private.telloya_enquiry_notification_intents (
        lead_id, subscription_id, environment, communication_id, status
      ) values (
        '${leadId}', '${adaSubscription}', 'dev', '${communicationId}', 'queued'
      );
      set session_replication_role = origin;
    `)
    await db.exec(`
      update public.communications
      set delivery_status = 'PROVIDER_ACCEPTED'
      where id = '${communicationId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "accepted" }])
    await db.exec(`
      update public.communications
      set delivery_status = 'DELIVERED'
      where id = '${communicationId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "delivered" }])
    await db.exec(`
      update admin_private.telloya_enquiry_notification_intents
      set status = 'failed'
      where lead_id = '${leadId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "delivered" }])
    await db.exec(`
      update admin_private.telloya_enquiry_notification_intents
      set status = 'skipped_test'
      where lead_id = '${leadId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "delivered" }])
    await db.exec(`
      update admin_private.telloya_enquiry_notification_intents
      set status = 'queued'
      where lead_id = '${leadId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "delivered" }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where id = $1",
      [communicationId],
    )).toEqual([{ n: 1 }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [leadId],
    )).toEqual([{ n: 1 }])
    await db.exec(`
      update public.communications
      set delivery_status = 'PROVIDER_ACCEPTED'
      where id = '${communicationId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "delivered" }])
    let duplicateIntent = false
    try {
      await db.exec(`
        insert into admin_private.telloya_enquiry_notification_intents (
          lead_id, subscription_id, environment, communication_id, status
        ) values (
          '${leadId}', '${adaSubscription}', 'dev', '${communicationId}', 'queued'
        )
      `)
    } catch {
      duplicateIntent = true
    }
    expect(duplicateIntent).toBe(true)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [leadId],
    )).toEqual([{ n: 1 }])
    await db.exec(`
      update public.communications
      set delivery_status = 'FAILED'
      where id = '${communicationId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "failed" }])
    await db.exec(`
      update admin_private.telloya_enquiry_notification_intents
      set status = 'queued'
      where lead_id = '${leadId}'
    `)
    expect(await rows<{ delivery_status: string }>(
      "select delivery_status from public.telloya_voice_notification_outbox where lead_id = $1",
      [leadId],
    )).toEqual([{ delivery_status: "failed" }])
  })

  it("expires a due DEV grant from managed-service and setup reads without Call Operations", async () => {
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
      live: false,
    })
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "live",
      live: true,
    })
    const admitted = await inbound("call_due_ok", { providerCallRef: "call_due_ok", bodySha256: "d".repeat(64) })
    expect(admitted).toMatchObject({ status: "admitted", billable: true })
    await db.exec(`
      update admin_private.telloya_named_operational_grants
      set expires_at = now() - interval '1 second'
      where subscription_id = '${adaSubscription}'
        and location_id = '${adaLocation}'
        and revoked_at is null
    `)
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "LIVE" }])
    expect((await rows<{ result: Result }>(
      "select public.admin_telloya_managed_services_v1($1) as result",
      ["0".repeat(64)],
    ))[0]?.result).toMatchObject({ status: "unauthorized" })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "LIVE" }])
    // First authenticated Admin read is the customer detail, not Call Operations.
    // This disposable fixture is financially unverified, so the item list is empty.
    // The due pass still runs, and handover reports suspended for a verified customer.
    const detail = (await rows<{ result: { items?: Result[] } | null }>(
      "select public.admin_commercial_setup_item_v1($1, $2) as result",
      [adminToken, "VC-26-KFYADA"],
    ))[0]?.result
    expect(detail).toEqual({ items: [] })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "SUSPENDED" }])
    expect((await rows<{ result: Result }>(
      "select admin_private.commercial_setup_handover_v1($1) as result",
      [adaSubscription],
    ))[0]?.result).toMatchObject({
      reference: "VC-26-KFYADA",
      operationalStatus: "suspended",
    })
    const managed = (await rows<{ result: Result }>(
      "select public.admin_telloya_managed_services_v1($1) as result",
      [adminToken],
    ))[0]?.result
    const managedItems = Array.isArray(managed?.items) ? managed.items as Result[] : []
    expect(managedItems.some(item => item.reference === "VC-26-KFYADA" && item.operationalStatus === "suspended")).toBe(true)
    const queue = (await rows<{ result: { items?: Result[] } }>(
      "select public.admin_commercial_setup_queue_v1($1) as result",
      [adminToken],
    ))[0]?.result
    expect((queue?.items ?? []).some(item => item.reference === "VC-26-KFYADA")).toBe(false)
    expect(await inbound("call_due_new", { providerCallRef: "call_due_new", bodySha256: "e".repeat(64) })).toMatchObject({
      status: "denied",
    })
    const bound = (await rows<{ result: Result }>(
      "select admin_private.commercial_usage_bind_inbound_admission_v1($1::jsonb) as result",
      [JSON.stringify({
        environment: "dev",
        providerCallRef: "call_due_ok",
        toNumber: allocated,
        admissionRef: admitted.admissionRef,
        agentVersion: 4,
        now: "2026-12-23T21:00:00.000Z",
      })],
    ))[0]?.result
    expect(bound).toMatchObject({ status: "bound", admissionRef: admitted.admissionRef })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_admissions where provider_call_ref = $1 and decision = 'admitted'",
      ["call_due_ok"],
    )).toEqual([{ n: 1 }])
  })

  it("recovers a suspended DEV service after grant expiry without changing historical records", async () => {
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
      live: false,
    })
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "live",
      live: true,
    })
    const leadId = randomUUID()
    await db.exec(`
      set session_replication_role = replica;
      insert into public.telloya_voice_leads (
        id, environment, business_id, location_id, provider_call_ref, summary,
        incomplete, call_status, finalised, finalised_by, provider_error, created_at
      ) values (
        '${leadId}', 'dev', '${adaBusiness}', '${adaLocation}', 'call_lifecycle_history',
        'Historical enquiry.', false, 'completed', true, 'analysis', false, now()
      );
      set session_replication_role = origin;
    `)
    const beforeLeads = await rows<{ n: number }>(
      "select count(*)::int as n from public.telloya_voice_leads where location_id = $1 and provider_call_ref = $2",
      [adaLocation, "call_lifecycle_history"],
    )
    expect(beforeLeads).toEqual([{ n: 1 }])
    expect(await grant(adaSubscription, adaLocation, "expire", { note: "Expire after historical capture." })).toMatchObject({
      status: "expired",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "SUSPENDED" }])
    expect(await inbound("call_lifecycle_suspended_new", { providerCallRef: "call_lifecycle_suspended_new", bodySha256: "7".repeat(64) })).toMatchObject({
      status: "denied",
      billable: false,
    })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.telloya_voice_leads where location_id = $1 and provider_call_ref = $2",
      [adaLocation, "call_lifecycle_history"],
    )).toEqual(beforeLeads)
    expect(await activation(adaSubscription, adaLocation, "recover")).toMatchObject({
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
      status: "granted",
    })
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "live",
      live: true,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "LIVE" }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.telloya_voice_leads where location_id = $1 and provider_call_ref = $2",
      [adaLocation, "call_lifecycle_history"],
    )).toEqual(beforeLeads)
    expect(await inbound("call_lifecycle_restored", { providerCallRef: "call_lifecycle_restored", bodySha256: "8".repeat(64) })).toMatchObject({
      status: "admitted",
    })
  })
})
