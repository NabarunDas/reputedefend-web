/**
 * Disposable DEV operational-grant, LIVE isolation, and mail-hold checks.
 * Builds a local database from the repository chain. It does not connect
 * to hosted DEV or Production, send mail, or place a call.
 */
import { createHash, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { composeTelloyaEnquiryEmail } from "../../../lib/email/telloya-enquiry"
import { renderTelloyaActivationConfirmation } from "../../../lib/email/telloya-activation"
import { inboundReservationFromWebhook } from "../../../apps/admin/lib/commercial/inbound-admission"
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

const caller = "+447700900123"
const allocated = "+441632960001"
const agent = "agent_ada_01"
const grantExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()

function grantPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    admissionMode: "direct_dial",
    note: "Disposable grant for authorised DEV operational testing.",
    authorisedFromE164: caller,
    expiresAt: grantExpiresAt,
    ...overrides,
  }
}

function operationalInboundPayload(ref: string, extras: Record<string, unknown> = {}): Record<string, unknown> {
  const rest = { ...extras }
  const fromNumber = "fromNumber" in rest
    ? (rest.fromNumber as string | null | undefined)
    : "approvedCallerE164" in rest
      ? (rest.approvedCallerE164 as string | null | undefined)
      : caller
  delete rest.fromNumber
  delete rest.approvedCallerE164
  const environment = (typeof rest.environment === "string" ? rest.environment : "dev") as "dev" | "production"
  const now = typeof rest.now === "string" ? rest.now : "2026-12-23T21:00:00.000Z"
  const toNumber = typeof rest.toNumber === "string" ? rest.toNumber : allocated
  const payload = inboundReservationFromWebhook({
    environment,
    fromNumber: fromNumber ?? null,
    toNumber,
    nowMs: Date.parse(now),
    callId: ref,
  })
  return {
    ...payload,
    now,
    bodySha256: createHash("sha256").update(ref).digest("hex"),
    ...rest,
  }
}

async function grant(
  subscription: string,
  location: string,
  operation: string,
  payload: Record<string, unknown> | null = grantPayload(),
  version = 1,
  token = adminToken,
  requestId = randomUUID(),
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_dev_operational_grant_v1($1, $2, $3, $4, $5, $6, $7) as result`,
    [token, requestId, subscription, location, version, operation, payload ? JSON.stringify(payload) : null],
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
      ('${ada}', 'email', 'ada.e2e@example.com', '${adminUser}', 'Verified with the customer before this grant.'),
      ('${blake}', 'email', 'blake.e2e@example.com', '${adminUser}', 'Verified with the customer before this grant.');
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

  it("protects grant, revoke and expiry with session, version and receipts", async () => {
    expect(await grant(adaSubscription, adaLocation, "grant", grantPayload(), 1, "0".repeat(64))).toMatchObject({
      status: "unauthorized",
    })
    await db.exec(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = '${adminToken}'`)
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({ status: "reauth_required", live: false })
    await db.exec(`update public.admin_sessions set created_at = now() where token_hash = '${adminToken}'`)
    expect(await grant(adaSubscription, adaLocation, "grant", grantPayload(), 2)).toMatchObject({
      status: "conflict",
      reason: "version",
    })
    const requestId = randomUUID()
    const first = await grant(adaSubscription, adaLocation, "grant", grantPayload(), 1, adminToken, requestId)
    expect(first).toMatchObject({ status: "granted", admissionMode: "direct_dial", live: false })
    expect(await grant(adaSubscription, adaLocation, "grant", grantPayload({ note: "Different note that must not replace the receipt." }), 1, adminToken, requestId)).toMatchObject({
      status: "conflict",
    })
    expect(await grant(adaSubscription, adaLocation, "grant", grantPayload(), 1, adminToken, requestId)).toEqual(first)
    expect(await grant(blakeSubscription, blakeLocation, "evaluate")).toMatchObject({
      granted: false,
      open: false,
    })
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      reason: "wrong_environment",
      live: false,
    })
    expect(await grant(adaSubscription, adaLocation, "revoke", { note: "Disposable revoke." })).toMatchObject({
      status: "revoked",
      live: false,
    })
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
    expect((await rows<{ permitted: boolean }>(
      `select admin_private.telloya_offer_mail_test_recipient_permitted_v1($1, admin_private.normalize_email_v1($2)) as permitted`,
      [blake, "blake.e2e@example.com"],
    ))[0]?.permitted).toBe(true)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.dev_mail_dispatch_activation",
    ))[0]?.n ?? 0).toBe(0)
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

