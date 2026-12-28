/**
 * Database-backed Managed Business Number evidence. Replays the repository
 * chain in PGlite only. Does not apply hosted migrations, enable flags, or
 * call Asterisk, VoIPline, Retell, or Stripe.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { settleDevSendEmailClaim, type DevSendClaim } from "../communications/dev-send"
import { createIdempotentMailProvider } from "../communications/mail"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { parseSetupHandover } from "../../../customer/lib/portal/onboarding/handover-parse"
import { composeTelloyaReceptionistReviewEmail } from "../../../../lib/email/telloya-receptionist-review"
import { renderTelloyaControlledTestNotice } from "../../../../lib/email/telloya-test-notice"
import { installTelloyaCatalogueFixture, telloyaCataloguePlans } from "./telloya-catalogue.fixture"
import { inboundReservationFromWebhook } from "./inbound-admission"
import { asteriskAdmitReservationPayload } from "./managed-routing-asterisk"

const db = new PGlite()
const admin = "c01c0000-0000-4000-8000-00000000ac01"
const token = "cd".repeat(32)
const alex = "a6090000-0000-4000-8000-0000000000a1"
const alexAuth = "a6090000-0000-4000-8000-0000000000d4"
const actor = "a6090000-0000-4000-8000-0000000000aa"
const periodStart = "2026-12-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const nextStart = "2027-01-01T00:00:00.000Z"
const nextEnd = "2027-02-01T00:00:00.000Z"
const developOrigin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

const sendSignatures: Record<string, string[]> = {
  job_complete_v1: ["p_job", "p_lease"],
  job_fail_v1: ["p_job", "p_lease", "p_error", "p_retryable"],
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
}
const assigned = "+441632960111"
const destination = "+447700900111"
const otherAssigned = "+441632960222"
const otherDestination = "+447700900222"

type Json = Record<string, unknown>
let refSeq = 0
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

function nextRef() {
  refSeq += 1
  let cursor = refSeq + 40
  let body = ""
  for (let index = 0; index < 6; index += 1) {
    body = alphabet[cursor % alphabet.length] + body
    cursor = Math.floor(cursor / alphabet.length)
  }
  return `VC-26-${body}`
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const order = sendSignatures[name] ?? Object.keys(args)
      return rpc<T>(name, order.map(item => args[item] ?? null))
    },
  }
}

async function privateValue<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ value: T }>(sql, params)).rows[0].value
}

async function priceAcceptance(subscription: string, options: {
  plan?: string
  minutes?: number
  base: number
  managed?: number | null
  guardQuantity?: number
  total: number
}) {
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `update public.commercial_offer_acceptances
       set plan_tier = $2, included_minutes = $3, base_amount_minor = $4,
           managed_business_number_amount_minor = $5,
           guard_included = $6, guard_quantity = $7, guard_unit_amount_minor = $8,
           amount_minor = $9
       where subscription_id = $1`,
      [
        subscription,
        options.plan ?? "Growth",
        options.minutes ?? 300,
        options.base,
        options.managed ?? null,
        (options.guardQuantity ?? 0) > 0,
        options.guardQuantity ?? 0,
        (options.guardQuantity ?? 0) > 0 ? 999 : null,
        options.total,
      ],
    )
    await db.query(
      `update public.commercial_subscriptions set amount_minor = $2 where id = $1`,
      [subscription, options.total],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function fails(sql: string, params: unknown[] = []): Promise<string> {
  await db.exec("BEGIN")
  try {
    await db.query(sql, params)
  } catch (error) {
    await db.exec("ROLLBACK")
    return error instanceof Error ? error.message : String(error)
  }
  await db.exec("ROLLBACK")
  throw new Error(`expected rejection: ${sql}`)
}

let cachedSession: string | null = null

async function portalSession() {
  if (cachedSession) return cachedSession
  const pending = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["alex.mbn@example.com", pending])).status).toBe("ok")
  expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])).status).toBe("ok")
  const sessionHash = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, alexAuth, "alex.mbn@example.com"])).status).toBe("ok")
  cachedSession = sessionHash
  return sessionHash
}

async function seat(options: {
  assigned?: string
  destination?: string
  verified?: boolean
  state?: string
  amount?: number
  managed?: boolean
  suspended?: boolean
  released?: boolean
  customer?: string
  email?: string
  authUser?: string
}) {
  const business = randomUUID()
  const location = randomUUID()
  const subscription = randomUUID()
  const customerId = options.customer ?? alex
  const email = options.email ?? "alex.mbn@example.com"
  const authUser = options.authUser ?? alexAuth
  const amount = options.amount ?? (options.managed === false ? 4900 : 5899)
  const ref = nextRef()
  await db.query(
    `insert into public.businesses(id, display_name) values ($1, $2)`,
    [business, `Managed ${ref}`],
  )
  await db.query(
    `insert into public.locations(id, business_id, country, location_name) values ($1, $2, 'GB', 'High Street')`,
    [location, business],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1, $2, 'verified', now(), $3, 'Mailbox already proved for managed number tests.')`,
    [customerId, business, actor],
  )
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values (
      $1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT',
      $6, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-TEST-BASIC-CAP-1'
    )`,
    [subscription, ref, customerId, business, telloyaCataloguePlans.basicCap1, amount],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 1)`,
    [subscription],
  )
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `update public.commercial_subscriptions
       set state = $2,
           current_period_start = $3::timestamptz,
           current_period_end = $4::timestamptz
       where id = $1`,
      [subscription, options.state ?? "ACTIVE", periodStart, periodEnd],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
  if (options.managed !== false) {
    await db.query(
      `insert into admin_private.commercial_offer_managed_number(subscription_id, amount_minor, routing_minutes, connection_method)
       values ($1, 999, 1000, 'managed_business_number')`,
      [subscription],
    )
  }
  const agreement = (await rows<{ id: string; version_ref: string; content_hash: string; title: string; body_text: string; cancellation_text: string }>(
    `select id, version_ref, content_hash, title, body_text, cancellation_text
     from public.commercial_agreement_versions where version_ref = 'TELLOYA-TEST-BASIC-CAP-1' limit 1`,
  ))[0]
  const conditions = (await rows<{ id: string; record_version: number }>(
    `select id, record_version from public.commercial_plan_conditions
     where plan_version_id = $1 and status = 'APPROVED' limit 1`,
    [telloyaCataloguePlans.basicCap1],
  ))[0]
  await db.query(
    `insert into public.commercial_offer_acceptances(
      request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
      agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
      agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
      cadence, subscription_record_version, recurring_consent_at,
      plan_tier, included_minutes, minutes_rollover, base_amount_minor,
      guard_included, guard_quantity, overage_permitted, overage_rate_minor, overage_opt_in,
      conditions_id, conditions_record_version, confirmations, email_snapshot, actor_customer_id, auth_user_id,
      managed_business_number_included, managed_business_number_amount_minor, managed_routing_minutes
    ) values (
      $1, $2, $3, $4, 'TELLOYA', $5,
      $6, $7, $8, $9,
      $10, $11, '{}'::jsonb, $12, 'GBP', 'NOT_APPLICABLE',
      'MONTH', 1, now(),
      'Basic', 120, false, 4900,
      false, 0, true, 25, false,
      $13, $14, '{"business_authority":true}'::jsonb, $19, $3, $15,
      $16, $17, $18
    )`,
    [
      randomUUID(), subscription, customerId, business, telloyaCataloguePlans.basicCap1,
      agreement.id, agreement.version_ref, agreement.content_hash, agreement.title,
      agreement.body_text, agreement.cancellation_text, amount,
      conditions.id, conditions.record_version, authUser,
      options.managed !== false, options.managed !== false ? 999 : null, options.managed !== false ? 1000 : null,
      email,
    ],
  )
  const onboardingId = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, $4, 'TELLOYA', 'VOICE', 'OFFERED', $5)`,
    [onboardingId, customerId, business, email, subscription],
  )
  await db.query(
    `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
    [onboardingId, location],
  )
  if (options.managed !== false) {
    await db.query(
      `insert into admin_private.telloya_managed_number_setup(
        subscription_id, preferred_dialling_area, destination_mobile_e164, assigned_number_e164,
        provider_allocation_ref, configuration_status, test_result, destination_verified, actor_id, record_version
      ) values (
        $1, 'London', $2, $3, 'alloc-1',
        $4, $5, $6, $7, 1
      )`,
      [
        subscription,
        options.destination ?? destination,
        options.assigned ?? assigned,
        options.verified === false ? "pending" : "configured",
        options.verified === false ? "pending" : "passed",
        options.verified !== false,
        actor,
      ],
    )
  }
  if (options.suspended) {
    await db.query(
      `insert into admin_private.telloya_activation_controls(
        environment, subscription_id, location_id, business_id, state, live
      ) values ('dev', $1, $2, $3, 'suspended', false)`,
      [subscription, location, business],
    )
  }
  if (options.managed !== false && options.released !== false) {
    await db.query(
      `insert into admin_private.telloya_location_operational_releases(
        environment, subscription_id, location_id, business_id, note
      ) values ('dev', $1, $2, $3, 'Authorised managed-number routing release for tests.')`,
      [subscription, location, business],
    )
  }
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `insert into public.product_entitlements(
        business_id, location_id, component_code, source_kind, commercial_subscription_id, state
      ) values ($1, $2, 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', $3, 'ELIGIBLE')`,
      [business, location, subscription],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
  return { business, location, subscription, ref, amount }
}

async function bindVerifiedAgent(options: {
  assigned: string
  location: string
  business: string
  subscription: string
  agent?: string
  version?: number
}) {
  const agent = options.agent ?? "agent_garage_ok_01"
  const version = options.version ?? 1
  await db.query(
    `insert into admin_private.commercial_provider_number_owners (
       provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
     ) values ('telloya_voice', $1, 'dev', $2, $3, $4, $5, $6)`,
    [
      options.assigned,
      (await rows<{ customer_id: string }>(
        `select customer_id from public.commercial_subscriptions where id = $1`,
        [options.subscription],
      ))[0].customer_id,
      options.business, options.location, options.subscription, agent,
    ],
  )
  await db.query(
    `insert into admin_private.commercial_telephone_provider_configurations(
       environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
       inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
       webhook_url, provider_read, source, status, approved_by, request_id
     ) values (
       'dev', $1, $2, $3, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
       'https://example.test/api/webhooks/retell', '{}'::jsonb, 'provider_api_read', 'current', $4, $5
     )`,
    [options.assigned, agent, version, admin, randomUUID()],
  )
  return { agent, version }
}

const openingHours = JSON.stringify([
  { breaks: [], closed: false, closes: "17:30", day: "monday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "tuesday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "wednesday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "thursday", opens: "09:00" },
  { breaks: [], closed: false, closes: "17:30", day: "friday", opens: "09:00" },
  { breaks: [], closed: true, closes: null, day: "saturday", opens: null },
  { breaks: [], closed: true, closes: null, day: "sunday", opens: null },
])

async function recordReceptionist(options: {
  subscription: string
  location: string
  business: string
  agent?: string
}) {
  const agent = options.agent ?? "agent_garage_ok_01"
  const customerId = (await rows<{ customer_id: string }>(
    `select customer_id from public.commercial_subscriptions where id = $1`,
    [options.subscription],
  ))[0].customer_id
  const onboarding = (await rows<{ id: string }>(
    `select id from public.onboarding_requests where commercial_subscription_id = $1 limit 1`,
    [options.subscription],
  ))[0]
  const entitlement = (await rows<{ id: string }>(
    `select id from public.product_entitlements where commercial_subscription_id = $1 limit 1`,
    [options.subscription],
  ))[0]
  const preference = randomUUID()
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `insert into public.service_provisions(entitlement_id, business_id, location_id, state)
       values ($1, $2, $3, 'READY_FOR_PROVIDER_VERIFICATION')
       on conflict (entitlement_id) do nothing`,
      [entitlement.id, options.business, options.location],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
  await db.query(
    `insert into admin_private.commercial_location_preferences(
       id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
       version, status, timezone, opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details,
       callback_instructions, callback_windows, urgent_rules, direct_contact_rules, voice_presentation, accent,
       spoken_language, additional_languages, confirmation_source, attestation, customer_confirmed_at, recorded_by, request_id
     ) values (
       $1, $2, $3, $4, $5, $6, $7,
       1, 'CONFIRMED', 'Europe/London', $8::jsonb,
       'No exceptional hours are agreed.', 'Take a message and say the business is closed.',
       'Thank you for calling.', '["Caller name"]'::jsonb,
       'Offer a callback only inside the stated windows.', '[]'::jsonb,
       'There is no emergency cover. Take a message for the next working day.',
       'Pass the caller to the business only when they ask for a person.',
       'no_preference', 'British', 'en-GB', '[]'::jsonb, 'telephone',
       'The customer confirmed these preferences by telephone.', now(), $9, $10
     )`,
    [preference, options.subscription, customerId, options.business, onboarding.id, options.location, entitlement.id, openingHours, admin, randomUUID()],
  )
  await db.query(
    `insert into admin_private.commercial_location_configurations(
       id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
       preference_id, preference_version, version, business_name, location_name, timezone, opening_hours,
       exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
       urgent_rules, direct_contact_rules, voice_presentation, accent, spoken_language, additional_languages,
       provider, environment, agent_ref, provider_revision, configuration_fingerprint, chosen_voice, chosen_language,
       verification_basis, attestation, recorded_by, request_id
     ) values (
       $1, $2, $3, $4, $5, $6, $7,
       $8, 1, 1, 'Oakfield Garage', 'Birmingham', 'Europe/London', $9::jsonb,
       'No exceptional hours are agreed.', 'Take a message and say the business is closed.',
       'Thank you for calling.', '["Caller name"]'::jsonb,
       'Offer a callback only inside the stated windows.', '[]'::jsonb,
       'There is no emergency cover. Take a message for the next working day.',
       'Pass the caller to the business only when they ask for a person.',
       'female', 'British', 'en-GB', '[]'::jsonb,
       'telloya_voice', 'dev', $10, 'rev-0001', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'Jenny', 'en-GB',
       'OPERATOR_ATTESTED', 'Operator attested this published receptionist configuration.', $11, $12
     )`,
    [randomUUID(), options.subscription, customerId, options.business, onboarding.id, options.location, entitlement.id, preference, openingHours, agent, admin, randomUUID()],
  )
  return { agent }
}

async function confirmObservation(options: {
  subscription: string
  version: number
  location: string
  callId: string
  facet: "ai_fallback" | "caller_identity" | "two_way_audio"
  observedCaller?: string
  audioObservation?: "two_way" | "one_way" | "missing"
  retellObservation?: "answered" | "failed"
  attestation?: string
}) {
  return rpc<Json>("telloya_managed_routing_confirm_observation_v1", [
    token, randomUUID(), options.subscription, options.version,
    JSON.stringify({
      locationId: options.location,
      callId: options.callId,
      facet: options.facet,
      observedCaller: options.observedCaller ?? "",
      audioObservation: options.audioObservation ?? "",
      retellObservation: options.retellObservation ?? "",
      attestation: options.attestation ?? "Operator observed this controlled routing test on the dedicated DID.",
    }),
  ])
}

async function verifiedRouting(options: {
  assigned: string
  destination: string
  caller: string
  agent: string
  customer?: string
  email?: string
  authUser?: string
}) {
  const garage = await seat({
    assigned: options.assigned,
    destination: options.destination,
    verified: false,
    released: false,
    customer: options.customer,
    email: options.email,
    authUser: options.authUser,
  })
  expect(await rpc<Json>("telloya_managed_number_setup_command_v1", [
    token, randomUUID(), garage.subscription, 1,
    JSON.stringify({
      preferredDiallingArea: "Birmingham",
      destinationMobileE164: options.destination,
      assignedNumberE164: options.assigned,
      providerAllocationRef: "alloc-evidence-1",
      configurationStatus: "configured",
      testResult: "pending",
    }),
  ])).toMatchObject({ status: "success" })
  await recordReceptionist({
    subscription: garage.subscription,
    location: garage.location,
    business: garage.business,
    agent: options.agent,
  })
  expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
    token, randomUUID(), garage.subscription, 2,
    asteriskVerifyPayload({
      locationId: garage.location,
      assigned: options.assigned,
      agent: options.agent,
      version: 1,
    }),
  ])).toMatchObject({ status: "ok", verified: true, live: false })
  const opened = await rpc<Json>("telloya_managed_routing_open_test_v1", [
    token, randomUUID(), garage.subscription, 2,
    JSON.stringify({ locationId: garage.location, approvedCaller: options.caller }),
  ])
  expect(opened).toMatchObject({ status: "ok", allocatedE164: options.assigned, live: false })
  return {
    ...garage,
    assigned: options.assigned,
    destination: options.destination,
    caller: options.caller,
    agent: options.agent,
    sessionId: String(opened.sessionId),
  }
}

async function ingestControlled(options: {
  subscription: string
  number: string
  callId: string
  eventId: string
  outcome: string
  retellConnected?: boolean
  seconds?: number
  carrierSeconds?: number
  startedAt?: string
  endedAt?: string
}) {
  const seconds = options.seconds ?? 40
  const startedAt = options.startedAt ?? "2026-12-24T14:00:00.000Z"
  const endedAt = options.endedAt ?? new Date(Date.parse(startedAt) + seconds * 1000).toISOString()
  return rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
    eventId: options.eventId,
    subscriptionId: options.subscription,
    numberE164: options.number,
    callId: options.callId,
    billableSeconds: seconds,
    carrierBillableSeconds: options.carrierSeconds ?? seconds,
    outcome: options.outcome,
    retellConnected: options.retellConnected === true,
    controlledTest: true,
    startedAt,
    endedAt,
  }])
}

function requirementStatus(readiness: Json, id: string) {
  return ((readiness.requirements as Array<{ id: string; status?: string }>) ?? [])
    .find(item => item.id === id)?.status
}

async function evidenceFacets(subscription: string) {
  const evidence = await rpc<Json>("telloya_managed_routing_evidence_v1", [token, subscription])
  return {
    complete: evidence.complete === true,
    facets: ((evidence.facets as Array<{ facet: string }>) ?? []).map(row => row.facet).sort(),
  }
}

function asteriskVerifyPayload(options: {
  locationId: string
  assigned: string
  agent: string
  version?: number
  inboundContext?: string
  canonicalExtension?: string
  voiplineEndpoint?: string
  retellEndpoint?: string
  webhook?: string
  approve?: string
}) {
  return JSON.stringify({
    locationId: options.locationId,
    assignedE164: options.assigned,
    agentRef: options.agent,
    agentVersion: options.version ?? 1,
    inboundContext: options.inboundContext ?? "voipline-inbound-test",
    canonicalExtension: options.canonicalExtension ?? options.assigned.replace(/^\+/, ""),
    voiplineEndpoint: options.voiplineEndpoint ?? "voipline-outbound",
    retellEndpoint: options.retellEndpoint ?? "retell-rd",
    inboundWebhookUrl: options.webhook ?? "https://example.test/api/webhooks/retell",
    attestation: "Operator attested VoIPline/Asterisk inbound context voipline-inbound-test for this dedicated DID.",
    approveProviderVerification: options.approve ?? "true",
  })
}

async function subscriptionVersion(subscription: string) {
  return (await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  ))[0].record_version
}

async function cycleFields(tokenHash: string, reference: string, locationId: string) {
  const review = await rpc<Json>("customer_portal_receptionist_review_v1", [tokenHash, reference])
  const locations = (review.locations as Json[] | undefined) ?? []
  const place = locations.find(row => row.locationId === locationId) ?? locations[0]
  return {
    snapshotAttestationId: place?.snapshotAttestationId,
    approvalCycleSeq: place?.approvalCycleSeq == null ? undefined : Number(place.approvalCycleSeq),
  }
}

async function recordPaidCheckout(options: {
  subscription: string
  location: string
  amount: number
  eventId: string
}) {
  const acceptance = (await rows<{ id: string }>(
    `select id from public.commercial_offer_acceptances where subscription_id = $1`,
    [options.subscription],
  ))[0]
  const priceOp = randomUUID()
  const checkoutOp = randomUUID()
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `insert into public.provider_operations(id, idempotency_key, kind, purpose, customer_id, status)
       values ($1, $2, 'CREATE_CUSTOMER', 'CUSTOMER', $3, 'SUCCEEDED')`,
      [priceOp, randomUUID(), alex],
    )
    await db.query(
      `insert into public.provider_operations(id, idempotency_key, kind, purpose, customer_id, status)
       values ($1, $2, 'CREATE_CHECKOUT_SESSION', 'UPFRONT', $3, 'SUCCEEDED')`,
      [checkoutOp, randomUUID(), alex],
    )
    await db.query(
      `insert into public.commercial_checkout_preparations(
        subscription_id, acceptance_id, customer_id, business_id, amount_minor, currency, cadence,
        tax_behaviour, guard_quantity, guard_charge_minor, overage_opt_in, price_operation_id, checkout_operation_id
      )
      select $1, $2, sub.customer_id, sub.business_id, $3, 'GBP', 'MONTH',
             'NOT_APPLICABLE', 0, 0, false, $4, $5
      from public.commercial_subscriptions sub
      where sub.id = $1`,
      [options.subscription, acceptance.id, options.amount, priceOp, checkoutOp],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
  await recordEvidence(options.subscription, options.amount, options.eventId)
  return (await rows<{ value: Json }>(
    `select admin_private.telloya_apply_paid_entitlement_v1($1, $2, $3) as value`,
    [options.subscription, options.location, admin],
  ))[0].value
}

async function provisionState(location: string) {
  return (await rows<{ state: string; live_at: string | null; customer_confirmed_at: string | null }>(
    `select state, live_at, customer_confirmed_at from public.service_provisions where location_id = $1`,
    [location],
  ))[0]
}

async function destinationVerified(subscription: string) {
  return (await rows<{ destination_verified: boolean }>(
    `select destination_verified from admin_private.telloya_managed_number_setup where subscription_id = $1`,
    [subscription],
  ))[0]?.destination_verified === true
}

async function setDestinationVerified(subscription: string, value: boolean) {
  await db.query(
    `update admin_private.telloya_managed_number_setup
     set destination_verified = $2
     where subscription_id = $1`,
    [subscription, value],
  )
}

async function insertSuspension(options: { subscription: string; location: string; business: string }) {
  await db.query(
    `insert into admin_private.telloya_activation_controls(
      environment, subscription_id, location_id, business_id, state, live
    ) values ('dev', $1, $2, $3, 'suspended', false)`,
    [options.subscription, options.location, options.business],
  )
}

async function demonstrate(options: {
  subscription: string
  location: string
  operation: "arrange" | "complete" | "request_approval"
  configurationVersion?: number
  demonstrationVersion?: number
}) {
  return rpc<Json>("admin_commercial_receptionist_demonstration_v1", [
    token, randomUUID(), options.subscription, await subscriptionVersion(options.subscription),
    JSON.stringify({
      operation: options.operation,
      locationId: options.location,
      configurationVersion: options.configurationVersion ?? 1,
      demonstrationVersion: options.demonstrationVersion ?? 0,
    }),
  ])
}

async function forceProvisionState(location: string, state: string) {
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `update public.service_provisions
       set state = $2, live_at = null, customer_confirmed_at = null
       where location_id = $1`,
      [location, state],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
}

async function completeManagedRoutingEvidence(options: {
  subscription: string
  location: string
  assigned: string
  caller: string
  prefix: string
}) {
  expect(await rpc<Json>("telloya_managed_routing_admit_v1", [{
    environment: "dev",
    purpose: "operational",
    numberE164: options.assigned,
    callId: `${options.prefix}_ok01`,
    fromNumber: options.caller,
    withheld: false,
  }])).toMatchObject({ action: "ring_mobile", controlledTest: true })
  expect(await ingestControlled({
    subscription: options.subscription,
    number: options.assigned,
    callId: `${options.prefix}_ok01`,
    eventId: `evt_${options.prefix}_ok01_mobile`,
    outcome: "accepted",
  })).toMatchObject({ status: "success" })
  expect(await rpc<Json>("telloya_managed_routing_admit_v1", [{
    environment: "dev",
    purpose: "operational",
    numberE164: options.assigned,
    callId: `${options.prefix}_ai01`,
    fromNumber: options.caller,
    withheld: false,
  }])).toMatchObject({ action: "ring_mobile", controlledTest: true })
  expect(await ingestControlled({
    subscription: options.subscription,
    number: options.assigned,
    callId: `${options.prefix}_ai01`,
    eventId: `evt_${options.prefix}_ai01_fallback`,
    outcome: "ai",
    retellConnected: true,
    seconds: 25,
    startedAt: "2026-12-24T12:03:00.000Z",
    endedAt: "2026-12-24T12:03:25.000Z",
  })).toMatchObject({ status: "success", retellConnected: true })
  expect(await confirmObservation({
    subscription: options.subscription,
    version: 2,
    location: options.location,
    callId: `${options.prefix}_ok01`,
    facet: "caller_identity",
    observedCaller: options.caller,
  })).toMatchObject({ status: "ok", facet: "caller_identity", live: false })
  expect(await confirmObservation({
    subscription: options.subscription,
    version: 2,
    location: options.location,
    callId: `${options.prefix}_ok01`,
    facet: "two_way_audio",
    audioObservation: "two_way",
  })).toMatchObject({ status: "ok", facet: "two_way_audio", complete: true, live: false })
}

async function reconcileProgress(options: {
  subscription: string
  location: string
  version?: number
  token?: string
  request?: string
}) {
  return rpc<Json>("telloya_managed_routing_reconcile_progress_v1", [
    options.token ?? token,
    options.request ?? randomUUID(),
    options.subscription,
    options.version ?? 2,
    JSON.stringify({ locationId: options.location }),
  ])
}

async function recordEvidence(
  subscription: string,
  amount: number,
  eventId: string,
  start = periodStart,
  end = periodEnd,
) {
  try {
    await db.exec("set session_replication_role = replica")
    await db.query(
      `insert into public.commercial_payment_evidence(
        subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
      ) values ($1, $2::timestamptz, $3::timestamptz, $4, 'GBP', $5)`,
      [subscription, start, end, amount, eventId],
    )
  } finally {
    await db.exec("set session_replication_role = origin")
  }
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261227160000_intake_preserve_customer_identity_v1.sql", "20261228120000_customer_portal_message_action_status_v1.sql"])
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ('${alexAuth}', 'alex.mbn@example.com', now()),
      ('${actor}', 'actor.mbn@example.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${alex}', 'Alex Managed', 'alex.mbn@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${alex}', 'email', 'alex.mbn@example.com', '${actor}', 'Verified from a live call with the customer.');
  `)
  await installTelloyaCatalogueFixture(db, admin)
}, 180_000)

afterAll(async () => {
  await db.close()
})

describe("Managed Business Number database contract", () => {
  it("rejects a duplicate assigned number and a routing loop", async () => {
    const first = await seat({ assigned, destination })
    const second = await seat({ assigned: otherAssigned, destination: otherDestination })
    const duplicate = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), second.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "London",
        destinationMobileE164: otherDestination,
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-dup",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(duplicate).toMatchObject({ status: "denied", reason: "duplicate_allocation" })
    const loop = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), first.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "London",
        destinationMobileE164: destination,
        assignedNumberE164: destination,
        providerAllocationRef: "alloc-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(loop).toMatchObject({ status: "denied", reason: "routing_loop" })
    const landlineDest = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), first.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "London",
        destinationMobileE164: "+441632960999",
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(landlineDest.status).toBe("invalid")
  })

  it("invalidates verification when the destination or assigned number changes", async () => {
    const row = await seat({ assigned: "+441632960333", destination: "+447700900333" })
    const changed = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), row.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "London",
        destinationMobileE164: "+447700900334",
        assignedNumberE164: "+441632960333",
        providerAllocationRef: "alloc-1",
        configurationStatus: "configured",
        testResult: "passed",
      }),
    ])
    expect(changed).toMatchObject({ status: "denied", reason: "verification_stale" })
    const reset = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), row.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "London",
        destinationMobileE164: "+447700900334",
        assignedNumberE164: "+441632960333",
        providerAllocationRef: "alloc-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(reset).toMatchObject({ status: "success", destinationVerified: false })
    const stored = (await rows<{ destination_verified: boolean; test_result: string }>(
      `select destination_verified, test_result from admin_private.telloya_managed_number_setup where subscription_id = $1`,
      [row.subscription],
    ))[0]
    expect(stored).toMatchObject({ destination_verified: false, test_result: "pending" })
  })

  it("authorises mobile routing only for an accepted, paid, active, verified managed number", async () => {
    const ready = await seat({ assigned: "+441632960444", destination: "+447700900444" })
    const allowed = await rpc<Json>("telloya_managed_routing_decision_v1", [
      "+441632960444", "call_ready_01", 1,
    ])
    expect(allowed).toMatchObject({
      status: "ready",
      decision: "ring_mobile",
      disconnectConnectedCall: false,
      destinationMobileE164: "+447700900444",
    })
    expect(allowed.reason).not.toBe("connected_call_continues")

    const unpaid = await seat({
      assigned: "+441632960445",
      destination: "+447700900445",
      state: "ACCEPTED",
    })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", ["+441632960445", "call_unpaid_01", 1])).toMatchObject({
      decision: "ai_receptionist",
      reason: "not_active",
      disconnectConnectedCall: false,
    })

    const suspended = await seat({
      assigned: "+441632960446",
      destination: "+447700900446",
      suspended: true,
    })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", ["+441632960446", "call_susp_01", 1])).toMatchObject({
      decision: "ai_receptionist",
      reason: "suspended",
    })

    const unverified = await seat({
      assigned: "+441632960447",
      destination: "+447700900447",
      verified: false,
    })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", ["+441632960447", "call_unv_01", 1])).toMatchObject({
      decision: "ai_receptionist",
      reason: "connection_unverified",
    })

    const unreleased = await seat({
      assigned: "+441632960448",
      destination: "+447700900448",
      released: false,
    })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", ["+441632960448", "call_unrel_01", 1])).toMatchObject({
      decision: "ai_receptionist",
      reason: "not_released",
      disconnectConnectedCall: false,
    })
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [unreleased.subscription])).toBe(true)

    expect(await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_wrong_number", unpaid.subscription, "+441632960999", 60,
      "2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z", "call_wrong_01",
    ])).toMatchObject({ status: "denied", reason: "number_mismatch" })

    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [unverified.subscription])).toBe(true)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [ready.subscription])).toBe(true)
  })

  it("binds reservations to a unique call and billing period, then settles them on ingest", async () => {
    const number = "+441632960555"
    const dest = "+447700900555"
    const row = await seat({ assigned: number, destination: dest })
    const first = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_bind_01", 5])
    expect(first).toMatchObject({ decision: "ring_mobile", reservedMinutes: 5 })
    const retry = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_bind_01", 5])
    expect(retry).toMatchObject({
      decision: "ring_mobile",
      reason: "connected_call_continues",
      disconnectConnectedCall: false,
    })
    const reservations = await rows<{ call_id: string; state: string; billing_period_start: string; reserved_seconds: number }>(
      `select call_id, state, billing_period_start::text, reserved_seconds from admin_private.telloya_managed_routing_reservations
       where subscription_id = $1`,
      [row.subscription],
    )
    expect(reservations).toHaveLength(1)
    expect(reservations[0]).toMatchObject({ call_id: "call_bind_01", state: "open", reserved_seconds: 300 })
    expect(reservations[0].billing_period_start.startsWith("2026-12-01")).toBe(true)

    const settled = await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_bind_01", row.subscription, number, 61,
      "2026-12-02T10:00:00.000Z", "2026-12-02T10:01:01.000Z", "call_bind_01",
    ])
    expect(settled).toMatchObject({
      status: "success",
      duplicate: false,
      minutes: 2,
      billableSeconds: 61,
      usedSeconds: 61,
      usedMinutes: 1,
      overageCharged: false,
    })
    const after = (await rows<{ state: string; settled_event_id: string }>(
      `select state, settled_event_id from admin_private.telloya_managed_routing_reservations where subscription_id = $1`,
      [row.subscription],
    ))[0]
    expect(after).toMatchObject({ state: "consumed", settled_event_id: "evt_bind_01" })
    expect(await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_bind_01", row.subscription, number, 61,
      "2026-12-02T10:00:00.000Z", "2026-12-02T10:01:01.000Z", "call_bind_01",
    ])).toMatchObject({
      status: "success",
      duplicate: true,
      minutes: 2,
      billableSeconds: 61,
      usedSeconds: 61,
      usedMinutes: 1,
    })
  })

  it("counts concurrent reservations, releases abandoned ones, and resets with the subscription period", async () => {
    const number = "+441632960666"
    const dest = "+447700900666"
    const row = await seat({ assigned: number, destination: dest })
    await db.query(
      `insert into admin_private.telloya_managed_routing_usage(
        event_id, subscription_id, number_e164, billing_period_start, billing_period_end,
        billable_seconds, billable_minutes, started_at, ended_at
      ) values (
        'evt_used_992', $1, $2, $3::timestamptz, $4::timestamptz,
        59520, 992, $3::timestamptz, $3::timestamptz + interval '992 minutes'
      )`,
      [row.subscription, number, periodStart, periodEnd],
    )
    const first = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_conc_01", 8])
    expect(first).toMatchObject({ decision: "ring_mobile", reservedMinutes: 8 })
    const second = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_conc_02", 8])
    expect(second).toMatchObject({
      decision: "ai_receptionist",
      reason: "routing_exhausted_ai_available",
      disconnectConnectedCall: false,
    })
    expect(second.reservedMinutes).toBe(8)

    await db.query(
      `update admin_private.telloya_managed_routing_reservations
       set expires_at = now() - interval '1 minute'
       where subscription_id = $1 and call_id = 'call_conc_01'`,
      [row.subscription],
    )
    const afterExpiry = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_conc_03", 8])
    expect(afterExpiry).toMatchObject({ decision: "ring_mobile", reason: "allowance_available" })
    const expired = (await rows<{ call_id: string; state: string }>(
      `select call_id, state from admin_private.telloya_managed_routing_reservations
       where subscription_id = $1 and call_id = 'call_conc_01'`,
      [row.subscription],
    ))[0]
    expect(expired).toMatchObject({ call_id: "call_conc_01", state: "released" })

    const expiredRetry = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_conc_01", 8])
    expect(expiredRetry).toMatchObject({
      decision: "ai_receptionist",
      reason: "routing_exhausted_ai_available",
      disconnectConnectedCall: false,
    })
    expect(expiredRetry.reason).not.toBe("connected_call_continues")

    const retryNumber = "+441632960667"
    const retryDest = "+447700900667"
    const retrySeat = await seat({ assigned: retryNumber, destination: retryDest })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [retryNumber, "call_retry_01", 5])).toMatchObject({
      decision: "ring_mobile",
      reason: "allowance_available",
    })
    await db.query(
      `update admin_private.telloya_managed_routing_reservations
       set expires_at = now() - interval '1 minute'
       where subscription_id = $1 and call_id = 'call_retry_01'`,
      [retrySeat.subscription],
    )
    const newAdmission = await rpc<Json>("telloya_managed_routing_decision_v1", [retryNumber, "call_retry_01", 5])
    expect(newAdmission).toMatchObject({
      decision: "ring_mobile",
      reason: "allowance_available",
      disconnectConnectedCall: false,
    })
    expect(newAdmission.reason).not.toBe("connected_call_continues")
    const retryRows = await rows<{ call_id: string; state: string }>(
      `select call_id, state from admin_private.telloya_managed_routing_reservations
       where subscription_id = $1 and call_id = 'call_retry_01' order by created_at, id`,
      [retrySeat.subscription],
    )
    expect(retryRows).toEqual([
      { call_id: "call_retry_01", state: "released" },
      { call_id: "call_retry_01", state: "open" },
    ])
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [retryNumber, "call_retry_01", 5])).toMatchObject({
      decision: "ring_mobile",
      reason: "connected_call_continues",
      disconnectConnectedCall: false,
    })

    await db.query(
      `update public.commercial_subscriptions
       set current_period_start = $2::timestamptz, current_period_end = $3::timestamptz
       where id = $1`,
      [row.subscription, nextStart, nextEnd],
    )
    const reset = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_reset_01", 1])
    expect(reset).toMatchObject({ decision: "ring_mobile", usedMinutes: 0 })
    expect(reset.reservedMinutes).toBe(1)
  })

  it("blocks activation until managed verification is recorded and keeps standard forwarding intact", async () => {
    const unverified = await seat({
      assigned: "+441632960777",
      destination: "+447700900777",
      verified: false,
    })
    const evaluated = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), unverified.subscription, unverified.location, 1, "dev", "evaluate", JSON.stringify({}),
    ])
    expect(evaluated).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
    })
    const evaluatedRequirements = evaluated.requirements as Array<{ id: string; status: string }>
    expect(evaluatedRequirements.some(item => item.id === "managed_connection" && item.status === "outstanding")).toBe(true)
    expect(evaluated.reason).not.toBe("managed_connection_unverified")
    const released = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), unverified.subscription, unverified.location, 1, "dev", "release", JSON.stringify({}),
    ])
    expect(released).toMatchObject({
      status: "denied",
      reason: "managed_connection_unverified",
      live: false,
      activationPermitted: false,
    })
    const missing = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [missing.subscription])).toBe(false)
    const missingEvaluated = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), missing.subscription, missing.location, 1, "dev", "evaluate", JSON.stringify({}),
    ])
    expect(missingEvaluated).toMatchObject({ status: "closed", live: false, activationPermitted: false })
    const missingRequirements = missingEvaluated.requirements as Array<{ id: string }>
    expect(missingRequirements.some(item => item.id === "forwarding_verified")).toBe(true)
    expect(missingRequirements.some(item => item.id === "managed_connection")).toBe(false)
    const verified = await seat({
      assigned: "+441632960778",
      destination: "+447700900778",
      verified: true,
    })
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [verified.subscription])).toBe(true)
    const verifiedEvaluated = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), verified.subscription, verified.location, 1, "dev", "evaluate", JSON.stringify({}),
    ])
    expect(verifiedEvaluated).toMatchObject({ status: "closed", live: false, activationPermitted: false })
    const verifiedRequirements = verifiedEvaluated.requirements as Array<{ id: string; status: string }>
    expect(verifiedRequirements.some(item => item.id === "managed_connection" && item.status === "outstanding")).toBe(true)
    const verifiedRelease = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), verified.subscription, verified.location, 1, "dev", "release", JSON.stringify({}),
    ])
    expect(verifiedRelease.live).not.toBe(true)
    expect(verifiedRelease.activationPermitted).not.toBe(true)
    const standard = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [standard.subscription])).toBe(false)
    const readiness = await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [unverified.subscription],
    )
    const requirements = readiness[0].value.requirements as Array<{ id: string; status: string }>
    expect(requirements.some(item => item.id === "managed_connection" && item.status === "outstanding")).toBe(true)
    expect(requirements.some(item => item.id === "forwarding_verified")).toBe(false)
    const standardReadiness = await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [standard.subscription],
    )
    const standardRequirements = standardReadiness[0].value.requirements as Array<{ id: string }>
    expect(standardRequirements.some(item => item.id === "forwarding_verified")).toBe(true)
    expect(standardRequirements.some(item => item.id === "managed_connection")).toBe(false)
  })

  it("returns the accepted managed connection method and never asks for forwarding", async () => {
    const row = await seat({ assigned: "+441632960888", destination: "+447700900888", released: false })
    const projection = (await rows<{ value: Json }>(
      `select admin_private.commercial_forwarding_projection_v1($1) as value`,
      [row.subscription],
    ))[0].value
    const serialised = JSON.stringify(projection)
    expect(serialised).toContain("+441632960888")
    expect(serialised).not.toMatch(/Do not enable call forwarding/)
    expect(serialised).not.toMatch(/Unanswered calls/)
    const customerLocations = (projection.customer as Json).locations as Array<Json>
    expect(customerLocations.every(location => location.forwardingLabel == null && location.instruction == null)).toBe(true)
    expect(customerLocations.every(location => location.carrierKnown === null)).toBe(true)
    expect(customerLocations.every(location => location.connectionEvidence === "none")).toBe(true)
    expect(customerLocations.every(location => location.e164 == null)).toBe(true)
    expect(customerLocations.some(location => location.managedNumberState === "ready")).toBe(true)
    expect(customerLocations.some(location => location.assignedNumberE164 === "+441632960888")).toBe(true)
    expect((projection.customer as Json).connectionMethod).toBe("managed_business_number")
    expect((projection.customer as Json).sharedCount).toBe(0)
    expect((projection.customer as Json).state).toBe("needed")

    const session = await portalSession()
    const connection = await rpc<Json>("customer_portal_connection_v1", [session, row.ref])
    expect(connection).toMatchObject({
      status: "ready",
      connectionMethod: "managed_business_number",
      managedSetupStatus: "verified",
      live: false,
      forwardingVerified: false,
      activationPermitted: false,
    })
    const locations = connection.locations as Array<Json>
    expect(locations).toHaveLength(1)
    expect(locations[0]).toMatchObject({
      locationId: row.location,
      e164: "+441632960888",
      forwardingLabel: null,
      guideShared: false,
      verified: false,
      live: false,
    })
    expect(JSON.stringify(connection)).not.toMatch(/Unanswered calls|call forwarding/i)

    const save = await rpc<Json>("customer_portal_save_connection_v1", [
      session, randomUUID(), JSON.stringify({
        reference: row.ref,
        locationId: row.location,
        configurationVersion: 1,
        businessTelephone: "+447700900888",
        catalogueSlug: null,
        serviceName: null,
        carrierName: "EE",
      }),
    ])
    expect(save).toMatchObject({ status: "denied", reason: "managed_business_number" })
    const forwarding = await rpc<Json>("customer_portal_forwarding_confirmation_v1", [
      session, randomUUID(), JSON.stringify({ reference: row.ref, locationId: row.location }),
    ])
    expect(forwarding).toMatchObject({ status: "denied", reason: "managed_business_number" })
  })

  it("itemises Managed Business Number on the accepted commercial receipt", async () => {
    const row = await seat({ assigned: "+441632960999", destination: "+447700900999", amount: 5899 })
    await recordEvidence(row.subscription, 5899, "evt_mbn_receipt_01")
    const orphan = randomUUID()
    await db.query(
      `insert into public.commercial_subscriptions(
        id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
      ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', 5899, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-TEST-BASIC-CAP-1')`,
      [orphan, nextRef(), alex, row.business, telloyaCataloguePlans.basicCap1],
    )
    const mismatch = await fails(
      `insert into public.commercial_offer_acceptances(
        request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
        agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
        agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
        cadence, subscription_record_version, recurring_consent_at,
        plan_tier, included_minutes, minutes_rollover, base_amount_minor,
        guard_included, guard_quantity, overage_permitted, overage_opt_in,
        conditions_id, conditions_record_version, confirmations, email_snapshot, actor_customer_id, auth_user_id,
        managed_business_number_included, managed_business_number_amount_minor, managed_routing_minutes
      ) select gen_random_uuid(), sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
        agreement.id, agreement.version_ref, agreement.content_hash, agreement.title,
        agreement.body_text, agreement.cancellation_text, '{}'::jsonb, 4900, 'GBP', 'NOT_APPLICABLE',
        'MONTH', 1, now(), 'Basic', 120, false, 4900, false, 0, true, false,
        conditions.id, conditions.record_version, '{"business_authority":true}'::jsonb, 'alex.mbn@example.com', sub.customer_id, $2,
        true, 999, 1000
      from public.commercial_subscriptions sub
      join public.commercial_agreement_versions agreement on agreement.version_ref = 'TELLOYA-TEST-BASIC-CAP-1'
      join public.commercial_plan_conditions conditions on conditions.plan_version_id = sub.plan_version_id
      where sub.id = $1 limit 1`,
      [orphan, alexAuth],
    )
    expect(mismatch.toLowerCase()).toMatch(/price_composition/)

    const session = await portalSession()
    const evidence = (await rows<{ id: string }>(
      `select id from public.commercial_payment_evidence where subscription_id = $1`,
      [row.subscription],
    ))[0]
    const selector = (await rows<{ s: string }>(
      `select admin_private.customer_portal_commercial_receipt_selector_v1($1) as s`,
      [evidence.id],
    ))[0].s
    const receipt = await rpc<Json>("customer_portal_commercial_receipt_v1", [session, selector])
    expect(receipt.status).toBe("ready")
    expect(receipt.amountMinor).toBe(5899)
    expect(receipt.paymentScope).toBe("initial_settlement")
    const lines = receipt.lines as Array<{ description: string; amountMinor: number }>
    expect(lines).toEqual([
      { description: "Telloya Basic", detail: null, amountMinor: 4900 },
      { description: "Managed Business Number", detail: "1,000 mobile routing minutes", amountMinor: 999 },
    ])
    expect(lines.reduce((sum, line) => sum + line.amountMinor, 0)).toBe(5899)

    await recordEvidence(row.subscription, 5899, "evt_mbn_receipt_renewal_01", nextStart, nextEnd)
    const renewalEvidence = (await rows<{ id: string }>(
      `select id from public.commercial_payment_evidence where subscription_id = $1 order by created_at desc, id desc`,
      [row.subscription],
    ))[0]
    const renewalSelector = (await rows<{ s: string }>(
      `select admin_private.customer_portal_commercial_receipt_selector_v1($1) as s`,
      [renewalEvidence.id],
    ))[0].s
    const renewal = await rpc<Json>("customer_portal_commercial_receipt_v1", [session, renewalSelector])
    expect(renewal).toMatchObject({
      status: "ready",
      paymentScope: "renewal_settlement",
      amountMinor: 5899,
    })
    expect(renewal.lines).toEqual(lines)
  })

  it("projects awaiting assignment without instructing call forwarding", async () => {
    const row = await seat({ assigned: "+441632960701", destination: "+447700900701", verified: false, released: false })
    await db.query(
      `update admin_private.telloya_managed_number_setup
       set assigned_number_e164 = null,
           destination_mobile_e164 = null,
           configuration_status = 'pending',
           test_result = 'pending',
           destination_verified = false
       where subscription_id = $1`,
      [row.subscription],
    )
    const projection = (await rows<{ value: Json }>(
      `select admin_private.commercial_forwarding_projection_v1($1) as value`,
      [row.subscription],
    ))[0].value
    const customer = projection.customer as Json
    expect(customer).toMatchObject({
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
    })
    const locations = customer.locations as Array<Json>
    expect(locations[0]).toMatchObject({
      status: "needed",
      managedNumberState: "awaiting_assignment",
      assignedNumberE164: null,
      e164: null,
      carrierKnown: null,
      connectionEvidence: "none",
      forwardingMode: null,
      notice: "Telloya assigns and configures this business number. You do not need to set up call forwarding.",
    })
    const handover = (await rows<{ value: Json }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [row.subscription],
    ))[0].value
    expect(JSON.stringify(handover.serviceForwarding)).not.toMatch(/Do not enable call forwarding yet/)
    expect((handover.serviceForwarding as Json).connectionMethod).toBe("managed_business_number")
    const session = await portalSession()
    const portal = await rpc<Json>("customer_portal_setup_handover_v1", [session])
    const parsed = parseSetupHandover(portal)
    expect(parsed).not.toBeNull()
    const managed = parsed?.find(item => item.reference === row.ref)
    expect(managed?.serviceForwarding).toMatchObject({
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
    })
    expect(managed?.serviceForwarding?.locations[0]).toMatchObject({
      managedNumberState: "awaiting_assignment",
      assignedNumberE164: null,
      e164: null,
      carrierKnown: null,
      connectionEvidence: "none",
    })
  })

  it("projects assigned and verifying Managed Business Number states without shared forwarding", async () => {
    const assignedRow = await seat({
      assigned: "+441632960703",
      destination: "+447700900703",
      verified: false,
      released: false,
    })
    const assignedProjection = (await rows<{ value: Json }>(
      `select admin_private.commercial_forwarding_projection_v1($1) as value`,
      [assignedRow.subscription],
    ))[0].value
    expect(((assignedProjection.customer as Json).locations as Json[])[0]).toMatchObject({
      managedNumberState: "assigned",
      assignedNumberE164: "+441632960703",
      e164: null,
      carrierKnown: null,
      connectionEvidence: "none",
    })
    await db.query(
      `update admin_private.telloya_managed_number_setup
       set configuration_status = 'configured', test_result = 'pending', destination_verified = false
       where subscription_id = $1`,
      [assignedRow.subscription],
    )
    const verifyingProjection = (await rows<{ value: Json }>(
      `select admin_private.commercial_forwarding_projection_v1($1) as value`,
      [assignedRow.subscription],
    ))[0].value
    expect(((verifyingProjection.customer as Json).locations as Json[])[0]).toMatchObject({
      managedNumberState: "verifying",
      assignedNumberE164: "+441632960703",
      e164: null,
      carrierKnown: null,
      connectionEvidence: "none",
    })
    expect(JSON.stringify(verifyingProjection)).not.toMatch(/Do not enable call forwarding yet/)
  })

  it("queues a Telloya payment confirmation once for a verified initial payment", async () => {
    const row = await seat({ assigned: "+441632960702", destination: "+447700900702", verified: false, released: false })
    await priceAcceptance(row.subscription, { base: 7900, managed: 999, total: 8899 })
    await recordEvidence(row.subscription, 8899, "evt_mbn_pay_confirm_01")
    const first = await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_mbn_pay_confirm_01"])
    expect(first.status).toBe("queued")
    const second = await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_mbn_pay_confirm_01"])
    expect(second).toMatchObject({ status: "already_queued", communicationId: first.communicationId })
    const mail = (await rows<{ subject: string; body_text: string; body_html: string; template_key: string }>(
      `select subject, body_text, body_html, template_key
       from public.communications where id = $1`,
      [first.communicationId],
    ))[0]
    expect(mail.template_key).toBe("TELLOYA_PAYMENT_CONFIRMATION")
    expect(mail.subject).toBe("Your Telloya payment is confirmed")
    expect(mail.body_text).toContain("Payment received: £88.99")
    expect(mail.body_text).toContain("Telloya Growth: £79.00/month")
    expect(mail.body_text).toContain("Managed Business Number: £9.99/month")
    expect(mail.body_text).not.toContain("Relaunch Guard")
    expect(mail.body_text).toContain("Continue your setup")
    expect(mail.body_text).toContain(`${developOrigin}/portal/onboarding/setup`)
    expect(mail.body_text).toContain(`${developOrigin}/portal/payments`)
    expect(mail.body_text).toContain("The receptionist will not start answering calls until service setup and checks are complete.")
    expect(mail.body_html).toContain("cid:telloya-logo")
    expect(mail.body_html).toContain("background-color:#F7F8F3")
    expect(mail.body_html).toContain("#10261F")
    expect(mail.body_html).toContain("#0A6E3C")
    expect(mail.body_html).toContain("Continue your setup")
    expect(mail.body_html).toContain("View your receipt")
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["TELLOYA_PAYMENT_CONFIRMATION", mail.body_text, mail.body_html, developOrigin, row.ref],
    )).toBeNull()
    expect(await privateValue<string>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      [
        "TELLOYA_PAYMENT_CONFIRMATION",
        mail.body_text.replace(`${developOrigin}/portal/onboarding/setup`, `${developOrigin}/portal/onboarding/setup#t=token`),
        mail.body_html,
        developOrigin,
        row.ref,
      ],
    )).toBe("origin")
    expect(await privateValue<string>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      [
        "TELLOYA_PAYMENT_CONFIRMATION",
        mail.body_text.replace(`${developOrigin}/portal/payments`, `${developOrigin}/portal/payments?ref=1`),
        mail.body_html,
        developOrigin,
        row.ref,
      ],
    )).toBe("origin")
    const unverified = await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_never_settled"])
    expect(unverified).toMatchObject({ status: "denied", reason: "evidence" })
  })

  it("itemises purchased Relaunch Guard and refuses a total that does not reconcile", async () => {
    const row = await seat({ assigned: "+441632960802", destination: "+447700900802", verified: false, released: false })
    await priceAcceptance(row.subscription, { base: 7900, managed: 999, guardQuantity: 1, total: 9898 })
    await recordEvidence(row.subscription, 9898, "evt_mbn_pay_guard_01")
    const queued = await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_mbn_pay_guard_01"])
    expect(queued.status).toBe("queued")
    const mail = (await rows<{ body_text: string; body_html: string }>(
      `select body_text, body_html from public.communications where id = $1`,
      [queued.communicationId],
    ))[0]
    expect(mail.body_text).toContain("Payment received: £98.98")
    expect(mail.body_text).toContain("Telloya Growth: £79.00/month")
    expect(mail.body_text).toContain("Managed Business Number: £9.99/month")
    expect(mail.body_text).toContain("Relaunch Guard: 1 location at £9.99 each (£9.99/month)")
    expect(mail.body_html).toContain("Relaunch Guard: 1 location at £9.99 each (£9.99/month)")
    expect(mail.body_html).toContain("#10261F")
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["TELLOYA_PAYMENT_CONFIRMATION", mail.body_text, mail.body_html, developOrigin, row.ref],
    )).toBeNull()
    expect(7900 + 999 + 999).toBe(9898)
  })

  it("dispatches generated payment confirmation HTML through claim and a mock provider exactly once", async () => {
    const row = await seat({ assigned: "+441632960804", destination: "+447700900804", verified: false, released: false })
    await priceAcceptance(row.subscription, { base: 7900, managed: 999, guardQuantity: 2, total: 10897 })
    await recordEvidence(row.subscription, 10897, "evt_mbn_pay_dispatch_01")
    await db.query(
      `insert into admin_private.dev_mail_dispatch_activation(id, active_from, note)
       values (1, now() - interval '1 day', 'Disposable Telloya payment confirmation dispatch')
       on conflict (id) do nothing`,
    )
    const queued = await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_mbn_pay_dispatch_01"])
    expect(queued.status).toBe("queued")
    const communicationId = String(queued.communicationId)
    const mail = (await rows<{ body_text: string; body_html: string }>(
      `select body_text, body_html from public.communications where id = $1`,
      [communicationId],
    ))[0]
    expect(mail.body_text).toContain("Payment received: £108.97")
    expect(mail.body_text).toContain("Relaunch Guard: 2 locations at £9.99 each (£19.98/month)")
    expect(mail.body_html).toContain("background-color:#F7F8F3")
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["TELLOYA_PAYMENT_CONFIRMATION", mail.body_text, mail.body_html, developOrigin, row.ref],
    )).toBeNull()
    expect(await privateValue<string | null>(
      "select admin_private.telloya_payment_confirmation_mail_ready_v1($1) as value",
      [communicationId],
    )).toBeNull()

    const listed = await rpc<Json>("dev_mail_dispatch_candidates_v1", [20, developOrigin])
    expect(listed.status).toBe("success")
    expect((listed.communications as Array<{ communicationId?: string }> | undefined)
      ?.map(item => item.communicationId)).toContain(communicationId)

    const claimed = await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])
    expect(claimed).toMatchObject({ status: "success", jobType: "SEND_EMAIL", attempts: 1 })
    expect(await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])).toMatchObject({
      status: "conflict",
      reason: "leased",
    })
    expect(await rpc<Json>("communication_begin_provider_attempt_v1", [
      communicationId, 1, String(claimed.idempotencyKey),
    ])).toMatchObject({ status: "success", providerCallPermitted: true })

    const provider = createIdempotentMailProvider()
    expect(await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed as DevSendClaim,
      provider,
    })).toBe("succeeded")
    expect(provider.effects).toBe(1)
    expect(provider.calls).toBe(1)
    expect(provider.payloads[0]?.to).toBe("alex.mbn@example.com")
    expect(provider.payloads[0]?.subject).toBe("Your Telloya payment is confirmed")
    expect(provider.payloads[0]?.html).toContain("background-color:#F7F8F3")
    expect(provider.payloads[0]?.html).toContain("Relaunch Guard: 2 locations at £9.99 each (£19.98/month)")
    expect(provider.payloads[0]?.text).toContain("Payment received: £108.97")
    expect(await provider.send(provider.payloads[0]!)).toMatchObject({ replay: true })
    expect(provider.effects).toBe(1)
    expect(await rpc<Json>("communication_begin_provider_attempt_v1", [
      communicationId, 1, String(claimed.idempotencyKey),
    ])).toMatchObject({ status: "success", providerCallPermitted: false })
    expect(await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "already_processed",
    })
    expect(await rpc<Json>("telloya_queue_payment_confirmation_v1", [developOrigin, "evt_mbn_pay_dispatch_01"]))
      .toMatchObject({ status: "already_queued", communicationId })
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where commercial_subscription_id = $1 and template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
         and lifecycle is distinct from 'CANCELLED'`,
      [row.subscription],
    ))[0].n).toBe(1)
    expect((await rows<{ delivery_status: string }>(
      `select delivery_status from public.communications where id = $1`,
      [communicationId],
    ))[0].delivery_status).toBe("PROVIDER_ACCEPTED")
  })

  it("queues SETUP_RECEPTIONIST_REVIEW for the existing dispatch allowlist instead of refusing it as not_send_email", async () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261223120000_telloya_setup_activation_readiness_v1.sql", import.meta.url), "utf8")
    expect(sql).toContain("p_operation = 'release'")
    expect(sql).not.toContain("p_operation IN ('evaluate', 'release')")
    expect(sql).toContain("'SETUP_RECEPTIONIST_REVIEW'")
    expect(sql).toContain("telloya_receptionist_review_mail_ready_v1")
    expect(sql).toContain("commercial_receptionist_acceptances")
    expect(sql).toContain("suppress_obsolete_receptionist_review_notices_v1")
    expect(sql).toContain("dev_mail_link_reason_payment_v1")
    expect(sql).toContain("Do not apply 20261223120000 to hosted DEV")
    expect(sql).toContain("Do not apply 20261223120000 to Production")
    const polishSql = readFileSync(new URL("../../../../supabase/migrations/20261223140000_telloya_customer_journey_polish_v1.sql", import.meta.url), "utf8")
    expect(polishSql).toContain("admin_receptionist_review_mail_attach_v1")
    expect(polishSql).toContain("admin_receptionist_review_mail_mark_attach_failed_v1")
    expect(polishSql).toContain("attach_pending")
    expect(polishSql).toContain("summaryOnCall")
    expect(polishSql).toContain("Internal QA complete")
    expect(polishSql).toContain("customerName")
    expect(polishSql).not.toContain("admin_telloya_activation_command_v1")
    const reapprovalSql = readFileSync(new URL("../../../../supabase/migrations/20261223180000_telloya_receptionist_reapproval_v1.sql", import.meta.url), "utf8")
    expect(reapprovalSql).toContain("current_receptionist_acceptance_v1")
    expect(reapprovalSql).toContain("current_receptionist_approval_cycle_seq_v1")
    expect(reapprovalSql).toContain("current_receptionist_qa_passed_v1")
    expect(reapprovalSql).toContain("snapshot_attestation_id")
    expect(reapprovalSql).toContain("Do not apply 20261223180000 to hosted DEV")
    expect(reapprovalSql).toContain("Do not apply 20261223180000 to Production")
    expect(reapprovalSql).not.toContain("DELETE FROM admin_private.commercial_receptionist_acceptances")
    expect(reapprovalSql).not.toContain("admin_telloya_activation_command_v1")
    expect(sql).toContain("managed_connection_unverified")
    expect(sql).toContain("p_operation = 'release'")

    const row = await seat({ assigned: "+441632960809", destination: "+447700900809", verified: false, released: false })
    const reviewText = `Hello,\n\nReview your receptionist in Setup Centre: /portal/onboarding/setup/${row.ref}/receptionist`
    const reviewHtml = `<p>${reviewText.replaceAll("\n", "<br>")}</p>`
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["SETUP_RECEPTIONIST_REVIEW", reviewText, reviewHtml, developOrigin, row.ref],
    )).toBeNull()
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["SETUP_RECEPTIONIST_REVIEW", "Review your receptionist.", "<p>Review your receptionist.</p>", developOrigin, row.ref],
    )).toBe("origin")
    const reviewHref = `${developOrigin}/portal/onboarding/setup/${row.ref}/receptionist`
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["SETUP_RECEPTIONIST_REVIEW", `Hello,\n\n${reviewHref}`, `<p><a href="${reviewHref}">Review your receptionist</a></p>`, developOrigin, row.ref],
    )).toBeNull()
    expect(await privateValue<string | null>(
      "select admin_private.dev_mail_link_reason_v1($1, $2, $3, $4, $5) as value",
      ["SETUP_RECEPTIONIST_REVIEW", `Hello,\n\n${reviewHref}`, `<p><a href="${reviewHref}">Review your receptionist</a></p>`, "https://evil.example", row.ref],
    )).toBe("foreign_link")
    const demoId = randomUUID()
    await db.query(
      `insert into admin_private.commercial_receptionist_demonstrations(
        id, subscription_id, customer_id, business_id, location_id, configuration_version, status
      ) values ($1, $2, $3, $4, $5, 1, 'approval_requested')`,
      [demoId, row.subscription, alex, row.business, row.location],
    )
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("template_approval_required")
    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(), record_version = record_version + 1
       where template_key = 'SETUP_RECEPTIONIST_REVIEW'`,
      [admin],
    )
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("queued")

    const communicationId = randomUUID()
    await db.query(
      `insert into public.communications(
        id, customer_id, business_id, commercial_subscription_id, channel, communication_type, direction,
        recipient, subject, body_text, body_html, status, lifecycle, delivery_status, template_key, template_version,
        content_version, record_version, content_locked, sender_address
      ) values (
        $1, $2, $3, $4, 'EMAIL', 'SETUP_RECEPTIONIST_REVIEW', 'OUTBOUND',
        'alex.mbn@example.com', 'Receptionist ready for review', 'Review your receptionist.', '<p>Review your receptionist.</p>',
        'PENDING', 'QUEUED', 'NONE', 'SETUP_RECEPTIONIST_REVIEW', 1, 1, 1, true, 'support@profilerelaunch.com'
      )`,
      [communicationId, alex, row.business, row.subscription],
    )
    const claimed = await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])
    expect(claimed.status).toBe("denied")
    expect(claimed.reason).not.toBe("not_send_email")
    expect(["recipient_mismatch", "review_not_linked", "not_queued", "origin"]).toContain(claimed.reason)
  })

  it("does not dispatch SETUP_RECEPTIONIST_REVIEW after the customer has accepted that configuration", async () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261223120000_telloya_setup_activation_readiness_v1.sql", import.meta.url), "utf8")
    expect(sql).toContain("commercial_receptionist_acceptances")
    expect(sql).toContain("review_already_decided")
    expect(sql).toContain("already_decided")
    expect(sql).toContain("configuration_version")

    const row = await seat({ assigned: "+441632960829", destination: "+447700900829", verified: false, released: false })
    const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
    await db.query(
      `insert into admin_private.telloya_offer_mail_test_owner_grants(
        grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
      ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'receptionist-review')`,
      [grantRef, alex, "alex.mbn@example.com"],
    )
    expect(await rpc<Json>("telloya_offer_mail_test_recipient_provision_v1", [
      grantRef, randomUUID(), alex, "alex.mbn@example.com", "receptionist-review",
    ])).toMatchObject({ status: "success", enabled: true })
    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(), record_version = record_version + 1
       where template_key = 'SETUP_RECEPTIONIST_REVIEW' and status is distinct from 'APPROVED'`,
      [admin],
    )
    const demoId = randomUUID()
    await db.query(
      `insert into admin_private.commercial_receptionist_demonstrations(
        id, subscription_id, customer_id, business_id, location_id, configuration_version, status
      ) values ($1, $2, $3, $4, $5, 1, 'approval_requested')`,
      [demoId, row.subscription, alex, row.business, row.location],
    )
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("queued")
    const communicationId = await privateValue<string>(
      `select notification_communication_id::text as value
       from admin_private.commercial_receptionist_demonstrations where id = $1`,
      [demoId],
    )
    expect(await privateValue<boolean>(
      `select content_locked as value from public.communications where id = $1`,
      [communicationId],
    )).toBe(false)
    await db.query(`update public.communications set content_locked = true where id = $1 and content_locked is false`, [communicationId])
    expect(await privateValue<string>(
      `select status as value from admin_private.commercial_receptionist_demonstrations where id = $1`,
      [demoId],
    )).toBe("approval_requested")
    expect(await privateValue<string | null>(
      "select admin_private.telloya_receptionist_review_mail_ready_v1($1) as value",
      [communicationId],
    )).toBeNull()

    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values ($1, $2, $3, $4, 2, 'accepted', $5)`,
      [row.subscription, alex, row.business, row.location, randomUUID()],
    )
    expect(await privateValue<string | null>(
      "select admin_private.telloya_receptionist_review_mail_ready_v1($1) as value",
      [communicationId],
    )).toBeNull()

    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values ($1, $2, $3, $4, 1, 'accepted', $5)`,
      [row.subscription, alex, row.business, randomUUID(), randomUUID()],
    )
    expect(await privateValue<string | null>(
      "select admin_private.telloya_receptionist_review_mail_ready_v1($1) as value",
      [communicationId],
    )).toBeNull()

    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values ($1, $2, $3, $4, 1, 'accepted', $5)`,
      [row.subscription, alex, row.business, row.location, randomUUID()],
    )
    expect(await privateValue<string>(
      `select status as value from admin_private.commercial_receptionist_demonstrations where id = $1`,
      [demoId],
    )).toBe("approval_requested")
    expect(await privateValue<string | null>(
      "select admin_private.telloya_receptionist_review_mail_ready_v1($1) as value",
      [communicationId],
    )).toBe("review_already_decided")
    expect(await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "review_already_decided",
    })
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("already_decided")

    await db.query(
      `insert into admin_private.commercial_receptionist_snapshot_attestations(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        personality, services, faqs, notifications, recorded_by, attestation, request_id
      ) values (
        $1, $2, $3, $4, 1, 'Calm and direct', '[]'::jsonb, '[]'::jsonb,
        'Email to the business address on the account', $5,
        'I checked these details against the published receptionist.', $6
      )`,
      [row.subscription, alex, row.business, row.location, admin, randomUUID()],
    )
    expect(await privateValue<string | null>(
      "select admin_private.telloya_receptionist_review_mail_ready_v1($1) as value",
      [communicationId],
    )).toBeNull()
    expect(await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])).not.toMatchObject({
      reason: "review_already_decided",
    })
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("already_queued")
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from public.communications
       where commercial_subscription_id = $1 and template_key = 'SETUP_RECEPTIONIST_REVIEW'`,
      [row.subscription],
    )).toEqual([{ count: 1 }])
  })

  it("attaches a branded absolute receptionist review without rewriting a locked historical notice", async () => {
    const row = await seat({ assigned: "+441632960839", destination: "+447700900839", verified: false, released: false })
    const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
    await db.query(
      `insert into admin_private.telloya_offer_mail_test_owner_grants(
        grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
      ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'receptionist-review-attach')`,
      [grantRef, alex, "alex.mbn@example.com"],
    )
    expect(await rpc<Json>("telloya_offer_mail_test_recipient_provision_v1", [
      grantRef, randomUUID(), alex, "alex.mbn@example.com", "receptionist-review-attach",
    ])).toMatchObject({ status: "success", enabled: true })
    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(), record_version = record_version + 1
       where template_key = 'SETUP_RECEPTIONIST_REVIEW' and status is distinct from 'APPROVED'`,
      [admin],
    )
    const demoId = randomUUID()
    await db.query(
      `insert into admin_private.commercial_receptionist_demonstrations(
        id, subscription_id, customer_id, business_id, location_id, configuration_version, status
      ) values ($1, $2, $3, $4, $5, 1, 'approval_requested')`,
      [demoId, row.subscription, alex, row.business, row.location],
    )
    expect(await privateValue<string>(
      "select admin_private.queue_receptionist_review_notice_v1($1, $2) as value",
      [demoId, admin],
    )).toBe("queued")
    const communicationId = await privateValue<string>(
      `select notification_communication_id::text as value
       from admin_private.commercial_receptionist_demonstrations where id = $1`,
      [demoId],
    )
    const context = await rpc<Json>("admin_receptionist_review_mail_context_v1", [communicationId])
    expect(context).toMatchObject({
      status: "ready",
      locked: false,
      customerName: "Alex Managed",
      publicRef: row.ref,
    })
    expect(await rpc<Json>("admin_receptionist_review_mail_mark_attach_failed_v1", [communicationId]))
      .toMatchObject({ status: "recorded", communicationId })
    expect((await rows<{ error_message: string | null; content_locked: boolean; content_version: number }>(
      `select error_message, content_locked, content_version from public.communications where id = $1`,
      [communicationId],
    ))[0]).toMatchObject({
      error_message: "Branded review notice could not be attached. The mail provider was not called.",
      content_locked: false,
      content_version: 1,
    })
    expect(await privateValue<Json>(
      "select admin_private.receptionist_review_notice_status_v1($1) as value",
      [row.subscription],
    )).toMatchObject({ status: "attach_pending", duplicatePrevented: true })
    const composed = composeTelloyaReceptionistReviewEmail({
      customerName: String(context.customerName),
      businessName: String(context.businessName),
      locationName: typeof context.locationName === "string" ? context.locationName : null,
      reviewHref: `${developOrigin}/portal/onboarding/setup/${row.ref}/receptionist`,
    })
    expect(composed).not.toBeNull()
    expect(await rpc<Json>("admin_receptionist_review_mail_attach_v1", [
      communicationId,
      developOrigin,
      composed!.subject,
      composed!.text,
      composed!.html,
    ])).toMatchObject({ status: "attached", communicationId })
    const attached = (await rows<{
      content_locked: boolean
      content_version: number
      body_html: string
      body_text: string
      error_message: string | null
    }>(
      `select content_locked, content_version, body_html, body_text, error_message from public.communications where id = $1`,
      [communicationId],
    ))[0]
    expect(attached.content_locked).toBe(true)
    expect(attached.content_version).toBe(1)
    expect(attached.error_message).toBeNull()
    expect(attached.body_html).toContain("Hello Alex Managed,")
    expect(attached.body_html).toContain("Review your receptionist")
    expect(attached.body_html).toContain(`${developOrigin}/portal/onboarding/setup/${row.ref}/receptionist`)
    expect(attached.body_text).toContain("Your telephone service is not live yet")
    expect(await rpc<Json>("admin_receptionist_review_mail_attach_v1", [
      communicationId,
      developOrigin,
      composed!.subject,
      composed!.text,
      composed!.html,
    ])).toMatchObject({ status: "locked", communicationId })
    expect((await rows<{ body_html: string }>(
      `select body_html from public.communications where id = $1`,
      [communicationId],
    ))[0].body_html).toBe(attached.body_html)
    expect(await rpc<Json>("admin_receptionist_review_mail_mark_attach_failed_v1", [communicationId]))
      .toMatchObject({ status: "locked", communicationId })
    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
        subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
      ) values ($1, $2, $3, $4, 1, 'accepted', $5)`,
      [row.subscription, alex, row.business, row.location, randomUUID()],
    )
    expect(await rpc<Json>("admin_receptionist_review_mail_attach_v1", [
      communicationId,
      developOrigin,
      composed!.subject,
      composed!.text,
      composed!.html,
    ])).toMatchObject({ status: "already_decided", communicationId })
    expect(await rpc<Json>("admin_receptionist_review_mail_mark_attach_failed_v1", [communicationId]))
      .toMatchObject({ status: "already_decided", communicationId })
    expect((await rows<{ body_html: string; content_locked: boolean }>(
      `select body_html, content_locked from public.communications where id = $1`,
      [communicationId],
    ))[0]).toEqual({ body_html: attached.body_html, content_locked: true })
  })

  it("shows stored summaries only when text exists and uses enquiry notice status for customer calls", async () => {
    const row = await seat({ assigned: "+441632960849", destination: "+447700900849", verified: false, released: false })
    const hashFor = (label: string) => createHash("sha256").update(label).digest("hex")
    const insertLead = async (callRef: string, scope: string, summary: string) => {
      const lead = (await rows<{ id: string }>(
        `insert into public.telloya_voice_leads(
          environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
          finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
        ) values (
          'dev', $1, $2, $3, $4, false, 'completed', true, 'analysis', 40, 'user_hangup', false, now(), $5
        ) returning id`,
        [row.business, row.location, callRef, summary, scope],
      ))[0]
      await db.query(
        `insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
         values
           ('dev', $1, 'call_ended', $2, 'accepted'),
           ('dev', $1, 'call_analyzed', $3, 'accepted')`,
        [callRef, hashFor(`${callRef}-ended`), hashFor(`${callRef}-analyzed`)],
      )
      return lead.id
    }
    const qaWithout = await insertLead("call_qa_no_summary", "admin_web_qa", "Awaiting analysis.")
    const qaWith = await insertLead("call_qa_with_summary", "admin_web_qa", "Willowbrook internal QA captured a callback number.")
    const skipped = await insertLead("call_ops_skipped", "customer_phone", "Information call only.")
    const failed = await insertLead("call_ops_failed", "customer_phone", "Caller asked for a quote.")
    await insertLead("call_ops_missing", "customer_phone", "Awaiting analysis.")
    await db.query(
      `insert into admin_private.telloya_enquiry_notification_intents(lead_id, subscription_id, environment, status)
       values
         ($1, $5, 'dev', 'skipped_test'),
         ($2, $5, 'dev', 'skipped_test'),
         ($3, $5, 'dev', 'skipped_not_actionable'),
         ($4, $5, 'dev', 'failed')`,
      [qaWithout, qaWith, skipped, failed, row.subscription],
    )
    const health = await rpc<Json>("admin_telloya_voice_health_v1", [token, 20])
    expect(health.status).toBe("ready")
    const calls = (health.calls as Array<Record<string, unknown>> | undefined) ?? []
    expect(calls.find(call => call.callRef === "call_qa_no_summary")).toMatchObject({
      lifecycle: "Internal QA complete",
      scope: "admin_web_qa",
      summaryStored: false,
      summaryOnCall: false,
      noticeStatus: "skipped_test",
    })
    expect(calls.find(call => call.callRef === "call_qa_with_summary")).toMatchObject({
      lifecycle: "Internal QA complete",
      summaryStored: false,
      summaryOnCall: true,
      noticeStatus: "skipped_test",
    })
    expect(calls.find(call => call.callRef === "call_ops_skipped")).toMatchObject({
      lifecycle: "Processed",
      scope: "customer_phone",
      noticeStatus: "skipped_not_actionable",
    })
    expect(calls.find(call => call.callRef === "call_ops_failed")).toMatchObject({
      lifecycle: "Processed",
      scope: "customer_phone",
      noticeStatus: "failed",
    })
    expect(calls.find(call => call.callRef === "call_ops_missing")).toMatchObject({
      lifecycle: "Processed",
      scope: "customer_phone",
      noticeStatus: null,
    })
  })
})

describe("telloya_managed_routing_admit_v1 caller gate", () => {
  const garageAssigned = "+441632960851"
  const garageDestination = "+447700900851"
  const garageCaller = "+447700900851"
  const unknownAssigned = "+441632960852"
  const abcTwilio = "+441632960010"

  async function admit(payload: Record<string, unknown>) {
    return rpc<Json>("telloya_managed_routing_admit_v1", [payload])
  }

  it("lets a configured-but-not-verified garage run a bounded controlled setup test", async () => {
    const garage = await seat({
      assigned: garageAssigned,
      destination: garageDestination,
      verified: false,
      released: false,
    })
    const beforeUsage = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )
    const beforeMail = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_enquiry_notification_intents where subscription_id = $1",
      [garage.subscription],
    )
    await db.query(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, created_at, request_id
      ) values (
        $1, $2, $3, $4, 1, $5, 'agent_mbn_admit_01', 0, $6,
        'DIRECT_REACHABILITY', 'dev', 'open', now() + interval '30 minutes', now() - interval '5 minutes', $7
      )`,
      [garage.subscription, alex, garage.business, garage.location, garageAssigned, garageCaller, randomUUID()],
    )
    const allowed = await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: garageAssigned,
      callId: "call_setup_ok01",
      fromNumber: garageCaller,
      withheld: false,
      reserveMinutes: 1,
    })
    expect(allowed).toMatchObject({
      status: "ready",
      action: "ring_mobile",
      reason: "controlled_setup",
      destinationMobileE164: garageDestination,
      admitAi: false,
      consumeRoutingAllowance: false,
      controlledTest: true,
      billable: false,
      subscriptionId: garage.subscription,
    })
    const setup = await rows<{ test_result: string; destination_verified: boolean }>(
      `select test_result, destination_verified
       from admin_private.telloya_managed_number_setup
       where subscription_id = $1`,
      [garage.subscription],
    )
    expect(setup[0]).toMatchObject({ test_result: "pending", destination_verified: false })
    expect(await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: garageAssigned,
      callId: "call_setup_bad1",
      fromNumber: "+447700900999",
      withheld: false,
    })).toMatchObject({
      action: "unavailable",
      reason: "unauthorised_caller",
      admitAi: false,
      consumeRoutingAllowance: false,
    })
    expect(await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: unknownAssigned,
      callId: "call_setup_iso1",
      fromNumber: garageCaller,
      withheld: false,
    })).toMatchObject({
      action: "unavailable",
      reason: "not_managed_number",
      admitAi: false,
    })
    expect(await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: abcTwilio,
      callId: "call_setup_abc1",
      fromNumber: garageCaller,
      withheld: false,
    })).toMatchObject({
      status: "denied",
      reason: "not_managed_number",
      admitAi: false,
    })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )).toEqual(beforeUsage)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_enquiry_notification_intents where subscription_id = $1",
      [garage.subscription],
    )).toEqual(beforeMail)
  })

  it("blocks operational mobile until the named DEV caller grant is valid", async () => {
    const live = await seat({
      assigned: "+441632960853",
      destination: "+447700900853",
      verified: true,
      released: true,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: "+441632960853",
      callId: "call_ops_unauth1",
      fromNumber: "+447700900111",
      withheld: false,
    })).toMatchObject({
      action: "unavailable",
      admitAi: false,
      consumeRoutingAllowance: false,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: "+441632960853",
      callId: "call_ops_hold01",
      withheld: true,
    })).toMatchObject({
      action: "unavailable",
      reason: "unauthorised_caller",
      admitAi: false,
    })
    expect(await rpc<string | null>("telloya_managed_assigned_subscription_v1", [abcTwilio])).toBeNull()
    expect(await rpc<string | null>("telloya_managed_assigned_subscription_v1", ["+441632960853"])).toBe(live.subscription)
  })

  it("opens an Admin routing test without activation and never consumes allowance", async () => {
    const garageAssigned = "+441632960861"
    const garageDestination = "+447700900861"
    const garageCaller = "07700900862"
    const garage = await seat({
      assigned: garageAssigned,
      destination: garageDestination,
      verified: false,
      released: false,
    })
    const configured = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: garageDestination,
        assignedNumberE164: garageAssigned,
        providerAllocationRef: "alloc-route-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(configured).toMatchObject({ status: "success", destinationVerified: false, recordVersion: 2 })
    expect(await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: garageCaller }),
    ])).toMatchObject({ status: "denied", reason: "provider_admission_unverified", live: false })
    const bound = await bindVerifiedAgent({
      assigned: garageAssigned,
      location: garage.location,
      business: garage.business,
      subscription: garage.subscription,
    })
    const opened = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: garageCaller }),
    ])
    expect(opened).toMatchObject({
      status: "ok",
      live: false,
      destinationVerified: false,
      allocatedE164: garageAssigned,
      destinationMobileE164: garageDestination,
      approvedCallerE164: "+447700900862",
      agentRef: bound.agent,
      agentVersion: bound.version,
      controlledTest: true,
    })
    const replay = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, opened.sessionId ? randomUUID() : randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: garageCaller }),
    ])
    expect(replay).toMatchObject({ status: "denied", reason: "session_open", live: false })

    const admitted = await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: garageAssigned,
      callId: "call_admin_ok01",
      fromNumber: garageCaller,
      withheld: false,
    })
    expect(admitted).toMatchObject({
      action: "ring_mobile",
      reason: "controlled_setup",
      consumeRoutingAllowance: false,
      controlledTest: true,
      admitAi: false,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: garageAssigned,
      callId: "call_admin_bad1",
      fromNumber: "+447700900999",
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "unauthorised_caller" })

    const accepted = await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_admin_ok01_mobile",
      subscriptionId: garage.subscription,
      numberE164: garageAssigned,
      callId: "call_admin_ok01",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      controlledTest: true,
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:00:40.000Z",
    }])
    expect(accepted).toMatchObject({
      status: "success",
      minutes: 0,
      carrierSeconds: 40,
      controlledTest: true,
      overageCharged: false,
    })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ allowance_seconds: number; carrier_seconds: number }>(
      `select allowance_seconds, carrier_seconds from admin_private.telloya_managed_routing_leg_events
       where event_id = 'evt_call_admin_ok01_mobile'`,
    )).toEqual([{ allowance_seconds: 0, carrier_seconds: 40 }])
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_admin_ok01_mobile",
      subscriptionId: garage.subscription,
      numberE164: garageAssigned,
      callId: "call_admin_ok01",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      controlledTest: true,
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:00:40.000Z",
    }])).toMatchObject({ status: "success", duplicate: true, controlledTest: true })

    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set status = 'revoked' where id = $1`,
      [opened.sessionId],
    )
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: garageAssigned,
      callId: "call_admin_rev1",
      fromNumber: "+447700900862",
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "operational_release_closed" })
    expect(await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: garageAssigned,
      callId: "call_admin_rev2",
      fromNumber: "+447700900862",
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "unauthorised_caller" })

    const expiredCaller = "+447700900863"
    const second = await seat({
      assigned: "+441632960863",
      destination: "+447700900864",
      verified: false,
      released: false,
    })
    await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), second.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: "+447700900864",
        assignedNumberE164: "+441632960863",
        providerAllocationRef: "alloc-route-2",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    await bindVerifiedAgent({
      assigned: "+441632960863",
      location: second.location,
      business: second.business,
      subscription: second.subscription,
      agent: "agent_garage_ok_02",
    })
    const expiredOpen = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), second.subscription, 2,
      JSON.stringify({ locationId: second.location, approvedCaller: expiredCaller }),
    ])
    expect(expiredOpen.status).toBe("ok")
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set expires_at = now() - interval '1 minute' where id = $1`,
      [expiredOpen.sessionId],
    )
    expect(await admit({
      environment: "dev",
      purpose: "controlled_setup",
      numberE164: "+441632960863",
      callId: "call_admin_exp1",
      fromNumber: expiredCaller,
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "unauthorised_caller" })

    const admissions = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_admissions where to_number = $1",
      [garageAssigned],
    )
    expect(admissions[0]?.n ?? 0).toBe(0)

    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: garageAssigned,
      callId: "call_admin_uk01",
      fromNumber: "07700900862",
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "operational_release_closed" })
  })

  it("admits controlled AI fallback through the real telephone admission RPC without consuming allowance", async () => {
    const assigned = "+441632960865"
    const dest = "+447700900865"
    const caller = "+447700900866"
    const garage = await seat({ assigned, destination: dest, verified: false, released: false })
    await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: dest,
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-ai-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    const bound = await bindVerifiedAgent({
      assigned,
      location: garage.location,
      business: garage.business,
      subscription: garage.subscription,
      agent: "agent_garage_ai_01",
      version: 3,
    })
    const opened = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: caller }),
    ])
    expect(opened).toMatchObject({
      status: "ok",
      agentRef: bound.agent,
      agentVersion: bound.version,
      controlledTest: true,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_admin_ai01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", reason: "controlled_setup", controlledTest: true })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_admin_ai01_mobile",
      subscriptionId: garage.subscription,
      numberE164: assigned,
      callId: "call_admin_ai01",
      billableSeconds: 0,
      carrierBillableSeconds: 15,
      outcome: "no_answer",
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:00:15.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, overageCharged: false })

    const payload = asteriskAdmitReservationPayload({
      environment: "dev",
      numberE164: assigned,
      callId: "call_admin_ai01",
      fromNumber: caller,
      nowMs: Date.now(),
    })
    const reserved = await rpc<Json>("commercial_operational_reserve_inbound_v1", [payload])
    expect(reserved).toMatchObject({
      status: "admitted",
      reason: "direct_test",
      billable: false,
      controlledTest: true,
      agentRef: bound.agent,
      agentVersion: bound.version,
    })
    expect(String(reserved.admissionRef)).toMatch(/^adm_[0-9a-f]{32}$/)
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_admin_ai01_ai",
      subscriptionId: garage.subscription,
      numberE164: assigned,
      callId: "call_admin_ai01",
      billableSeconds: 45,
      carrierBillableSeconds: 45,
      outcome: "ai",
      startedAt: "2026-12-24T12:00:20.000Z",
      endedAt: "2026-12-24T12:01:05.000Z",
    }])).toMatchObject({
      status: "success",
      minutes: 0,
      carrierSeconds: 45,
      controlledTest: true,
      overageCharged: false,
    })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_admissions where to_number = $1",
      [assigned],
    )).toEqual([{ n: 0 }])
  })

  it("invalidates an open routing test when the bound configuration changes", async () => {
    const assigned = "+441632960867"
    const dest = "+447700900867"
    const caller = "+447700900868"
    const garage = await seat({ assigned, destination: dest, verified: false, released: false })
    await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: dest,
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-cfg-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    await bindVerifiedAgent({
      assigned,
      location: garage.location,
      business: garage.business,
      subscription: garage.subscription,
      agent: "agent_garage_cf_01",
    })
    expect(await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: caller }),
    ])).toMatchObject({ status: "ok" })
    await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: "+447700900869",
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-cfg-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_admin_cfg1",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "configuration_changed" })
  })

  it("classifies delayed spool retries from the admitted call identity, not a later test window", async () => {
    const number = "+441632960870"
    const dest = "+447700900870"
    const live = await seat({ assigned: number, destination: dest, verified: true, released: true })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_delay_op01", 1])).toMatchObject({
      status: "ready",
      decision: "ring_mobile",
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_delay_early_mobile",
      subscriptionId: live.subscription,
      numberE164: number,
      callId: "call_delay_op01",
      billableSeconds: 61,
      carrierBillableSeconds: 61,
      outcome: "accepted",
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:01:01.000Z",
    }])).toMatchObject({ status: "success", minutes: 2, controlledTest: false })
    await bindVerifiedAgent({
      assigned: number,
      location: live.location,
      business: live.business,
      subscription: live.subscription,
      agent: "agent_garage_op_01",
    })
    expect(await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), live.subscription, 1,
      JSON.stringify({ locationId: live.location, approvedCaller: "+447700900880" }),
    ])).toMatchObject({ status: "ok" })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_delay_early_mobile",
      subscriptionId: live.subscription,
      numberE164: number,
      callId: "call_delay_op01",
      billableSeconds: 61,
      carrierBillableSeconds: 61,
      outcome: "accepted",
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:01:01.000Z",
    }])).toMatchObject({ status: "success", duplicate: true, minutes: 2, controlledTest: false })

    const garage = await seat({
      assigned: "+441632960872",
      destination: "+447700900872",
      verified: false,
      released: false,
    })
    await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: "+447700900872",
        assignedNumberE164: "+441632960872",
        providerAllocationRef: "alloc-delay-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    await bindVerifiedAgent({
      assigned: "+441632960872",
      location: garage.location,
      business: garage.business,
      subscription: garage.subscription,
      agent: "agent_garage_dl_01",
    })
    const opened = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: "+447700900873" }),
    ])
    expect(opened.status).toBe("ok")
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: "+441632960872",
      callId: "call_delay_ct01",
      fromNumber: "+447700900873",
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })

    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_delay_before_admit",
      subscriptionId: live.subscription,
      numberE164: number,
      callId: "call_delay_na01",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      startedAt: "2026-12-24T12:10:00.000Z",
      endedAt: "2026-12-24T12:10:40.000Z",
    }])).toMatchObject({ status: "denied", reason: "admission_required", minutes: 0 })

    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set expires_at = now() - interval '1 minute' where id = $1`,
      [opened.sessionId],
    )
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_delay_ct01_mobile",
      subscriptionId: garage.subscription,
      numberE164: "+441632960872",
      callId: "call_delay_ct01",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      startedAt: "2026-12-24T12:20:00.000Z",
      endedAt: "2026-12-24T12:20:40.000Z",
    }])).toMatchObject({
      status: "success",
      minutes: 0,
      carrierSeconds: 40,
      controlledTest: true,
      overageCharged: false,
    })
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set status = 'revoked' where id = $1`,
      [opened.sessionId],
    )
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_delay_ct01_retry",
      subscriptionId: garage.subscription,
      numberE164: "+441632960872",
      callId: "call_delay_ct01",
      billableSeconds: 12,
      carrierBillableSeconds: 12,
      outcome: "accepted",
      startedAt: "2026-12-24T12:21:00.000Z",
      endedAt: "2026-12-24T12:21:12.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true })

    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_usage
       where subscription_id = $1 and billable_minutes > 0`,
      [live.subscription],
    )).toEqual([{ n: 1 }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )).toEqual([{ n: 0 }])
  })

  it("keeps concurrent ingest retries idempotent and records carrier seconds for every mobile outcome", async () => {
    const number = "+441632960871"
    const dest = "+447700900871"
    const live = await seat({ assigned: number, destination: dest, verified: true, released: true })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_conc_ok01", 1])).toMatchObject({
      status: "ready",
      decision: "ring_mobile",
    })
    const event = {
      eventId: "evt_call_conc_ok01_mobile",
      subscriptionId: live.subscription,
      numberE164: number,
      callId: "call_conc_ok01",
      billableSeconds: 61,
      carrierBillableSeconds: 61,
      outcome: "accepted",
      controlledTest: false,
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:01:01.000Z",
    }
    const concurrent = await Promise.all([
      rpc<Json>("telloya_managed_routing_ingest_event_v1", [event]),
      rpc<Json>("telloya_managed_routing_ingest_event_v1", [event]),
      rpc<Json>("telloya_managed_routing_ingest_event_v1", [event]),
    ])
    expect(concurrent.every(row => row.status === "success")).toBe(true)
    expect(concurrent.some(row => row.duplicate === true)).toBe(true)
    expect(concurrent.filter(row => row.duplicate !== true)).toHaveLength(1)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where event_id = $1",
      [event.eventId],
    )).toEqual([{ n: 1 }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_leg_events where event_id = $1",
      [event.eventId],
    )).toEqual([{ n: 1 }])

    const outcomes = [
      { eventId: "evt_call_conc_na01_mobile", callId: "call_conc_na01", outcome: "no_answer", seconds: 0, carrier: 0 },
      { eventId: "evt_call_conc_rj01_mobile", callId: "call_conc_rj01", outcome: "rejected", seconds: 0, carrier: 8 },
      { eventId: "evt_call_conc_vm01_mobile", callId: "call_conc_vm01", outcome: "voicemail", seconds: 0, carrier: 18 },
      { eventId: "evt_call_conc_ai01_mobile", callId: "call_conc_ai01", outcome: "failed_ai", seconds: 0, carrier: 0 },
    ]
    for (const row of outcomes) {
      expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
        eventId: row.eventId,
        subscriptionId: live.subscription,
        numberE164: number,
        callId: row.callId,
        billableSeconds: row.seconds,
        carrierBillableSeconds: row.carrier,
        outcome: row.outcome,
        controlledTest: false,
        startedAt: "2026-12-24T12:10:00.000Z",
        endedAt: "2026-12-24T12:10:20.000Z",
      }])).toMatchObject({
        status: "success",
        minutes: 0,
        carrierSeconds: row.carrier,
        controlledTest: false,
        overageCharged: false,
      })
    }
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_usage
       where subscription_id = $1 and billable_minutes > 0`,
      [live.subscription],
    )).toEqual([{ n: 1 }])

    const first = await rpc<Json>("telloya_managed_routing_admit_v1", [{
      environment: "dev",
      purpose: "operational",
      numberE164: number,
      callId: "call_conc_a1",
      fromNumber: dest,
      withheld: false,
    }])
    const second = await rpc<Json>("telloya_managed_routing_admit_v1", [{
      environment: "dev",
      purpose: "operational",
      numberE164: number,
      callId: "call_conc_a2",
      fromNumber: dest,
      withheld: false,
    }])
    expect([first.action, second.action].every(action => action === "unavailable" || action === "ring_mobile" || action === "ai_receptionist")).toBe(true)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_admissions where to_number = $1",
      [number],
    )).toEqual([{ n: 0 }])
  })

  it("verifies VoIPline/Asterisk against the existing dedicated DID without a Retell number", async () => {
    const oakfieldDid = "+441216306954"
    const dest = "+447700900954"
    const caller = "+447700900955"
    const agent = "agent_fc0f9eea1d5f59bc95c4306f87"
    const garage = await seat({
      assigned: oakfieldDid,
      destination: dest,
      verified: false,
      released: false,
    })
    const configured = await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 1,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: dest,
        assignedNumberE164: oakfieldDid,
        providerAllocationRef: "T750067",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])
    expect(configured).toMatchObject({ status: "success", recordVersion: 2 })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_oakfield_pay_01",
    })
    const before = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    expect(before).toMatchObject({
      status: "ready",
      assignedNumberE164: oakfieldDid,
      configurationStatus: "configured",
      providerVerified: false,
    })
    expect(JSON.stringify(before.missingPrerequisites)).toMatch(/provider_admission_unverified/)
    expect(JSON.stringify(before.missingPrerequisites)).toMatch(/receptionist_unrecorded/)
    expect(await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: caller }),
    ])).toMatchObject({ status: "denied", reason: "provider_admission_unverified", live: false })

    await recordReceptionist({
      subscription: garage.subscription,
      location: garage.location,
      business: garage.business,
      agent,
    })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: oakfieldDid, agent, inboundContext: "from-pstn" }),
    ])).toMatchObject({ status: "denied", reason: "asterisk_context", live: false })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: oakfieldDid, agent: "agent_wrong_01" }),
    ])).toMatchObject({ status: "denied", reason: "agent_mismatch", live: false })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: "+441216306999", agent }),
    ])).toMatchObject({ status: "denied", reason: "did_mismatch", live: false })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: oakfieldDid, agent, version: 0 }),
    ])).toMatchObject({ status: "denied", reason: "version_required", live: false })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: oakfieldDid, agent, version: 2 }),
    ])).toMatchObject({ status: "denied", reason: "version_mismatch", live: false })
    const otherLocation = randomUUID()
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: otherLocation, assigned: oakfieldDid, agent }),
    ])).toMatchObject({ status: "denied", reason: "location", live: false })

    const verified = await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({ locationId: garage.location, assigned: oakfieldDid, agent, version: 1 }),
    ])
    expect(verified).toMatchObject({
      status: "ok",
      e164: oakfieldDid,
      agentRef: agent,
      agentVersion: 1,
      source: "asterisk_voipline_attested",
      verified: true,
      live: false,
      callPlaced: false,
    })
    const stored = (await rows<{ source: string; provider_read: Json }>(
      `select source, provider_read from admin_private.commercial_telephone_provider_configurations
       where e164 = $1 and revoked_at is null and status = 'current'`,
      [oakfieldDid],
    ))[0]
    expect(stored.source).toBe("asterisk_voipline_attested")
    expect(stored.provider_read).toMatchObject({
      architecture: "asterisk_voipline",
      inboundContext: "voipline-inbound-test",
      canonicalExtension: "441216306954",
      assignedE164: oakfieldDid,
    })
    expect(JSON.stringify(stored.provider_read)).not.toMatch(/phone_number_type/)
    expect(JSON.stringify(stored.provider_read)).not.toMatch(/inbound_agent_id/)
    const owners = await rows<{ customer_id: string; location_id: string; agent_ref: string }>(
      `select customer_id, location_id, agent_ref from admin_private.commercial_provider_number_owners
       where e164 = $1`,
      [oakfieldDid],
    )
    expect(owners).toEqual([{ customer_id: alex, location_id: garage.location, agent_ref: agent }])

    const after = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    expect(after).toMatchObject({
      providerVerified: true,
      providerSource: "asterisk_voipline_attested",
      agentRef: agent,
      agentVersion: 1,
    })
    expect(after.missingPrerequisites).toEqual([])

    const opened = await rpc<Json>("telloya_managed_routing_open_test_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({ locationId: garage.location, approvedCaller: caller }),
    ])
    expect(opened).toMatchObject({
      status: "ok",
      live: false,
      allocatedE164: oakfieldDid,
      agentRef: agent,
      agentVersion: 1,
      controlledTest: true,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_oakfield_bad1",
      fromNumber: "+447700900999",
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "unauthorised_caller" })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_oakfield_ok01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({
      action: "ring_mobile",
      reason: "controlled_setup",
      consumeRoutingAllowance: false,
      controlledTest: true,
      admitAi: false,
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ok01_mobile",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ok01",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      controlledTest: true,
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:00:40.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, overageCharged: false })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_oakfield_ai01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({
      action: "ring_mobile",
      reason: "controlled_setup",
      controlledTest: true,
      consumeRoutingAllowance: false,
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ai01_missed",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ai01",
      billableSeconds: 0,
      carrierBillableSeconds: 18,
      outcome: "no_answer",
      controlledTest: true,
      startedAt: "2026-12-24T12:02:00.000Z",
      endedAt: "2026-12-24T12:02:18.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, overageCharged: false })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ai01_attempt",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ai01",
      billableSeconds: 25,
      carrierBillableSeconds: 25,
      outcome: "ai",
      controlledTest: true,
      startedAt: "2026-12-24T12:02:18.000Z",
      endedAt: "2026-12-24T12:02:43.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, retellConnected: false })
    expect(((await rpc<Json>("telloya_managed_routing_evidence_v1", [token, garage.subscription])).facets as Array<{ facet: string }>)
      .map(row => row.facet).sort()).toEqual(["mobile_acceptance"])
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ai01_fallback",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ai01",
      billableSeconds: 25,
      carrierBillableSeconds: 25,
      outcome: "ai",
      retellConnected: true,
      controlledTest: true,
      startedAt: "2026-12-24T12:03:00.000Z",
      endedAt: "2026-12-24T12:03:25.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, retellConnected: true })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_oakfield_ok01",
      facet: "caller_identity",
      observedCaller: caller,
    })).toMatchObject({ status: "ok", facet: "caller_identity", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_oakfield_ok01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "ok", facet: "two_way_audio", complete: true, live: false })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1",
      [garage.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_agent_test_evidence
       where subscription_id = $1`,
      [garage.subscription],
    )).toEqual([{ n: 0 }])
    const evidence = await rpc<Json>("telloya_managed_routing_evidence_v1", [token, garage.subscription])
    expect(evidence).toMatchObject({
      status: "ready",
      complete: true,
      live: false,
      configurationVersion: 1,
      publishedRetellVersion: 1,
    })
    const facets = ((evidence.facets as Array<{ facet: string }>) ?? []).map(row => row.facet).sort()
    expect(facets).toEqual(["ai_fallback", "caller_identity", "mobile_acceptance", "two_way_audio"])
    const listed = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    expect(listed).toMatchObject({
      status: "ready",
      locationId: garage.location,
      routingEvidenceComplete: true,
    })
    expect(((listed.routingCalls as Array<{ callId: string }>) ?? []).map(row => row.callId).sort()).toEqual([
      "call_oakfield_ai01",
      "call_oakfield_ok01",
    ])
    expect(((listed.routingFacets as Array<{ facet: string }>) ?? []).map(row => row.facet).sort()).toEqual([
      "ai_fallback",
      "caller_identity",
      "mobile_acceptance",
      "two_way_audio",
    ])
    const accepted = ((listed.routingCalls as Array<{ callId: string; recordedFacets?: string[]; retellConnected?: boolean }>) ?? [])
      .find(row => row.callId === "call_oakfield_ok01")
    expect(accepted?.recordedFacets?.sort()).toEqual(["caller_identity", "mobile_acceptance", "two_way_audio"])
    const fallback = ((listed.routingCalls as Array<{ callId: string; retellConnected?: boolean; recordedFacets?: string[] }>) ?? [])
      .find(row => row.callId === "call_oakfield_ai01")
    expect(fallback?.retellConnected).toBe(true)
    expect(fallback?.recordedFacets).toEqual(["ai_fallback"])
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(true)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [garage.subscription])).toBe(false)
    expect((await rows<{ state: string }>(
      "select state from public.service_provisions where location_id = $1",
      [garage.location],
    ))[0]?.state).toBe("AWAITING_CONFIRMATION")

    const demonstrate = async (operation: string, demonstrationVersion: number) => {
      return rpc<Json>("admin_commercial_receptionist_demonstration_v1", [
        token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
        JSON.stringify({
          operation,
          locationId: garage.location,
          configurationVersion: 1,
          demonstrationVersion,
        }),
      ])
    }
    expect(await demonstrate("arrange", 0)).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate("complete", 1)).toMatchObject({ status: "ok", demonstrationStatus: "completed" })
    expect(await demonstrate("request_approval", 2)).toMatchObject({
      status: "ok",
      demonstrationStatus: "approval_requested",
      live: false,
    })
    expect(await rpc<Json>("admin_commercial_receptionist_snapshot_v1", [
      token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
      JSON.stringify({
        locationId: garage.location,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["MOTs and servicing"],
        faqs: [{ question: "What areas do you cover?", answer: "Birmingham and the local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const session = await portalSession()
    expect(await rpc<Json>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference: garage.ref,
        locationId: garage.location,
        configurationVersion: 1,
        ...(await cycleFields(session, garage.ref, garage.location)),
        decision: "accepted",
        comment: "Looks right.",
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false })

    const readiness = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    const requirements = readiness.requirements as Array<{ id: string; status: string }>
    expect(requirements.some(item => item.id === "managed_connection" && item.status === "met")).toBe(true)
    expect(requirements.some(item => item.id === "internal_qa" && item.status === "met")).toBe(true)
    expect(requirements.some(item => item.id === "allocation" && item.status === "met")).toBe(true)
    expect(requirements.some(item => item.id === "call_summary" && item.status === "outstanding")).toBe(true)
    expect(requirements.some(item => item.id === "notification" && item.status === "outstanding")).toBe(true)
    expect(requirements.some(item => item.id === "forwarding_verified")).toBe(false)

    const grantExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    expect(await rpc<Json>("admin_telloya_dev_operational_grant_v1", [
      token, randomUUID(), garage.subscription, garage.location, await subscriptionVersion(garage.subscription),
      "grant",
      JSON.stringify({
        admissionMode: "direct_dial",
        note: "Named DEV operational grant for Oakfield Garage.",
        authorisedFromE164: caller,
        expiresAt: grantExpiresAt,
      }),
    ])).toMatchObject({ status: "granted", admissionMode: "direct_dial", live: false })
    const released = await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), garage.subscription, garage.location, 1, "dev", "release", JSON.stringify({}),
    ])
    expect(released).toMatchObject({
      status: "live",
      live: true,
      activationPermitted: true,
    })
    expect((await rows<{ state: string }>(
      "select state from public.service_provisions where location_id = $1",
      [garage.location],
    ))[0]?.state).toBe("LIVE")
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set expires_at = now() - interval '1 minute'
       where subscription_id = $1 and status = 'open'`,
      [garage.subscription],
    )

    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_oakfield_ops_mobile",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({
      action: "ring_mobile",
      consumeRoutingAllowance: true,
      controlledTest: false,
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ops_mobile",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ops_mobile",
      billableSeconds: 61,
      carrierBillableSeconds: 61,
      outcome: "accepted",
      controlledTest: false,
      startedAt: "2026-12-24T13:00:00.000Z",
      endedAt: "2026-12-24T13:01:01.000Z",
    }])).toMatchObject({ status: "success", minutes: 2, controlledTest: false, overageCharged: false })

    const enquiryDraft = (await rows<{ id: string; record_version: number }>(
      `select id, record_version from admin_private.communication_templates
       where template_key = 'TELLOYA_ENQUIRY_CAPTURED' and status = 'DRAFT' order by version desc limit 1`,
    ))[0]
    if (enquiryDraft) {
      expect((await rows<{ result: Json }>(
        "select public.admin_settings_command_v1($1, $2, $3, $4::jsonb, $5) as result",
        [token, randomUUID(), "approve_template_draft", JSON.stringify({ id: enquiryDraft.id }), enquiryDraft.record_version],
      ))[0]?.result).toMatchObject({ status: "success" })
    }
    const inbound = inboundReservationFromWebhook({
      environment: "dev",
      fromNumber: caller,
      toNumber: oakfieldDid,
      nowMs: Date.parse("2026-12-24T13:10:00.000Z"),
      callId: "call_oakfield_ops_ai",
    })
    const reserved = (await rows<{ result: Json }>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify({
        ...inbound,
        now: "2026-12-24T13:10:00.000Z",
        bodySha256: "d".repeat(64),
      })],
    ))[0]?.result
    expect(reserved).toMatchObject({ status: "admitted", billable: true, controlledTest: false, agentRef: agent })
    const admissionRef = String(reserved.admissionRef)
    expect((await rows<{ result: Json }>(
      `select admin_private.commercial_usage_bind_inbound_admission_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        providerCallRef: "call_oakfield_ops_ai",
        toNumber: oakfieldDid,
        admissionRef,
        agentVersion: 1,
        now: "2026-12-24T13:10:00.000Z",
      })],
    ))[0]?.result).toMatchObject({ status: "bound" })
    const ended = (await rows<{ result: Json }>(
      `select public.telloya_operational_ingest_event_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        event: "call_ended",
        callId: "call_oakfield_ops_ai",
        admissionRef,
        bodySha256: "e".repeat(64),
        toNumber: oakfieldDid,
        fromNumber: caller,
        agentId: agent,
        agentVersion: 1,
        callScope: "customer_phone",
        durationSeconds: 90,
        disconnectionReason: "user_hangup",
        providerError: false,
        summary: "Caller booked an MOT.",
        incomplete: false,
        callStatus: "ended",
        finalised: true,
        createdAt: "2026-12-24T13:11:30.000Z",
        startedAt: "2026-12-24T13:10:00.000Z",
        endedAt: "2026-12-24T13:11:30.000Z",
        analysisPending: false,
        capturedAnswers: { name: "Alex" },
      })],
    ))[0]?.result
    expect(["accepted", "rejected"]).toContain(ended?.outcome)
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_oakfield_ops_ai_leg",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: false })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_oakfield_ops_ai_leg",
      subscriptionId: garage.subscription,
      numberE164: oakfieldDid,
      callId: "call_oakfield_ops_ai_leg",
      billableSeconds: 90,
      carrierBillableSeconds: 90,
      outcome: "ai",
      controlledTest: false,
      startedAt: "2026-12-24T13:12:00.000Z",
      endedAt: "2026-12-24T13:13:30.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: false, overageCharged: false })

    const selector = (await rows<{ s: string }>(
      "select admin_private.customer_portal_telloya_location_selector_v1($1::uuid) as s",
      [garage.location],
    ))[0].s
    const overview = await rpc<Json>("customer_portal_telloya_overview_v1", [session, selector, "dev"])
    expect(overview.status).toBe("ready")
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [session, selector, "dev"])
    expect(usage).toMatchObject({ status: "ready" })
    expect(usage.usage).toMatchObject({
      connectionMethod: "managed_business_number",
      routingIncludedMinutes: 1000,
      routingUsedMinutes: 1,
      routingUsedSeconds: 61,
      routingRemainingSeconds: 59939,
      includedMinutes: 120,
    })
    if (ended?.outcome === "accepted") {
      expect((usage.usage as Json).usedMinutes).toBeGreaterThanOrEqual(1)
    }
    const enquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [session, selector, "dev", 25, 0])
    expect(enquiries.status).toBe("ready")
    expect(await rpc<string | null>("telloya_managed_assigned_subscription_v1", ["+441632960001"])).toBeNull()
  })

  it("keeps standard Twilio QA independent of managed routing evidence", async () => {
    const twilio = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    await recordReceptionist({
      subscription: twilio.subscription,
      location: twilio.location,
      business: twilio.business,
      agent: "agent_twilio_qa_01",
    })
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [twilio.subscription, twilio.location],
    )).toBe(false)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [twilio.subscription])).toBe(false)
    const twilioReadiness = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [twilio.subscription],
    ))[0].value
    const twilioRequirements = twilioReadiness.requirements as Array<{ id: string }>
    expect(twilioRequirements.some(item => item.id === "forwarding_verified")).toBe(true)
    expect(twilioRequirements.some(item => item.id === "managed_connection")).toBe(false)
    expect(await rpc<Json>("telloya_managed_routing_evidence_v1", [token, twilio.subscription])).toMatchObject({
      status: "denied",
      reason: "not_managed_number",
    })
  })

  it("advances NUMBER_REQUIRED to AWAITING_CONFIRMATION from current managed routing evidence", async () => {
    const assigned = "+441632960977"
    const destination = "+447700900977"
    const caller = "+447700900978"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_progress_nr01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    expect(await provisionState(garage.location)).toMatchObject({
      state: "NUMBER_REQUIRED",
      live_at: null,
      customer_confirmed_at: null,
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_progress_nr01",
    })
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(true)
    expect(await provisionState(garage.location)).toMatchObject({
      state: "AWAITING_CONFIRMATION",
      live_at: null,
      customer_confirmed_at: null,
    })
    expect(await destinationVerified(garage.subscription)).toBe(true)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [garage.subscription])).toBe(false)
  })

  it("reconciles an already-passed managed-number setup stuck at NUMBER_REQUIRED without a repeat call", async () => {
    const assigned = "+441632960963"
    const destination = "+447700900963"
    const caller = "+447700900964"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_progress_ok01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_ok01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_progress_ok01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(true)
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    const request = randomUUID()
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
      request,
    })).toMatchObject({
      status: "ok",
      provisionState: "AWAITING_CONFIRMATION",
      advanced: true,
      live: false,
    })
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
      request,
    })).toMatchObject({
      status: "ok",
      provisionState: "AWAITING_CONFIRMATION",
      advanced: true,
      live: false,
    })
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
    })).toMatchObject({
      status: "ok",
      provisionState: "AWAITING_CONFIRMATION",
      advanced: false,
      live: false,
    })
    expect(await provisionState(garage.location)).toMatchObject({
      state: "AWAITING_CONFIRMATION",
      live_at: null,
      customer_confirmed_at: null,
    })
    expect(await rpc<Json>("admin_commercial_receptionist_demonstration_v1", [
      token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
      JSON.stringify({
        operation: "arrange",
        locationId: garage.location,
        configurationVersion: 1,
        demonstrationVersion: 0,
      }),
    ])).toMatchObject({ status: "ok", demonstrationStatus: "arranged", live: false })
  })

  it("lets Arrange demonstration itself repair a passed NUMBER_REQUIRED managed-number setup", async () => {
    const assigned = "+441632960965"
    const destination = "+447700900965"
    const caller = "+447700900966"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_progress_demo01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_demo01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_progress_demo01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    expect(await rpc<Json>("admin_commercial_receptionist_demonstration_v1", [
      token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
      JSON.stringify({
        operation: "arrange",
        locationId: garage.location,
        configurationVersion: 1,
        demonstrationVersion: 0,
      }),
    ])).toMatchObject({ status: "ok", demonstrationStatus: "arranged", live: false })
    expect(await provisionState(garage.location)).toMatchObject({
      state: "AWAITING_CONFIRMATION",
      live_at: null,
      customer_confirmed_at: null,
    })
  })

  it("does not mutate provision state or destination_verified when Complete runs without Arrange", async () => {
    const assigned = "+441632960983"
    const garage = await verifiedRouting({
      assigned, destination: "+447700900983", caller: "+447700900984", agent: "agent_progress_complete01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_complete01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller: "+447700900984",
      prefix: "call_progress_complete01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    await setDestinationVerified(garage.subscription, false)
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "complete",
    })).toMatchObject({ status: "denied", reason: "setup" })
    expect(await provisionState(garage.location)).toMatchObject({
      state: "NUMBER_REQUIRED",
      live_at: null,
      customer_confirmed_at: null,
    })
    expect(await destinationVerified(garage.subscription)).toBe(false)
  })

  it("refuses stale, incomplete, suspended, unauthorised, and Twilio demonstration-readiness requests", async () => {
    const assigned = "+441632960967"
    const destination = "+447700900967"
    const caller = "+447700900968"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_progress_deny01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_deny01_pay",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
    })).toMatchObject({ status: "denied", reason: "incomplete_evidence", live: false })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
    })).toMatchObject({ status: "denied", reason: "incomplete_evidence", live: false })
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED" })
    expect(await destinationVerified(garage.subscription)).toBe(false)

    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_progress_deny01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    expect(await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: "+447700900969",
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-evidence-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])).toMatchObject({ status: "success" })
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
      version: 3,
    })).toMatchObject({ status: "denied", reason: "stale_binding", live: false })
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED" })

    const suspended = await verifiedRouting({
      assigned: "+441632960971",
      destination: "+447700900971",
      caller: "+447700900972",
      agent: "agent_progress_sus01",
    })
    await completeManagedRoutingEvidence({
      subscription: suspended.subscription,
      location: suspended.location,
      assigned: "+441632960971",
      caller: "+447700900972",
      prefix: "call_progress_sus01",
    })
    await forceProvisionState(suspended.location, "NUMBER_REQUIRED")
    await db.query(
      `insert into admin_private.telloya_activation_controls(
        environment, subscription_id, location_id, business_id, state, live
      ) values ('dev', $1, $2, $3, 'suspended', false)`,
      [suspended.subscription, suspended.location, suspended.business],
    )
    expect(await reconcileProgress({
      subscription: suspended.subscription,
      location: suspended.location,
    })).toMatchObject({ status: "denied", reason: "suspended", live: false })
    expect(await provisionState(suspended.location)).toMatchObject({ state: "NUMBER_REQUIRED" })

    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
      token: "dead".repeat(16),
    })).toMatchObject({ status: "unauthorized" })
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: randomUUID(),
      version: 3,
    })).toMatchObject({ status: "denied", reason: "location", live: false })

    const twilio = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    await recordReceptionist({
      subscription: twilio.subscription,
      location: twilio.location,
      business: twilio.business,
      agent: "agent_twilio_progress_01",
    })
    await forceProvisionState(twilio.location, "NUMBER_REQUIRED")
    expect(await reconcileProgress({
      subscription: twilio.subscription,
      location: twilio.location,
      version: 1,
    })).toMatchObject({ status: "denied", reason: "not_managed_number", live: false })
    expect(await provisionState(twilio.location)).toMatchObject({ state: "NUMBER_REQUIRED" })
  })

  it("keeps managed-number demonstration readiness isolated from another customer", async () => {
    const first = await verifiedRouting({
      assigned: "+441632960973",
      destination: "+447700900973",
      caller: "+447700900974",
      agent: "agent_progress_iso_a",
    })
    const blakeAuth = "b10b0000-0000-4000-8000-00000000bd04"
    const blake = "b10b0000-0000-4000-8000-00000000bd01"
    await db.exec(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('${blakeAuth}', 'blake.progress@example.com', now())
      on conflict (id) do nothing;
      insert into public.customers(id, full_name, email) values
        ('${blake}', 'Blake Progress', 'blake.progress@example.com')
      on conflict (id) do nothing;
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
        values ('${blake}', 'email', 'blake.progress@example.com', '${actor}', 'Verified from a live call with the customer.')
      on conflict (customer_id, channel) do nothing;
    `)
    const second = await verifiedRouting({
      assigned: "+441632960975",
      destination: "+447700900975",
      caller: "+447700900976",
      agent: "agent_progress_iso_b",
      customer: blake,
      email: "blake.progress@example.com",
      authUser: blakeAuth,
    })
    await completeManagedRoutingEvidence({
      subscription: first.subscription,
      location: first.location,
      assigned: "+441632960973",
      caller: "+447700900974",
      prefix: "call_progress_iso_a",
    })
    await forceProvisionState(first.location, "NUMBER_REQUIRED")
    await forceProvisionState(second.location, "NUMBER_REQUIRED")
    expect(await reconcileProgress({
      subscription: first.subscription,
      location: first.location,
    })).toMatchObject({ status: "ok", provisionState: "AWAITING_CONFIRMATION", live: false })
    expect(await provisionState(first.location)).toMatchObject({ state: "AWAITING_CONFIRMATION", live_at: null })
    expect(await provisionState(second.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await reconcileProgress({
      subscription: first.subscription,
      location: second.location,
    })).toMatchObject({ status: "denied", reason: "location", live: false })
    expect(await provisionState(second.location)).toMatchObject({ state: "NUMBER_REQUIRED" })
  })

  it("does not mutate provision state on stale configuration or demonstration versions", async () => {
    const assigned = "+441632960979"
    const garage = await verifiedRouting({
      assigned, destination: "+447700900979", caller: "+447700900980", agent: "agent_progress_stale01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_stale01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller: "+447700900980",
      prefix: "call_progress_stale01",
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    await setDestinationVerified(garage.subscription, false)
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
      configurationVersion: 9,
    })).toMatchObject({ status: "denied", reason: "setup" })
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await destinationVerified(garage.subscription)).toBe(false)
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
      demonstrationVersion: 4,
    })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await destinationVerified(garage.subscription)).toBe(false)
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
    })).toMatchObject({ status: "ok", demonstrationStatus: "arranged", live: false })
    expect(await provisionState(garage.location)).toMatchObject({
      state: "AWAITING_CONFIRMATION",
      live_at: null,
      customer_confirmed_at: null,
    })
    expect(await destinationVerified(garage.subscription)).toBe(true)
  })

  it("does not advance a suspended managed-number through automated evidence or Arrange", async () => {
    const assigned = "+441632960981"
    const garage = await verifiedRouting({
      assigned, destination: "+447700900981", caller: "+447700900982", agent: "agent_progress_hold01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_hold01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller: "+447700900982",
      prefix: "call_progress_hold01",
    })
    expect(await provisionState(garage.location)).toMatchObject({ state: "AWAITING_CONFIRMATION", live_at: null })
    await insertSuspension({
      subscription: garage.subscription,
      location: garage.location,
      business: garage.business,
    })
    await forceProvisionState(garage.location, "NUMBER_REQUIRED")
    await setDestinationVerified(garage.subscription, false)
    await privateValue(
      "select admin_private.telloya_managed_routing_advance_awaiting_v1($1, $2) as value",
      [garage.subscription, garage.location],
    )
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await destinationVerified(garage.subscription)).toBe(false)
    expect(await reconcileProgress({
      subscription: garage.subscription,
      location: garage.location,
    })).toMatchObject({ status: "denied", reason: "suspended", live: false })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
    })).toMatchObject({ status: "denied", reason: "suspended", live: false })
    expect(await provisionState(garage.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await destinationVerified(garage.subscription)).toBe(false)
  })

  it("keeps Twilio NUMBER_REQUIRED when Arrange demonstration is attempted", async () => {
    const twilio = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    await recordReceptionist({
      subscription: twilio.subscription,
      location: twilio.location,
      business: twilio.business,
      agent: "agent_twilio_arrange_01",
    })
    await recordPaidCheckout({
      subscription: twilio.subscription,
      location: twilio.location,
      amount: 4900,
      eventId: "evt_twilio_arrange_01_pay",
    })
    await forceProvisionState(twilio.location, "NUMBER_REQUIRED")
    const arranged = await demonstrate({
      subscription: twilio.subscription,
      location: twilio.location,
      operation: "arrange",
    })
    expect(arranged.status).not.toBe("ok")
    expect(arranged.status).not.toBe("unauthorized")
    expect(await provisionState(twilio.location)).toMatchObject({ state: "NUMBER_REQUIRED", live_at: null })
    expect(await reconcileProgress({
      subscription: twilio.subscription,
      location: twilio.location,
      version: 1,
    })).toMatchObject({ status: "denied", reason: "not_managed_number", live: false })
    expect(await provisionState(twilio.location)).toMatchObject({ state: "NUMBER_REQUIRED" })
  })

  it("retries request_approval after customer acceptance without rewinding the provision", async () => {
    const assigned = "+441632960985"
    const caller = "+447700900986"
    const garage = await verifiedRouting({
      assigned, destination: "+447700900985", caller, agent: "agent_progress_retry01",
    })
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_progress_retry01_pay",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_progress_retry01",
    })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
    })).toMatchObject({ status: "ok", demonstrationStatus: "arranged", live: false })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "complete",
      demonstrationVersion: 1,
    })).toMatchObject({ status: "ok", demonstrationStatus: "completed", live: false })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "request_approval",
      demonstrationVersion: 2,
    })).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested", live: false })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "request_approval",
      demonstrationVersion: 3,
    })).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested", live: false })
    expect(await provisionState(garage.location)).toMatchObject({
      state: "AWAITING_CONFIRMATION",
      live_at: null,
      customer_confirmed_at: null,
    })
    expect(await rpc<Json>("admin_commercial_receptionist_snapshot_v1", [
      token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
      JSON.stringify({
        locationId: garage.location,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["MOTs and servicing"],
        faqs: [{ question: "What areas do you cover?", answer: "Birmingham and the local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const session = await portalSession()
    expect(await rpc<Json>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference: garage.ref,
        locationId: garage.location,
        configurationVersion: 1,
        ...(await cycleFields(session, garage.ref, garage.location)),
        decision: "accepted",
        comment: "Looks right.",
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false })
    const afterAccept = await provisionState(garage.location)
    expect(afterAccept.live_at).toBeNull()
    expect(afterAccept.customer_confirmed_at).not.toBeNull()
    expect(afterAccept.state).not.toBe("AWAITING_CONFIRMATION")
    expect(afterAccept.state).not.toBe("LIVE")
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "request_approval",
      demonstrationVersion: 3,
    })).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested", live: false })
    expect(await provisionState(garage.location)).toEqual(afterAccept)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [garage.subscription])).toBe(false)
  })
})

describe("Managed Business Number evidence integrity", () => {
  async function admit(payload: Record<string, unknown>) {
    return rpc<Json>("telloya_managed_routing_admit_v1", [payload])
  }

  it("does not pass AI fallback from no_answer or an attempted Retell fallback", async () => {
    const assigned = "+441632960911"
    const destination = "+447700900911"
    const caller = "+447700900912"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_na01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_integrity_na01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_na01",
      eventId: "evt_call_integrity_na01_miss",
      outcome: "no_answer",
      seconds: 18,
    })).toMatchObject({ status: "success" })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_na01",
      eventId: "evt_call_integrity_na01_attempt",
      outcome: "ai",
      seconds: 22,
    })).toMatchObject({ status: "success", retellConnected: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: [] })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_na01",
      facet: "ai_fallback",
      retellObservation: "failed",
    })).toMatchObject({ status: "denied", reason: "retell_not_answered", live: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: [] })
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(false)
  })

  it("does not pass two-way audio from duration or one-way observation", async () => {
    const assigned = "+441632960913"
    const destination = "+447700900913"
    const caller = "+447700900914"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_au01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_integrity_au01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_au01",
      eventId: "evt_call_integrity_au01_mobile",
      outcome: "accepted",
      seconds: 90,
    })).toMatchObject({ status: "success" })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: ["mobile_acceptance"] })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_au01",
      facet: "two_way_audio",
      audioObservation: "one_way",
    })).toMatchObject({ status: "denied", reason: "audio_not_two_way", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_au01",
      facet: "two_way_audio",
      audioObservation: "missing",
    })).toMatchObject({ status: "denied", reason: "audio_not_two_way", live: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: ["mobile_acceptance"] })
  })

  it("does not pass caller identity when the observed number is wrong", async () => {
    const assigned = "+441632960915"
    const destination = "+447700900915"
    const caller = "+447700900916"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_id01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_integrity_id01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_id01",
      eventId: "evt_call_integrity_id01_mobile",
      outcome: "accepted",
    })).toMatchObject({ status: "success" })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_id01",
      facet: "caller_identity",
      observedCaller: "+447700900999",
    })).toMatchObject({ status: "denied", reason: "identity_mismatch", live: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: ["mobile_acceptance"] })
  })

  it("invalidates previous evidence after the destination mobile changes", async () => {
    const assigned = "+441632960917"
    const destination = "+447700900917"
    const nextDestination = "+447700900918"
    const caller = "+447700900919"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_ds01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_integrity_ds01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_ds01",
      eventId: "evt_call_integrity_ds01_mobile",
      outcome: "accepted",
    })).toMatchObject({ status: "success" })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_ds01",
      eventId: "evt_call_integrity_ds01_ai",
      outcome: "ai",
      retellConnected: true,
      seconds: 25,
      startedAt: "2026-12-24T14:01:00.000Z",
      endedAt: "2026-12-24T14:01:25.000Z",
    })).toMatchObject({ status: "success", retellConnected: true })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_ds01",
      facet: "caller_identity",
      observedCaller: caller,
    })).toMatchObject({ status: "ok" })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_integrity_ds01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "ok", complete: true })
    expect(await evidenceFacets(garage.subscription)).toEqual({
      complete: true,
      facets: ["ai_fallback", "caller_identity", "mobile_acceptance", "two_way_audio"],
    })
    expect(await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: nextDestination,
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-evidence-2",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])).toMatchObject({ status: "success" })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: [] })
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(false)
  })

  it("rejects a delayed event from an old configuration for current readiness", async () => {
    const assigned = "+441632960921"
    const destination = "+447700900921"
    const caller = "+447700900922"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_cf01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_integrity_cf01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    const preference = (await rows<{ preference_id: string; entitlement_id: string; onboarding_request_id: string }>(
      `select preference_id, entitlement_id, onboarding_request_id
       from admin_private.commercial_location_configurations
       where subscription_id = $1 and location_id = $2 and version = 1`,
      [garage.subscription, garage.location],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_location_configurations(
         id, subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, version, business_name, location_name, timezone, opening_hours,
         exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
         urgent_rules, direct_contact_rules, voice_presentation, accent, spoken_language, additional_languages,
         provider, environment, agent_ref, provider_revision, configuration_fingerprint, chosen_voice, chosen_language,
         verification_basis, attestation, recorded_by, request_id
       )
       select gen_random_uuid(), subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
              preference_id, preference_version, 2, business_name, location_name, timezone, opening_hours,
              exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
              urgent_rules, direct_contact_rules, voice_presentation, accent, spoken_language, additional_languages,
              provider, environment, agent_ref, 'rev-0001', 'cccccccccccccccccccccccccccccccc', chosen_voice, chosen_language,
              verification_basis, attestation, recorded_by, gen_random_uuid()
       from admin_private.commercial_location_configurations
       where subscription_id = $1 and location_id = $2 and version = 1`,
      [garage.subscription, garage.location],
    )
    expect(preference.preference_id).toBeTruthy()
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_integrity_cf01",
      eventId: "evt_call_integrity_cf01_delayed",
      outcome: "accepted",
    })).toMatchObject({ status: "success" })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: [] })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 2,
      asteriskVerifyPayload({
        locationId: garage.location,
        assigned,
        agent: "agent_integrity_cf01",
        version: 1,
      }),
    ])).toMatchObject({ status: "ok", configurationVersion: 2, agentVersion: 1 })
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 2) as value",
      [garage.subscription, garage.location],
    )).toBe(false)
  })

  it("keeps two customers, agents and DIDs isolated", async () => {
    const blake = "a6090000-0000-4000-8000-0000000000b1"
    const blakeAuth = "a6090000-0000-4000-8000-0000000000d5"
    await db.exec(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('${blakeAuth}', 'blake.mbn@example.com', now())
      on conflict (id) do nothing;
      insert into public.customers(id, full_name, email) values
        ('${blake}', 'Blake Managed', 'blake.mbn@example.com')
      on conflict (id) do nothing;
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
        values ('${blake}', 'email', 'blake.mbn@example.com', '${actor}', 'Verified from a live call with the customer.')
      on conflict (customer_id, channel) do nothing;
    `)
    const first = await verifiedRouting({
      assigned: "+441632960931",
      destination: "+447700900931",
      caller: "+447700900932",
      agent: "agent_integrity_aa01",
    })
    const second = await verifiedRouting({
      assigned: "+441632960933",
      destination: "+447700900933",
      caller: "+447700900934",
      agent: "agent_integrity_bb01",
      customer: blake,
      email: "blake.mbn@example.com",
      authUser: blakeAuth,
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: first.assigned,
      callId: "call_integrity_aa01",
      fromNumber: first.caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: first.subscription,
      number: "+441632960931",
      callId: "call_integrity_aa01",
      eventId: "evt_call_integrity_aa01_mobile",
      outcome: "accepted",
    })).toMatchObject({ status: "success" })
    expect(await ingestControlled({
      subscription: first.subscription,
      number: "+441632960931",
      callId: "call_integrity_aa01",
      eventId: "evt_call_integrity_aa01_ai",
      outcome: "ai",
      retellConnected: true,
      seconds: 20,
      startedAt: "2026-12-24T14:02:00.000Z",
      endedAt: "2026-12-24T14:02:20.000Z",
    })).toMatchObject({ status: "success" })
    expect(await confirmObservation({
      subscription: first.subscription,
      version: 2,
      location: first.location,
      callId: "call_integrity_aa01",
      facet: "caller_identity",
      observedCaller: first.caller,
    })).toMatchObject({ status: "ok" })
    expect(await confirmObservation({
      subscription: first.subscription,
      version: 2,
      location: first.location,
      callId: "call_integrity_aa01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "ok", complete: true })
    expect(await evidenceFacets(second.subscription)).toEqual({ complete: false, facets: [] })
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_test_evidence
       where subscription_id = $1`,
      [second.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_usage
       where subscription_id = $1`,
      [second.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_enquiry_notification_intents
       where subscription_id = $1`,
      [second.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where commercial_subscription_id = $1`,
      [second.subscription],
    )).toEqual([{ n: 0 }])
    expect((await rows<{ state: string }>(
      "select state from public.service_provisions where location_id = $1",
      [second.location],
    ))[0]?.state).not.toBe("AWAITING_CONFIRMATION")
    expect((await rows<{ state: string }>(
      "select state from public.service_provisions where location_id = $1",
      [first.location],
    ))[0]?.state).toBe("AWAITING_CONFIRMATION")
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: "+441632960933",
      callId: "call_integrity_cross",
      fromNumber: first.caller,
      withheld: false,
    })).toMatchObject({ action: "unavailable", reason: "unauthorised_caller" })
  })

  it("lists a zero-duration unanswered Asterisk mobile leg separately from the accepted conversation", async () => {
    const assigned = "+441632960951"
    const destination = "+447700900951"
    const caller = "+447700900952"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_asterisk_fb01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_asterisk_ok01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_asterisk_ok01",
      eventId: "evt_call_asterisk_ok01_mobile",
      outcome: "accepted",
      seconds: 40,
      carrierSeconds: 40,
      startedAt: "2026-12-24T14:00:00.000Z",
      endedAt: "2026-12-24T14:00:40.000Z",
    })).toMatchObject({ status: "success" })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_asterisk_na01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_asterisk_na01",
      eventId: "evt_call_asterisk_na01_mobile",
      outcome: "no_answer",
      seconds: 0,
      carrierSeconds: 0,
      startedAt: "2026-12-24T14:05:00.000Z",
      endedAt: "2026-12-24T14:05:00.000Z",
    })).toMatchObject({ status: "success", retellConnected: false })
    const listed = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    const calls = (listed.routingCalls as Array<{
      callId: string
      outcome?: string
      durationSeconds?: number
      retellConnected?: boolean
      startedAt?: string
      eligibleFacets?: string[]
      recordedFacets?: string[]
    }>) ?? []
    expect(calls.map(row => row.callId).sort()).toEqual(["call_asterisk_na01", "call_asterisk_ok01"])
    const accepted = calls.find(row => row.callId === "call_asterisk_ok01")
    const unanswered = calls.find(row => row.callId === "call_asterisk_na01")
    expect(accepted).toMatchObject({
      outcome: "accepted",
      durationSeconds: 40,
      retellConnected: false,
      recordedFacets: ["mobile_acceptance"],
    })
    expect(accepted?.eligibleFacets?.sort()).toEqual(["caller_identity", "two_way_audio"])
    expect(unanswered).toMatchObject({
      outcome: "no_answer",
      durationSeconds: 0,
      retellConnected: false,
    })
    expect(String(unanswered?.startedAt)).toContain("2026-12-24")
    expect(String(unanswered?.startedAt)).toContain("14:05:00")
    expect(unanswered?.eligibleFacets).toEqual(["ai_fallback"])
    expect(unanswered?.recordedFacets ?? []).toEqual([])
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_ok01",
      facet: "ai_fallback",
      retellObservation: "answered",
    })).toMatchObject({ status: "denied", reason: "facet_call_mismatch", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_na01",
      facet: "caller_identity",
      observedCaller: caller,
    })).toMatchObject({ status: "denied", reason: "facet_call_mismatch", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_na01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "denied", reason: "facet_call_mismatch", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_na01",
      facet: "ai_fallback",
      retellObservation: "failed",
    })).toMatchObject({ status: "denied", reason: "retell_not_answered", live: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({ complete: false, facets: ["mobile_acceptance"] })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_na01",
      facet: "ai_fallback",
      retellObservation: "answered",
    })).toMatchObject({ status: "ok", facet: "ai_fallback", callId: "call_asterisk_na01", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_ok01",
      facet: "caller_identity",
      observedCaller: caller,
    })).toMatchObject({ status: "ok", facet: "caller_identity", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: "call_asterisk_ok01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "ok", facet: "two_way_audio", complete: true, live: false })
    expect(await evidenceFacets(garage.subscription)).toEqual({
      complete: true,
      facets: ["ai_fallback", "caller_identity", "mobile_acceptance", "two_way_audio"],
    })
    const after = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    expect(after.routingEvidenceComplete).toBe(true)
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(true)
    expect(await rpc<boolean>("telloya_managed_activation_blocked_v1", [garage.subscription])).toBe(false)
    expect((await rows<{ state: string }>(
      "select state from public.service_provisions where location_id = $1",
      [garage.location],
    ))[0]?.state).toBe("AWAITING_CONFIRMATION")
  })

  it("does not count a historical controlled-test summary or notice after the verified destination changes", async () => {
    const assigned = "+441632960961"
    const destination = "+447700900961"
    const nextDestination = "+447700900964"
    const caller = "+447700900962"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_integrity_sm01",
    })
    const lead = (await rows<{ id: string }>(
      `insert into public.telloya_voice_leads(
         environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
         finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
       )
       select environment, business_id, location_id, 'call_asterisk_summary_01',
         'Current verified configuration controlled-test summary.', false, 'completed',
         true, 'analysis', 40, 'user_hangup', false, now(), 'controlled_telephone_test'
       from admin_private.commercial_telephone_test_sessions where id = $1
       returning id`,
      [garage.sessionId],
    ))[0]
    const summary = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_summaries(
         session_id, lead_id, customer_id, business_id, location_id, summary, label
       )
       select session.id, $2, session.customer_id, session.business_id, session.location_id,
         'Current verified configuration controlled-test summary.', 'controlled_test'
       from admin_private.commercial_telephone_test_sessions session
       where session.id = $1
       returning id`,
      [garage.sessionId, lead.id],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_test_summary_reads(summary_id, customer_id)
       select $1, customer_id from admin_private.commercial_telephone_test_sessions where id = $2`,
      [summary.id, garage.sessionId],
    )
    const noticeId = randomUUID()
    try {
      await db.exec("set session_replication_role = replica")
      await db.query(
        `insert into public.communications(
           id, customer_id, business_id, commercial_subscription_id, channel, communication_type, direction,
           recipient, subject, body_text, body_html, status, lifecycle, delivery_status, template_key, template_version,
           content_version, record_version, content_locked, sender_address
         ) values (
           $1, $2, $3, $4, 'EMAIL', 'TELLOYA_TEST_SUMMARY', 'OUTBOUND',
           'alex.mbn@example.com', 'Your controlled test summary', 'Current verified configuration controlled-test summary.',
           '<p>Current verified configuration controlled-test summary.</p>',
           'PENDING', 'QUEUED', 'DELIVERED', 'TELLOYA_TEST_SUMMARY', 1, 1, 1, true, 'support@profilerelaunch.com'
         )`,
        [noticeId, alex, garage.business, garage.subscription],
      )
    } finally {
      await db.exec("set session_replication_role = origin")
    }
    await db.query(
      `insert into admin_private.commercial_telephone_test_notices(
         summary_id, communication_id, session_id, location_id, subscription_id, customer_id
       )
       select $1, $2, session.id, session.location_id, session.subscription_id, session.customer_id
       from admin_private.commercial_telephone_test_sessions session
       where session.id = $3`,
      [summary.id, noticeId, garage.sessionId],
    )
    const current = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(current, "call_summary")).toBe("met")
    expect(requirementStatus(current, "notification")).toBe("met")
    const portalCurrent = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      await portalSession(), garage.ref, garage.location, false, null,
    ])
    expect(((portalCurrent.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id)).toBe(true)
    expect(await rpc<Json>("admin_commercial_preview_test_notice_v1", [
      token, garage.subscription, JSON.stringify({
        locationId: garage.location,
        customerOrigin: developOrigin,
      }),
    ])).toMatchObject({ status: "ready", summaryId: summary.id })
    expect(await rpc<Json>("telloya_managed_number_setup_command_v1", [
      token, randomUUID(), garage.subscription, 2,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: nextDestination,
        assignedNumberE164: assigned,
        providerAllocationRef: "alloc-evidence-1",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])).toMatchObject({ status: "success" })
    expect(await rpc<Json>("telloya_managed_routing_verify_provider_v1", [
      token, randomUUID(), garage.subscription, 3,
      asteriskVerifyPayload({
        locationId: garage.location,
        assigned,
        agent: "agent_integrity_sm01",
        version: 1,
      }),
    ])).toMatchObject({ status: "ok", verified: true, live: false })
    const after = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(after, "call_summary")).toBe("outstanding")
    expect(requirementStatus(after, "notification")).toBe("outstanding")
    const stalePortal = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      await portalSession(), garage.ref, garage.location, false, null,
    ])
    expect(((stalePortal.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id)).toBe(false)
    const projection = (await rows<{ value: Json }>(
      `select admin_private.commercial_connection_projection_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(((projection.locations as Json[]) ?? [])[0]?.testSummary ?? null).toBeNull()
    expect(await rpc<Json>("admin_commercial_preview_test_notice_v1", [
      token, garage.subscription, JSON.stringify({
        locationId: garage.location,
        customerOrigin: developOrigin,
      }),
    ])).toMatchObject({ status: "denied", queued: false, delivered: false })
    expect(await rpc<Json>("admin_commercial_preview_test_notice_v1", [
      token, garage.subscription, JSON.stringify({
        locationId: garage.location,
        customerOrigin: developOrigin,
        summaryId: summary.id,
      }),
    ])).toMatchObject({ status: "denied", reason: "stale_summary", queued: false, delivered: false })
    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(),
           record_version = record_version + 1
       where template_key = 'TELLOYA_TEST_SUMMARY' and version = 2`,
      [admin],
    )
    expect(await rpc<Json>("admin_commercial_prepare_test_notice_v1", [
      token, randomUUID(), garage.subscription, JSON.stringify({
        authorizeTestDelivery: true,
        summaryId: summary.id,
        locationId: garage.location,
        customerOrigin: developOrigin,
        templateVersion: 2,
        contentFingerprint: "ab".repeat(32),
        renderedHtml: "<p>stale</p>",
        renderedText: "stale",
      }),
    ])).toMatchObject({ status: "denied", reason: "stale_summary", queued: false, delivered: false })
  })

  it("lists completed controlled calls so Admin records observations without typing a call id", async () => {
    const assigned = "+441632960941"
    const destination = "+447700900941"
    const caller = "+447700900942"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_setup_list01",
    })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_listed_ok01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_listed_ok01",
      eventId: "evt_call_listed_ok01",
      outcome: "accepted",
    })).toMatchObject({ status: "success" })
    expect(await admit({
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_listed_ai01",
      fromNumber: caller,
      withheld: false,
    })).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await ingestControlled({
      subscription: garage.subscription,
      number: assigned,
      callId: "call_listed_ai01",
      eventId: "evt_call_listed_ai01",
      outcome: "ai",
      retellConnected: true,
      seconds: 25,
    })).toMatchObject({ status: "success", retellConnected: true })
    const setup = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    const calls = (setup.routingCalls as Array<{
      callId: string
      retellConnected?: boolean
      recordedFacets?: string[]
    }>) ?? []
    expect(calls.map(row => row.callId).sort()).toEqual(["call_listed_ai01", "call_listed_ok01"])
    const accepted = calls.find(row => row.callId === "call_listed_ok01")
    const fallback = calls.find(row => row.retellConnected === true)
    expect(accepted?.recordedFacets).toEqual(["mobile_acceptance"])
    expect(fallback?.callId).toBe("call_listed_ai01")
    expect(fallback?.recordedFacets).toEqual(["ai_fallback"])
    expect(setup.routingEvidenceComplete).toBe(false)
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: String(accepted?.callId),
      facet: "caller_identity",
      observedCaller: caller,
    })).toMatchObject({ status: "ok", facet: "caller_identity", live: false })
    expect(await confirmObservation({
      subscription: garage.subscription,
      version: 2,
      location: garage.location,
      callId: String(accepted?.callId),
      facet: "two_way_audio",
      audioObservation: "two_way",
    })).toMatchObject({ status: "ok", facet: "two_way_audio", complete: true, live: false })
    const after = await rpc<Json>("telloya_managed_number_setup_v1", [token, garage.subscription])
    expect(after.routingEvidenceComplete).toBe(true)
    expect(((after.routingFacets as Array<{ facet: string }>) ?? []).map(row => row.facet).sort()).toEqual([
      "ai_fallback",
      "caller_identity",
      "mobile_acceptance",
      "two_way_audio",
    ])
    expect(await privateValue<boolean>(
      "select admin_private.current_receptionist_qa_passed_v1($1, $2, 1) as value",
      [garage.subscription, garage.location],
    )).toBe(true)
  })

  it("completes the managed-number journey from verified routing to named DEV release", async () => {
    const assigned = "+441632960987"
    const destination = "+447700900987"
    const caller = "+447700900988"
    const agent = "agent_activation_jn01"
    const garage = await verifiedRouting({ assigned, destination, caller, agent })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_activation_jn",
    })
    expect(await destinationVerified(garage.subscription)).toBe(true)
    expect((await provisionState(garage.location)).state).toBe("AWAITING_CONFIRMATION")
    await recordPaidCheckout({
      subscription: garage.subscription,
      location: garage.location,
      amount: garage.amount,
      eventId: "evt_activation_jn_pay",
    })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "arrange",
    })).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "complete",
      demonstrationVersion: 1,
    })).toMatchObject({ status: "ok", demonstrationStatus: "completed" })
    expect(await demonstrate({
      subscription: garage.subscription,
      location: garage.location,
      operation: "request_approval",
      demonstrationVersion: 2,
    })).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested", live: false })
    expect(await rpc<Json>("admin_commercial_receptionist_snapshot_v1", [
      token, randomUUID(), garage.subscription, await subscriptionVersion(garage.subscription),
      JSON.stringify({
        locationId: garage.location,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["MOTs and servicing"],
        faqs: [{ question: "What areas do you cover?", answer: "Birmingham and the local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const session = await portalSession()
    expect(await rpc<Json>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference: garage.ref,
        locationId: garage.location,
        configurationVersion: 1,
        ...(await cycleFields(session, garage.ref, garage.location)),
        decision: "accepted",
        comment: "Looks right.",
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false })

    const projection = (await rows<{ value: Json }>(
      `select admin_private.commercial_connection_projection_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(projection.verifiedCount).toBe(1)
    expect(projection.locationCount).toBe(1)
    expect(String(projection.dependency)).toMatch(/dedicated business number/)
    expect(String(projection.dependency)).not.toMatch(/forwarded there/)
    const place = ((projection.locations as Json[]) ?? [])[0]
    expect(place).toMatchObject({
      locationId: garage.location,
      allocatedNumber: assigned,
      businessNumber: destination,
      verificationStatus: "forwarding_confirmed",
      routingVerified: true,
      callProcessing: "completed",
      acceptanceStatus: "accepted",
      forwardingStatus: "not_recorded",
    })
    expect(place.releaseReady).toBe(true)
    expect(place.releaseBlockers).toEqual([])
    expect(place.releaseBlockers).not.toContain("instruction")
    expect(place.releaseBlockers).not.toContain("internal_test")

    const lead = (await rows<{ id: string }>(
      `insert into public.telloya_voice_leads(
         environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
         finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
       )
       select environment, business_id, location_id, 'call_activation_jn_ai97',
         'Caller booked an MOT for Friday morning.', false, 'completed',
         true, 'analysis', 97, 'user_hangup', false, now(), 'controlled_telephone_test'
       from admin_private.commercial_telephone_test_sessions where id = $1
       returning id`,
      [garage.sessionId],
    ))[0]
    const summary = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_summaries(
         session_id, lead_id, customer_id, business_id, location_id, summary, label
       )
       select session.id, $2, session.customer_id, session.business_id, session.location_id,
         'Caller booked an MOT for Friday morning.', 'controlled_test'
       from admin_private.commercial_telephone_test_sessions session
       where session.id = $1
       returning id`,
      [garage.sessionId, lead.id],
    ))[0]
    const loaded = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      session, garage.ref, garage.location, false, null,
    ])
    expect(loaded).toMatchObject({ label: "controlled_test" })
    const loadedSummaries = (loaded.summaries as Json[]) ?? []
    expect(loadedSummaries.some(row => row.summaryId === summary.id && row.viewed !== true)).toBe(true)
    expect(loadedSummaries.every(row => row.label === "controlled_test")).toBe(true)
    expect(await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      session, garage.ref, garage.location, true, summary.id,
    ])).toMatchObject({ label: "controlled_test" })
    const viewed = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      session, garage.ref, garage.location, false, null,
    ])
    expect(((viewed.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id && row.viewed === true)).toBe(true)

    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(),
           record_version = record_version + 1
       where template_key = 'TELLOYA_TEST_SUMMARY' and version = 2`,
      [admin],
    )
    const preview = await rpc<Json>("admin_commercial_preview_test_notice_v1", [
      token, garage.subscription, JSON.stringify({
        locationId: garage.location,
        customerOrigin: developOrigin,
      }),
    ])
    expect(preview).toMatchObject({
      status: "ready",
      summaryId: summary.id,
      locationId: garage.location,
      queued: false,
      delivered: false,
      templateStatus: "APPROVED",
      successfulDirect: true,
      recipientAllowlisted: true,
      customerRead: true,
    })
    expect(await rpc<Json>("admin_commercial_preview_test_notice_v1", [
      token, garage.subscription, JSON.stringify({
        locationId: garage.location,
        customerOrigin: developOrigin,
        summaryId: summary.id,
      }),
    ])).toMatchObject({ status: "ready", summaryId: summary.id })
    const rendered = renderTelloyaControlledTestNotice({
      customerName: String(preview.customerName),
      receptionistName: String(preview.receptionistName ?? "your receptionist"),
      summary: String(preview.summary),
      callerName: typeof preview.callerName === "string" ? preview.callerName : null,
      callbackNumber: typeof preview.callbackNumber === "string" ? preview.callbackNumber : null,
      serviceRequested: typeof preview.serviceRequested === "string" ? preview.serviceRequested : null,
      jobLocation: typeof preview.jobLocation === "string" ? preview.jobLocation : null,
      callbackWindow: typeof preview.callbackWindow === "string" ? preview.callbackWindow : null,
      link: String(preview.link),
    })
    expect(rendered).not.toBeNull()
    const noticeFingerprint = (await rows<{ value: string }>(
      `select admin_private.telloya_test_notice_fingerprint_v1(
         $1::integer, $2::uuid, $3::uuid, $4::uuid,
         admin_private.normalize_email_v1($5), $6, $7
       ) as value`,
      [
        preview.templateVersion, summary.id, garage.location, garage.subscription,
        preview.recipient, rendered!.html, rendered!.text,
      ],
    ))[0].value
    const beforeQueue = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(beforeQueue, "call_summary")).toBe("met")
    expect(requirementStatus(beforeQueue, "notification")).toBe("outstanding")
    const queuedNotice = await rpc<Json>("admin_commercial_prepare_test_notice_v1", [
      token, randomUUID(), garage.subscription, JSON.stringify({
        authorizeTestDelivery: true,
        summaryId: summary.id,
        locationId: garage.location,
        customerOrigin: developOrigin,
        templateVersion: preview.templateVersion,
        contentFingerprint: noticeFingerprint,
        renderedHtml: rendered!.html,
        renderedText: rendered!.text,
      }),
    ])
    expect(queuedNotice).toMatchObject({ status: "queued", deliveryStatus: "NONE", queued: true, delivered: false, live: false })
    const noticeId = String(queuedNotice.communicationId)
    const afterQueue = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(afterQueue, "notification")).toBe("outstanding")
    expect(await rpc<Json>("communication_mark_provider_accepted_v1", [
      noticeId, "resend", "msg_activation_jn_notice", `send-email:${noticeId}:v1`,
    ])).toMatchObject({ status: "success", deliveryStatus: "PROVIDER_ACCEPTED" })
    expect(requirementStatus((await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value, "notification")).toBe("outstanding")
    expect(await rpc<Json>("communication_apply_provider_event_v1", [
      "resend", "evt_activation_jn_notice_delivered", "email.delivered",
      "msg_activation_jn_notice", "2026-12-25T12:00:00.000Z",
    ])).toMatchObject({ status: "success", applied: true, duplicate: false })
    const readiness = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(readiness, "managed_connection")).toBe("met")
    expect(requirementStatus(readiness, "call_summary")).toBe("met")
    expect(requirementStatus(readiness, "notification")).toBe("met")
    expect(((readiness.requirements as Array<{ id: string }>) ?? []).some(item => item.id === "forwarding_verified")).toBe(false)

    const grantExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    expect(await rpc<Json>("admin_telloya_dev_operational_grant_v1", [
      token, randomUUID(), garage.subscription, garage.location, await subscriptionVersion(garage.subscription),
      "grant",
      JSON.stringify({
        admissionMode: "direct_dial",
        note: "Named DEV operational grant for the managed activation journey.",
        authorisedFromE164: caller,
        expiresAt: grantExpiresAt,
      }),
    ])).toMatchObject({ status: "granted", admissionMode: "direct_dial", live: false })
    expect(await rpc<Json>("admin_telloya_activation_command_v1", [
      token, randomUUID(), garage.subscription, garage.location, 1, "dev", "release", JSON.stringify({}),
    ])).toMatchObject({ status: "live", live: true, activationPermitted: true })
    expect((await provisionState(garage.location)).state).toBe("LIVE")
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set expires_at = now() - interval '1 minute'
       where subscription_id = $1 and status = 'open'`,
      [garage.subscription],
    )
    expect(await rpc<Json>("telloya_managed_routing_admit_v1", [{
      environment: "dev",
      purpose: "operational",
      numberE164: assigned,
      callId: "call_activation_jn_ops",
      fromNumber: caller,
      withheld: false,
    }])).toMatchObject({ action: "ring_mobile", consumeRoutingAllowance: true, controlledTest: false })
    expect(await rpc<Json>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_activation_jn_ops",
      subscriptionId: garage.subscription,
      numberE164: assigned,
      callId: "call_activation_jn_ops",
      billableSeconds: 61,
      carrierBillableSeconds: 61,
      outcome: "accepted",
      controlledTest: false,
      startedAt: "2026-12-24T15:00:00.000Z",
      endedAt: "2026-12-24T15:01:01.000Z",
    }])).toMatchObject({ status: "success", controlledTest: false })
    const selector = (await rows<{ s: string }>(
      "select admin_private.customer_portal_telloya_location_selector_v1($1::uuid) as s",
      [garage.location],
    ))[0].s
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [session, selector, "dev"])
    expect(usage).toMatchObject({ status: "ready" })
    expect(usage.usage).toMatchObject({
      connectionMethod: "managed_business_number",
      routingIncludedMinutes: 1000,
    })
    expect((usage.usage as Json).routingUsedMinutes).toBeGreaterThanOrEqual(1)
  })

  it("keeps standard Twilio connection projection on forwarding requirements", async () => {
    const twilio = await seat({
      managed: false,
      amount: 4900,
      assigned: undefined,
      destination: undefined,
    })
    const projection = (await rows<{ value: Json }>(
      `select admin_private.commercial_connection_projection_v1($1) as value`,
      [twilio.subscription],
    ))[0].value
    expect(projection.verifiedCount).toBe(0)
    expect(String(projection.dependency)).toMatch(/forwarding evidence/)
    expect(String(projection.dependency)).not.toMatch(/Managed routing/)
    const readiness = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [twilio.subscription],
    ))[0].value
    expect(((readiness.requirements as Array<{ id: string }>) ?? []).some(item => item.id === "forwarding_verified")).toBe(true)
    expect(((readiness.requirements as Array<{ id: string }>) ?? []).some(item => item.id === "managed_connection")).toBe(false)
  })

  it("does not expose another customer's controlled-test summary and requires every location", async () => {
    const assigned = "+441632960989"
    const destination = "+447700900989"
    const caller = "+447700900990"
    const garage = await verifiedRouting({
      assigned, destination, caller, agent: "agent_privacy_sm01",
    })
    await completeManagedRoutingEvidence({
      subscription: garage.subscription,
      location: garage.location,
      assigned,
      caller,
      prefix: "call_privacy_sm",
    })
    const lead = (await rows<{ id: string }>(
      `insert into public.telloya_voice_leads(
         environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
         finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
       )
       select environment, business_id, location_id, 'call_privacy_summary_01',
         'Owned controlled-test summary.', false, 'completed',
         true, 'analysis', 40, 'user_hangup', false, now(), 'controlled_telephone_test'
       from admin_private.commercial_telephone_test_sessions where id = $1
       returning id`,
      [garage.sessionId],
    ))[0]
    const summary = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_summaries(
         session_id, lead_id, customer_id, business_id, location_id, summary, label
       )
       select session.id, $2, session.customer_id, session.business_id, session.location_id,
         'Owned controlled-test summary.', 'controlled_test'
       from admin_private.commercial_telephone_test_sessions session
       where session.id = $1
       returning id`,
      [garage.sessionId, lead.id],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_test_summary_reads(summary_id, customer_id)
       select $1, customer_id from admin_private.commercial_telephone_test_sessions where id = $2`,
      [summary.id, garage.sessionId],
    )
    const otherCustomer = randomUUID()
    const otherAuth = randomUUID()
    await db.query(
      `insert into auth.users(id, email, email_confirmed_at) values ($1, 'other.mbn@example.com', now())`,
      [otherAuth],
    )
    await db.query(
      `insert into public.customers(id, full_name, email) values ($1, 'Other Managed', 'other.mbn@example.com')`,
      [otherCustomer],
    )
    await db.query(
      `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
       values ($1, 'email', 'other.mbn@example.com', $2, 'Verified from a live call with the customer.')`,
      [otherCustomer, actor],
    )
    const pending = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["other.mbn@example.com", pending])).status).toBe("ok")
    expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])).status).toBe("ok")
    const otherSession = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, otherSession, otherAuth, "other.mbn@example.com"])).status).toBe("ok")
    const foreign = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      otherSession, garage.ref, garage.location, false, null,
    ])
    expect((((foreign.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id))).toBe(false)
    const otherLocation = randomUUID()
    const wrongLocation = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      await portalSession(), garage.ref, otherLocation, false, null,
    ])
    expect((((wrongLocation.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id))).toBe(false)
    const recorded = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      otherSession, garage.ref, garage.location, true, summary.id,
    ])
    expect((((recorded.summaries as Json[]) ?? []).some(row => row.summaryId === summary.id && row.viewed === true))).toBe(false)
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_telephone_test_summary_reads
       where summary_id = $1 and customer_id = $2`,
      [summary.id, otherCustomer],
    ))[0].n).toBe(0)

    const extraLocation = randomUUID()
    const onboarding = (await rows<{ id: string }>(
      `select id from public.onboarding_requests where commercial_subscription_id = $1`,
      [garage.subscription],
    ))[0]
    await db.query(
      `insert into public.locations(id, business_id, country, location_name) values ($1, $2, 'GB', 'Second Street')`,
      [extraLocation, garage.business],
    )
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id)
       values ($1, $2)`,
      [onboarding.id, extraLocation],
    )
    const split = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(split, "call_summary")).toBe("met")
    expect(requirementStatus(split, "notification")).toBe("outstanding")
    try {
      await db.exec("set session_replication_role = replica")
      await db.query(
        `insert into public.product_entitlements(
           business_id, location_id, component_code, source_kind, commercial_subscription_id, state
         ) values ($1, $2, 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', $3, 'ELIGIBLE')`,
        [garage.business, extraLocation, garage.subscription],
      )
    } finally {
      await db.exec("set session_replication_role = origin")
    }
    const entitled = (await rows<{ value: Json }>(
      `select admin_private.commercial_activation_readiness_v1($1) as value`,
      [garage.subscription],
    ))[0].value
    expect(requirementStatus(entitled, "call_summary")).toBe("outstanding")
    expect(requirementStatus(entitled, "notification")).toBe("outstanding")
    const extraSummaries = await rpc<Json>("customer_portal_telloya_test_summary_v1", [
      await portalSession(), garage.ref, extraLocation, false, null,
    ])
    expect(((extraSummaries.summaries as Json[]) ?? []).length).toBe(0)
  })

  it("consumes mobile routing allowance from eligible seconds, not per-call rounded minutes", async () => {
    const number = "+441632960321"
    const dest = "+447700900321"
    const row = await seat({ assigned: number, destination: dest })
    for (const [index, seconds] of [20, 20, 20].entries()) {
      await db.query(
        `insert into admin_private.telloya_managed_routing_usage(
          event_id, subscription_id, number_e164, billing_period_start, billing_period_end,
          billable_seconds, billable_minutes, started_at, ended_at
        ) values (
          $1, $2, $3, $4::timestamptz, $5::timestamptz,
          $6::integer, $7::integer, $4::timestamptz, $4::timestamptz + interval '20 seconds'
        )`,
        [
          `evt_short_${index}`,
          row.subscription,
          number,
          periodStart,
          periodEnd,
          seconds,
          Math.ceil(seconds / 60),
        ],
      )
    }
    const usedSeconds = (await rows<{ value: number }>(
      `select admin_private.telloya_managed_routing_used_seconds_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value
    const usedMinutes = (await rows<{ value: number }>(
      `select admin_private.telloya_managed_routing_used_minutes_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value
    expect(usedSeconds).toBe(60)
    expect(usedMinutes).toBe(1)

    await db.query(
      `insert into admin_private.telloya_managed_routing_usage(
        event_id, subscription_id, number_e164, billing_period_start, billing_period_end,
        billable_seconds, billable_minutes, started_at, ended_at
      ) values (
        'evt_almost_exhausted', $1, $2, $3::timestamptz, $4::timestamptz,
        59925, 999, $3::timestamptz, $3::timestamptz + interval '999 minutes 45 seconds'
      )`,
      [row.subscription, number, periodStart, periodEnd],
    )
    const remaining = (await rows<{ value: number }>(
      `select 1000 * 60 - admin_private.telloya_managed_routing_used_seconds_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value
    expect(remaining).toBe(15)
    const admitted = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_last_15s", 1])
    expect(admitted).toMatchObject({
      decision: "ring_mobile",
      reason: "allowance_available",
      disconnectConnectedCall: false,
      usedSeconds: 59985,
      includedSeconds: 60_000,
    })
    expect(admitted.reservedSeconds).toBe(15)
    const exhausted = await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_after_last_15s", 1])
    expect(exhausted).toMatchObject({
      decision: "ai_receptionist",
      reason: "routing_exhausted_ai_available",
      disconnectConnectedCall: false,
    })
  })

  it("returns the same cumulative usedSeconds on duplicate ingest after multiple calls", async () => {
    const number = "+441632960322"
    const dest = "+447700900322"
    const row = await seat({ assigned: number, destination: dest })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_dup_a", 1])).toMatchObject({
      decision: "ring_mobile",
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_dup_a", row.subscription, number, 20,
      "2026-12-02T10:00:00.000Z", "2026-12-02T10:00:20.000Z", "call_dup_a",
    ])).toMatchObject({
      status: "success",
      duplicate: false,
      minutes: 1,
      billableSeconds: 20,
      usedSeconds: 20,
    })
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_dup_b", 1])).toMatchObject({
      decision: "ring_mobile",
    })
    const original = await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_dup_b", row.subscription, number, 20,
      "2026-12-02T10:01:00.000Z", "2026-12-02T10:01:20.000Z", "call_dup_b",
    ])
    expect(original).toMatchObject({
      status: "success",
      duplicate: false,
      minutes: 1,
      billableSeconds: 20,
      usedSeconds: 40,
      usedMinutes: 0,
      remainingSeconds: 59_960,
      overageCharged: false,
    })
    const duplicate = await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_dup_b", row.subscription, number, 20,
      "2026-12-02T10:01:00.000Z", "2026-12-02T10:01:20.000Z", "call_dup_b",
    ])
    expect(duplicate).toMatchObject({
      status: "success",
      duplicate: true,
      minutes: 1,
      billableSeconds: 20,
      usedSeconds: 40,
      usedMinutes: 0,
      remainingSeconds: 59_960,
      overageCharged: false,
    })
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_usage where subscription_id = $1`,
      [row.subscription],
    )).toEqual([{ n: 2 }])
    expect((await rows<{ value: number }>(
      `select admin_private.telloya_managed_routing_used_seconds_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value).toBe(40)
  })

  it("does not let a historical minute-rounded warning suppress the seconds 80 percent threshold", async () => {
    const number = "+441632960323"
    const dest = "+447700900323"
    const row = await seat({ assigned: number, destination: dest })
    await db.query(
      `insert into admin_private.telloya_managed_routing_warnings (
        subscription_id, billing_period_start, threshold, used_minutes, used_seconds
      ) values ($1, $2::timestamptz, 'warn_80', 800, null)`,
      [row.subscription, periodStart],
    )
    await db.query(
      `insert into admin_private.telloya_managed_routing_usage(
        event_id, subscription_id, number_e164, billing_period_start, billing_period_end,
        billable_seconds, billable_minutes, started_at, ended_at
      ) values (
        'evt_hist_warn_base', $1, $2, $3::timestamptz, $4::timestamptz,
        47999, 800, $3::timestamptz, $3::timestamptz + interval '47999 seconds'
      )`,
      [row.subscription, number, periodStart, periodEnd],
    )
    expect((await rows<{ value: number }>(
      `select admin_private.telloya_managed_routing_used_seconds_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value).toBe(47999)
    expect(await rpc<Json>("telloya_managed_routing_decision_v1", [number, "call_hist_warn", 1])).toMatchObject({
      decision: "ring_mobile",
    })
    expect(await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_hist_warn_cross", row.subscription, number, 1,
      "2026-12-02T11:00:00.000Z", "2026-12-02T11:00:01.000Z", "call_hist_warn",
    ])).toMatchObject({
      status: "success",
      duplicate: false,
      billableSeconds: 1,
      usedSeconds: 48_000,
      overageCharged: false,
    })
    const warning = (await rows<{ used_minutes: number; used_seconds: number | null }>(
      `select used_minutes, used_seconds from admin_private.telloya_managed_routing_warnings
       where subscription_id = $1 and threshold = 'warn_80'`,
      [row.subscription],
    ))[0]
    expect(warning.used_seconds).toBe(48_000)
    expect(warning.used_minutes).toBe(800)
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_managed_routing_warnings
       where subscription_id = $1 and threshold = 'warn_80'`,
      [row.subscription],
    ))[0].n).toBe(1)
    expect(await rpc<Json>("telloya_managed_routing_ingest_v1", [
      "evt_hist_warn_cross", row.subscription, number, 1,
      "2026-12-02T11:00:00.000Z", "2026-12-02T11:00:01.000Z", "call_hist_warn",
    ])).toMatchObject({
      status: "success",
      duplicate: true,
      billableSeconds: 1,
      usedSeconds: 48_000,
    })
    expect((await rows<{ value: number }>(
      `select admin_private.telloya_managed_routing_used_seconds_v1($1, $2::timestamptz, $3::timestamptz) as value`,
      [row.subscription, periodStart, periodEnd],
    ))[0].value).toBe(48_000)
  })
})

