/**
 * Local PGlite evidence for historical Telloya enquiry review while suspended.
 * Applies the repository migration chain through migrationHead.
 * Does not connect to hosted DEV or Production.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"

const overlaySql = readFileSync(
  new URL("../../../../supabase/migrations/20261231120000_telloya_enquiry_review_historical_access_v1.sql", import.meta.url),
  "utf8",
)

const db = new PGlite()

const alex = "a672d000-0000-4000-8000-0000000000a1"
const sam = "a672d000-0000-4000-8000-0000000000b2"
const alexAuth = "a672d000-0000-4000-8000-0000000000d4"
const samAuth = "a672d000-0000-4000-8000-0000000000e5"
const actor = "a672d000-0000-4000-8000-0000000000f6"
const bakery = "a672d000-0000-4000-8000-000000000011"
const high = "a672d000-0000-4000-8000-000000000021"
const dock = "a672d000-0000-4000-8000-000000000022"
const telloyaPlan = "a672d000-0000-4000-8000-000000000031"
const agreementId = "a672d000-0000-4000-8000-000000000041"
const conditionsId = "a672d000-0000-4000-8000-000000000042"
const ENV = "dev"
const REVIEW_FN = "public.customer_portal_telloya_enquiry_review_v1(text,uuid,text,jsonb)"

type Json = Record<string, unknown>

let alexSession = ""
let samSession = ""
let publicRefSeq = 0
let periodStart = ""
let periodEnd = ""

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

async function enquirySelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_enquiry_selector_v1($1::uuid) as s",
    [id],
  ))[0].s
}

async function locationSelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_location_selector_v1($1::uuid) as s",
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

async function allowLive() {
  await db.exec("alter table public.service_provisions disable trigger service_provisions_guard")
  await db.exec(`
    do $$
    begin
      if exists (select 1 from pg_constraint where conname = 'service_provisions_live_closed') then
        alter table public.service_provisions drop constraint service_provisions_live_closed;
      end if;
    end $$;
  `)
}

async function createShop(name: string, members: { customer: string; evidence: string }[] = [
  { customer: alex, evidence: "Mailbox already proved for this shop." },
]) {
  const business = randomUUID()
  const location = randomUUID()
  await db.query("insert into public.businesses(id, display_name) values ($1, $2)", [business, name])
  await db.query(
    "insert into public.locations(id, business_id, country, location_name) values ($1, $2, 'GB', 'Workshop')",
    [location, business],
  )
  for (const member of members) {
    await db.query(
      `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
       values ($1, $2, 'verified', now(), $3, $4)`,
      [member.customer, business, actor, member.evidence],
    )
  }
  return { business, location }
}

async function billableOwned(id: string, ref: string, customer: string, business: string, state = "ACTIVE") {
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
    [id, ref, customer, business, telloyaPlan, state, periodStart, periodEnd, "cus_ReviewMustNotShow", `sub_${ref.replace(/-/g, "")}`],
  )
  await db.exec(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ('${id}', 'TELLOYA', 1, 1)`,
  )
  await db.query(
    `insert into public.commercial_payment_evidence(
      subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
    ) values ($1, $2::timestamptz, $3::timestamptz, 4900, 'GBP', $4)`,
    [id, periodStart, periodEnd, `evt_${ref}`],
  )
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

async function suspendProvision(entitlementId: string) {
  await db.exec(
    `update public.service_provisions
        set state = 'SUSPENDED', suspended_at = now(), live_at = null,
            suspension_reason = 'DEV operational grant expired. New calls are not admitted.'
      where entitlement_id = '${entitlementId}'`,
  )
}

async function liveProvision(
  entitlementId: string,
  business: string,
  location: string,
  refs: { binding: string; testCall: string },
  options?: { forwarding?: boolean },
) {
  await allowLive()
  const forwardingAt = options?.forwarding === false ? "null" : "now()"
  await db.exec(
    `insert into public.service_provisions(
      entitlement_id, business_id, location_id, state,
      profile_ready_at, agent_configured_at, number_allocated_at, forwarding_instructed_at,
      customer_confirmed_at, provider_binding_ref, provider_test_call_ref, provider_test_outcome,
      agent_test_passed_at, live_at
    ) values (
      '${entitlementId}', '${business}', '${location}', 'LIVE',
      now(), now(), now(), ${forwardingAt}, now(), '${refs.binding}', '${refs.testCall}', 'PASSED', now(), now()
    )`,
  )
}

async function acceptance(subscriptionId: string, customerId: string, businessId: string) {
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
      'Basic', 120, false, 4900,
      false, 0, true, 25, false,
      null, null, '${conditionsId}', conditions.record_version,
      '{"business_authority":true}'::jsonb, $4, sub.customer_id, $5::uuid
    from public.commercial_subscriptions sub
    join public.commercial_agreement_versions agreement on agreement.id = '${agreementId}'
    join public.commercial_plan_conditions conditions on conditions.id = '${conditionsId}'
    where sub.id = $2 and sub.customer_id = $3`,
    [
      randomUUID(),
      subscriptionId,
      customerId,
      customerId === sam ? "sam.review@example.com" : "alex.review@example.com",
      customerId === sam ? samAuth : alexAuth,
    ],
  )
}

async function usageEvent(options: {
  providerCallRef: string
  subscriptionId: string
  businessId: string
  locationId: string
  durationSeconds?: number
}) {
  const id = randomUUID()
  await db.query(
    `insert into admin_private.commercial_usage_events(
      id, environment, provider_call_ref, call_scope, subscription_id, business_id, location_id,
      plan_version_id, period_start, period_end, duration_seconds, duration_quality, ended_at, body_sha256,
      included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
      overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
    ) values (
      $1, $2, $3, 'customer_phone', $4, $5, $6,
      $7, $8::timestamptz, $9::timestamptz, $10, 'confirmed', now(), $11,
      120, false, false, null, null, null
    )`,
    [
      id, ENV, options.providerCallRef, options.subscriptionId, options.businessId, options.locationId,
      telloyaPlan, periodStart, periodEnd, options.durationSeconds ?? 90,
      hash(options.providerCallRef + ENV),
    ],
  )
  return id
}

async function lead(options: {
  providerCallRef: string
  businessId: string
  locationId: string
  callerName?: string
  summary?: string
  finalised?: boolean
  callScope?: string
}) {
  const id = randomUUID()
  const finalised = options.finalised ?? true
  await db.query(
    `insert into public.telloya_voice_leads(
      id, environment, business_id, location_id, provider_call_ref, call_scope,
      callback_number, caller_name, service_requested, job_location, callback_window,
      summary, incomplete, call_status, finalised, finalised_by, duration_seconds, created_at, updated_at
    ) values (
      $1, $2, $3, $4, $5, $6,
      '+441234567890', $7, 'Boiler service', 'Kitchen', 'Morning',
      $8, false, 'completed', $9, $10, 90, now(), now()
    )`,
    [
      id, ENV, options.businessId, options.locationId, options.providerCallRef, options.callScope ?? "customer_phone",
      options.callerName ?? "Ada Review",
      options.summary ?? "Caller asked about boiler service.",
      finalised, finalised ? "analysis" : null,
    ],
  )
  return id
}

async function seedOwnedEnquiry(options?: {
  live?: boolean
  pilot?: boolean
  business?: string
  location?: string
  customer?: string
  callRef?: string
  callerName?: string
  shopName?: string
}) {
  const subscriptionId = randomUUID()
  const entitlementId = randomUUID()
  const customer = options?.customer ?? alex
  const shop = options?.business && options?.location
    ? { business: options.business, location: options.location }
    : await createShop(options?.shopName ?? `Review shop ${publicRefSeq + 1}`, [
      { customer, evidence: "Mailbox already proved for this review shop." },
    ])
  const callRef = options?.callRef ?? `call_${randomUUID().slice(0, 8)}`
  await billableOwned(subscriptionId, nextPublicRef(), customer, shop.business)
  await entitlement(entitlementId, shop.business, shop.location, subscriptionId)
  if (options?.live === false) {
    await db.exec(
      `insert into public.service_provisions(
        entitlement_id, business_id, location_id, state,
        profile_ready_at, agent_configured_at, number_allocated_at, forwarding_instructed_at, customer_confirmed_at
      ) values (
        '${entitlementId}', '${shop.business}', '${shop.location}', 'READY_FOR_PROVIDER_VERIFICATION',
        now(), now(), now(), now(), now()
      )`,
    )
  } else {
    await liveProvision(entitlementId, shop.business, shop.location, {
      binding: `bind_${callRef}`,
      testCall: `test_${callRef}`,
    }, { forwarding: options?.pilot !== true })
  }
  await acceptance(subscriptionId, customer, shop.business)
  if (options?.pilot) {
    await db.query(
      `insert into admin_private.telloya_named_operational_grants(
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) values (
        'dev', $1, $2, $3, 'Open DEV operational grant for historical review pilot.', 'direct_dial',
        now() + interval '1 day', '+447700900123', 'agent_history_pilot', '+441632960001'
      )`,
      [subscriptionId, shop.location, shop.business],
    )
  }
  await usageEvent({
    providerCallRef: callRef,
    subscriptionId,
    businessId: shop.business,
    locationId: shop.location,
  })
  const leadId = await lead({
    providerCallRef: callRef,
    businessId: shop.business,
    locationId: shop.location,
    callerName: options?.callerName ?? "Ada Review",
  })
  return {
    subscriptionId,
    entitlementId,
    businessId: shop.business,
    locationId: shop.location,
    locationSelector: await locationSelector(shop.location),
    leadId,
    selector: await enquirySelector(leadId),
    callRef,
  }
}

async function review(
  session: string,
  selector: string,
  status: "reviewed" | "resolved",
  note: string | null,
  requestId = randomUUID(),
  environment = ENV,
) {
  return rpc<Json>("customer_portal_telloya_enquiry_review_v1", [
    session,
    requestId,
    environment,
    { selector, status, note },
  ])
}

async function reviewRows(leadId: string) {
  return rows<{ status: string; note: string | null }>(
    "select status, note from admin_private.telloya_customer_enquiry_reviews where lead_id = $1 order by created_at, id",
    [leadId],
  )
}

async function opsSnapshot(seeded: {
  leadId: string
  entitlementId: string
  subscriptionId: string
  callRef: string
}) {
  const [row] = await rows<{
    provision_state: string | null
    entitlement_state: string | null
    entitlement_eligible_to: string | null
    subscription_state: string | null
    period_start: string | null
    period_end: string | null
    lead_scope: string | null
    lead_summary: string | null
    lead_finalised: boolean | null
    lead_created_at: string | null
    reviews: number
    events: number
    holds: number
  }>(`
    select
      (select state from public.service_provisions where entitlement_id = $2) as provision_state,
      (select state from public.product_entitlements where id = $2) as entitlement_state,
      (select eligible_to::text from public.product_entitlements where id = $2) as entitlement_eligible_to,
      (select state from public.commercial_subscriptions where id = $3) as subscription_state,
      (select current_period_start::text from public.commercial_subscriptions where id = $3) as period_start,
      (select current_period_end::text from public.commercial_subscriptions where id = $3) as period_end,
      (select call_scope from public.telloya_voice_leads where id = $1) as lead_scope,
      (select summary from public.telloya_voice_leads where id = $1) as lead_summary,
      (select finalised from public.telloya_voice_leads where id = $1) as lead_finalised,
      (select created_at::text from public.telloya_voice_leads where id = $1) as lead_created_at,
      (select count(*)::int from admin_private.telloya_customer_enquiry_reviews where lead_id = $1) as reviews,
      (select count(*)::int from admin_private.commercial_usage_events where provider_call_ref = $4) as events,
      (select count(*)::int from admin_private.telloya_lead_legal_holds where lead_id = $1 and released_at is null) as holds
  `, [seeded.leadId, seeded.entitlementId, seeded.subscriptionId, seeded.callRef])
  return row
}

async function expectDeniedUnchanged(
  session: string,
  seeded: {
    leadId: string
    selector: string
    entitlementId: string
    subscriptionId: string
    callRef: string
  },
  note: string,
) {
  const before = await opsSnapshot(seeded)
  expect(await review(session, seeded.selector, "reviewed", note)).toEqual({ status: "denied" })
  expect(await reviewRows(seeded.leadId)).toEqual([])
  expect(await opsSnapshot(seeded)).toEqual(before)
}

async function operationalCounts() {
  const [row] = await rows<{
    provisions: number
    entitlements: number
    subscriptions: number
    admissions: number
    events: number
    leads: number
    communications: number
  }>(`
    select
      (select count(*)::int from public.service_provisions) as provisions,
      (select count(*)::int from public.product_entitlements) as entitlements,
      (select count(*)::int from public.commercial_subscriptions) as subscriptions,
      (select count(*)::int from admin_private.commercial_usage_admissions) as admissions,
      (select count(*)::int from admin_private.commercial_usage_events) as events,
      (select count(*)::int from public.telloya_voice_leads) as leads,
      (select count(*)::int from public.communications) as communications
  `)
  return row
}

function latestEnquiry(payload: Json) {
  return payload.enquiry as Json
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  const [clock] = await rows<{ period_start: string; period_end: string }>(`
    select
      to_char((pg_catalog.now() - interval '20 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as period_start,
      to_char((pg_catalog.now() + interval '40 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as period_end
  `)
  periodStart = clock.period_start
  periodEnd = clock.period_end
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.review@example.com', now()),
      ('${samAuth}', 'sam.review@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.review@example.com'),
      ('${sam}', 'Sam Cole', 'sam.review@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.review@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${sam}', 'email', 'sam.review@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values ('${bakery}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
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
      '${agreementId}', 'TELLOYA', 'TELLOYA-REVIEW-1', 'Telloya service agreement',
      'This agreement covers the named Telloya service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'TELLOYA', 'TELLOYA-REVIEW-1', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
      ),
      '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
      'APPROVED', '${actor}', now()
    );
  `)
  alexSession = await portalSession("alex.review@example.com", alexAuth)
  samSession = await portalSession("sam.review@example.com", samAuth)
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT review_case")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT review_case")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("customer_portal_telloya_enquiry_review_v1 historical access", () => {
  it("uses the historical-access predicate instead of appending suspended to the status list", () => {
    expect(overlaySql).toContain("customer_portal_telloya_historical_access_v1")
    expect(overlaySql).toContain("INTO STRICT lead")
    expect(overlaySql).not.toMatch(/IN\s*\(\s*'active'\s*,\s*'pilot'\s*,\s*'suspended'\s*\)/)
    expect(overlaySql).not.toMatch(/IN\s*\(\s*'active'\s*,\s*'pilot'\s*\)/)
  })

  it("grants EXECUTE to service_role only", async () => {
    for (const role of ["public", "anon", "authenticated"]) {
      expect(await canExecute(role, REVIEW_FN)).toBe(false)
    }
    expect(await canExecute("service_role", REVIEW_FN)).toBe(true)
  })

  it("lets an owned suspended enquiry be marked reviewed then resolved without mutating operations", async () => {
    expect(periodStart).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    const [inside] = await rows<{ ok: boolean }>(
      "select $1::timestamptz < pg_catalog.now() and pg_catalog.now() < $2::timestamptz as ok",
      [periodStart, periodEnd],
    )
    expect(inside.ok).toBe(true)
    const seeded = await seedOwnedEnquiry({ callerName: "Ada History" })
    await suspendProvision(seeded.entitlementId)
    const before = await operationalCounts()
    const reviewed = await review(alexSession, seeded.selector, "reviewed", "DEV QA only — no callback made.")
    expect(reviewed).toEqual({ status: "ok", reviewStatus: "reviewed" })
    const resolved = await review(alexSession, seeded.selector, "resolved", "Follow-up finished in DEV.")
    expect(resolved).toEqual({ status: "ok", reviewStatus: "resolved" })
    expect(await operationalCounts()).toEqual(before)

    const detail = await rpc<Json>("customer_portal_telloya_enquiry_v1", [alexSession, seeded.selector, ENV])
    expect(detail.status).toBe("ready")
    expect(latestEnquiry(detail)).toMatchObject({
      callerName: "Ada History",
      reviewStatus: "resolved",
      reviewNote: "Follow-up finished in DEV.",
    })
    const list = await rpc<Json>("customer_portal_telloya_enquiries_v1", [alexSession, seeded.locationSelector, ENV, 25, 0])
    expect(list.status).toBe("ready")
    expect((list.enquiries as Json[])[0]).toMatchObject({
      reviewStatus: "resolved",
      reviewNote: "Follow-up finished in DEV.",
    })
    const overview = await rpc<Json>("customer_portal_telloya_overview_v1", [alexSession, seeded.locationSelector, ENV])
    expect(overview.status).toBe("ready")
    expect(((overview.data as Json).recentEnquiries as Json[])[0]).toMatchObject({
      reviewStatus: "resolved",
      reviewNote: "Follow-up finished in DEV.",
    })
    expect(await reviewRows(seeded.leadId)).toEqual([
      { status: "reviewed", note: "DEV QA only — no callback made." },
      { status: "resolved", note: "Follow-up finished in DEV." },
    ])
  })

  it("lets an owned live pilot enquiry be marked reviewed", async () => {
    const seeded = await seedOwnedEnquiry({
      pilot: true,
      callRef: "call_pilot_review",
      callerName: "Pilot Caller",
      shopName: "Pilot review shop",
    })
    const [status] = await rows<{ service_status: string }>(
      `select service_status
         from admin_private.customer_portal_telloya_authorized_locations_v1($1)
        where location_id = $2`,
      [alex, seeded.locationId],
    )
    expect(status.service_status).toBe("pilot")
    expect(await review(alexSession, seeded.selector, "reviewed", "Pilot history still owned.")).toEqual({
      status: "ok",
      reviewStatus: "reviewed",
    })
    expect(await reviewRows(seeded.leadId)).toEqual([
      { status: "reviewed", note: "Pilot history still owned." },
    ])
  })

  it("keeps active review working on a second entitled location", async () => {
    const active = await seedOwnedEnquiry({ callRef: "call_active_review", callerName: "Active Caller" })
    expect(await review(alexSession, active.selector, "reviewed", "Looked at the live enquiry.")).toEqual({
      status: "ok",
      reviewStatus: "reviewed",
    })
    const second = await seedOwnedEnquiry({
      callRef: "call_second_active_review",
      callerName: "Second Active Caller",
      shopName: "Second active review shop",
    })
    expect(await review(alexSession, second.selector, "resolved", "Second live follow-up done.")).toEqual({
      status: "ok",
      reviewStatus: "resolved",
    })
  })

  it("replays an identical request exactly once and keeps a prior denial", async () => {
    const seeded = await seedOwnedEnquiry({ callRef: "call_replay_ok" })
    await suspendProvision(seeded.entitlementId)
    const requestId = randomUUID()
    const first = await review(alexSession, seeded.selector, "reviewed", "Same note.", requestId)
    const second = await review(alexSession, seeded.selector, "reviewed", "Same note.", requestId)
    expect(first).toEqual({ status: "ok", reviewStatus: "reviewed" })
    expect(second).toEqual(first)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_customer_enquiry_reviews where lead_id = $1",
      [seeded.leadId],
    )).toEqual([{ n: 1 }])
    expect(await review(alexSession, seeded.selector, "resolved", "Different note.", requestId)).toEqual({
      status: "conflict",
    })

    const foreign = await seedOwnedEnquiry({ callRef: "call_replay_denied", callerName: "Sam Enquiry", customer: sam })
    const deniedId = randomUUID()
    expect(await review(alexSession, foreign.selector, "reviewed", "Not mine.", deniedId)).toEqual({ status: "denied" })
    expect(await review(alexSession, foreign.selector, "reviewed", "Not mine.", deniedId)).toEqual({ status: "denied" })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.customer_commercial_command_receipts where request_id = $1",
      [deniedId],
    )).toEqual([{ n: 1 }])
  })

  it("denies cancelled, revoked and expired entitlement even when suspended", async () => {
    const canceled = await seedOwnedEnquiry({ callRef: "call_canceled" })
    await suspendProvision(canceled.entitlementId)
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set state = 'CANCELED', canceled_at = now() where id = $1`, [
      canceled.subscriptionId,
    ])
    await db.exec("set local session_replication_role = origin")
    expect(await review(alexSession, canceled.selector, "reviewed", "Canceled.")).toEqual({ status: "denied" })
    expect(await reviewRows(canceled.leadId)).toEqual([])
    expect((await opsSnapshot(canceled)).subscription_state).toBe("CANCELED")

    const revoked = await seedOwnedEnquiry({ callRef: "call_revoked" })
    await suspendProvision(revoked.entitlementId)
    await db.query(
      `update public.product_entitlements
          set state = 'REVOKED', revoked_at = now(), revoked_by = $2,
              revocation_reason = 'Access was withdrawn after a commercial review.'
        where id = $1`,
      [revoked.entitlementId, actor],
    )
    await expectDeniedUnchanged(alexSession, revoked, "Revoked.")
    expect((await opsSnapshot(revoked)).entitlement_state).toBe("REVOKED")

    const expired = await seedOwnedEnquiry({ callRef: "call_expired" })
    await suspendProvision(expired.entitlementId)
    await db.query(
      `update public.product_entitlements set state = 'EXPIRED', eligible_to = now() - interval '1 hour' where id = $1`,
      [expired.entitlementId],
    )
    await expectDeniedUnchanged(alexSession, expired, "Expired.")
    expect((await opsSnapshot(expired)).entitlement_state).toBe("EXPIRED")
  })

  it("denies setup, the wrong customer, grant-unrelated ineligible leads, and invalid input", async () => {
    const setup = await seedOwnedEnquiry({ live: false, callRef: "call_setup" })
    await expectDeniedUnchanged(alexSession, setup, "Still in setup.")
    expect((await opsSnapshot(setup)).provision_state).toBe("READY_FOR_PROVIDER_VERIFICATION")

    const owned = await seedOwnedEnquiry({ callRef: "call_wrong_customer" })
    await expectDeniedUnchanged(samSession, owned, "Sam should not review this.")

    const orphan = await lead({
      providerCallRef: "call_demo_orphan",
      callerName: "Demo",
      businessId: bakery,
      locationId: high,
    })
    expect(await review(alexSession, await enquirySelector(orphan), "reviewed", "Demo lead.")).toEqual({ status: "denied" })
    expect(await reviewRows(orphan)).toEqual([])

    const otherLane = await seedOwnedEnquiry({ callRef: "call_wrong_lane" })
    await db.query("update public.telloya_voice_leads set call_scope = 'admin_web_qa' where id = $1", [otherLane.leadId])
    await expectDeniedUnchanged(alexSession, otherLane, "Wrong lane.")
    expect((await opsSnapshot(otherLane)).lead_scope).toBe("admin_web_qa")

    const unfinished = await seedOwnedEnquiry({ callRef: "call_open" })
    await db.query("update public.telloya_voice_leads set finalised = false, finalised_by = null where id = $1", [
      unfinished.leadId,
    ])
    await expectDeniedUnchanged(alexSession, unfinished, "Not finalised.")
    expect((await opsSnapshot(unfinished)).lead_finalised).toBe(false)

    const redacted = await seedOwnedEnquiry({ callRef: "call_redacted" })
    await db.query("update public.telloya_voice_leads set summary = 'redacted' where id = $1", [redacted.leadId])
    await expectDeniedUnchanged(alexSession, redacted, "Redacted.")
    expect((await opsSnapshot(redacted)).lead_summary).toBe("redacted")

    expect(await review(alexSession, "not-a-selector", "reviewed", "Bad selector.")).toEqual({ status: "invalid" })
    expect(await review(alexSession, owned.selector, "reviewed", "x".repeat(501))).toEqual({ status: "invalid" })
    expect(await rpc<Json>("customer_portal_telloya_enquiry_review_v1", [
      alexSession, randomUUID(), ENV, { selector: owned.selector, status: "done", note: "nope" },
    ])).toEqual({ status: "invalid" })
    expect(await rpc<Json>("customer_portal_telloya_enquiry_review_v1", [
      alexSession, randomUUID(), "staging", { selector: owned.selector, status: "reviewed", note: "lab" },
    ])).toEqual({ status: "unauthorized" })
    expect(await rpc<Json>("customer_portal_telloya_enquiry_review_v1", [
      hash("missing-session"), randomUUID(), ENV, { selector: owned.selector, status: "reviewed", note: "signed out" },
    ])).toEqual({ status: "unauthorized" })
  })

  it("keeps historical review after an expired DEV grant and does not invent self-service settings copy", async () => {
    const seeded = await seedOwnedEnquiry({ callRef: "call_grant_expired" })
    await suspendProvision(seeded.entitlementId)
    await db.query(
      `insert into admin_private.telloya_named_operational_grants(
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) values (
        'dev', $1, $2, $3, 'Expired DEV operational grant after the test window.', 'direct_dial',
        now() - interval '1 hour', '+447700900123', 'agent_history_01', '+441632960001'
      )`,
      [seeded.subscriptionId, seeded.locationId, seeded.businessId],
    )
    expect(await review(alexSession, seeded.selector, "reviewed", "Grant expired, history remains.")).toEqual({
      status: "ok",
      reviewStatus: "reviewed",
    })
    const settings = await rpc<Json>("customer_portal_telloya_settings_v1", [alexSession, seeded.locationSelector, ENV])
    expect(settings.status).toBe("ready")
    const notes = JSON.stringify((settings.settings as Json).notes)
    expect(notes).toContain("This page cannot change your plan or cancel the service")
    expect(notes).not.toMatch(/invent self-service controls/i)
  })

  it("denies an owned enquiry when the same location has two subscriptions", async () => {
    const seeded = await seedOwnedEnquiry({ callRef: "call_ambiguous_subs" })
    const sibling = randomUUID()
    const siblingEntitlement = randomUUID()
    const siblingRef = nextPublicRef()
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.commercial_subscriptions(
        id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref,
        current_period_start, current_period_end, stripe_customer_id, stripe_subscription_id, canceled_at
      ) values (
        $1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'CANCELED',
        4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-TERMS-1',
        $6::timestamptz, $7::timestamptz, $8, $9, now()
      )`,
      [
        sibling,
        siblingRef,
        alex,
        seeded.businessId,
        telloyaPlan,
        periodStart,
        periodEnd,
        "cus_ReviewAmbiguous",
        `sub_${siblingRef.replace(/-/g, "")}`,
      ],
    )
    await db.query(
      `insert into public.product_entitlements(
        id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state, eligible_from, eligible_to
      ) values ($1, $2, $3, 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', $4, 'EXPIRED', now() - interval '40 days', now() - interval '1 day')`,
      [siblingEntitlement, seeded.businessId, seeded.locationId, sibling],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.customer_portal_telloya_authorized_locations_v1($1) where location_id = $2",
      [alex, seeded.locationId],
    )).toEqual([{ n: 0 }])
    await expectDeniedUnchanged(alexSession, seeded, "Ambiguous ownership.")
    expect((await opsSnapshot(seeded)).subscription_state).toBe("ACTIVE")
    expect((await opsSnapshot(seeded)).provision_state).toBe("LIVE")
  })

  it("denies a 90-day retention cutoff and an active legal hold without writing a review", async () => {
    const aged = await seedOwnedEnquiry({ callRef: "call_retention_cutoff" })
    await db.query(
      "update public.telloya_voice_leads set created_at = now() - interval '91 days', updated_at = now() - interval '91 days' where id = $1",
      [aged.leadId],
    )
    await expectDeniedUnchanged(alexSession, aged, "Older than retention.")
    const [age] = await rows<{ days: number }>(
      "select floor(extract(epoch from (pg_catalog.now() - created_at)) / 86400)::int as days from public.telloya_voice_leads where id = $1",
      [aged.leadId],
    )
    expect(age.days).toBeGreaterThanOrEqual(90)

    const held = await seedOwnedEnquiry({ callRef: "call_legal_hold" })
    await db.query(
      "insert into admin_private.telloya_lead_legal_holds(lead_id, reason) values ($1, 'dispute_hold')",
      [held.leadId],
    )
    await expectDeniedUnchanged(alexSession, held, "Held for dispute.")
    expect((await opsSnapshot(held)).holds).toBe(1)
  })
})