const hours = JSON.stringify([
  { breaks: [], closed: false, closes: "17:30", day: "monday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "tuesday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "wednesday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "thursday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "friday", opens: "09:00" },
  { breaks: [], closed: true, closes: null, day: "saturday", opens: null },
  { breaks: [], closed: true, closes: null, day: "sunday", opens: null },
])

describe("genuine DEV operational activation journey", () => {
  it("grants, activates, admits an authorised call, consumes minutes, notifies once, then expires", async () => {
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

    async function seed(name: string, sql: string) {
      try {
        await db.exec(`set session_replication_role = replica; ${sql}; set session_replication_role = origin;`)
      } catch (error) {
        const text = error instanceof Error ? error.message : JSON.stringify(error)
        throw new Error(`${name}: ${text}`)
      }
    }
    async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
      try {
        return await run()
      } catch (error) {
        const text = error instanceof Error ? error.message : JSON.stringify(error)
        throw new Error(`${name}: ${text}`)
      }
    }
    await seed("onboarding", `
      insert into public.onboarding_requests(
        id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
      ) values (
        '${onboarding}', '${ada}', '${adaBusiness}', 'ada.e2e@example.com', 'TELLOYA', 'VOICE', 'READY', '${adaSubscription}'
      );
    `)
    await seed("preferences", `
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
    `)
    await seed("configuration", `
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
    `)
    await seed("allocation", `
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
        'alloc_e2e_ada_01', 'OPERATOR_ATTESTED', 'Operator attested this number allocation for DEV testing.',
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
    `)
    await seed("qa", `
      insert into admin_private.commercial_agent_test_intents(
        id, subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id, configuration_id,
        configuration_version, agent_ref, provider_revision, environment, window_starts_at, window_ends_at, test_session_ref
      ) values (
        '${intent}', '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaEntitlement}', '${adaLocation}', '${adminUser}',
        '${configuration}', 1, '${agent}', 'rev-0004', 'dev', now() - interval '10 minutes', now() + interval '50 minutes', 'TS-26-ABCDEF12'
      );
      insert into admin_private.commercial_agent_test_bindings(id, intent_id, provider_call_id, bound_at)
        values ('${binding}', '${intent}', 'call_qa_ada_e2e', now());
      insert into admin_private.commercial_agent_test_evidence(
        subscription_id, customer_id, business_id, entitlement_id, location_id, configuration_id, configuration_version,
        environment, agent_ref, allocation_id, allocation_version, instruction_id, instruction_version, provider_call_id,
        test_intent_id, test_binding_id, test_session_ref, test_scope, outcome, provider_status, call_status,
        qa, verified_at, verifier_id, evidence_source, attestation, request_id, version
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaEntitlement}', '${adaLocation}', '${configuration}', 1,
        'dev', '${agent}', '${allocation}', 1, '${instruction}', 1, 'call_qa_ada_e2e',
        '${intent}', '${binding}', 'TS-26-ABCDEF12', 'AGENT_DIRECT', 'VERIFIED_PASSED', 'retrieved', 'ended',
        '{"passed":true}'::jsonb, now(), '${adminUser}', 'PROVIDER_RETRIEVAL',
        'Current QA passed for this location and configuration version.', gen_random_uuid(), 1
      );
      insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', '${adaLocation}', 1, 'accepted', gen_random_uuid()
      );
    `)
    await seed("offer", `
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '${agreement}', 'TELLOYA', 'TELLOYA-OPERATIONAL-E2E', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        admin_private.commercial_agreement_hash_v1(
          'TELLOYA', 'TELLOYA-OPERATIONAL-E2E', 'Telloya service agreement',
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
        '{"business_authority":true}'::jsonb, 'ada.e2e@example.com', sub.customer_id, '${ada}'
      from public.commercial_subscriptions sub
      join public.commercial_agreement_versions agreement on agreement.id = '${agreement}'
      join public.commercial_plan_conditions conditions on conditions.id = '${conditions}'
      where sub.id = '${adaSubscription}';
    `)
    await seed("preference_reviews", `
      insert into admin_private.commercial_setup_preference_reviews(
        subscription_id, customer_id, business_id, onboarding_request_id, review_version, record_version,
        status, questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
        answers, completeness, confirmed_at, confirmed_by_customer_id
      ) values (
        '${adaSubscription}', '${ada}', '${adaBusiness}', '${onboarding}', 1, 1, 'confirmed', 1, 1, 1,
        '{"notifications":{"primaryRecipientEmail":"ada.e2e@example.com","deliveryMethods":["email"]}}'::jsonb,
        '{"blocking":[],"incomplete":[],"optional":[],"publishable":true}'::jsonb,
        now(), '${ada}'
      );
    `)
    const enquiryDraft = (await rows<{ id: string; record_version: number }>(
      `select id, record_version from admin_private.communication_templates
       where template_key = 'TELLOYA_ENQUIRY_CAPTURED' and status = 'DRAFT' order by version desc limit 1`,
    ))[0]
    expect(enquiryDraft).toBeTruthy()
    await db.exec(`update public.admin_sessions set created_at = now() where token_hash = '${adminToken}'`)
    let approved: Result | undefined
    try {
      approved = (await rows<{ result: Result }>(
        "select public.admin_settings_command_v1($1, $2, $3, $4::jsonb, $5) as result",
        [adminToken, randomUUID(), "approve_template_draft", JSON.stringify({ id: enquiryDraft.id }), enquiryDraft.record_version],
      ))[0]?.result
    } catch (error) {
      throw new Error(`approve_enquiry_template: ${error instanceof Error ? error.message : String(error)}`)
    }
    expect(approved).toMatchObject({ status: "success" })

    expect(await step("welcome_queue_inactive", () => activation(adaSubscription, adaLocation, "welcome_queue"))).toMatchObject({
      status: "denied",
      reason: "service_inactive",
      queued: false,
      live: false,
    })
    expect(await step("unauthorised_grant", () => grant(
      adaSubscription, adaLocation, "grant", grantPayload(), 1, "0".repeat(64),
    ))).toMatchObject({ status: "unauthorized" })
    await db.exec(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = '${adminToken}'`)
    expect(await step("stale_grant", () => grant(adaSubscription, adaLocation, "grant"))).toMatchObject({
      status: "reauth_required",
      live: false,
    })
    await db.exec(`update public.admin_sessions set created_at = now() where token_hash = '${adminToken}'`)
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).not.toEqual([{ state: "LIVE" }])
    expect(await step("grant", () => grant(adaSubscription, adaLocation, "grant"))).toMatchObject({
      status: "granted",
      admissionMode: "direct_dial",
      live: false,
    })
    expect(await step("evaluate", () => activation(adaSubscription, adaLocation, "evaluate"))).toMatchObject({
      status: "closed",
      live: false,
    })
    const released = await step("release", () => activation(adaSubscription, adaLocation, "release"))
    expect(released).toMatchObject({
      status: "live",
      live: true,
      activationPermitted: true,
      admissionMode: "direct_dial",
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "LIVE" }])
    expect(await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_authorized_locations_v1($1) where location_id = $2`,
      [ada, adaLocation],
    )).toEqual([{ service_status: "pilot" }])

    const unauthorised = (await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload("call_e2e_unauth", {
        fromNumber: "+447700900999",
        now: "2026-12-23T21:00:00.000Z",
        bodySha256: "a".repeat(64),
      }))],
    ))[0]?.result
    expect(unauthorised).toMatchObject({ status: "denied", reason: "unauthorised_caller", billable: false })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_reservations where provider_call_ref = 'call_e2e_unauth'",
    )).toEqual([{ n: 0 }])

    const admitted = (await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload("call_e2e_ada", {
        now: "2026-12-23T21:00:00.000Z",
        bodySha256: "b".repeat(64),
      }))],
    ))[0]?.result
    expect(admitted).toMatchObject({ status: "admitted", billable: true, controlledTest: false, agentRef: agent })
    const admissionRef = String(admitted.admissionRef)
    expect(await rows<{ result: Result }>(
      `select admin_private.commercial_usage_bind_inbound_admission_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        providerCallRef: "call_e2e_ada",
        toNumber: allocated,
        admissionRef,
        agentVersion: 4,
        now: "2026-12-23T21:00:00.000Z",
      })],
    )).toEqual([expect.objectContaining({ result: expect.objectContaining({ status: "bound" }) })])

    const ended = (await rows<{ result: Result }>(
      `select public.telloya_operational_ingest_event_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        event: "call_ended",
        callId: "call_e2e_ada",
        admissionRef,
        bodySha256: "c".repeat(64),
        toNumber: allocated,
        fromNumber: caller,
        agentId: agent,
        agentVersion: 4,
        callScope: "customer_phone",
        durationSeconds: 90,
        disconnectionReason: "user_hangup",
        providerError: false,
        summary: "Awaiting analysis.",
        incomplete: true,
        callStatus: "incomplete",
        finalised: false,
        createdAt: "2026-12-23T21:01:30.000Z",
        startedAt: "2026-12-23T21:00:00.000Z",
        endedAt: "2026-12-23T21:01:30.000Z",
        analysisPending: true,
        capturedAnswers: {},
      })],
    ))[0]?.result
    expect(ended).toMatchObject({ outcome: "accepted", usageStatus: "accepted", callScope: "customer_phone" })
    const analysed = (await rows<{ result: Result }>(
      `select public.telloya_operational_ingest_event_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        event: "call_analyzed",
        callId: "call_e2e_ada",
        admissionRef,
        bodySha256: "d".repeat(64),
        toNumber: allocated,
        fromNumber: caller,
        agentId: agent,
        agentVersion: 4,
        callScope: "customer_phone",
        durationSeconds: 90,
        disconnectionReason: "user_hangup",
        providerError: false,
        callerName: "Sam Caller",
        callbackNumber: caller,
        serviceRequested: "Boiler repair",
        jobLocation: "SW1A 1AA",
        callbackWindow: "Tomorrow morning",
        summary: "Caller asked about a boiler repair.",
        incomplete: false,
        callStatus: "completed",
        finalised: true,
        finalisedBy: "analysis",
        createdAt: "2026-12-23T21:01:30.000Z",
        endedAt: "2026-12-23T21:01:30.000Z",
        enquiryKind: "actionable_enquiry",
        followUpRequested: true,
        captureComplete: true,
        capturedAnswers: {},
        analysisPending: false,
        startedAt: "2026-12-23T21:00:00.000Z",
      })],
    ))[0]?.result
    expect(analysed).toMatchObject({ outcome: "accepted" })
    expect(Number((await rows<{ n: number }>(
      `select admin_private.customer_portal_telloya_usage_customer_seconds_v1($1, $2::timestamptz, $3::timestamptz, 'dev') as n`,
      [adaSubscription, periodStart, periodEnd],
    ))[0]?.n)).toBeGreaterThanOrEqual(90)

    const leadId = (await rows<{ id: string }>(
      "select id::text as id from public.telloya_voice_leads where provider_call_ref = 'call_e2e_ada'",
    ))[0]?.id
    expect(leadId).toBeTruthy()
    const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const context = (await rows<{ result: Result }>(
      "select public.telloya_enquiry_mail_context_v1($1) as result",
      [leadId],
    ))[0]?.result
    expect(context).toMatchObject({ status: "ready" })
    const composed = composeTelloyaEnquiryEmail({
      businessName: String(context.businessName),
      locationName: typeof context.locationName === "string" ? context.locationName : null,
      callTimeLabel: String(context.callTimeLabel),
      callerName: typeof context.callerName === "string" ? context.callerName : null,
      callbackNumber: typeof context.callbackNumber === "string" ? context.callbackNumber : null,
      serviceRequested: typeof context.serviceRequested === "string" ? context.serviceRequested : null,
      jobLocation: typeof context.jobLocation === "string" ? context.jobLocation : null,
      callbackWindow: typeof context.callbackWindow === "string" ? context.callbackWindow : null,
      summary: String(context.summary),
      followUpRequested: context.followUpRequested === true,
      incomplete: context.incomplete === true,
      enquiryHref: `${origin}/portal/telloya/enquiries/${String(context.enquirySelector)}`,
    })
    expect(composed).not.toBeNull()
    const queued = (await rows<{ result: Result }>(
      "select public.telloya_enquiry_queue_mail_v1($1, $2, $3, $4, $5) as result",
      [leadId, origin, composed!.subject, composed!.text, composed!.html],
    ))[0]?.result
    expect(queued).toMatchObject({ status: "queued" })
    const replay = (await rows<{ result: Result }>(
      "select public.telloya_enquiry_queue_mail_v1($1, $2, $3, $4, $5) as result",
      [leadId, origin, composed!.subject, composed!.text, composed!.html],
    ))[0]?.result
    expect(replay).toMatchObject({ status: "replay", communicationId: queued.communicationId })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where template_key = 'TELLOYA_ENQUIRY_CAPTURED' and commercial_subscription_id = $1",
      [adaSubscription],
    )).toEqual([{ n: 1 }])

    expect(await activation(adaSubscription, adaLocation, "suspend")).toMatchObject({ status: "suspended", live: false })
    expect(await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_authorized_locations_v1($1) where location_id = $2`,
      [ada, adaLocation],
    )).toEqual([{ service_status: "suspended" }])
    expect((await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload("call_e2e_suspended", {
        now: "2026-12-23T21:10:00.000Z",
        bodySha256: "e".repeat(64),
      }))],
    ))[0]?.result).toMatchObject({ status: "denied", reason: "location_suspended", billable: false })
    expect(await activation(adaSubscription, adaLocation, "recover")).toMatchObject({
      status: "live",
      live: true,
      recovered: true,
    })
    expect(await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_authorized_locations_v1($1) where location_id = $2`,
      [ada, adaLocation],
    )).toEqual([{ service_status: "pilot" }])
    expect((await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload("call_e2e_recovered", {
        now: "2026-12-23T21:15:00.000Z",
        bodySha256: "e1".repeat(32),
      }))],
    ))[0]?.result).toMatchObject({ status: "admitted", billable: true })
    expect(await grant(adaSubscription, adaLocation, "expire", { note: "Disposable expiry." })).toMatchObject({
      status: "expired",
      live: false,
    })
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "SUSPENDED" }])
    expect(await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_authorized_locations_v1($1) where location_id = $2`,
      [ada, adaLocation],
    )).toEqual([{ service_status: "suspended" }])
    expect((await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload("call_e2e_expired", {
        now: "2026-12-23T21:20:00.000Z",
        bodySha256: "f".repeat(64),
      }))],
    ))[0]?.result).toMatchObject({ status: "denied", reason: "grant_expired", billable: false })
    expect(await activation(adaSubscription, adaLocation, "release", "production")).toMatchObject({
      status: "denied",
      reason: "wrong_environment",
      live: false,
    })
  })
})

