/**
 * Local PGlite security evidence for Telloya workspace reads (#545).
 * Applies the repository migration chain through migrationHead.
 * Does not connect to hosted DEV or Production.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"

const db = new PGlite()

const alex = "a545d000-0000-4000-8000-0000000000a1"
const sam = "a545d000-0000-4000-8000-0000000000b2"
const alexAuth = "a545d000-0000-4000-8000-0000000000d4"
const samAuth = "a545d000-0000-4000-8000-0000000000e5"
const actor = "a545d000-0000-4000-8000-0000000000f6"
const bakery = "a545d000-0000-4000-8000-000000000011"
const yard = "a545d000-0000-4000-8000-000000000012"
const high = "a545d000-0000-4000-8000-000000000021"
const dock = "a545d000-0000-4000-8000-000000000022"
const yardLoc = "a545d000-0000-4000-8000-000000000023"
const telloyaPlan = "a545d000-0000-4000-8000-000000000031"
const agreementId = "a545d000-0000-4000-8000-000000000041"
const conditionsId = "a545d000-0000-4000-8000-000000000042"
const stripeCustomer = "cus_PortalMustNotShow545"
const stripeSubscription = "sub_PortalMustNotShow545"
const binding = "bindPortalMustNotShow545"
const testCall = "callPortalMustNotShow545"
const providerEvent = "evt_PortalMustNotShow545"
const ENV = "dev"
const PERIOD_START = "2026-11-01T00:00:00.000Z"
const PERIOD_END = "2027-01-01T00:00:00.000Z"

type Json = Record<string, unknown>

let alexSession = ""
let samSession = ""

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function token() {
  return randomBytes(32).toString("hex")
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

let publicRefSeq = 0
function nextPublicRef() {
  publicRefSeq += 1
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  let suffix = ""
  let value = publicRefSeq
  for (let index = 0; index < 6; index += 1) {
    suffix = alphabet[value % alphabet.length] + suffix
    value = Math.floor(value / alphabet.length) + index + 1
  }
  return `VC-26-${suffix}`
}

async function locationSelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_location_selector_v1($1::uuid) as s",
    [id],
  ))[0].s
}

async function enquirySelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_enquiry_selector_v1($1::uuid) as s",
    [id],
  ))[0].s
}

async function callSelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_call_selector_v1($1::uuid) as s",
    [id],
  ))[0].s
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(token())
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(`login did not start: ${started.status}`)
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${confirmed.status}`)
  const sessionHash = hash(token())
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function canExecute(role: string, signature: string) {
  return (await rows<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, signature]))[0].ok
}

async function expectUnauthorizedWorkspace(session: string, locationSelector: string, enquirySel?: string) {
  expect(await rpc<Json>("customer_portal_telloya_overview_v1", [session, locationSelector, ENV]))
    .toEqual({ status: "unauthorized" })
  expect(await rpc<Json>("customer_portal_telloya_calls_v1", [session, locationSelector, ENV, 25, 0]))
    .toEqual({ status: "unauthorized" })
  expect(await rpc<Json>("customer_portal_telloya_enquiries_v1", [session, locationSelector, ENV, 25, 0]))
    .toEqual({ status: "unauthorized" })
  expect(await rpc<Json>("customer_portal_telloya_usage_v1", [session, locationSelector, ENV]))
    .toEqual({ status: "unauthorized" })
  if (enquirySel) {
    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [session, enquirySel, ENV]))
      .toEqual({ status: "unauthorized" })
  }
}

async function locationStatuses(customerId: string, locationId: string, selector: string) {
  const owned = await rows<{ raw_status: string; service_status: string }>(
    `select raw_status, service_status
       from admin_private.customer_portal_telloya_authorized_locations_v1($1)
      where location_id = $2`,
    [customerId, locationId],
  )
  const resolved = await rows<{ raw_status: string; service_status: string }>(
    `select raw_status, service_status
       from admin_private.customer_portal_telloya_resolve_location_v1($1, $2)`,
    [customerId, selector],
  )
  return { owned: owned[0], resolved: resolved[0] }
}

async function seedHistoricalActivity(options: {
  subscriptionId: string
  callRef: string
  callerName: string
  locationId?: string
  businessId?: string
}) {
  const locationId = options.locationId ?? high
  const businessId = options.businessId ?? bakery
  await usageEvent({
    environment: ENV,
    providerCallRef: options.callRef,
    subscriptionId: options.subscriptionId,
    businessId,
    locationId,
    durationSeconds: 90,
  })
  return lead({
    environment: ENV,
    businessId,
    locationId,
    providerCallRef: options.callRef,
    callerName: options.callerName,
  })
}

function assertNoSecrets(payload: unknown) {
  const serialised = JSON.stringify(payload)
  expect(serialised).not.toContain("provider_call_ref")
  expect(serialised).not.toContain(stripeCustomer)
  expect(serialised).not.toContain(stripeSubscription)
  expect(serialised).not.toContain(binding)
  expect(serialised).not.toContain(testCall)
  expect(serialised).not.toContain(providerEvent)
  expect(serialised).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  for (const match of serialised.matchAll(/"(selector|selectedLocationSelector)"\s*:\s*"([^"]+)"/g)) {
    expect(match[2]).toMatch(/^t[lec]-[0-9a-f]{64}$/)
  }
}

async function allowLive() {
  await db.exec("alter table public.service_provisions disable trigger service_provisions_guard")
  await db.exec(`
    do $$
    begin
      if exists (
        select 1 from pg_constraint
        where conname = 'service_provisions_live_closed'
      ) then
        alter table public.service_provisions drop constraint service_provisions_live_closed;
      end if;
    end $$;
  `)
}

async function billableOwned(options: {
  id: string
  ref: string
  customer: string
  business: string
  withEvidence?: boolean
  state?: string
  periodStart?: string | null
  periodEnd?: string | null
}) {
  await db.exec("set local session_replication_role = replica")
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref,
      current_period_start, current_period_end, stripe_customer_id, stripe_subscription_id
    ) values (
      $1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', $6,
      4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-TERMS-1',
      $7::timestamptz, $8::timestamptz, $9, $10
    )`,
    [
      options.id,
      options.ref,
      options.customer,
      options.business,
      telloyaPlan,
      options.state ?? "ACTIVE",
      options.periodStart === undefined ? PERIOD_START : options.periodStart,
      options.periodEnd === undefined ? PERIOD_END : options.periodEnd,
      stripeCustomer,
      `sub_${options.ref.replace(/-/g, "")}`,
    ],
  )
  await db.exec(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ('${options.id}', 'TELLOYA', 1, 1)`,
  )
  if (options.withEvidence !== false) {
    await db.query(
      `insert into public.commercial_payment_evidence(
        subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
      ) values ($1, $2::timestamptz, $3::timestamptz, 4900, 'GBP', $4)`,
      [options.id, PERIOD_START, PERIOD_END, `${providerEvent}_${options.ref}`],
    )
  }
  await db.exec("set local session_replication_role = origin")
}

async function entitlement(id: string, business: string, location: string, subscription: string) {
  await db.query(
    `insert into public.product_entitlements(
      id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state, eligible_from, eligible_to
    ) values ($1, $2, $3, 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', $4, 'ELIGIBLE', now() - interval '20 days', now() + interval '40 days')`,
    [id, business, location, subscription],
  )
}

async function liveProvision(
  entitlementId: string,
  business: string,
  location: string,
  refs?: { binding?: string; testCall?: string },
) {
  await allowLive()
  const bindingRef = refs?.binding ?? binding
  const testCallRef = refs?.testCall ?? testCall
  await db.exec(
    `insert into public.service_provisions(
      entitlement_id, business_id, location_id, state,
      profile_ready_at, agent_configured_at, number_allocated_at, forwarding_instructed_at,
      customer_confirmed_at, provider_binding_ref, provider_test_call_ref, provider_test_outcome,
      agent_test_passed_at, live_at
    ) values (
      '${entitlementId}', '${business}', '${location}', 'LIVE',
      now(), now(), now(), now(), now(), '${bindingRef}', '${testCallRef}', 'PASSED', now(), now()
    )`,
  )
}

async function acceptance(subscriptionId: string, customerId: string, businessId: string, included = 120) {
  await db.query(
    `insert into public.commercial_offer_acceptances(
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
      $1::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
      '${agreementId}', agreement.version_ref, agreement.content_hash, agreement.title,
      agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
      sub.cadence_snapshot, sub.record_version, now(),
      'Basic', $4, false, 4900,
      false, 0, true, 25, false,
      null, null, '${conditionsId}', conditions.record_version,
      '{"business_authority":true}'::jsonb, 'alex.workspace@example.com', sub.customer_id, $5::uuid
    from public.commercial_subscriptions sub
    join public.commercial_agreement_versions agreement on agreement.id = '${agreementId}'
    join public.commercial_plan_conditions conditions on conditions.id = '${conditionsId}'
    where sub.id = $2 and sub.customer_id = $3`,
    [randomUUID(), subscriptionId, customerId, included, alexAuth],
  )
}

async function usageEvent(options: {
  id?: string
  environment: string
  providerCallRef: string
  subscriptionId: string
  businessId: string
  locationId: string
  durationSeconds: number | null
  callScope?: "customer_phone" | "admin_web_qa"
  endedAt?: string
}) {
  const id = options.id ?? randomUUID()
  const scope = options.callScope ?? "customer_phone"
  if (scope === "admin_web_qa") {
    await db.query(
      `insert into admin_private.commercial_usage_events(
        id, environment, provider_call_ref, call_scope, subscription_id, business_id, location_id,
        plan_version_id, period_start, period_end, duration_seconds, duration_quality, ended_at, body_sha256,
        included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
        overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
      ) values (
        $1, $2, $3, 'admin_web_qa', null, null, null,
        null, null, null, $4, $5, $6::timestamptz, $7,
        null, false, false, null, null, null
      )`,
      [
        id,
        options.environment,
        options.providerCallRef,
        options.durationSeconds,
        options.durationSeconds == null ? "missing" : "confirmed",
        options.endedAt ?? new Date().toISOString(),
        hash(options.providerCallRef + options.environment + "qa"),
      ],
    )
    return id
  }
  await db.query(
    `insert into admin_private.commercial_usage_events(
      id, environment, provider_call_ref, call_scope, subscription_id, business_id, location_id,
      plan_version_id, period_start, period_end, duration_seconds, duration_quality, ended_at, body_sha256,
      included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
      overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
    ) values (
      $1, $2, $3, 'customer_phone', $4, $5, $6,
      $7, $8::timestamptz, $9::timestamptz, $10, $11, $12::timestamptz, $13,
      120, false, false, null, null, null
    )`,
    [
      id,
      options.environment,
      options.providerCallRef,
      options.subscriptionId,
      options.businessId,
      options.locationId,
      telloyaPlan,
      PERIOD_START,
      PERIOD_END,
      options.durationSeconds,
      options.durationSeconds == null ? "missing" : "confirmed",
      options.endedAt ?? new Date().toISOString(),
      hash(options.providerCallRef + options.environment),
    ],
  )
  return id
}

async function correction(eventId: string, durationSeconds: number) {
  await db.query(
    `insert into admin_private.commercial_usage_corrections(event_id, duration_seconds, reason)
     values ($1, $2, 'manual_adjust')`,
    [eventId, durationSeconds],
  )
}

async function lead(options: {
  id?: string
  environment: string
  businessId: string
  locationId: string
  providerCallRef: string
  summary?: string
  incomplete?: boolean
  finalised?: boolean
  callStatus?: string
  createdAt?: string
  callerName?: string
}) {
  const id = options.id ?? randomUUID()
  const finalised = options.finalised ?? true
  await db.query(
    `insert into public.telloya_voice_leads(
      id, environment, business_id, location_id, provider_call_ref,
      callback_number, caller_name, service_requested, job_location, callback_window,
      summary, incomplete, call_status, finalised, finalised_by, duration_seconds, created_at, updated_at
    ) values (
      $1, $2, $3, $4, $5,
      '+441234567890', $6, 'Boiler service', 'Kitchen', 'Morning',
      $7, $8, $9, $10, $11, 90, $12::timestamptz, $12::timestamptz
    )`,
    [
      id,
      options.environment,
      options.businessId,
      options.locationId,
      options.providerCallRef,
      options.callerName ?? "Ada Caller",
      options.summary ?? "Caller asked about boiler service.",
      options.incomplete ?? false,
      options.callStatus ?? "completed",
      finalised,
      finalised ? "analysis" : null,
      options.createdAt ?? new Date().toISOString(),
    ],
  )
  return id
}

async function holdLead(leadId: string) {
  await db.query(
    `insert into admin_private.telloya_lead_legal_holds(lead_id, reason) values ($1, 'dispute_hold')`,
    [leadId],
  )
}

async function seedActiveLocation(options?: {
  subscriptionId?: string
  entitlementId?: string
  customer?: string
  business?: string
  location?: string
  ref?: string
  binding?: string
  testCall?: string
  periodStart?: string | null
  periodEnd?: string | null
  live?: boolean
  managed?: boolean
}) {
  const subscriptionId = options?.subscriptionId ?? randomUUID()
  const entitlementId = options?.entitlementId ?? randomUUID()
  const customer = options?.customer ?? alex
  const business = options?.business ?? bakery
  const location = options?.location ?? high
  await billableOwned({
    id: subscriptionId,
    ref: options?.ref ?? nextPublicRef(),
    customer,
    business,
    periodStart: options?.periodStart,
    periodEnd: options?.periodEnd,
  })
  await entitlement(entitlementId, business, location, subscriptionId)
  if (options?.live === false) {
    await db.exec(
      `insert into public.service_provisions(
        entitlement_id, business_id, location_id, state,
        profile_ready_at, agent_configured_at, number_allocated_at, forwarding_instructed_at, customer_confirmed_at
      ) values (
        '${entitlementId}', '${business}', '${location}', 'READY_FOR_PROVIDER_VERIFICATION',
        now(), now(), now(), now(), now()
      )`,
    )
  } else {
    await liveProvision(entitlementId, business, location, {
      binding: options?.binding,
      testCall: options?.testCall,
    })
  }
  await acceptance(subscriptionId, customer, business)
  if (options?.managed) {
    await db.query(
      `insert into admin_private.commercial_offer_managed_number(subscription_id, amount_minor, routing_minutes, connection_method)
       values ($1, 999, 1000, 'managed_business_number')`,
      [subscriptionId],
    )
  }
  return { subscriptionId, entitlementId, locationSelector: await locationSelector(location) }
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.workspace@example.com', now()),
      ('${samAuth}', 'sam.workspace@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.workspace@example.com'),
      ('${sam}', 'Sam Cole', 'sam.workspace@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.workspace@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${sam}', 'email', 'sam.workspace@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values
      ('${bakery}', 'Harbour Bakery'),
      ('${yard}', 'North Yard');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock'),
      ('${yardLoc}', '${yard}', 'GB', 'Hidden Yard');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
      ('${alex}', '${yard}', 'verified', now(), '${actor}', 'Mailbox already proved for Yard'),
      ('${sam}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for shared Bakery');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'APPROVED');
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency, terms_ref, tier_code
    ) values
      ('${telloyaPlan}', 'TELLOYA', 1, 'DRAFT', now(), 'MONTH', 'GBP', 'TELLOYA-TERMS-1', 'BASIC');
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values
      ('${telloyaPlan}', 'TELLOYA', 1, 'LOCATION');
    insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      '${conditionsId}', '${telloyaPlan}', 'BASIC', 'Basic', 120, false, 4900, null, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, null, 25),
      'APPROVED', '${actor}', now()
    );
    update public.plan_versions
      set status = 'APPROVED', amount_minor = 4900, tax_behaviour = 'NOT_APPLICABLE',
          approved_by = '${actor}', approved_at = now()
      where id = '${telloyaPlan}';
    insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      '${agreementId}', 'TELLOYA', 'TELLOYA-WORKSPACE-1', 'Telloya service agreement',
      'This agreement covers the named Telloya service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'TELLOYA', 'TELLOYA-WORKSPACE-1', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
      ),
      '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
      'APPROVED', '${actor}', now()
    );
  `)
  alexSession = await portalSession("alex.workspace@example.com", alexAuth)
  samSession = await portalSession("sam.workspace@example.com", samAuth)
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT workspace_case")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT workspace_case")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("customer_portal_telloya workspace reads", () => {
  const publicFns = [
    "public.customer_portal_telloya_overview_v1(text,text,text)",
    "public.customer_portal_telloya_calls_v1(text,text,text,integer,integer)",
    "public.customer_portal_telloya_enquiries_v1(text,text,text,integer,integer)",
    "public.customer_portal_telloya_enquiry_v1(text,text,text)",
    "public.customer_portal_telloya_usage_v1(text,text,text)",
    "public.customer_portal_telloya_settings_v1(text,text,text)",
  ]
  const privateFns = [
    "admin_private.customer_portal_telloya_overview_v1(text,text,text)",
    "admin_private.customer_portal_telloya_calls_v1(text,text,text,integer,integer)",
    "admin_private.customer_portal_telloya_enquiries_v1(text,text,text,integer,integer)",
    "admin_private.customer_portal_telloya_enquiry_v1(text,text,text)",
    "admin_private.customer_portal_telloya_usage_v1(text,text,text)",
    "admin_private.customer_portal_telloya_settings_v1(text,text,text)",
    "admin_private.customer_portal_telloya_authorized_locations_v1(uuid)",
    "admin_private.customer_portal_telloya_historical_access_v1(text,text,uuid)",
    "admin_private.customer_portal_telloya_usage_customer_seconds_v1(uuid,timestamptz,timestamptz,text)",
  ]

  it("grants EXECUTE to service_role only on public wrappers", async () => {
    for (const role of ["public", "anon", "authenticated"]) {
      for (const signature of [...publicFns, ...privateFns]) {
        expect(await canExecute(role, signature)).toBe(false)
      }
    }
    for (const signature of publicFns) expect(await canExecute("service_role", signature)).toBe(true)
    for (const signature of privateFns) expect(await canExecute("service_role", signature)).toBe(false)
  })

  it("rejects unknown environment and revoked or expired sessions", async () => {
    const seeded = await seedActiveLocation()
    expect(await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, "staging"]))
      .toEqual({ status: "unauthorized" })
    expect(await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, "lab", 25, 0]))
      .toEqual({ status: "unauthorized" })

    await db.query("update admin_private.customer_portal_sessions set revoked_at = now() where token_hash = $1", [alexSession])
    expect(await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, ENV]))
      .toEqual({ status: "unauthorized" })

    await db.query(
      `update admin_private.customer_portal_sessions
       set revoked_at = null,
           authenticated_at = now() - interval '9 hours',
           created_at = now() - interval '9 hours',
           expires_at = now() - interval '9 hours' + interval '8 hours',
           last_activity_at = now() - interval '9 hours' + interval '8 hours'
       where token_hash = $1`,
      [alexSession],
    )
    expect(await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV]))
      .toEqual({ status: "unauthorized" })
  })

  it("hides owned data from a verified member without subscription ownership", async () => {
    const seeded = await seedActiveLocation()
    const callRef = "call_owner_only_1"
    await usageEvent({
      environment: ENV,
      providerCallRef: callRef,
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 90,
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: callRef,
    })

    const ownerOverview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, ENV])
    expect(ownerOverview.status).toBe("ready")
    assertNoSecrets(ownerOverview)

    const memberOverview = await rpc<Json>("customer_portal_telloya_overview_v1", [samSession, seeded.locationSelector, ENV])
    expect(memberOverview).toEqual({ status: "unauthorized" })
    const memberCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [samSession, seeded.locationSelector, ENV, 25, 0])
    expect(memberCalls).toEqual({ status: "unauthorized" })
    const memberSettings = await rpc<Json>("customer_portal_telloya_settings_v1", [samSession, seeded.locationSelector, ENV])
    expect(memberSettings).toEqual({ status: "unauthorized" })
  })

  it("excludes a location when two owned subscriptions share it", async () => {
    const first = randomUUID()
    const second = randomUUID()
    // ACTIVE and ACCEPTED can coexist on one business. Temporarily drop the
    // open-entitlement location unique index so two owned subscription rows can
    // share one location for this fail-closed assertion (restored by savepoint).
    await billableOwned({ id: first, ref: nextPublicRef(), customer: alex, business: bakery, state: "ACTIVE" })
    await billableOwned({ id: second, ref: nextPublicRef(), customer: alex, business: bakery, state: "ACCEPTED" })
    await db.exec("drop index if exists public.product_entitlements_one_open_location_idx")
    await entitlement(randomUUID(), bakery, high, first)
    await entitlement(randomUUID(), bakery, high, second)
    await acceptance(first, alex, bakery)
    await acceptance(second, alex, bakery)

    const selector = await locationSelector(high)
    const overview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, selector, ENV])
    expect(overview).toEqual({ status: "unauthorized" })
    const calls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, selector, ENV, 25, 0])
    expect(calls).toEqual({ status: "unauthorized" })
  })

  it("keeps lanes separate for the same provider_call_ref and excludes QA", async () => {
    const seeded = await seedActiveLocation()
    const sharedRef = "call_shared_lane_1"
    const eventDev = await usageEvent({
      environment: "dev",
      providerCallRef: sharedRef,
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 120,
    })
    await usageEvent({
      environment: "production",
      providerCallRef: sharedRef,
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 300,
    })
    await usageEvent({
      environment: "dev",
      providerCallRef: "call_qa_hidden",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 60,
      callScope: "admin_web_qa",
    })
    const leadDev = await lead({
      environment: "dev",
      businessId: bakery,
      locationId: high,
      providerCallRef: sharedRef,
      callerName: "Dev Caller",
    })
    await lead({
      environment: "production",
      businessId: bakery,
      locationId: high,
      providerCallRef: sharedRef,
      callerName: "Prod Caller",
    })

    const calls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, "dev", 25, 0])
    expect(calls.status).toBe("ready")
    expect(calls.total).toBe(1)
    expect(calls.limit).toBe(25)
    expect(calls.offset).toBe(0)
    expect(calls.hasMore).toBe(false)
    const callRows = calls.calls as Json[]
    expect(callRows).toHaveLength(1)
    expect(callRows[0].selector).toBe(await callSelector(eventDev))
    expect(callRows[0].durationSeconds).toBe(120)
    assertNoSecrets(calls)

    const enquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, "dev", 25, 0])
    expect(enquiries.status).toBe("ready")
    expect(enquiries.total).toBe(1)
    const enquiryRows = enquiries.enquiries as Json[]
    expect(enquiryRows).toHaveLength(1)
    expect(enquiryRows[0].selector).toBe(await enquirySelector(leadDev))
    expect(enquiryRows[0].callerName).toBe("Dev Caller")
    assertNoSecrets(enquiries)

    const prodCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, "production", 25, 0])
    expect(prodCalls.status).toBe("ready")
    expect(prodCalls.total).toBe(1)
    expect((prodCalls.calls as Json[])[0].durationSeconds).toBe(300)
  })

  it("hides expired, held, redacted, and unfinalised leads", async () => {
    const seeded = await seedActiveLocation()
    const visibleRef = "call_visible_lead"
    const expiredRef = "call_expired_lead"
    const heldRef = "call_held_lead"
    const redactedRef = "call_redacted_lead"
    const draftRef = "call_draft_lead"

    for (const ref of [visibleRef, expiredRef, heldRef, redactedRef, draftRef]) {
      await usageEvent({
        environment: ENV,
        providerCallRef: ref,
        subscriptionId: seeded.subscriptionId,
        businessId: bakery,
        locationId: high,
        durationSeconds: 75,
      })
    }

    const visible = await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: visibleRef,
      incomplete: true,
      finalised: true,
      callStatus: "incomplete",
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: expiredRef,
      createdAt: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString(),
    })
    const held = await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: heldRef,
    })
    await holdLead(held)
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: redactedRef,
      summary: "redacted",
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: draftRef,
      finalised: false,
    })

    const list = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    expect(list.status).toBe("ready")
    expect(list.total).toBe(1)
    expect((list.enquiries as Json[])[0].selector).toBe(await enquirySelector(visible))
    expect((list.enquiries as Json[])[0].incomplete).toBe(true)

    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, await enquirySelector(held), ENV]))
      .toEqual({ status: "unauthorized" })
    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, "te-" + "0".repeat(64), ENV]))
      .toEqual({ status: "unauthorized" })
    assertNoSecrets(list)
  })

  it("returns unavailable without empty ready lists for non-active service", async () => {
    const subscriptionId = randomUUID()
    const entitlementId = randomUUID()
    await billableOwned({ id: subscriptionId, ref: nextPublicRef(), customer: alex, business: bakery })
    await entitlement(entitlementId, bakery, dock, subscriptionId)
    await acceptance(subscriptionId, alex, bakery)
    await db.exec(
      `insert into public.service_provisions(
        entitlement_id, business_id, location_id, state,
        profile_ready_at, agent_configured_at, number_allocated_at, forwarding_instructed_at, customer_confirmed_at
      ) values (
        '${entitlementId}', '${bakery}', '${dock}', 'READY_FOR_PROVIDER_VERIFICATION',
        now(), now(), now(), now(), now()
      )`,
    )
    const selector = await locationSelector(dock)
    const calls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, selector, ENV, 25, 0])
    expect(calls).toEqual({ status: "unavailable", reason: "service_not_active" })
    expect(calls).not.toHaveProperty("calls")
    const enquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, selector, ENV, 25, 0])
    expect(enquiries).toEqual({ status: "unavailable", reason: "service_not_active" })
    expect(enquiries).not.toHaveProperty("enquiries")

    const callRef = "call_setup_hidden"
    await usageEvent({
      environment: ENV,
      providerCallRef: callRef,
      subscriptionId,
      businessId: bakery,
      locationId: dock,
      durationSeconds: 40,
    })
    const enquiryId = await lead({
      environment: ENV,
      businessId: bakery,
      locationId: dock,
      providerCallRef: callRef,
    })
    const detail = await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, await enquirySelector(enquiryId), ENV])
    expect(detail.status === "unavailable" || detail.status === "unauthorized").toBe(true)
    if (detail.status === "unavailable") expect(detail.reason).toBe("service_not_active")
  })

  it("keeps historical calls, enquiries and usage after DEV operational suspension", async () => {
    const seeded = await seedActiveLocation({
      binding: "bindPortalSuspendedHistory545",
      testCall: "callPortalSuspendedHistory545",
    })
    const callRef = "call_suspended_history"
    await usageEvent({
      environment: ENV,
      providerCallRef: callRef,
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 90,
    })
    const enquiryId = await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: callRef,
      callerName: "Ada History",
    })
    const selector = await enquirySelector(enquiryId)
    const activeCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const activeEnquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const activeUsage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    const activeDetail = await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, selector, ENV])
    expect(activeCalls.status).toBe("ready")
    expect(activeEnquiries.status).toBe("ready")
    expect(activeUsage.status).toBe("ready")
    expect(activeDetail.status).toBe("ready")
    const activeUsageData = activeUsage.usage as Json
    const activeCallRows = activeCalls.calls as Json[]
    const activeEnquiryRows = activeEnquiries.enquiries as Json[]

    await db.exec(
      `update public.service_provisions set state = 'SUSPENDED', suspended_at = now(), live_at = null, suspension_reason = 'DEV operational grant expired. New calls are not admitted.' where entitlement_id = '${seeded.entitlementId}'`,
    )

    const overview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, ENV])
    expect(overview.status).toBe("ready")
    const data = overview.data as Json
    expect(data.status).toBe("suspended")
    expect(String(data.statusLabel)).toMatch(/suspended/i)
    expect(String(data.nextAction)).toMatch(/New calls are paused/)
    expect((data.callsHandled as Json).value).toBe(1)
    expect((data.enquiriesCaptured as Json).value).toBe(1)

    const suspendedCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const suspendedEnquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const suspendedUsage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    const suspendedDetail = await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, selector, ENV])
    expect(suspendedCalls.status).toBe("ready")
    expect(suspendedEnquiries.status).toBe("ready")
    expect(suspendedUsage.status).toBe("ready")
    expect(suspendedDetail.status).toBe("ready")
    expect(suspendedCalls.calls).toEqual(activeCallRows)
    expect(suspendedEnquiries.enquiries).toEqual(activeEnquiryRows)
    expect((suspendedUsage.usage as Json).usedMinutes).toBe(activeUsageData.usedMinutes)
    expect((suspendedUsage.usage as Json).remainingMinutes).toBe(activeUsageData.remainingMinutes)
    expect(JSON.stringify((suspendedUsage.usage as Json).notes)).toMatch(/New calls are paused/)
    expect((suspendedDetail.enquiry as Json).callerName).toBe("Ada History")

    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [samSession, selector, ENV]))
      .toEqual({ status: "unauthorized" })
    expect(await rpc<Json>("customer_portal_telloya_calls_v1", [samSession, seeded.locationSelector, ENV, 25, 0]))
      .toEqual({ status: "unauthorized" })

    await db.exec(`
      insert into admin_private.telloya_named_operational_grants(
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) values (
        'dev', '${seeded.subscriptionId}', '${high}', '${bakery}',
        'Expired DEV operational grant after the test window.', 'direct_dial',
        now() - interval '1 hour', '+447700900123', 'agent_history_01', '+441632960001'
      );
    `)

    const expiredGrantCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    expect(expiredGrantCalls.status).toBe("ready")
    expect(expiredGrantCalls.calls).toEqual(activeCallRows)

    await db.exec(
      `update admin_private.telloya_named_operational_grants
          set expires_at = now() + interval '1 day'
        where subscription_id = '${seeded.subscriptionId}'
          and location_id = '${high}'`,
    )
    await allowLive()
    await db.exec(
      `update public.service_provisions
          set state = 'LIVE', live_at = now(), suspended_at = null, suspension_reason = null
        where entitlement_id = '${seeded.entitlementId}'`,
    )
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [seeded.entitlementId],
    )).toEqual([{ state: "LIVE" }])

    const recoveredOverview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, ENV])
    expect(recoveredOverview.status).toBe("ready")
    const recoveredData = recoveredOverview.data as Json
    expect(["active", "pilot"]).toContain(recoveredData.status)
    expect((recoveredData.callsHandled as Json).value).toBe(1)
    expect((recoveredData.enquiriesCaptured as Json).value).toBe(1)

    const recoveredCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const recoveredEnquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    const recoveredUsage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    const recoveredDetail = await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, selector, ENV])
    expect(recoveredCalls.status).toBe("ready")
    expect(recoveredEnquiries.status).toBe("ready")
    expect(recoveredUsage.status).toBe("ready")
    expect(recoveredDetail.status).toBe("ready")
    expect(recoveredCalls.calls).toEqual(activeCallRows)
    expect(recoveredEnquiries.enquiries).toEqual(activeEnquiryRows)
    expect((recoveredUsage.usage as Json).usedMinutes).toBe(activeUsageData.usedMinutes)
    expect((recoveredUsage.usage as Json).remainingMinutes).toBe(activeUsageData.remainingMinutes)
    expect((recoveredDetail.enquiry as Json).callerName).toBe("Ada History")
  })

  it("denies revoked entitlement even when the provision is SUSPENDED", async () => {
    const seeded = await seedActiveLocation({
      binding: "bindPortalRevokedSuspended545",
      testCall: "callPortalRevokedSuspended545",
    })
    const enquiryId = await seedHistoricalActivity({
      subscriptionId: seeded.subscriptionId,
      callRef: "call_revoked_suspended",
      callerName: "Revoked Caller",
    })
    const selector = await enquirySelector(enquiryId)
    await db.exec(
      `update public.service_provisions
          set state = 'SUSPENDED', suspended_at = now(), live_at = null,
              suspension_reason = 'DEV operational grant expired. New calls are not admitted.'
        where entitlement_id = '${seeded.entitlementId}'`,
    )
    await db.query(
      `update public.product_entitlements
          set state = 'REVOKED', revoked_at = now(), revoked_by = $2,
              revocation_reason = 'Access was withdrawn after a commercial review.'
        where id = $1`,
      [seeded.entitlementId, actor],
    )
    const statuses = await locationStatuses(alex, high, seeded.locationSelector)
    expect(statuses.owned).toMatchObject({ raw_status: "cancelled", service_status: "ended" })
    expect(statuses.resolved).toMatchObject({ raw_status: "cancelled", service_status: "ended" })
    await expectUnauthorizedWorkspace(alexSession, seeded.locationSelector, selector)
    await expectUnauthorizedWorkspace(samSession, seeded.locationSelector, selector)
  })

  it("denies a cancelled subscription even when an activation hold is suspended", async () => {
    const seeded = await seedActiveLocation({
      binding: "bindPortalCanceledHold545",
      testCall: "callPortalCanceledHold545",
    })
    const enquiryId = await seedHistoricalActivity({
      subscriptionId: seeded.subscriptionId,
      callRef: "call_canceled_hold",
      callerName: "Canceled Caller",
    })
    const selector = await enquirySelector(enquiryId)
    await db.query(
      `insert into admin_private.telloya_activation_controls(
        environment, subscription_id, location_id, business_id, state, live
      ) values ('dev', $1, $2, $3, 'suspended', false)`,
      [seeded.subscriptionId, high, bakery],
    )
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `update public.commercial_subscriptions
          set state = 'CANCELED', canceled_at = now()
        where id = $1`,
      [seeded.subscriptionId],
    )
    await db.exec("set local session_replication_role = origin")
    const statuses = await locationStatuses(alex, high, seeded.locationSelector)
    expect(statuses.owned).toMatchObject({ raw_status: "cancelled", service_status: "ended" })
    expect(statuses.resolved).toMatchObject({ raw_status: "cancelled", service_status: "ended" })
    await expectUnauthorizedWorkspace(alexSession, seeded.locationSelector, selector)
    await expectUnauthorizedWorkspace(samSession, seeded.locationSelector, selector)
  })

  it("denies an expired entitlement even when the provision is SUSPENDED", async () => {
    const seeded = await seedActiveLocation({
      binding: "bindPortalExpiredSuspended545",
      testCall: "callPortalExpiredSuspended545",
    })
    const enquiryId = await seedHistoricalActivity({
      subscriptionId: seeded.subscriptionId,
      callRef: "call_expired_suspended",
      callerName: "Expired Caller",
    })
    const selector = await enquirySelector(enquiryId)
    await db.exec(
      `update public.service_provisions
          set state = 'SUSPENDED', suspended_at = now(), live_at = null,
              suspension_reason = 'DEV operational grant expired. New calls are not admitted.'
        where entitlement_id = '${seeded.entitlementId}'`,
    )
    await db.query(
      `update public.product_entitlements
          set state = 'EXPIRED', eligible_to = now() - interval '1 hour'
        where id = $1`,
      [seeded.entitlementId],
    )
    const statuses = await locationStatuses(alex, high, seeded.locationSelector)
    expect(statuses.owned).toMatchObject({ raw_status: "expired", service_status: "ended" })
    expect(statuses.resolved).toMatchObject({ raw_status: "expired", service_status: "ended" })
    await expectUnauthorizedWorkspace(alexSession, seeded.locationSelector, selector)
    await expectUnauthorizedWorkspace(samSession, seeded.locationSelector, selector)
  })

  it("reports zero and corrected usage for the trusted environment only", async () => {
    const seeded = await seedActiveLocation()
    const zero = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(zero.status).toBe("ready")
    const zeroUsage = zero.usage as Json
    expect(zeroUsage.metricState).toBe("zero")
    expect(zeroUsage.usedMinutes).toBe(0)
    expect(zeroUsage.remainingMinutes).toBe(120)
    expect(zeroUsage.usedSeconds).toBe(0)
    expect(zeroUsage.remainingSeconds).toBe(7200)
    expect(zeroUsage.includedSeconds).toBe(7200)
    expect(zeroUsage.periodLabel).toBe("1 Nov 2026–1 Jan 2027")
    expect(JSON.stringify(zeroUsage.notes)).toContain("subscription-wide for this environment/lane")
    assertNoSecrets(zero)

    const eventId = await usageEvent({
      environment: ENV,
      providerCallRef: "call_usage_corrected",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 90,
    })
    await usageEvent({
      environment: "production",
      providerCallRef: "call_usage_other_lane",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 600,
    })
    await correction(eventId, 150)

    const corrected = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(corrected.status).toBe("ready")
    const usage = corrected.usage as Json
    expect(usage.metricState).toBe("ready")
    expect(usage.usedMinutes).toBe(2)
    expect(usage.remainingMinutes).toBe(117)
    expect(usage.usedSeconds).toBe(150)
    expect(usage.remainingSeconds).toBe(7050)
    expect(usage.includedSeconds).toBe(7200)
    assertNoSecrets(corrected)

    const settings = await rpc<Json>("customer_portal_telloya_settings_v1", [alexSession, seeded.locationSelector, ENV])
    expect(settings.status).toBe("ready")
    expect(JSON.stringify((settings.settings as Json).notes)).toContain(
      "Capabilities listed are supported capture features, not a live configuration dump.",
    )
    assertNoSecrets(settings)
  })

  it("excludes historic controlled setup tests from operational minutes", async () => {
    const seeded = await seedActiveLocation()
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_operational_minutes",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 120,
    })
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_controlled_setup",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 600,
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: "call_controlled_setup",
    })
    await db.query(
      `update public.telloya_voice_leads
       set call_scope = 'controlled_telephone_test'
       where provider_call_ref = 'call_controlled_setup' and environment = $1`,
      [ENV],
    )
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).usedMinutes).toBe(2)
    expect((usage.usage as Json).remainingMinutes).toBe(118)
    expect((usage.usage as Json).usedSeconds).toBe(120)
    expect((usage.usage as Json).remainingSeconds).toBe(7080)
    assertNoSecrets(usage)
  })

  it("formats billing periods that cross months and years in Europe/London", async () => {
    const labels = await rows<{ value: string | null }>(
      `select admin_private.customer_portal_telloya_period_label_v1($1::timestamptz, $2::timestamptz) as value`,
      ["2026-12-21T00:00:00.000Z", "2027-01-21T00:00:00.000Z"],
    )
    expect(labels[0].value).toBe("21 Dec 2026–21 Jan 2027")
    const sameMonth = await rows<{ value: string | null }>(
      `select admin_private.customer_portal_telloya_period_label_v1($1::timestamptz, $2::timestamptz) as value`,
      ["2026-12-01T00:00:00.000Z", "2026-12-31T00:00:00.000Z"],
    )
    expect(sameMonth[0].value).toBe("1–31 Dec 2026")
  })

  it("preserves usage when the billing period start is absent", async () => {
    const seeded = await seedActiveLocation({ periodStart: null, managed: true })
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage).not.toBeNull()
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).metricState).toBe("unavailable")
    expect((usage.usage as Json).includedMinutes).toBe(120)
    expect((usage.usage as Json).connectionMethod).toBe("managed_business_number")
    expect((usage.usage as Json).routingIncludedMinutes).toBe(1000)
    expect((usage.usage as Json).routingUsedMinutes).toBeNull()
  })

  it("preserves usage when the billing period end is absent", async () => {
    const seeded = await seedActiveLocation({ periodEnd: null, managed: true })
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).metricState).toBe("unavailable")
    expect((usage.usage as Json).routingUsedMinutes).toBeNull()
    expect((usage.usage as Json).usedMinutes).toBeNull()
  })

  it("keeps active Managed Business Number allowances separate without inventing routing usage", async () => {
    const seeded = await seedActiveLocation({ managed: true })
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).metricState).toBe("zero")
    expect((usage.usage as Json).usedMinutes).toBe(0)
    expect((usage.usage as Json).includedMinutes).toBe(120)
    expect((usage.usage as Json).connectionMethod).toBe("managed_business_number")
    expect((usage.usage as Json).routingIncludedMinutes).toBe(1000)
    expect((usage.usage as Json).routingUsedMinutes).toBe(0)
  })

  it("keeps pending setup usage distinct from genuine zero and does not invent routing totals", async () => {
    const seeded = await seedActiveLocation({ live: false, managed: true })
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).metricState).toBe("pending")
    expect((usage.usage as Json).usedMinutes).toBeNull()
    expect((usage.usage as Json).remainingMinutes).toBeNull()
    expect((usage.usage as Json).routingIncludedMinutes).toBe(1000)
    expect((usage.usage as Json).routingUsedMinutes).toBeNull()
    expect((usage.usage as Json).connectionMethod).toBe("managed_business_number")
  })

  it("keeps unavailable usage readable without a SQL-null payload", async () => {
    const seeded = await seedActiveLocation({ periodStart: null, periodEnd: null, managed: true })
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage).not.toBeNull()
    expect(usage.status).toBe("ready")
    expect((usage.usage as Json).metricState).toBe("unavailable")
    expect((usage.usage as Json).usedMinutes).toBeNull()
    expect((usage.usage as Json).routingUsedMinutes).toBeNull()
    expect((usage.usage as Json).routingIncludedMinutes).toBe(1000)
  })

  it("paginates calls with total and hasMore", async () => {
    const seeded = await seedActiveLocation()
    for (let index = 0; index < 3; index += 1) {
      await usageEvent({
        environment: ENV,
        providerCallRef: `call_page_${index}`,
        subscriptionId: seeded.subscriptionId,
        businessId: bakery,
        locationId: high,
        durationSeconds: 30 + index,
        endedAt: new Date(Date.now() - index * 60_000).toISOString(),
      })
    }
    const page = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 2, 0])
    expect(page.status).toBe("ready")
    expect(page.total).toBe(3)
    expect(page.limit).toBe(2)
    expect(page.offset).toBe(0)
    expect(page.hasMore).toBe(true)
    expect(page.calls).toHaveLength(2)

    const next = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, seeded.locationSelector, ENV, 2, 2])
    expect(next.hasMore).toBe(false)
    expect(next.calls).toHaveLength(1)
    assertNoSecrets(page)
  })

  it("keeps call and enquiry counts isolated to the selected location", async () => {
    const highSeed = await seedActiveLocation()
    const dockEntitlement = randomUUID()
    await entitlement(dockEntitlement, bakery, dock, highSeed.subscriptionId)
    await liveProvision(dockEntitlement, bakery, dock, {
      binding: "bindPortalDockIsolation545",
      testCall: "callPortalDockIsolation545",
    })
    const dockSelector = await locationSelector(dock)

    await usageEvent({
      environment: ENV,
      providerCallRef: "call_high_only",
      subscriptionId: highSeed.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 90,
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: "call_high_only",
      callerName: "High Street Caller",
    })
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_dock_only",
      subscriptionId: highSeed.subscriptionId,
      businessId: bakery,
      locationId: dock,
      durationSeconds: 45,
    })
    await lead({
      environment: ENV,
      businessId: bakery,
      locationId: dock,
      providerCallRef: "call_dock_only",
      callerName: "Dock Caller",
    })

    const highOverview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, highSeed.locationSelector, ENV])
    expect(highOverview.status).toBe("ready")
    const highData = highOverview.data as Json
    expect(highData.selectedLocationSelector).toBe(highSeed.locationSelector)
    expect(highData.callsHandled).toMatchObject({ state: "ready", value: 1, label: "1 call this period" })
    expect(highData.enquiriesCaptured).toMatchObject({ state: "ready", value: 1, label: "1 enquiry this period" })
    const highRecent = highData.recentEnquiries as Json[]
    expect(highRecent).toHaveLength(1)
    expect(highRecent[0].callerName).toBe("High Street Caller")

    const highCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, highSeed.locationSelector, ENV, 25, 0])
    expect(highCalls.status).toBe("ready")
    expect(highCalls.total).toBe(1)
    expect((highCalls.calls as Json[])[0].locationName).toBe("High Street")

    const dockCalls = await rpc<Json>("customer_portal_telloya_calls_v1", [alexSession, dockSelector, ENV, 25, 0])
    expect(dockCalls.status).toBe("ready")
    expect(dockCalls.total).toBe(1)
    expect((dockCalls.calls as Json[])[0].locationName).toBe("Dock")

    const dockEnquiries = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, dockSelector, ENV, 25, 0])
    expect(dockEnquiries.status).toBe("ready")
    expect(dockEnquiries.total).toBe(1)
    expect((dockEnquiries.enquiries as Json[])[0].callerName).toBe("Dock Caller")
    assertNoSecrets(highOverview)
    assertNoSecrets(dockCalls)
  })

  it("does not let one paying customer read another customer's enquiry", async () => {
    const alexSeed = await seedActiveLocation()
    await db.exec(
      `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
       values ('${sam}', '${yard}', 'verified', now(), '${actor}', 'Mailbox already proved for Yard owner')`,
    )
    const samSeed = await seedActiveLocation({
      customer: sam,
      business: yard,
      location: yardLoc,
      binding: "bindPortalOtherCustomer545",
      testCall: "callPortalOtherCustomer545",
    })
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_alex_owned_enquiry",
      subscriptionId: alexSeed.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 90,
    })
    const alexLead = await lead({
      environment: ENV,
      businessId: bakery,
      locationId: high,
      providerCallRef: "call_alex_owned_enquiry",
      callerName: "Alex Caller",
    })
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_sam_owned_enquiry",
      subscriptionId: samSeed.subscriptionId,
      businessId: yard,
      locationId: yardLoc,
      durationSeconds: 60,
    })
    const samLead = await lead({
      environment: ENV,
      businessId: yard,
      locationId: yardLoc,
      providerCallRef: "call_sam_owned_enquiry",
      callerName: "Sam Caller",
    })
    const alexSelector = await enquirySelector(alexLead)
    const samSelector = await enquirySelector(samLead)
    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, samSelector, ENV]))
      .toEqual({ status: "unauthorized" })
    expect(await rpc<Json>("customer_portal_telloya_enquiry_v1", [samSession, alexSelector, ENV]))
      .toEqual({ status: "unauthorized" })
    expect((await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, alexSelector, ENV])).status).toBe("ready")
    expect((await rpc<Json>("customer_portal_telloya_enquiry_v1", [samSession, samSelector, ENV])).status).toBe("ready")
    const alexList = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, alexSeed.locationSelector, ENV, 25, 0])
    expect(alexList.status).toBe("ready")
    expect((alexList.enquiries as Json[]).map(row => row.callerName)).toEqual(["Alex Caller"])
    const samList = await rpc<Json>("customer_portal_telloya_enquiries_v1", [samSession, samSeed.locationSelector, ENV, 25, 0])
    expect(samList.status).toBe("ready")
    expect((samList.enquiries as Json[]).map(row => row.callerName)).toEqual(["Sam Caller"])
  })

  it("meters AI receptionist usage in accumulated seconds without rounding each call up", async () => {
    const seeded = await seedActiveLocation()
    for (const seconds of [0, 1, 15, 59, 60, 61, 90, 93]) {
      await usageEvent({
        environment: ENV,
        providerCallRef: `call_ai_seconds_${seconds}`,
        subscriptionId: seeded.subscriptionId,
        businessId: bakery,
        locationId: high,
        durationSeconds: seconds,
      })
    }
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(usage.status).toBe("ready")
    const data = usage.usage as Json
    expect(data.usedSeconds).toBe(0 + 1 + 15 + 59 + 60 + 61 + 90 + 93)
    expect(data.usedSeconds).toBe(379)
    expect(data.remainingSeconds).toBe(7200 - 379)
    expect(data.usedMinutes).toBe(6)
    expect(data.remainingMinutes).toBe(113)
    expect(data.includedSeconds).toBe(7200)
  })

  it("counts three 20-second AI calls as one minute, not three", async () => {
    const seeded = await seedActiveLocation()
    for (const index of [1, 2, 3]) {
      await usageEvent({
        environment: ENV,
        providerCallRef: `call_ai_short_${index}`,
        subscriptionId: seeded.subscriptionId,
        businessId: bakery,
        locationId: high,
        durationSeconds: 20,
      })
    }
    const usage = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    const data = usage.usage as Json
    expect(data.usedSeconds).toBe(60)
    expect(data.remainingSeconds).toBe(7140)
    expect(data.usedMinutes).toBe(1)
    expect(data.remainingMinutes).toBe(119)
  })

  it("warns at 80 percent of included AI seconds and exhausts at the exact second", async () => {
    const seeded = await seedActiveLocation()
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_ai_warn_80",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 5760,
    })
    const warned = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect(JSON.stringify((warned.usage as Json).notes)).toContain("80%")
    expect((warned.usage as Json).usedSeconds).toBe(5760)
    expect((warned.usage as Json).remainingSeconds).toBe(1440)
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_ai_one_second_before",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 1439,
    })
    const almost = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect((almost.usage as Json).usedSeconds).toBe(7199)
    expect((almost.usage as Json).remainingSeconds).toBe(1)
    await usageEvent({
      environment: ENV,
      providerCallRef: "call_ai_at_limit",
      subscriptionId: seeded.subscriptionId,
      businessId: bakery,
      locationId: high,
      durationSeconds: 1,
    })
    const exhausted = await rpc<Json>("customer_portal_telloya_usage_v1", [alexSession, seeded.locationSelector, ENV])
    expect((exhausted.usage as Json).usedSeconds).toBe(7200)
    expect((exhausted.usage as Json).remainingSeconds).toBe(0)
  })
})