describe("targeted operational isolation", () => {
  const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

  async function inbound(ref: string, extras: Record<string, unknown> = {}): Promise<Result> {
    const result = (await rows<{ result: Result }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify(operationalInboundPayload(ref, { now: "2026-12-23T22:00:00.000Z", ...extras }))],
    ))[0]?.result
    if (!result) throw new Error("inbound returned no row")
    return result
  }

  async function openGrant(): Promise<void> {
    await db.exec(`update public.admin_sessions set created_at = now() where token_hash = '${adminToken}'`)
    expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({ status: "granted" })
    expect(await activation(adaSubscription, adaLocation, "release")).toMatchObject({ status: "live", live: true })
  }

  it("denies DEV customer-phone admission when no valid named grant exists", async () => {
    await db.exec(`
      delete from admin_private.telloya_named_operational_grant_events
      where grant_id in (
        select id from admin_private.telloya_named_operational_grants
        where subscription_id = '${adaSubscription}' and location_id = '${adaLocation}'
      );
      delete from admin_private.telloya_named_operational_grants
      where subscription_id = '${adaSubscription}' and location_id = '${adaLocation}';
      insert into admin_private.telloya_location_operational_releases (
        environment, subscription_id, location_id, business_id, note
      )
      select 'dev', '${adaSubscription}', '${adaLocation}', '${adaBusiness}',
        'Disposable location release without a named grant.'
      where not exists (
        select 1 from admin_private.telloya_location_operational_releases
        where environment = 'dev' and subscription_id = '${adaSubscription}'
          and location_id = '${adaLocation}' and revoked_at is null
      )
    `)
    expect(await inbound("call_iso_missing_grant")).toMatchObject({
      status: "denied",
      reason: "grant_required",
      billable: false,
    })
  })

  it("pins the allocated number to the grant and rejects a reassigned number", async () => {
    await openGrant()
    await db.exec(`
      update admin_private.telloya_named_operational_grants
      set allocated_e164 = '+441632960099'
      where subscription_id = '${adaSubscription}' and location_id = '${adaLocation}' and revoked_at is null
    `)
    expect(await inbound("call_iso_reassigned")).toMatchObject({
      status: "denied",
      reason: "grant_number",
      billable: false,
    })
    await db.exec(`
      update admin_private.telloya_named_operational_grants
      set allocated_e164 = '${allocated}'
      where subscription_id = '${adaSubscription}' and location_id = '${adaLocation}' and revoked_at is null
    `)
  })

  it("does not restore LIVE during recovery after eligibility changes", async () => {
    await openGrant()
    expect(await activation(adaSubscription, adaLocation, "suspend")).toMatchObject({ status: "suspended", live: false })
    try {
      await db.exec(`
        set session_replication_role = replica;
        update public.product_entitlements
        set eligible_to = now() - interval '1 hour'
        where id = '${adaEntitlement}';
        set session_replication_role = origin;
      `)
      expect(await activation(adaSubscription, adaLocation, "recover")).toMatchObject({
        status: "denied",
        reason: "prerequisites_outstanding",
        live: false,
      })
      expect(await rows<{ state: string }>(
        "select state from public.service_provisions where entitlement_id = $1",
        [adaEntitlement],
      )).toEqual([{ state: "SUSPENDED" }])
    } finally {
      await db.exec(`
        set session_replication_role = replica;
        update public.product_entitlements
        set eligible_to = '${periodEnd}'
        where id = '${adaEntitlement}';
        set session_replication_role = origin;
      `)
    }
  })

  it("does not dispatch an activation email queued before suspension", async () => {
    await db.exec(`
      update admin_private.telloya_activation_controls
      set state = 'closed', updated_at = now()
      where subscription_id = '${adaSubscription}' and location_id = '${adaLocation}'
    `)
    await openGrant()
    await db.exec(`
      update admin_private.communication_templates
      set status = 'APPROVED',
          approval_source = 'ADMIN',
          approved_by = '${adminUser}',
          approved_at = now(),
          record_version = record_version + 1
      where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' and status = 'DRAFT'
    `)
    const preview = await activation(adaSubscription, adaLocation, "welcome")
    expect(preview).toMatchObject({
      templateStatus: "APPROVED",
      live: true,
      templateVersion: 3,
      activationState: "dev_testing",
    })
    const rendered = renderTelloyaActivationConfirmation({
      customerName: String(preview.customerName),
      businessName: String(preview.businessName),
      locationName: String(preview.locationName),
      recipient: String(preview.recipient),
      templateSubject: String(preview.templateSubject),
      templateBody: String(preview.templateBody),
      templateVersion: Number(preview.templateVersion),
      lane: "dev",
      activationState: "dev_testing",
    })
    expect(rendered?.text).toContain("Authorised DEV operational testing is in place for this location.")
    expect(rendered?.text).not.toContain("Live answering stays off.")
    expect(rendered).not.toBeNull()
    const queued = await rows<{ result: Result }>(
      `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7, $8::jsonb) as result`,
      [adminToken, randomUUID(), adaSubscription, adaLocation, 1, "dev", "welcome_queue", JSON.stringify({
        renderedText: rendered!.text,
        renderedHtml: rendered!.html,
      })],
    )
    expect(queued[0]?.result).toMatchObject({ status: "queued", queued: true, delivered: false })
    const communicationId = String(queued[0]?.result.communicationId)
    expect((await rows<{ reason: string | null }>(
      "select admin_private.telloya_activation_confirmation_mail_ready_v1($1) as reason",
      [communicationId],
    ))[0]?.reason).toBeNull()
    const replay = await rows<{ result: Result }>(
      `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7, $8::jsonb) as result`,
      [adminToken, randomUUID(), adaSubscription, adaLocation, 1, "dev", "welcome_queue", JSON.stringify({
        renderedText: rendered!.text,
        renderedHtml: rendered!.html,
      })],
    )
    expect(replay[0]?.result).toMatchObject({ status: "replay", communicationId })
    expect(await activation(adaSubscription, adaLocation, "suspend")).toMatchObject({ status: "suspended", live: false })
    expect((await rows<{ reason: string | null }>(
      "select admin_private.telloya_activation_confirmation_mail_ready_v1($1) as reason",
      [communicationId],
    ))[0]?.reason).toBe("service_inactive")
    const claimed = (await rows<{ result: Result }>(
      "select public.dev_mail_dispatch_claim_v1($1, $2) as result",
      [communicationId, origin],
    ))[0]?.result
    expect(claimed).toMatchObject({ status: "denied", reason: "service_inactive" })
    const attempted = (await rows<{ result: Result }>(
      "select public.communication_begin_provider_attempt_v1($1, 1, $2) as result",
      [communicationId, `send-email:${communicationId}:v1`],
    ))[0]?.result
    expect(attempted).toMatchObject({ status: "denied", reason: "service_inactive" })
    const candidates = (await rows<{ result: Result }>(
      "select public.dev_mail_dispatch_candidates_v1(20, $1) as result",
      [origin],
    ))[0]?.result
    const listed = Array.isArray(candidates?.communications) ? candidates.communications as Array<{ communicationId?: string }> : []
    expect(listed.some(item => item.communicationId === communicationId)).toBe(false)
  })

  it("rejects DEV grant commands when the verified DEV database identity is absent", async () => {
    await db.exec("delete from admin_private.telloya_dev_database_identity")
    try {
      expect(await grant(adaSubscription, adaLocation, "grant")).toMatchObject({
        status: "denied",
        reason: "wrong_environment",
        live: false,
      })
    } finally {
      await db.exec(`
        insert into admin_private.telloya_dev_database_identity (singleton, project_ref)
        values (true, 'zxrpyhqjlkkyjphctiam')
        on conflict (singleton) do nothing
      `)
    }
  })
})

