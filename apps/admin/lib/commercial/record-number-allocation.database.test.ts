import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { parseSetupHandover } from "../../../customer/lib/portal/onboarding/handover-parse"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"

const db = new PGlite()
const alex = "a033a000-0000-4000-8000-0000000000a1"
const alexAuth = "a033a000-0000-4000-8000-0000000000d4"
const blake = "a033a000-0000-4000-8000-0000000000b2"
const blakeAuth = "a033a000-0000-4000-8000-0000000000d5"
const actor = "a033a000-0000-4000-8000-0000000000aa"
const adminUser = "11111111-1111-4111-8111-111111111111"
const bakery = "a033a000-0000-4000-8000-000000000011"
const twin = "a033a000-0000-4000-8000-000000000012"
const kitchen = "a033a000-0000-4000-8000-000000000015"
const other = "a033a000-0000-4000-8000-000000000016"
const high = "a033a000-0000-4000-8000-000000000021"
const dock = "a033a000-0000-4000-8000-000000000022"
const oven = "a033a000-0000-4000-8000-000000000024"
const counter = "a033a000-0000-4000-8000-000000000025"
const yard = "a033a000-0000-4000-8000-000000000026"
const stripeCustomer = "cus_NffrFeUfNV2Hib"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const adminToken = "a".repeat(64)
const challenge = "c".repeat(64)
const reason = "Begin setup after the verified payment."
const sqlPath = new URL("../../../../supabase/migrations/20261105200000_admin_commercial_record_number_allocation_v1.sql", import.meta.url)

type Row = Record<string, unknown>
let session = ""
let planNumber = 400
let refNumber = 0
let serial = 0

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function nextRef() {
  let cursor = refNumber + 80
  refNumber += 1
  let body = ""
  for (let index = 0; index < 6; index += 1) {
    body = alphabet[cursor % alphabet.length] + body
    cursor = Math.floor(cursor / alphabet.length)
  }
  return `VC-26-${body}`
}

function stripeIds() {
  serial += 1
  const suffix = serial.toString(36).toUpperCase().padStart(4, "A").replace(/0/g, "A").replace(/1/g, "B")
  return {
    priceId: `price_Begin${suffix}`,
    sessionId: `cs_test_begin${suffix}`,
    eventId: `evt_begin${suffix}`,
    invoiceId: `in_begin${suffix}`,
    stripeSubscriptionId: `sub_begin${suffix}`,
  }
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

async function locationSelector(id: string) {
  return (await rows<{ s: string }>(
    "select admin_private.customer_portal_telloya_location_selector_v1($1::uuid) as s",
    [id],
  ))[0].s
}

async function cycleFields(tokenHash: string, reference: string, locationId: string) {
  const review = await rpc<Row>("customer_portal_receptionist_review_v1", [tokenHash, reference])
  const place = ((review.locations as Row[]) ?? []).find(row => row.locationId === locationId)
    ?? ((review.locations as Row[]) ?? [])[0]
  return {
    snapshotAttestationId: place?.snapshotAttestationId,
    approvalCycleSeq: place?.approvalCycleSeq == null ? undefined : Number(place.approvalCycleSeq),
  }
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

function renderVersionOne(summary: string, link: string) {
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  return {
    html: `<p>${escape(summary)}</p><p><a href="${escape(link)}">Open the controlled test record</a></p>`,
    text: `${summary}\n${link}`,
  }
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(randomBytes(32).toString("hex"))
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(started.status)
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(confirmed.status)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(JSON.stringify(finished))
  return sessionHash
}

async function agreement(product: "TELLOYA" | "COMPLETE", versionRef: string) {
  const title = `${product === "TELLOYA" ? "Telloya" : "Complete"} service agreement`
  const body = `This agreement covers the named ${product === "TELLOYA" ? "Telloya" : "Complete"} service for the selected locations only.`
  const cancellation = "Cancel in writing before the next billing date."
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, $2, $3, $4, $5, $6,
      admin_private.commercial_agreement_hash_v1($2, $3, $4, $5, $6, $7::jsonb),
      $7::jsonb, 'APPROVED', $8, now()
    )`,
    [randomUUID(), product, versionRef, title, body, cancellation, confirmations, actor],
  )
}

async function offer(
  product: "TELLOYA" | "COMPLETE",
  business: string,
  locations: string[],
  amount: number,
  extras: { managed?: boolean; customer?: string; email?: string } = {},
) {
  const ref = nextRef()
  const terms = `${product}-BEG-${ref.slice(-4)}`
  const guardQuantity = product === "COMPLETE" ? 1 : 0
  const managedCharge = extras.managed ? 999 : 0
  const id = randomUUID()
  const version = ++planNumber
  const telloyaQuantity = locations.length
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, $2, $3, 'DRAFT', now() - interval '30 days' + make_interval(mins => $3), 'MONTH', 'GBP', $4, 'NOT_APPLICABLE', $5)`,
    [id, product, version, amount - managedCharge, terms],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values ($1, 'TELLOYA', $2, 'LOCATION')`,
    [id, telloyaQuantity],
  )
  if (product === "COMPLETE") {
    await db.query(
      `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values ($1, 'GUARD', 1, 'LOCATION')`,
      [id],
    )
  }
  await db.query(
    `update public.plan_versions set effective_to = now() - interval '30 days' + make_interval(mins => $2)
     where product_code = $1 and status = 'APPROVED' and effective_to is null`,
    [product, version],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])
  await agreement(product, terms)
  const subscription = randomUUID()
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', 'NOT_APPLICABLE', 'MONTH', $7)`,
    [subscription, ref, extras.customer ?? alex, business, id, amount, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', $2, $2)`,
    [subscription, telloyaQuantity],
  )
  if (guardQuantity > 0) {
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'GUARD', 1, 1)`,
      [subscription],
    )
  }
  if (extras.managed) {
    await db.query(
      `insert into admin_private.commercial_offer_managed_number(subscription_id, amount_minor, routing_minutes, connection_method)
       values ($1, 999, 1000, 'managed_business_number')`,
      [subscription],
    )
  }
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const request = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, $6, $4, 'VOICE', 'OFFERED', $5)`,
    [request, extras.customer ?? alex, business, product, subscription, extras.email ?? "alex.begin@example.com"],
  )
  for (const location of locations) {
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [request, location],
    )
  }
  const guardUnit = guardQuantity > 0 ? 999 : null
  const base = amount - (guardUnit ?? 0) * guardQuantity - managedCharge
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'GROWTH', 'Growth', 300, false, $3, $4, 25,
      admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, $3, $4, 25),
      'APPROVED', $5, now()
    )`,
    [randomUUID(), id, base, guardUnit, actor],
  )
  const versionRow = await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  )
  return {
    subscription, ref, amount, product, business, request, locations, customer: extras.customer ?? alex,
    version: versionRow[0].record_version,
    managed: extras.managed === true,
    conditions: {
      tier: "Growth", includedMinutes: 300, minutesRollover: false, baseAmountMinor: base,
      guardIncluded: guardQuantity > 0, guardUnitMinor: guardUnit, guardQuantity,
      overagePermitted: true, overageRateMinor: 25,
      ...(extras.managed ? {
        managedBusinessNumberIncluded: true,
        managedBusinessNumberMinor: 999,
        managedRoutingMinutes: 1000,
      } : {}),
    },
  }
}

function consent(prepared: Awaited<ReturnType<typeof offer>>) {
  return {
    offerVersion: prepared.version,
    priceMinor: prepared.amount,
    taxBehaviour: "NOT_APPLICABLE",
    taxMinor: null,
    cadence: "MONTH",
    agreementRef: `${prepared.product}-BEG-${prepared.ref.slice(-4)}`,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations: { business_authority: true },
    conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
  }
}

async function prepareCheckout(options: {
  product?: "TELLOYA" | "COMPLETE"
  business?: string
  locations?: string[]
  amount?: number
  managed?: boolean
  customer?: string
  email?: string
  portalSession?: string
  stripeCustomerId?: string
} = {}) {
  const product = options.product ?? "TELLOYA"
  const customer = options.customer ?? alex
  const email = options.email ?? (customer === blake ? "blake.begin@example.com" : "alex.begin@example.com")
  const portal = options.portalSession ?? session
  const mappedStripe = options.stripeCustomerId
    ?? (customer === blake ? `cus_${customer.replace(/-/g, "").slice(0, 14)}` : stripeCustomer)
  const ids = stripeIds()
  const prepared = await offer(
    product,
    options.business ?? (product === "COMPLETE" ? kitchen : bakery),
    options.locations ?? (product === "COMPLETE" ? [oven, counter] : [high, dock]),
    options.amount ?? (options.managed ? 8899 : product === "COMPLETE" ? 14900 : 7900),
    { managed: options.managed, customer, email },
  )
  const accepted = await rpc<Row>("customer_portal_commercial_offer_command_v1", [
    portal, randomUUID(), prepared.ref, JSON.stringify(consent(prepared)),
  ])
  if (accepted?.status !== "success") throw new Error(`accept ${JSON.stringify(accepted)}`)
  const started = await rpc<Row>("customer_portal_commercial_payment_prepare_v1", [portal, randomUUID(), prepared.ref])
  if (started?.status !== "success") throw new Error(`prepare ${JSON.stringify(started)}`)
  const priced = await rpc<Row>("commercial_payment_record_price_v1", [started.priceOperationId, ids.priceId, `prod_${ids.priceId.slice(6, 18)}`])
  if (priced?.status !== "success") throw new Error(`price ${JSON.stringify(priced)}`)
  await db.query(
    `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1, $2) on conflict (customer_id) do nothing`,
    [customer, mappedStripe],
  )
  const recorded = await rpc<Row>("commercial_payment_record_checkout_v1", [started.providerOperationId, ids.sessionId])
  if (recorded?.status !== "success") throw new Error(`checkout ${JSON.stringify(recorded)}`)
  return { prepared, started, ...ids, amount: prepared.amount, stripeCustomerId: mappedStripe }
}

function facts(armed: Awaited<ReturnType<typeof prepareCheckout>>, overrides: Record<string, unknown> = {}) {
  return {
    eventId: armed.eventId,
    invoiceId: armed.invoiceId,
    checkoutSessionId: armed.sessionId,
    stripeCustomerId: armed.stripeCustomerId,
    stripeSubscriptionId: armed.stripeSubscriptionId,
    checkoutSubscriptionId: armed.stripeSubscriptionId,
    stripePriceId: armed.priceId,
    currency: "gbp",
    invoiceStatus: "paid",
    amountDueMinor: armed.amount,
    amountPaidMinor: armed.amount,
    quantity: 1,
    lineCount: 1,
    discountMinor: 0,
    taxMinor: 0,
    periodStart,
    periodEnd,
    billingReason: "subscription_create",
    livemode: false,
    automaticTax: false,
    trial: false,
    refunded: false,
    disputed: false,
    subscriptionStatus: "active",
    cancelAtPeriodEnd: false,
    schedulePresent: false,
    subscriptionLivemode: false,
    subscriptionCustomerId: armed.stripeCustomerId,
    subscriptionPriceId: armed.priceId,
    subscriptionQuantity: 1,
    subscriptionPeriodStart: periodStart,
    subscriptionPeriodEnd: periodEnd,
    commercialCustomerId: armed.prepared.customer ?? alex,
    commercialSubscriptionId: armed.prepared.subscription,
    acceptanceId: String(armed.started.acceptanceId),
    checkoutOperationId: String(armed.started.providerOperationId),
    checkoutMode: "subscription",
    checkoutStatus: "complete",
    checkoutPaymentStatus: "paid",
    checkoutLivemode: false,
    checkoutCustomerId: armed.stripeCustomerId,
    conflictingMetadata: false,
    checkoutMetadataCustomerId: armed.prepared.customer ?? alex,
    checkoutMetadataSubscriptionId: armed.prepared.subscription,
    checkoutMetadataAcceptanceId: String(armed.started.acceptanceId),
    checkoutMetadataOperationId: String(armed.started.providerOperationId),
    subscriptionMetadataCustomerId: armed.prepared.customer ?? alex,
    subscriptionMetadataSubscriptionId: armed.prepared.subscription,
    subscriptionMetadataAcceptanceId: String(armed.started.acceptanceId),
    subscriptionMetadataOperationId: String(armed.started.providerOperationId),
    ...overrides,
  }
}

async function pay(options: Parameters<typeof prepareCheckout>[0] = {}) {
  const armed = await prepareCheckout(options)
  await rpc("payment_receive_stripe_event_v1", [armed.eventId, "invoice.paid", armed.invoiceId, false])
  const leased = await rpc<Row>("commercial_payment_invoice_claim_v1", [armed.eventId, armed.priceId, armed.stripeCustomerId])
  const settled = await rpc<Row>("commercial_payment_settle_initial_invoice_v1", [
    leased.jobId, leased.leaseToken, JSON.stringify(facts(armed)),
  ])
  if (settled?.status !== "settled") throw new Error(`settle ${JSON.stringify(settled)}`)
  return armed
}

async function versions(subscription: string) {
  const found = await rows<{ subscription_version: number; request_id: string; request_version: number; amount_minor: number }>(
    `select subscription.record_version as subscription_version, request.id as request_id,
            request.record_version as request_version, subscription.amount_minor
     from public.commercial_subscriptions subscription
     join public.onboarding_requests request on request.commercial_subscription_id = subscription.id
     where subscription.id = $1 and request.state not in ('CLOSED', 'DECLINED')`,
    [subscription],
  )
  return found[0]
}

function commandPayload(current: Awaited<ReturnType<typeof versions>>, business: string, extra: Record<string, unknown> = {}) {
  return {
    customerId: alex,
    businessId: business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    reason,
    ...extra,
  }
}

async function begin(armed: Awaited<ReturnType<typeof pay>>, request = randomUUID(), extra: Record<string, unknown> = {}, version?: number) {
  const current = await versions(armed.prepared.subscription)
  return rpc<Row>("admin_commercial_begin_setup_v1", [
    adminToken,
    request,
    armed.prepared.subscription,
    version ?? current.subscription_version,
    JSON.stringify(commandPayload(current, armed.prepared.business, {
      customerId: armed.prepared.customer,
      ...extra,
    })),
  ])
}

async function effects(subscription: string) {
  const found = await rows<{
    entitlements: number
    guard_entitlements: number
    provisions: number
    live: number
    profile: number
    provider_fields: number
    communications: number
    guard_coverages: number
    allocations: number
    cases: number
    evidence: number
    amount_minor: number
    request_state: string
  }>(
    `select
      (select count(*)::int from public.product_entitlements where commercial_subscription_id = $1 and component_code = 'TELLOYA') as entitlements,
      (select count(*)::int from public.product_entitlements where commercial_subscription_id = $1 and component_code = 'GUARD') as guard_entitlements,
      (select count(*)::int from public.service_provisions provision
        join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
        where entitlement.commercial_subscription_id = $1) as provisions,
      (select count(*)::int from public.service_provisions provision
        join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
        where entitlement.commercial_subscription_id = $1 and provision.state = 'LIVE') as live,
      (select count(*)::int from public.service_provisions provision
        join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
        where entitlement.commercial_subscription_id = $1 and provision.state = 'PROFILE_REQUIRED'
          and provision.profile_ready_at is null and provision.agent_configured_at is null
          and provision.number_allocated_at is null and provision.provider_binding_ref is null
          and provision.forwarding_instructed_at is null and provision.provider_test_call_ref is null
          and provision.customer_confirmed_at is null and provision.live_at is null) as profile,
      (select count(*)::int from public.service_provisions where provider_binding_ref is not null or number_allocated_at is not null) as provider_fields,
      (select count(*)::int from public.communications) as communications,
      (select count(*)::int from public.guard_coverages) as guard_coverages,
      (select count(*)::int from public.bundle_guard_allocations) as allocations,
      (select count(*)::int from public.cases) as cases,
      (select count(*)::int from public.commercial_payment_evidence where subscription_id = $1) as evidence,
      (select amount_minor from public.commercial_subscriptions where id = $1) as amount_minor,
      (select state from public.onboarding_requests where commercial_subscription_id = $1 and state <> 'DECLINED' order by created_at desc limit 1) as request_state`,
    [subscription],
  )
  return found[0]
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.begin@example.com', now()),
      ('${blakeAuth}', 'blake.begin@example.com', now()),
      ('${actor}', 'actor.begin@example.com', now()),
      ('${adminUser}', 'admin@profilerelaunch.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.begin@example.com'),
      ('${blake}', 'Blake Porter', 'blake.begin@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.begin@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${blake}', 'email', 'blake.begin@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values
      ('${bakery}', 'Harbour Bakery'),
      ('${twin}', 'Harbour Bakery'),
      ('${kitchen}', 'Complete Kitchen'),
      ('${other}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock'),
      ('${yard}', '${twin}', 'GB', 'Yard'),
      ('${oven}', '${kitchen}', 'GB', 'Oven'),
      ('${counter}', '${kitchen}', 'GB', 'Counter');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
      ('${alex}', '${twin}', 'verified', now(), '${actor}', 'Mailbox already proved for the second Bakery'),
      ('${alex}', '${kitchen}', 'verified', now(), '${actor}', 'Mailbox already proved for Kitchen'),
      ('${blake}', '${other}', 'verified', now(), '${actor}', 'Mailbox already proved for Other Bakery');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(twin, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(kitchen, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(other, actor, "GB"))
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT'),
      ('COMPLETE', 'Complete', 'BUNDLE', 'DRAFT')
     on conflict (code) do nothing`,
  )
  session = await portalSession("alex.begin@example.com", alexAuth)
  if (await rpc("admin_begin_otp_v1", [challenge]) !== adminUser) throw new Error("admin otp did not start")
  if (await rpc("admin_attempt_otp_v1", [challenge]) !== adminUser) throw new Error("admin otp was not attempted")
  if (await rpc("admin_finish_otp_v1", [challenge, adminToken, adminUser]) !== true) throw new Error("admin otp did not finish")
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT confirm_preferences")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT confirm_preferences")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const

function openingHours(kind: "day" | "overnight" | "bad-break" = "day") {
  return days.map(day => {
    if (day === "sunday") return { day, closed: true, opens: null, closes: null, breaks: [] }
    if (kind === "overnight" && day === "friday") {
      return { day, closed: false, opens: "22:00", closes: "02:00", breaks: [{ starts: "23:00", ends: "23:30" }] }
    }
    if (kind === "bad-break" && day === "friday") {
      return { day, closed: false, opens: "22:00", closes: "02:00", breaks: [{ starts: "12:00", ends: "13:00" }] }
    }
    return {
      day,
      closed: false,
      opens: "09:00",
      closes: "17:30",
      breaks: day === "monday" ? [{ starts: "12:00", ends: "12:30" }] : [],
    }
  })
}

function preferenceBody(
  current: { request_id: string; request_version: number },
  business: string,
  location: string,
  version = 0,
  patch: { preferences?: Record<string, unknown>; confirmation?: Record<string, unknown>; drop?: string } = {},
) {
  const preferences = {
    timezone: "Europe/London",
    openingHours: openingHours(),
    exceptionalHours: "No exceptional hours are agreed.",
    outOfHours: "Take a message and say the business is closed.",
    greeting: "Thank you for calling Harbour Bakery.",
    enquiryDetails: ["Caller name", "Callback number", "Reason for calling"],
    callbackInstructions: "Offer a callback only inside the stated windows.",
    callbackWindows: [{ day: "monday", starts: "10:00", ends: "12:00" }],
    urgentRules: "There is no emergency cover. Take a message for the next working day.",
    directContactRules: "Pass the caller to the business only when they ask for a person.",
    specialInstructions: null,
    voicePresentation: "no_preference",
    accent: "British",
    spokenLanguage: "en-GB",
    additionalLanguages: ["cy"],
    pronunciationNotes: null,
    ...patch.preferences,
  }
  const confirmation = {
    source: "telephone",
    communicationId: null,
    messageId: null,
    attestation: "The customer confirmed these preferences by telephone.",
    customerConfirmedAt: "2026-11-04T15:00:00.000Z",
    ...patch.confirmation,
  }
  const body: Record<string, unknown> = {
    customerId: alex,
    businessId: business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: version,
    preferences,
    confirmation,
  }
  if (patch.drop) delete (body.preferences as Record<string, unknown>)[patch.drop]
  return body
}

async function confirm(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    version?: number
    subscriptionVersion?: number
    patch?: Parameters<typeof preferenceBody>[4]
    customerId?: string
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const body = preferenceBody(current, armed.prepared.business, location, options.version ?? 0, options.patch)
  body.customerId = options.customerId ?? armed.prepared.customer ?? alex
  return rpc<Row>("admin_commercial_confirm_preferences_v1", [
    adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
}


async function provisionVersion(subscription: string, location: string) {
  const found = await rows<{ record_version: number }>(
    `select provision.record_version
     from public.service_provisions provision
     join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
     where entitlement.commercial_subscription_id = $1 and provision.location_id = $2`,
    [subscription, location],
  )
  return found[0]?.record_version ?? 1
}

async function configure(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    preferenceVersion?: number
    provisionVersion?: number
    configurationVersion?: number
    subscriptionVersion?: number
    customerId?: string
    agentRef?: string
    environment?: "dev" | "production"
    attestation?: string
    staffConfirmed?: boolean
    revision?: string
    drop?: string
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const provider: Record<string, unknown> = {
    provider: "telloya_voice",
    environment: options.environment ?? "dev",
    agentRef: options.agentRef ?? `agent-${location.slice(-4)}`,
    revision: options.revision ?? "rev-0004",
    chosenVoice: "Harbour",
    chosenLanguage: "en-GB",
    attestation: options.attestation ?? "The operator recorded this configuration in the provider console.",
    staffConfirmed: options.staffConfirmed ?? true,
  }
  if (options.drop) delete provider[options.drop]
  const body: Record<string, unknown> = {
    customerId: options.customerId ?? armed.prepared.customer ?? alex,
    businessId: armed.prepared.business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: options.preferenceVersion ?? 1,
    provisionVersion: options.provisionVersion ?? await provisionVersion(armed.prepared.subscription, location),
    configurationVersion: options.configurationVersion ?? 0,
    provider,
  }
  return rpc<Row>("admin_commercial_confirm_ai_configuration_v1", [
    adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
}

async function allocate(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    preferenceVersion?: number
    provisionVersion?: number
    configurationVersion?: number
    allocationVersion?: number
    subscriptionVersion?: number
    customerId?: string
    agentRef?: string
    environment?: "dev" | "production"
    e164?: string
    allocationRef?: string
    attestation?: string
    staffConfirmed?: boolean
    revision?: string
    drop?: string
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const provider: Record<string, unknown> = {
    provider: "telloya_voice",
    environment: options.environment ?? "dev",
    agentRef: options.agentRef ?? `agent-${location.slice(-4)}`,
    revision: options.revision ?? "rev-0004",
    e164: options.e164 ?? "+441632960441",
    allocationRef: options.allocationRef ?? `evidence-${location.slice(-4)}`,
    attestation: options.attestation ?? "The operator recorded this assigned number from the provider allocation.",
    staffConfirmed: options.staffConfirmed ?? true,
  }
  if (options.drop) delete provider[options.drop]
  const body: Record<string, unknown> = {
    customerId: options.customerId ?? armed.prepared.customer ?? alex,
    businessId: armed.prepared.business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: options.preferenceVersion ?? 1,
    provisionVersion: options.provisionVersion ?? await provisionVersion(armed.prepared.subscription, location),
    configurationVersion: options.configurationVersion ?? 1,
    allocationVersion: options.allocationVersion ?? 0,
    provider,
  }
  return rpc<Row>("admin_commercial_record_number_allocation_v1", [
    adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
}

async function ready(locations: string[], options: Parameters<typeof pay>[0] = {}) {
  const armed = await pay({ locations, ...options })
  if ((await begin(armed)).status !== "success") throw new Error("begin")
  for (const location of locations) {
    if ((await confirm(armed, location)).status !== "success") throw new Error(`preferences ${location}`)
  }
  for (const location of locations) {
    const configured = await configure(armed, location, { agentRef: `agent-${location.slice(-4)}` })
    if (configured.status !== "success") throw new Error(`configure ${location} ${JSON.stringify(configured)}`)
  }
  return armed
}

describe("audited record number allocation", () => {
  it("keeps the command service-role only and does not buy a number or open routing", async () => {
    const source = readFileSync(sqlPath, "utf8")
    expect(source).toContain("Do not apply 20261105200000 to DEV")
    expect(source).toContain("Do not apply 20261105200000 to Production")
    expect(source).toContain("OPERATOR_ATTESTED")
    expect(source).toContain("telloya-voice-number:")
    expect(source).toContain("commercial_provider_number_owners")
    expect(source).toContain("commercial_authoritative_allocation_id_v1")
    expect(source).toContain("CREATE OR REPLACE FUNCTION admin_private.telloya_voice_binding_guard_v1()")
    expect(source).toContain("SECURITY DEFINER")
    expect(source).toContain("preferences_complete := false")
    expect(source).not.toContain("INDEPENDENTLY_VERIFIED")
    expect(source).not.toContain("INSERT INTO public.telloya_voice_number_bindings")
    expect(source).not.toContain("state = 'LIVE'")
    expect(source).toContain("REVOKE ALL ON FUNCTION public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)")
    expect(source).toContain("GRANT EXECUTE ON FUNCTION public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)")
    expect(source).toContain("'record_number_allocation'")
    expect(source).not.toMatch(/\bretell\b|\bResend\b|ADMIN_COMMERCIAL_RECORD_NUMBER_ALLOCATION_ENABLED|voice_id/i)
    const privilege = await rows<{ anon: boolean; authenticated: boolean; service: boolean }>(
      `select has_function_privilege('anon', 'public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)', 'execute') as authenticated,
              has_function_privilege('service_role', 'public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)', 'execute') as service`,
    )
    expect(privilege[0]).toEqual({ anon: false, authenticated: false, service: true })
  })

  it("records one Telloya location and leaves forwarding, testing, Guard, and routing untouched", async () => {
    const armed = await ready([high])
    const before = await effects(armed.prepared.subscription)
    const bindings = await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)
    const recorded = await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960441" })
    expect(recorded).toMatchObject({
      status: "success",
      allocationVersion: 1,
      verificationBasis: "OPERATOR_ATTESTED",
      provisionState: "FORWARDING_REQUIRED",
      routingActive: false,
      allocationComplete: true,
      recordedCount: 1,
      locationCount: 1,
      nextAction: "Record forwarding instructions",
      e164: "+441632960441",
    })
    const provision = await rows<{ state: string; binding: string; forwarding: string | null; test_ref: string | null; tested: string | null; confirmed: string | null; live: string | null }>(
      `select state, provider_binding_ref as binding, forwarding_instructed_at as forwarding,
              provider_test_call_ref as test_ref, agent_test_passed_at as tested,
              customer_confirmed_at as confirmed, live_at as live
       from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(provision[0].state).toBe("FORWARDING_REQUIRED")
    expect(provision[0].binding).toMatch(/^alloc:[0-9a-f-]{36}$/)
    expect(provision[0].forwarding).toBeNull()
    expect(provision[0].test_ref).toBeNull()
    expect(provision[0].tested).toBeNull()
    expect(provision[0].confirmed).toBeNull()
    expect(provision[0].live).toBeNull()
    const after = await effects(armed.prepared.subscription)
    expect(after.communications).toBe(before.communications)
    expect(after.guard_coverages).toBe(0)
    expect(after.allocations).toBe(0)
    expect(after.live).toBe(0)
    expect(after.evidence).toBe(before.evidence)
    expect(after.amount_minor).toBe(before.amount_minor)
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual(bindings)
    const handover = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(handover?.message).toBe("Your receptionist number has been recorded. We're preparing the forwarding instructions and final service checks.")
    expect((handover?.checklist as { state: string }[])[3].state).toBe("planned")
    const customer = await rpc<Row>("customer_portal_setup_handover_v1", [session])
    const text = JSON.stringify(customer)
    expect(text).toContain("Your receptionist number has been recorded. We're preparing the forwarding instructions and final service checks.")
    expect(text).not.toContain("+441632960441")
    expect(text).not.toContain("agent-0021")
    expect(text).not.toContain("evidence-0021")
    expect(text).not.toContain("OPERATOR_ATTESTED")
    expect(text).not.toContain("allocationProgress")
    expect(text).not.toContain("forwarding is ready")
    const blakePending = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["blake.begin@example.com", blakePending])).status).toBe("ok")
    expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [blakePending])).status).toBe("ok")
    const blakeHash = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [blakePending, blakeHash, blakeAuth, "blake.begin@example.com"])).status).toBe("ok")
    const other = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [blakeHash]))
    expect(other).not.toContain(armed.prepared.ref)
    expect(other).not.toContain("+441632960441")
  })

  it("records locations independently for Telloya and Complete without marking the number active", async () => {
    const armed = await ready([high, dock])
    const first = await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960451" })
    expect(first).toMatchObject({
      status: "success",
      allocationComplete: false,
      recordedCount: 1,
      locationCount: 2,
      nextAction: "Record provider and number allocation",
      routingActive: false,
    })
    const second = await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960452" })
    expect(second).toMatchObject({
      status: "success",
      allocationComplete: true,
      recordedCount: 2,
      nextAction: "Record forwarding instructions",
    })
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const progress = queue?.items.find(entry => entry.reference === armed.prepared.ref)?.allocationProgress as { recordedCount: number; locationCount: number }
    expect(progress).toMatchObject({ recordedCount: 2, locationCount: 2 })
    const complete = await ready([oven, counter], { product: "COMPLETE", business: kitchen })
    expect(await allocate(complete, oven, { agentRef: "agent-0024", e164: "+441632960461" })).toMatchObject({ status: "success", allocationComplete: false })
    expect(await allocate(complete, counter, { agentRef: "agent-0025", e164: "+441632960462" })).toMatchObject({
      status: "success",
      allocationComplete: true,
      nextAction: "Record forwarding instructions",
    })
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.guard_coverages`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or forwarding_instructed_at is not null or agent_test_passed_at is not null`)).toEqual([{ count: 0 }])
  })

  it("rejects a skipped setup step, a missing configuration, and a stale preference or configuration", async () => {
    const unpaid = await pay({ locations: [high] })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021" })).toMatchObject({ status: "denied", reason: "setup" })
    expect(await begin(unpaid)).toMatchObject({ status: "success" })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021" })).toMatchObject({ status: "denied", reason: "preferences" })
    expect(await confirm(unpaid, high)).toMatchObject({ status: "success" })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021" })).toMatchObject({ status: "denied", reason: "configuration" })
    expect(await configure(unpaid, high, { agentRef: "agent-0021" })).toMatchObject({ status: "success" })
    const corrected = await confirm(unpaid, high, { version: 1, patch: { preferences: { greeting: "Thank you for calling the corrected bakery." } } })
    expect(corrected).toMatchObject({ status: "success", preferenceVersion: 2 })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021", preferenceVersion: 2, configurationVersion: 1 })).toMatchObject({ status: "denied", reason: "configuration" })
    expect(await configure(unpaid, high, { agentRef: "agent-0021", preferenceVersion: 2, configurationVersion: 1 })).toMatchObject({ status: "success", configurationVersion: 2 })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021", preferenceVersion: 1, configurationVersion: 1 })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await allocate(unpaid, high, { agentRef: "agent-0021", preferenceVersion: 2, configurationVersion: 1 })).toMatchObject({ status: "conflict", reason: "version" })
    const current = await allocate(unpaid, high, { agentRef: "agent-0021", preferenceVersion: 2, configurationVersion: 2, e164: "+441632960471" })
    expect(current).toMatchObject({ status: "success", allocationVersion: 1 })
    expect(await confirm(unpaid, high, { version: 2, patch: { preferences: { greeting: "Thank you for calling after the number was recorded." } } })).toMatchObject({ status: "denied" })
  })

  it("rejects an invalid number, a number already owned, and both inactive and active routing rows", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "01632960441" })).toMatchObject({ status: "invalid" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+0123456789" })).toMatchObject({ status: "invalid" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", allocationRef: "short", e164: "+441632960481" })).toMatchObject({ status: "invalid" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", attestation: "too short", e164: "+441632960481" })).toMatchObject({ status: "invalid" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", staffConfirmed: false, e164: "+441632960481" })).toMatchObject({ status: "invalid" })
    expect(await allocate(armed, high, { agentRef: "agent-dock-09", e164: "+441632960481" })).toMatchObject({ status: "denied", reason: "provider" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", environment: "production", e164: "+441632960481" })).toMatchObject({ status: "denied", reason: "environment" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960481" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960481", allocationVersion: 0 })).toMatchObject({ status: "denied", reason: "number" })
    const other = await ready([yard], { business: twin })
    expect(await allocate(other, yard, { agentRef: "agent-0026", e164: "+441632960481" })).toMatchObject({ status: "denied", reason: "number" })
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960491', 'agent-foreign1', $1, $2, false)`,
      [twin, yard],
    )
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960491" })).toMatchObject({ status: "denied", reason: "number" })
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960492', 'agent-foreign2', $1, $2, true)`,
      [twin, yard],
    )
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960492" })).toMatchObject({ status: "denied", reason: "number" })
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960493', 'agent-0022', $1, $2, false)`,
      [bakery, dock],
    )
    const kept = await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960493" })
    expect(kept).toMatchObject({ status: "success", routingActive: false })
    expect(await rows<{ active: boolean }>(
      `select active from public.telloya_voice_number_bindings where inbound_to_number = '+441632960493'`,
    )).toEqual([{ active: false }])
    await db.exec("SAVEPOINT owned_agent_active")
    await expect(db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960494', 'agent-0022', $1, $2, true)`,
      [bakery, dock],
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT owned_agent_active")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_provider_number_owners where e164 = '+441632960494'`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 3 }])
  })

  it("replays the same request, rejects a conflicting retry, and keeps allocation history", async () => {
    const armed = await ready([high])
    const provision = await provisionVersion(armed.prepared.subscription, high)
    const request = randomUUID()
    const same = {
      request,
      agentRef: "agent-0021",
      e164: "+441632960501",
      provisionVersion: provision,
      configurationVersion: 1,
      allocationVersion: 0,
      preferenceVersion: 1,
    }
    const first = await allocate(armed, high, same)
    expect(first).toMatchObject({ status: "success", allocationVersion: 1 })
    expect(await allocate(armed, high, same)).toEqual(first)
    expect(await allocate(armed, high, { ...same, e164: "+441632960502" })).toEqual({ status: "conflict" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_location_allocations`)).toEqual([{ count: 1 }])
    const current = await versions(armed.prepared.subscription)
    const bumped = await provisionVersion(armed.prepared.subscription, high)
    expect(await allocate(armed, high, { subscriptionVersion: current.subscription_version + 2, agentRef: "agent-0021", allocationVersion: 1, configurationVersion: 1, provisionVersion: bumped, e164: "+441632960501" })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await allocate(armed, high, { allocationVersion: 0, agentRef: "agent-0021", configurationVersion: 1, provisionVersion: bumped, e164: "+441632960501" })).toMatchObject({ status: "conflict", reason: "version" })
    const original = await rows<{ allocated: string; binding: string }>(
      `select number_allocated_at as allocated, provider_binding_ref as binding from public.service_provisions where location_id = $1`,
      [high],
    )
    const corrected = await allocate(armed, high, {
      agentRef: "agent-0021",
      e164: "+441632960503",
      allocationRef: "evidence-corrected",
      allocationVersion: 1,
      configurationVersion: 1,
      provisionVersion: bumped,
      preferenceVersion: 1,
    })
    expect(corrected).toMatchObject({ status: "success", allocationVersion: 2, e164: "+441632960503" })
    const history = await rows<{ id: string; version: number; e164: string }>(
      `select id::text as id, version, e164 from admin_private.commercial_location_allocations order by version`,
    )
    const kept = await rows<{ allocated: string; binding: string; state: string; entitlement: string }>(
      `select number_allocated_at as allocated, provider_binding_ref as binding, state, entitlement_id::text as entitlement
       from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(history.map(row => row.e164)).toEqual(["+441632960501", "+441632960503"])
    expect(kept[0].allocated).toEqual(original[0].allocated)
    expect(kept[0].binding).toBe(`alloc:${history[1].id}`)
    expect(kept[0].state).toBe("FORWARDING_REQUIRED")
    expect(await rows<{ id: string | null }>(
      `select admin_private.commercial_authoritative_allocation_id_v1($1::uuid)::text as id`,
      [kept[0].entitlement],
    )).toEqual([{ id: history[1].id }])
    const recorded = await rows<{ value: { recordedCount: number; complete: boolean; admin: { locations: { status: string; e164: string }[] } } }>(
      `select admin_private.commercial_allocation_projection_v1($1) as value`,
      [armed.prepared.subscription],
    )
    expect(recorded[0].value.recordedCount).toBe(1)
    expect(recorded[0].value.complete).toBe(true)
    expect(recorded[0].value.admin.locations[0].status).toBe("recorded")
    expect(recorded[0].value.admin.locations[0].e164).toBe("+441632960503")
    await db.query(`update public.service_provisions set provider_binding_ref = $2 where location_id = $1`, [high, `alloc:${history[0].id}`])
    expect(await rows<{ id: string | null }>(
      `select admin_private.commercial_authoritative_allocation_id_v1($1::uuid)::text as id`,
      [kept[0].entitlement],
    )).toEqual([{ id: null }])
    const stale = await rows<{ value: { recordedCount: number; complete: boolean; admin: { locations: { status: string }[] } } }>(
      `select admin_private.commercial_allocation_projection_v1($1) as value`,
      [armed.prepared.subscription],
    )
    expect(stale[0].value.recordedCount).toBe(0)
    expect(stale[0].value.complete).toBe(false)
    expect(stale[0].value.admin.locations[0].status).toBe("review")
    expect(await rows<{ e164: string; agent: string }>(
      `select e164, agent_ref as agent from admin_private.commercial_provider_number_owners where e164 in ('+441632960501', '+441632960503') order by e164`,
    )).toEqual([
      { e164: "+441632960501", agent: "agent-0021" },
      { e164: "+441632960503", agent: "agent-0021" },
    ])
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_allocation_events`)).toEqual([{ count: 2 }])
    await db.exec("SAVEPOINT no_overwrite")
    await expect(db.query(`update admin_private.commercial_location_allocations set attestation = 'rewritten attestation text'`)).rejects.toThrow()
    await db.exec("ROLLBACK TO SAVEPOINT no_overwrite")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_location_allocations`)).toEqual([{ count: 2 }])
  })

  it("refuses a number correction after forwarding evidence and keeps the authoritative reference", async () => {
    const armed = await ready([high])
    const first = await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960531", allocationRef: "evidence-first-a" })
    expect(first).toMatchObject({ status: "success", allocationVersion: 1 })
    const before = await rows<{ allocated: string; binding: string; forwarding: string | null }>(
      `select number_allocated_at as allocated, provider_binding_ref as binding, forwarding_instructed_at as forwarding
       from public.service_provisions where location_id = $1`,
      [high],
    )
    await db.query(`update public.service_provisions set forwarding_instructed_at = now() where location_id = $1`, [high])
    const bumped = await provisionVersion(armed.prepared.subscription, high)
    expect(await allocate(armed, high, {
      agentRef: "agent-0021",
      e164: "+441632960532",
      allocationRef: "evidence-second-b",
      allocationVersion: 1,
      configurationVersion: 1,
      provisionVersion: bumped,
      preferenceVersion: 1,
    })).toMatchObject({ status: "denied", reason: "setup" })
    const after = await rows<{ allocated: string; binding: string; state: string }>(
      `select number_allocated_at as allocated, provider_binding_ref as binding, state from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(after[0].allocated).toEqual(before[0].allocated)
    expect(after[0].binding).toBe(before[0].binding)
    expect(after[0].state).toBe("FORWARDING_REQUIRED")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_location_allocations`)).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or agent_test_passed_at is not null or customer_confirmed_at is not null or live_at is not null`)).toEqual([{ count: 0 }])
  })

  it("rejects a foreign voice binding for a reserved number or owned agent and keeps a matching inactive binding", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960541" })).toMatchObject({ status: "success" })
    const rejectedBinding = async (sql: string, params: unknown[]) => {
      await db.exec("SAVEPOINT binding_guard")
      await expect(db.query(sql, params)).rejects.toThrow(/telloya_voice_rejected/)
      await db.exec("ROLLBACK TO SAVEPOINT binding_guard")
    }
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-yard-09', $1, $2, false)`,
      [twin, yard],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-yard-09', $1, $2, true)`,
      [twin, yard],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('production', '+441632960541', 'agent-0021', $1, $2, false)`,
      [bakery, high],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960542', 'agent-0021', $1, $2, false)`,
      [twin, yard],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-other99', $1, $2, false)`,
      [bakery, high],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-0021', $1, $2, false)`,
      [bakery, dock],
    )
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-0021', $1, $2, true)`,
      [bakery, high],
    )
    await db.exec("SAVEPOINT generic_bind")
    await expect(rpc("telloya_voice_bind_number_v1", ["dev", "+441632960541", "agent-0021", bakery, high])).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT generic_bind")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960541', 'agent-0021', $1, $2, false)`,
      [bakery, high],
    )
    expect(await rows<{ active: boolean; location: string }>(
      `select active, location_id::text as location from public.telloya_voice_number_bindings where inbound_to_number = '+441632960541'`,
    )).toEqual([{ active: false, location: high }])
    await db.exec("SAVEPOINT promote_binding")
    await expect(db.query(
      `update public.telloya_voice_number_bindings set active = true where inbound_to_number = '+441632960541'`,
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT promote_binding")
    expect(await rows<{ active: boolean }>(
      `select active from public.telloya_voice_number_bindings where inbound_to_number = '+441632960541'`,
    )).toEqual([{ active: false }])
    await rejectedBinding(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960546', 'agent-0021', $1, $2, true)`,
      [bakery, high],
    )
    await db.exec("SAVEPOINT generic_other_number")
    await expect(rpc("telloya_voice_bind_number_v1", ["dev", "+441632960547", "agent-0021", bakery, high])).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT generic_other_number")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960548', 'agent-0021', $1, $2, false)`,
      [bakery, high],
    )
    await db.exec("SAVEPOINT promote_other_number")
    await expect(db.query(
      `update public.telloya_voice_number_bindings set active = true where inbound_to_number = '+441632960548'`,
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT promote_other_number")
    expect(await rows<{ number: string; active: boolean }>(
      `select inbound_to_number as number, active
       from public.telloya_voice_number_bindings
       where agent_id = 'agent-0021'
       order by inbound_to_number`,
    )).toEqual([
      { number: "+441632960541", active: false },
      { number: "+441632960548", active: false },
    ])
    const legacy = await rpc<string>("telloya_voice_bind_number_v1", ["dev", "+441632960543", "agent-legacy1", bakery, high])
    expect(legacy).toMatch(/^[0-9a-f-]{36}$/)
    await db.exec("SAVEPOINT legacy_agent")
    await expect(rpc("telloya_voice_bind_number_v1", ["dev", "+441632960544", "agent-legacy1", bakery, dock])).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT legacy_agent")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960545', 'agent-legacy2', $1, $2, false)`,
      [bakery, dock],
    )
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings where active`)).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or forwarding_instructed_at is not null or agent_test_passed_at is not null`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.guard_coverages`)).toEqual([{ count: 0 }])
  })

  it("refuses a pending allocation when the configured agent already has an active binding", async () => {
    const armed = await pay({ locations: [high] })
    expect(await begin(armed)).toMatchObject({ status: "success" })
    expect(await confirm(armed, high)).toMatchObject({ status: "success" })
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960561', 'agent-0021', $1, $2, true)`,
      [bakery, high],
    )
    expect(await configure(armed, high, { agentRef: "agent-0021" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960561" })).toMatchObject({ status: "denied", reason: "number" })
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960562" })).toMatchObject({ status: "denied", reason: "routing" })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_provider_number_owners where e164 in ('+441632960561', '+441632960562')`,
    )).toEqual([{ count: 0 }])
    expect(await rows<{ number: string; active: boolean }>(
      `select inbound_to_number as number, active from public.telloya_voice_number_bindings where agent_id = 'agent-0021'`,
    )).toEqual([{ number: "+441632960561", active: true }])
    expect(await rows<{ state: string; allocated: string | null }>(
      `select state, number_allocated_at as allocated from public.service_provisions where location_id = $1`,
      [high],
    )).toEqual([{ state: "NUMBER_REQUIRED", allocated: null }])
  })

  it("rolls a failed allocation back with its receipt and provision", async () => {
    const armed = await ready([high])
    await db.exec(`
      create function public.fail_allocation_v1() returns trigger language plpgsql as $fn$
      begin
        raise exception 'forced allocation failure';
      end $fn$;
      create trigger fail_allocation before insert on admin_private.commercial_location_allocations
      for each row execute function public.fail_allocation_v1();
    `)
    await expect(allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960511" })).rejects.toThrow(/forced allocation failure/)
    await db.exec("ROLLBACK TO SAVEPOINT confirm_preferences")
    await db.exec("SAVEPOINT confirm_preferences")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_location_allocations`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_provider_number_owners`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where number_allocated_at is not null or state = 'FORWARDING_REQUIRED'`)).toEqual([{ count: 0 }])
  })

  it("rejects revoked authority, a cancelled subscription, and an ended or unpaid period", async () => {
    const armed = await ready([high])
    await db.query(
      `update public.business_memberships set status = 'revoked', verified_at = null, verified_by = null where customer_id = $1 and business_id = $2`,
      [alex, bakery],
    )
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960521" })).toMatchObject({ status: "denied", reason: "revoked" })
    await db.query(
      `update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $3 where customer_id = $1 and business_id = $2`,
      [alex, bakery, actor],
    )
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set state = 'CANCELED', canceled_at = now() where id = $1`, [armed.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960521" })).toMatchObject({ status: "denied", reason: "inactive" })

    const expired = await ready([yard], { business: twin })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = $1`, [expired.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await allocate(expired, yard, { agentRef: "agent-0026", e164: "+441632960522" })).toMatchObject({ status: "denied", reason: "expired" })

    const unpaid = await ready([oven], { product: "COMPLETE", business: kitchen })
    await db.exec("set local session_replication_role = replica")
    await db.query(`delete from public.commercial_payment_evidence where subscription_id = $1`, [unpaid.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await allocate(unpaid, oven, { agentRef: "agent-0024", e164: "+441632960523" })).toMatchObject({ status: "denied", reason: "payment" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_location_allocations`)).toEqual([{ count: 0 }])
  })
})

const forwardingNotice = "Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection."
const forwardingSqlPath = new URL("../../../../supabase/migrations/20261106003939_admin_commercial_record_forwarding_instructions_v1.sql", import.meta.url)

function forwardingText(number: string) {
  return `1. Keep ${number} for the telephone provider. This is the number calls can be sent to once the receptionist is approved. 2. The exact menu names vary by telephone provider. These notes prepare the later connection and do not change the telephone line. 3. ${forwardingNotice}`
}

async function instruct(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    status?: "DRAFT" | "SHARED"
    allocationId?: string
    allocationVersion?: number
    instructionVersion?: number
    preferenceVersion?: number
    provisionVersion?: number
    configurationVersion?: number
    subscriptionVersion?: number
    customerId?: string
    environment?: "dev" | "production"
    forwardingMode?: string
    carrierKnown?: boolean
    carrierName?: string | null
    customerTelephone?: string | null
    instructionText?: string
    attestation?: string
    staffConfirmed?: boolean
    e164?: string
    drop?: string
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const allocation = (await rows<{ id: string; version: number; e164: string }>(
    `select id::text as id, version, e164
     from admin_private.commercial_location_allocations
     where subscription_id = $1 and location_id = $2
     order by version desc
     limit 1`,
    [armed.prepared.subscription, location],
  ))[0]
  const instruction: Record<string, unknown> = {
    environment: options.environment ?? "dev",
    forwardingMode: options.forwardingMode ?? "UNANSWERED_BUSY_UNREACHABLE",
    carrierKnown: options.carrierKnown ?? false,
    carrierName: options.carrierKnown ? options.carrierName ?? "Example Carrier" : null,
    customerTelephone: options.customerTelephone ?? null,
    instructionRevision: "guide-0001",
    instructionText: options.instructionText ?? forwardingText(options.e164 ?? allocation?.e164 ?? "+441632960441"),
    attestation: options.attestation ?? "The operator prepared these forwarding notes from the recorded allocation.",
    staffConfirmed: options.staffConfirmed ?? true,
    status: options.status ?? "SHARED",
  }
  if (options.drop) delete instruction[options.drop]
  const body = {
    customerId: options.customerId ?? armed.prepared.customer ?? alex,
    businessId: armed.prepared.business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: options.preferenceVersion ?? 1,
    provisionVersion: options.provisionVersion ?? await provisionVersion(armed.prepared.subscription, location),
    configurationVersion: options.configurationVersion ?? 1,
    allocationId: options.allocationId ?? allocation?.id,
    allocationVersion: options.allocationVersion ?? allocation?.version ?? 1,
    instructionVersion: options.instructionVersion ?? 0,
    instruction,
  }
  return rpc<Row>("admin_commercial_record_forwarding_instructions_v1", [
    adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
}

describe("audited record forwarding instructions", () => {
  it("keeps the command service-role only and does not enable forwarding", () => {
    const source = readFileSync(forwardingSqlPath, "utf8")
    expect(source).toContain("Do not apply 20261106003939 to DEV")
    expect(source).toContain("Do not apply 20261106003939 to Production")
    expect(source).toContain("OPERATOR_ATTESTED")
    expect(source).toContain("FORWARDING_REQUIRED")
    expect(source).toContain("TEST_REQUIRED")
    expect(source).toContain(forwardingNotice)
    expect(source).toContain("preferences_complete := false")
    expect(source).not.toContain("INDEPENDENTLY_VERIFIED")
    expect(source).not.toContain("INSERT INTO public.telloya_voice_number_bindings")
    expect(source).not.toContain("state = 'LIVE'")
    expect(source).not.toMatch(/\bretell\b|\bResend\b|ADMIN_COMMERCIAL_RECORD_FORWARDING_INSTRUCTIONS_ENABLED|voice_id/i)
    expect(source).toContain("REVOKE ALL ON FUNCTION public.admin_commercial_record_forwarding_instructions_v1(text, uuid, uuid, integer, jsonb)")
    expect(source).toContain("GRANT EXECUTE ON FUNCTION public.admin_commercial_record_forwarding_instructions_v1(text, uuid, uuid, integer, jsonb)")
  })

  it("keeps a Telloya draft internal and shares the current number without enabling forwarding", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960441" })).toMatchObject({ status: "success" })
    const before = await effects(armed.prepared.subscription)
    const bindings = await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)
    const allocated = await rows<{ allocated: string; binding: string }>(
      `select number_allocated_at as allocated, provider_binding_ref as binding from public.service_provisions where location_id = $1`,
      [high],
    )
    const draft = await instruct(armed, high, { status: "DRAFT", forwardingMode: "UNANSWERED", carrierKnown: false })
    expect(draft).toMatchObject({ status: "success", sharingStatus: "DRAFT", instructionVersion: 1, forwardingInstructed: false, provisionState: "FORWARDING_REQUIRED", routingActive: false })
    const hidden = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(hidden).not.toContain("+441632960441")
    expect(hidden).not.toContain("agent-0021")
    expect(hidden).not.toContain("OPERATOR_ATTESTED")
    expect(hidden).not.toContain("forwardingProgress")
    const shared = await instruct(armed, high, { status: "SHARED", instructionVersion: 1, forwardingMode: "UNANSWERED" })
    expect(shared).toMatchObject({
      status: "success",
      sharingStatus: "SHARED",
      instructionVersion: 2,
      forwardingInstructed: true,
      provisionState: "TEST_REQUIRED",
      routingActive: false,
      e164: "+441632960441",
      nextAction: "Verify AI receptionist test call",
    })
    const provision = await rows<{ state: string; allocated: string; binding: string; forwarding: string | null; test_ref: string | null; tested: string | null; confirmed: string | null; live: string | null }>(
      `select state, number_allocated_at as allocated, provider_binding_ref as binding, forwarding_instructed_at as forwarding,
              provider_test_call_ref as test_ref, agent_test_passed_at as tested, customer_confirmed_at as confirmed, live_at as live
       from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(provision[0].state).toBe("TEST_REQUIRED")
    expect(provision[0].allocated).toEqual(allocated[0].allocated)
    expect(provision[0].binding).toBe(allocated[0].binding)
    expect(provision[0].forwarding).not.toBeNull()
    expect(provision[0].test_ref).toBeNull()
    expect(provision[0].tested).toBeNull()
    expect(provision[0].confirmed).toBeNull()
    expect(provision[0].live).toBeNull()
    const after = await effects(armed.prepared.subscription)
    expect(after.communications).toBe(before.communications)
    expect(after.live).toBe(0)
    expect(after.amount_minor).toBe(before.amount_minor)
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual(bindings)
    const handover = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((handover?.checklist as { state: string }[])[3].state).toBe("complete")
    expect((handover?.checklist as { state: string }[])[4].state).toBe("planned")
    expect((handover?.checklist as { state: string }[])[5].state).toBe("planned")
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).not.toContain("+441632960441")
    expect(customer).toContain("Unanswered calls")
    expect(customer).toContain(forwardingNotice)
    expect(customer).toContain("Instructions ready — service testing pending")
    expect(customer).not.toContain("agent-0021")
    expect(customer).not.toContain("OPERATOR_ATTESTED")
    expect(customer).not.toContain("forwardingProgress")
    expect(customer).not.toContain("allocationId")
    const blakePending = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["blake.begin@example.com", blakePending])).status).toBe("ok")
    expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [blakePending])).status).toBe("ok")
    const blakeHash = hash(randomBytes(32).toString("hex"))
    expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [blakePending, blakeHash, blakeAuth, "blake.begin@example.com"])).status).toBe("ok")
    const otherCustomer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [blakeHash]))
    expect(otherCustomer).not.toContain("+441632960441")
    expect(otherCustomer).not.toContain(armed.prepared.ref)
    const originalForwarding = provision[0].forwarding
    const revised = await instruct(armed, high, { status: "SHARED", instructionVersion: 2, forwardingMode: "BUSY", instructionText: forwardingText("+441632960441").replace("UNANSWERED", "BUSY") })
    expect(revised).toMatchObject({ status: "success", instructionVersion: 3, sharingStatus: "SHARED" })
    const kept = await rows<{ forwarding: string; state: string }>(
      `select forwarding_instructed_at as forwarding, state from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(kept[0].forwarding).toEqual(originalForwarding)
    expect(kept[0].state).toBe("TEST_REQUIRED")
    expect(await instruct(armed, high, { status: "DRAFT", instructionVersion: 3 })).toMatchObject({ status: "denied", reason: "setup" })
    await db.exec("SAVEPOINT forwarding_bind")
    await expect(db.query(
      `select public.telloya_voice_bind_number_v1('dev', '+441632960441', 'agent-0021', $1, $2)`,
      [bakery, high],
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT forwarding_bind")
  })

  it("shares one location of a multi-location Telloya subscription and keeps the other number hidden", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960451" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960452" })).toMatchObject({ status: "success" })
    const shared = await instruct(armed, high, { status: "SHARED", forwardingMode: "BUSY", carrierKnown: true, carrierName: "Example Carrier" })
    expect(shared).toMatchObject({ status: "success", sharedCount: 1, locationCount: 2, forwardingInstructed: true })
    const dockProvision = await rows<{ state: string; forwarding: string | null }>(
      `select state, forwarding_instructed_at as forwarding from public.service_provisions where location_id = $1`,
      [dock],
    )
    expect(dockProvision[0]).toEqual({ state: "FORWARDING_REQUIRED", forwarding: null })
    const handover = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((handover?.checklist as { state: string }[])[3].state).toBe("planned")
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).not.toContain("+441632960451")
    expect(customer).toContain("Busy calls")
    expect(customer).toContain("Example Carrier")
    expect(customer).not.toContain("+441632960452")
    expect(customer).not.toContain("agent-0022")
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const progress = queue?.items.find(entry => entry.reference === armed.prepared.ref)?.forwardingProgress as { sharedCount: number; locationCount: number; locations: { locationName: string; status: string }[] }
    expect(progress.sharedCount).toBe(1)
    expect(progress.locationCount).toBe(2)
    expect(progress.locations.map(location => location.status).sort()).toEqual(["needed", "shared"])
  })

  it("shares both locations of a Complete subscription without activating either service", async () => {
    const armed = await ready([oven, counter], { product: "COMPLETE", business: kitchen })
    expect(await allocate(armed, oven, { agentRef: "agent-0024", e164: "+441632960461" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, counter, { agentRef: "agent-0025", e164: "+441632960462" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, oven, { status: "SHARED", forwardingMode: "UNREACHABLE" })).toMatchObject({ status: "success", sharedCount: 1, locationCount: 2 })
    expect(await instruct(armed, counter, { status: "SHARED", forwardingMode: "UNANSWERED_BUSY_UNREACHABLE" })).toMatchObject({
      status: "success",
      sharedCount: 2,
      locationCount: 2,
      nextAction: "Verify AI receptionist test call",
    })
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).not.toContain("+441632960461")
    expect(customer).not.toContain("+441632960462")
    expect(customer).toContain("Unreachable calls")
    expect(customer).toContain("Unanswered, busy, and unreachable calls")
    expect(customer).not.toContain("agent-0024")
    expect(customer).not.toContain("agent-0025")
    expect(await rows<{ live: number }>(
      `select count(*)::int as live from public.service_provisions where state = 'LIVE' or agent_test_passed_at is not null or customer_confirmed_at is not null or live_at is not null`,
    )).toEqual([{ live: 0 }])
  })

  it("rejects an invalid, stale, or unrelated allocation and a corrected allocation invalidates the earlier review", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960471", allocationRef: "evidence-first" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960472" })).toMatchObject({ status: "success" })
    const first = (await rows<{ id: string }>(
      `select id::text as id from admin_private.commercial_location_allocations where location_id = $1`,
      [high],
    ))[0]
    const other = (await rows<{ id: string }>(
      `select id::text as id from admin_private.commercial_location_allocations where location_id = $1`,
      [dock],
    ))[0]
    expect(await instruct(armed, high, { allocationId: randomUUID() })).toMatchObject({ status: "denied", reason: "allocation" })
    expect(await instruct(armed, high, { allocationId: other.id })).toMatchObject({ status: "denied", reason: "allocation" })
    expect(await instruct(armed, high, { allocationVersion: 9 })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await instruct(armed, high, { status: "DRAFT" })).toMatchObject({ status: "success", sharingStatus: "DRAFT" })
    const bumped = await provisionVersion(armed.prepared.subscription, high)
    expect(await allocate(armed, high, {
      agentRef: "agent-0021",
      e164: "+441632960473",
      allocationRef: "evidence-corrected",
      allocationVersion: 1,
      configurationVersion: 1,
      provisionVersion: bumped,
      preferenceVersion: 1,
    })).toMatchObject({ status: "success", allocationVersion: 2 })
    const projection = await rows<{ value: { admin: { locations: { locationId: string; status: string; allocationId: string }[] } } }>(
      `select admin_private.commercial_forwarding_projection_v1($1) as value`,
      [armed.prepared.subscription],
    )
    const reviewed = projection[0].value.admin.locations.find(location => location.locationId === high)
    expect(reviewed?.status).toBe("review")
    expect(reviewed?.allocationId).not.toBe(first.id)
    expect(await instruct(armed, high, { allocationId: first.id, instructionVersion: 1, e164: "+441632960471" })).toMatchObject({ status: "denied", reason: "allocation" })
    const shared = await instruct(armed, high, { instructionVersion: 1, e164: "+441632960473" })
    expect(shared).toMatchObject({ status: "success", sharingStatus: "SHARED", e164: "+441632960473" })
    const binding = await rows<{ binding: string; forwarding: string | null }>(
      `select provider_binding_ref as binding, forwarding_instructed_at as forwarding from public.service_provisions where location_id = $1`,
      [high],
    )
    expect(binding[0].binding).toBe(`alloc:${reviewed?.allocationId}`)
    expect(binding[0].forwarding).not.toBeNull()
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_forwarding_instructions where location_id = $1`, [high])).toEqual([{ count: 2 }])
  })

  it("replays one request and rejects a conflicting retry", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960481" })).toMatchObject({ status: "success" })
    const request = randomUUID()
    const first = await instruct(armed, high, { request, status: "DRAFT" })
    expect(first).toMatchObject({ status: "success", instructionVersion: 1 })
    expect(await instruct(armed, high, { request, status: "DRAFT" })).toEqual(first)
    expect(await instruct(armed, high, { request, status: "SHARED" })).toEqual({ status: "conflict" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_forwarding_instructions`)).toEqual([{ count: 1 }])
    expect(await rows<{ forwarding: string | null }>(`select forwarding_instructed_at as forwarding from public.service_provisions where location_id = $1`, [high])).toEqual([{ forwarding: null }])
  })

  it("rejects revoked authority, an ended period, and an unpaid subscription", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960491" })).toMatchObject({ status: "success" })
    await db.query(
      `update public.business_memberships set status = 'revoked', verified_at = null, verified_by = null where customer_id = $1 and business_id = $2`,
      [alex, bakery],
    )
    expect(await instruct(armed, high)).toMatchObject({ status: "denied", reason: "revoked" })
    await db.query(
      `update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $3 where customer_id = $1 and business_id = $2`,
      [alex, bakery, actor],
    )

    const expired = await ready([yard], { business: twin })
    expect(await allocate(expired, yard, { agentRef: "agent-0026", e164: "+441632960492" })).toMatchObject({ status: "success" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = $1`, [expired.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await instruct(expired, yard)).toMatchObject({ status: "denied", reason: "expired" })

    const unpaid = await ready([oven], { product: "COMPLETE", business: kitchen })
    expect(await allocate(unpaid, oven, { agentRef: "agent-0024", e164: "+441632960493" })).toMatchObject({ status: "success" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`delete from public.commercial_payment_evidence where subscription_id = $1`, [unpaid.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await instruct(unpaid, oven)).toMatchObject({ status: "denied", reason: "payment" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_forwarding_instructions`)).toEqual([{ count: 0 }])
  })

  it("rejects another customer and does not disclose the number before sharing", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960494" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, high, { customerId: blake, status: "DRAFT" })).toMatchObject({ status: "denied", reason: "customer" })
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).not.toContain("+441632960494")
    expect(customer).not.toContain("agent-0021")
  })
})

const testSqlPath = new URL("../../../../supabase/migrations/20261106120000_admin_commercial_verify_agent_test_call_v1.sql", import.meta.url)
const passedConversation = "Your AI receptionist has passed its conversation test. We still need to confirm the final telephone connection before your service can go live."

function stamp(value: unknown, offsetMs: number) {
  const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value))
  return new Date(parsed + offsetMs).toISOString()
}

function assessment(patch: Record<string, unknown> = {}) {
  return {
    attestation: "I reviewed this controlled agent conversation against the confirmed preferences.",
    avoidsUnsupportedPromises: true,
    businessHours: true,
    callbackWindows: true,
    callerIdentity: true,
    conclusion: true,
    enquiryDetails: true,
    escalation: true,
    greeting: true,
    languageVoice: true,
    staffConfirmed: true,
    ...patch,
  }
}

async function evidenceBody(location: string, patch: Record<string, unknown> = {}) {
  const found = await rows<{ at: string | Date }>(
    `select agent_configured_at as at from public.service_provisions where location_id = $1`,
    [location],
  )
  return {
    agentId: `agent-${location.slice(-4)}`,
    agentVersion: 4,
    agentVersionQuality: "present",
    availability: "retrieved",
    callId: `call${location.slice(-4)}ok`,
    callStatus: "ended",
    callType: "web_call",
    disconnectionReason: "user_hangup",
    endedAt: stamp(found[0].at, 2000),
    environment: "dev",
    providerError: false,
    startedAt: stamp(found[0].at, 1000),
    testScope: "AGENT_DIRECT",
    ...patch,
  }
}

async function serviceRow(location: string) {
  return (await rows<{
    state: string
    allocated: string
    binding: string
    forwarding: string
    test_ref: string | null
    outcome: string | null
    tested: string | null
    confirmed: string | null
    live: string | null
  }>(
    `select state, number_allocated_at as allocated, provider_binding_ref as binding, forwarding_instructed_at as forwarding,
            provider_test_call_ref as test_ref, provider_test_outcome as outcome, agent_test_passed_at as tested,
            customer_confirmed_at as confirmed, live_at as live
     from public.service_provisions where location_id = $1`,
    [location],
  ))[0]
}

async function verify(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    evidence?: Record<string, unknown>
    qa?: Record<string, unknown>
    dropEvidence?: string
    dropQa?: string
    configurationVersion?: number
    allocationVersion?: number
    instructionVersion?: number
    instructionId?: string | null
    provisionVersion?: number
    preferenceVersion?: number
    subscriptionVersion?: number
    customerId?: string
    body?: Record<string, unknown>
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const allocation = (await rows<{ id: string; version: number }>(
    `select id::text as id, version from admin_private.commercial_location_allocations
     where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
    [armed.prepared.subscription, location],
  ))[0]
  const instruction = (await rows<{ id: string; version: number }>(
    `select id::text as id, version from admin_private.commercial_forwarding_instructions
     where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
    [armed.prepared.subscription, location],
  ))[0]
  const evidence: Record<string, unknown> = { ...(await evidenceBody(location, options.evidence)) }
  if (!options.evidence || !("agentVersionQuality" in options.evidence)) {
    evidence.agentVersionQuality = evidence.agentVersion == null ? "missing" : "present"
  }
  const qa: Record<string, unknown> = { ...assessment(options.qa) }
  if (options.dropEvidence) delete evidence[options.dropEvidence]
  if (options.dropQa) delete qa[options.dropQa]
  const body = options.body ?? {
    customerId: options.customerId ?? armed.prepared.customer ?? alex,
    businessId: armed.prepared.business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: options.preferenceVersion ?? 1,
    provisionVersion: options.provisionVersion ?? await provisionVersion(armed.prepared.subscription, location),
    configurationVersion: options.configurationVersion ?? 1,
    allocationId: allocation.id,
    allocationVersion: options.allocationVersion ?? allocation.version,
    instructionId: options.instructionId !== undefined ? options.instructionId : instruction?.id,
    instructionVersion: options.instructionVersion !== undefined ? options.instructionVersion : instruction?.version,
    evidence,
    qa,
  }
  const result = await rpc<Row>("admin_commercial_verify_agent_test_call_v1", [
    adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
  return Object.assign(result, { body, subscriptionVersion: options.subscriptionVersion ?? current.subscription_version })
}

/**
 * Direct insert used by verification tests.
 * The initiation command is the product path that binds a provider create response.
 * This fixture is not that command and does not call a provider.
 */
async function simulateProviderCreatedTest(
  subscription: string,
  location: string,
  callId: string,
  patch: {
    agentRef?: string
    environment?: string
    businessId?: string
    locationId?: string
    providerRevision?: string
    createdAt?: string
    boundAt?: string
    windowStartsAt?: string
    windowEndsAt?: string
    omitBinding?: boolean
    bindingCallId?: string
  } = {},
) {
  const cfg = (await rows<{
    id: string
    customer_id: string
    business_id: string
    entitlement_id: string
    version: number
    agent_ref: string
    provider_revision: string
    environment: string
  }>(
    `select id::text as id, customer_id::text as customer_id, business_id::text as business_id, entitlement_id::text as entitlement_id,
            version, agent_ref, provider_revision, environment
     from admin_private.commercial_location_configurations
     where subscription_id = $1 and location_id = $2
     order by version desc limit 1`,
    [subscription, location],
  ))[0]
  const configured = (await rows<{ at: string | Date }>(
    `select agent_configured_at as at from public.service_provisions where location_id = $1`,
    [location],
  ))[0].at
  const boundAt = patch.boundAt ?? stamp(configured, 1000)
  const createdAt = patch.createdAt ?? stamp(boundAt, -30000)
  const windowStartsAt = patch.windowStartsAt ?? stamp(createdAt, -30000)
  const windowEndsAt = patch.windowEndsAt ?? stamp(boundAt, 30 * 60 * 1000)
  const sessionRef = `TS-26-${randomBytes(4).toString("hex").toUpperCase()}`
  const intent = (await rows<{ id: string }>(
    `insert into admin_private.commercial_agent_test_intents(
       subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id,
       configuration_id, configuration_version, agent_ref, provider_revision, environment,
       window_starts_at, window_ends_at, test_session_ref, created_at
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     returning id::text as id`,
    [
      subscription,
      cfg.customer_id,
      patch.businessId ?? cfg.business_id,
      cfg.entitlement_id,
      patch.locationId ?? location,
      adminUser,
      cfg.id,
      cfg.version,
      patch.agentRef ?? cfg.agent_ref,
      patch.providerRevision ?? cfg.provider_revision,
      patch.environment ?? cfg.environment,
      windowStartsAt,
      windowEndsAt,
      sessionRef,
      createdAt,
    ],
  ))[0]
  if (patch.omitBinding) return { intentId: intent.id, bindingId: null, sessionRef }
  const binding = (await rows<{ id: string }>(
    `insert into admin_private.commercial_agent_test_bindings(intent_id, provider_call_id, bound_at)
     values ($1,$2,$3) returning id::text as id`,
    [intent.id, patch.bindingCallId ?? callId, boundAt],
  ))[0]
  return { intentId: intent.id, bindingId: binding.id, sessionRef }
}

async function shared(location: string, e164: string, options: { ready?: Parameters<typeof ready>[1]; agentRef?: string } = {}) {
  const armed = await ready([location], options.ready)
  expect(await allocate(armed, location, { agentRef: options.agentRef ?? `agent-${location.slice(-4)}`, e164 })).toMatchObject({ status: "success" })
  expect(await instruct(armed, location, { status: "SHARED" })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
  return armed
}

describe("audited AI receptionist test call", () => {
  it("keeps the command service-role only and does not place a call", () => {
    const source = readFileSync(testSqlPath, "utf8")
    expect(source).toContain("Do not apply 20261106120000 to DEV")
    expect(source).toContain("Do not apply 20261106120000 to Production")
    expect(source).toContain("must not be applied to hosted DEV")
    expect(source).toContain("AGENT_DIRECT")
    expect(source).toContain("PENDING_VERIFICATION")
    expect(source).toContain("VERIFIED_PASSED")
    expect(source).toContain("VERIFIED_FAILED")
    expect(source).toContain("REQUIRES_REVIEW")
    expect(source).toContain("pre-authorised")
    expect(source).toContain("commercial_agent_test_bindings")
    expect(source).toContain("commercial_agent_test_revision_number_v1")
    expect(source).toContain("rev-[0-9]{4}")
    expect(source).toContain("typed call id")
    expect(source).not.toContain("commercial_agent_test_trust_call_v1")
    expect(source).not.toContain("p_call_id")
    expect(source).not.toContain("SERVER_BOUND")
    const routeSource = readFileSync(new URL("./verify-agent-test-call.ts", import.meta.url), "utf8")
    expect(routeSource).not.toContain("commercial_agent_test_trust_call_v1")
    expect(routeSource).not.toContain("commercial_agent_test_bindings")
    expect(source).toContain("AWAITING_CONFIRMATION")
    expect(source).toContain("TEST_REQUIRED")
    expect(source).toContain(passedConversation)
    expect(source).toContain("preferences_complete := false")
    expect(source).not.toContain("INDEPENDENTLY_VERIFIED")
    expect(source).not.toContain("INSERT INTO public.telloya_voice_number_bindings")
    expect(source).not.toContain("state = 'LIVE'")
    expect(source).not.toMatch(/\bretell\b|\bResend\b|ADMIN_COMMERCIAL_VERIFY_AGENT_TEST_CALL_ENABLED|voice_id/i)
    expect(source).toContain("REVOKE ALL ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)")
    expect(source).toContain("GRANT EXECUTE ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)")
  })

  it("maps rev-0004 to provider version 4 and leaves an unrecognised revision unpassed", async () => {
    expect(await rows<{ revision: string; version: number | null }>(
      `select revision, admin_private.commercial_agent_test_revision_number_v1(revision) as version
       from (values
         ('rev-0004'), ('rev-0005'), ('rev-0000'), ('rev-4'), ('rev-00004'),
         ('4'), ('0004'), ('REV-0004'), ('rev-0004 '), ('rev-00a4'), ('note-0004')
       ) as sample(revision)`,
    )).toEqual([
      { revision: "rev-0004", version: 4 },
      { revision: "rev-0005", version: 5 },
      { revision: "rev-0000", version: 0 },
      { revision: "rev-4", version: null },
      { revision: "rev-00004", version: null },
      { revision: "4", version: null },
      { revision: "0004", version: null },
      { revision: "REV-0004", version: null },
      { revision: "rev-0004 ", version: null },
      { revision: "rev-00a4", version: null },
      { revision: "note-0004", version: null },
    ])
    expect(await rows<{ version: number | null }>(
      `select admin_private.commercial_agent_test_revision_number_v1(null) as version`,
    )).toEqual([{ version: null }])
    expect(await rows<{ allowed: boolean }>(
      `select has_function_privilege('service_role', 'admin_private.commercial_agent_test_revision_number_v1(text)', 'execute') as allowed`,
    )).toEqual([{ allowed: false }])
    const armed = await pay({ locations: [high] })
    expect(await begin(armed)).toMatchObject({ status: "success" })
    expect(await confirm(armed, high)).toMatchObject({ status: "success" })
    expect(await configure(armed, high, { revision: "note-0004", agentRef: "agent-0021" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, high, { revision: "note-0004", agentRef: "agent-0021", e164: "+441632960681" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021badrev")
    expect(await verify(armed, high, { evidence: { callId: "call0021badrev", agentVersion: 4 } })).toMatchObject({
      evidenceOutcome: "REQUIRES_REVIEW",
      testPassed: false,
      provisionState: "TEST_REQUIRED",
    })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
  })

  it("records a verified direct agent test and replays the same request", async () => {
    const armed = await shared(high, "+441632960601")
    const before = await serviceRow(high)
    const request = randomUUID()
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021ok")
    const passed = await verify(armed, high, { request })
    expect(passed).toMatchObject({
      status: "success",
      evidenceOutcome: "VERIFIED_PASSED",
      evidenceVersion: 1,
      provisionState: "AWAITING_CONFIRMATION",
      testPassed: true,
      routingActive: false,
      forwardingVerified: false,
      nextAction: "Arrange customer demonstration",
    })
    const replay = await verify(armed, high, { request, subscriptionVersion: passed.subscriptionVersion, body: passed.body })
    expect(replay).toMatchObject({
      status: "success",
      evidenceOutcome: "VERIFIED_PASSED",
      evidenceVersion: 1,
      provisionState: "AWAITING_CONFIRMATION",
    })
    const after = await serviceRow(high)
    expect(after.state).toBe("AWAITING_CONFIRMATION")
    expect(after.outcome).toBe("PASSED")
    expect(after.test_ref).toBe("call0021ok")
    expect(after.tested).toBeTruthy()
    expect(after.allocated).toEqual(before.allocated)
    expect(after.binding).toBe(before.binding)
    expect(after.forwarding).toEqual(before.forwarding)
    expect(after.confirmed).toBeNull()
    expect(after.live).toBeNull()
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_evidence`)).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or customer_confirmed_at is not null or live_at is not null`)).toEqual([{ count: 0 }])
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).toContain(passedConversation)
    expect(customer).not.toContain("call0021ok")
    expect(customer).not.toContain("agent-0021")
    expect(customer).not.toContain("testProgress")
    expect(customer).not.toContain("Call forwarding verified")
    expect(customer).not.toContain("Your telephone line is connected")
    expect(customer).not.toContain("Your receptionist is answering calls")
    expect(customer).not.toContain("Service activated")
    const again = await verify(armed, high, { evidence: { callId: "call0021new", agentVersion: null } })
    expect(again).toMatchObject({ status: "denied", reason: "setup" })
    expect((await serviceRow(high)).test_ref).toBe("call0021ok")
    await db.exec("SAVEPOINT test_binding")
    await expect(db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', '+441632960601', 'agent-0021', $1, $2, true)`,
      [bakery, high],
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT test_binding")
    const changed = await verify(armed, high, {
      request,
      subscriptionVersion: passed.subscriptionVersion,
      body: { ...passed.body, evidence: { ...(passed.body.evidence as Record<string, unknown>), callId: "call0021new" } },
    })
    expect(changed).toMatchObject({ status: "conflict" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_evidence`)).toEqual([{ count: 1 }])
  })

  it("keeps failed, unfinished, unknown, and mismatched calls without advancing the service", async () => {
    const armed = await shared(high, "+441632960611")
    const failed = await verify(armed, high, { evidence: { providerError: true, callId: "call0021err" } })
    expect(failed).toMatchObject({ status: "success", evidenceOutcome: "VERIFIED_FAILED", testPassed: false, provisionState: "TEST_REQUIRED", forwardingVerified: false })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
    expect(await verify(armed, high, { evidence: { availability: "not_found", callId: "call0021miss", agentId: null, callStatus: null, callType: null, startedAt: null, endedAt: null } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { agentId: "agent-other", callId: "call0021bad" } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED" })
    expect(await verify(armed, high, { evidence: { environment: "production", callId: "call0021env" } })).toMatchObject({ status: "denied", reason: "environment" })
    expect(await verify(armed, high, { evidence: { callStatus: "ongoing", callId: "call0021run", endedAt: null } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { callStatus: "error", callId: "call0021bad2" } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED" })
    expect(await verify(armed, high, { evidence: { availability: "unavailable", callId: "call0021gap", agentId: null, callStatus: null, callType: null, startedAt: null, endedAt: null } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", providerStatus: "unavailable" })
    expect(await verify(armed, high, { evidence: { callType: "phone_call", callId: "call0021phn" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { agentVersion: 5, callId: "call0021old" } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED" })
    expect(await verify(armed, high, { evidence: { agentVersion: "rev-0004", callId: "call0021txt" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { agentVersion: "4", callId: "call0021str" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    const configured = await rows<{ at: string | Date }>(`select agent_configured_at as at from public.service_provisions where location_id = $1`, [high])
    expect(await verify(armed, high, { evidence: { callId: "call0021early", startedAt: stamp(configured[0].at, -3600000), endedAt: stamp(configured[0].at, -3500000) } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { callId: "call0021qa" }, qa: { greeting: false } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    const missing = randomUUID()
    expect(await verify(armed, high, { request: missing, qa: { staffConfirmed: false } })).toMatchObject({ status: "invalid" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_command_receipts where request_id = $1`, [missing])).toEqual([{ count: 0 }])
    expect(await verify(armed, high, { configurationVersion: 2, evidence: { callId: "call0021cfg" } })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await verify(armed, high, { allocationVersion: 9, evidence: { callId: "call0021alc" } })).toMatchObject({ status: "conflict", reason: "version" })
    expect(await verify(armed, high, { instructionVersion: 9, evidence: { callId: "call0021ins" } })).toMatchObject({ status: "conflict", reason: "version" })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
    expect((await serviceRow(high)).test_ref).toBeNull()
    const history = await rows<{ outcome: string }>(`select outcome from admin_private.commercial_agent_test_evidence order by version`)
    expect(history.map(row => row.outcome)).toContain("VERIFIED_FAILED")
    expect(history.some(row => row.outcome === "VERIFIED_PASSED")).toBe(false)
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021yes")
    const passed = await verify(armed, high, { evidence: { callId: "call0021yes", agentVersion: 4 } })
    expect(passed).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION" })
    expect(await rows<{ outcome: string }>(`select outcome from admin_private.commercial_agent_test_evidence where outcome = 'VERIFIED_FAILED'`)).not.toEqual([])
    await db.exec("SAVEPOINT test_append")
    await expect(db.query(`delete from admin_private.commercial_agent_test_evidence`)).rejects.toThrow()
    await db.exec("ROLLBACK TO SAVEPOINT test_append")
  })

  it("does not reuse one passed call for another location", async () => {
    const first = await ready([high, dock])
    expect(await allocate(first, high, { agentRef: "agent-0021", e164: "+441632960621" })).toMatchObject({ status: "success" })
    expect(await allocate(first, dock, { agentRef: "agent-0022", e164: "+441632960623" })).toMatchObject({ status: "success" })
    expect(await instruct(first, high, { status: "SHARED" })).toMatchObject({ status: "success" })
    expect(await instruct(first, dock, { status: "SHARED" })).toMatchObject({ status: "success" })
    await simulateProviderCreatedTest(first.prepared.subscription, high, "callshared01")
    expect(await verify(first, high, { evidence: { callId: "callshared01" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
    expect(await verify(first, dock, { evidence: { callId: "callshared01", agentId: "agent-0022", agentVersion: null } })).toMatchObject({ status: "denied", reason: "call" })
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")
    expect((await serviceRow(high)).test_ref).toBe("callshared01")
    const second = await shared(yard, "+441632960622", { ready: { business: twin }, agentRef: "agent-0026" })
    expect(await verify(second, yard, { evidence: { callId: "callshared01", agentId: "agent-0026", agentVersion: null } })).toMatchObject({ status: "denied", reason: "call" })
    expect((await serviceRow(yard)).state).toBe("TEST_REQUIRED")
  })

  it("rejects a revoked, unpaid, or expired subscription", async () => {
    const revoked = await shared(high, "+441632960631")
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.business_memberships set status = 'revoked', verified_at = null, verified_by = null where customer_id = $1 and business_id = $2`, [alex, bakery])
    await db.exec("set local session_replication_role = origin")
    expect(await verify(revoked, high)).toMatchObject({ status: "denied", reason: "revoked" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $3 where customer_id = $1 and business_id = $2`, [alex, bakery, actor])
    await db.exec("set local session_replication_role = origin")

    const expired = await shared(yard, "+441632960632", { ready: { business: twin }, agentRef: "agent-0026" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = $1`, [expired.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await verify(expired, yard, { evidence: { agentId: "agent-0026" } })).toMatchObject({ status: "denied", reason: "expired" })

    const unpaid = await shared(oven, "+441632960633", { ready: { product: "COMPLETE", business: kitchen }, agentRef: "agent-0024" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`delete from public.commercial_payment_evidence where subscription_id = $1`, [unpaid.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await verify(unpaid, oven, { evidence: { agentId: "agent-0024", callId: "call0024ok" } })).toMatchObject({ status: "denied", reason: "payment" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_evidence`)).toEqual([{ count: 0 }])
  })

  it("advances one location without treating another location as tested", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960641" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960642" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, dock, { status: "SHARED" })).toMatchObject({ status: "success" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "callhigh001")
    expect(await verify(armed, high, { evidence: { callId: "callhigh001" } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
      nextAction: "Verify AI receptionist test call",
    })
    expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")
    expect((await serviceRow(dock)).test_ref).toBeNull()
    const handover = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((handover.checklist as { key: string; state: string }[]).find(step => step.key === "test")?.state).toBe("planned")
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).toContain(passedConversation)
    expect(customer).toContain("The conversation test has not been recorded.")
    expect(customer).not.toContain("callhigh001")
    expect(customer).not.toContain("agent-0021")
    expect(customer).not.toContain("testProgress")
    await simulateProviderCreatedTest(armed.prepared.subscription, dock, "calldock001")
    expect(await verify(armed, dock, { evidence: { callId: "calldock001", agentId: "agent-0022" } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
      nextAction: "Arrange customer demonstration",
    })
    const finished = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(finished.message).toBe("Your AI receptionist has passed its internal test and is ready for your review. It is not answering live calls.")
    expect((finished.checklist as { key: string; state: string }[]).find(step => step.key === "test")?.state).toBe("complete")
    expect((finished.checklist as { key: string; state: string }[]).find(step => step.key === "activation")?.state).toBe("planned")
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
  })

  it("passes only a server-bound, versioned, finished controlled test", async () => {
    const armed = await shared(high, "+441632960651")
    const current = await versions(armed.prepared.subscription)
    const allocation = (await rows<{ id: string; version: number }>(
      `select id::text as id, version from admin_private.commercial_location_allocations where location_id = $1`,
      [high],
    ))[0]
    const instruction = (await rows<{ id: string; version: number }>(
      `select id::text as id, version from admin_private.commercial_forwarding_instructions where location_id = $1`,
      [high],
    ))[0]
    expect(await rpc<Row>("admin_commercial_agent_test_preflight_v1", [
      adminToken,
      armed.prepared.subscription,
      current.subscription_version,
      alex,
      bakery,
      high,
      "dev",
      current.request_id,
      current.request_version,
      1,
      1,
      allocation.id,
      allocation.version,
      instruction.id,
      instruction.version,
      await provisionVersion(armed.prepared.subscription, high),
    ])).toEqual({ status: "eligible" })
    expect(await rpc<Row>("admin_commercial_agent_test_preflight_v1", [
      adminToken,
      armed.prepared.subscription,
      current.subscription_version,
      alex,
      twin,
      yard,
      "dev",
      current.request_id,
      current.request_version,
      1,
      1,
      allocation.id,
      allocation.version,
      instruction.id,
      instruction.version,
      1,
    ])).toMatchObject({ status: "denied" })
    expect(await verify(armed, high, { evidence: { callId: "call0021web" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", testPassed: false })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
    expect(JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))).not.toContain(passedConversation)
    expect(await verify(armed, high, { evidence: { callId: "call0021nil", agentVersion: null } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    expect(await verify(armed, high, { evidence: { callId: "call0021dif", agentVersion: 5 } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021txt")
    expect(await verify(armed, high, { evidence: { callId: "call0021txt", agentVersion: "rev-0004" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", testPassed: false })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021str")
    expect(await verify(armed, high, { evidence: { callId: "call0021str", agentVersion: "4" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", testPassed: false })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021run")
    expect(await verify(armed, high, { evidence: { callId: "call0021run", callStatus: "ongoing", endedAt: null } })).toMatchObject({ evidenceOutcome: "PENDING_VERIFICATION" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021reg")
    expect(await verify(armed, high, { evidence: { callId: "call0021reg", callStatus: "registered", startedAt: null, endedAt: null } })).toMatchObject({ evidenceOutcome: "PENDING_VERIFICATION" })
    const same = stamp((await rows<{ at: string | Date }>(`select agent_configured_at as at from public.service_provisions where location_id = $1`, [high]))[0].at, 1000)
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021zero")
    expect(await verify(armed, high, { evidence: { callId: "call0021zero", startedAt: same, endedAt: same } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021notime")
    expect(await verify(armed, high, { evidence: { callId: "call0021notime", startedAt: null, endedAt: null } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021bad")
    expect(await verify(armed, high, { evidence: { callId: "call0021bad", providerError: true } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED", testPassed: false })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021qa2")
    expect(await verify(armed, high, { evidence: { callId: "call0021qa2" }, qa: { greeting: false } })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED" })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021ok2")
    expect(await verify(armed, high, { evidence: { callId: "call0021ok2" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION", forwardingVerified: false })
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null or customer_confirmed_at is not null`)).toEqual([{ count: 0 }])
  })

  it("accepts only a pre-authorised intent with a matching provider binding", async () => {
    const armed = await shared(high, "+441632960661")
    expect(await rows<{ name: string | null }>(`select to_regprocedure('admin_private.commercial_agent_test_trust_call_v1(text,uuid,uuid,text)')::text as name`)).toEqual([{ name: null }])
    expect(await rows<{ name: string }>(
      `select procedure.proname as name
       from pg_proc procedure
       join pg_namespace namespace on namespace.oid = procedure.pronamespace
       where namespace.nspname in ('admin_private', 'public')
         and procedure.prokind = 'f'
         and procedure.prosrc ~* 'insert[[:space:]]+into[[:space:]]+admin_private\\.commercial_agent_test_bindings'
       order by procedure.proname`,
    )).toEqual([{ name: "admin_commercial_bind_agent_test_call_v1" }])
    expect(await rows<{ allowed: boolean }>(
      `select has_table_privilege('service_role', 'admin_private.commercial_agent_test_intents', 'INSERT') as allowed`,
    )).toEqual([{ allowed: false }])
    expect(await rows<{ allowed: boolean }>(
      `select has_table_privilege('service_role', 'admin_private.commercial_agent_test_bindings', 'INSERT') as allowed`,
    )).toEqual([{ allowed: false }])
    expect(await verify(armed, high, { evidence: { callId: "call0021bare" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", testPassed: false, provisionState: "TEST_REQUIRED" })
    expect(JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))).not.toContain(passedConversation)
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021only", { omitBinding: true })
    expect(await verify(armed, high, { evidence: { callId: "call0021only" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021miss", { bindingCallId: "call0021else" })
    expect(await verify(armed, high, { evidence: { callId: "call0021miss" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021biz", { businessId: twin })
    expect(await verify(armed, high, { evidence: { callId: "call0021biz" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021loc", { locationId: dock })
    expect(await verify(armed, high, { evidence: { callId: "call0021loc" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021agt", { agentRef: "agent-other" })
    expect(await verify(armed, high, { evidence: { callId: "call0021agt" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021env2", { environment: "production" })
    expect(await verify(armed, high, { evidence: { callId: "call0021env2" } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021once")
    await db.exec("SAVEPOINT reuse_binding")
    await expect(simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021once", { locationId: dock })).rejects.toThrow()
    await db.exec("ROLLBACK TO SAVEPOINT reuse_binding")
    await db.exec("SAVEPOINT outside_window")
    await expect(simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021out", {
      createdAt: new Date().toISOString(),
      windowStartsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      windowEndsAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      boundAt: new Date(Date.now() + 70 * 60 * 1000).toISOString(),
    })).rejects.toThrow()
    await db.exec("ROLLBACK TO SAVEPOINT outside_window")
    await db.exec("SAVEPOINT early_binding")
    const now = Date.now()
    await expect(simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021back", {
      createdAt: new Date(now).toISOString(),
      boundAt: new Date(now - 60 * 60 * 1000).toISOString(),
      windowStartsAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      windowEndsAt: new Date(now + 60 * 60 * 1000).toISOString(),
    })).rejects.toThrow(/pre-authorised window/)
    await db.exec("ROLLBACK TO SAVEPOINT early_binding")
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.service_provisions set agent_configured_at = now() - interval '3 hours' where location_id = $1`, [high])
    await db.exec("set local session_replication_role = origin")
    const started = new Date(Date.now() - 30 * 60 * 1000).toISOString()
    const ended = new Date(Date.now() - 29 * 60 * 1000).toISOString()
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021skew", {
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      boundAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      windowStartsAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
      windowEndsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    })
    expect(await verify(armed, high, { evidence: { callId: "call0021skew", startedAt: started, endedAt: ended } })).toMatchObject({ evidenceOutcome: "REQUIRES_REVIEW", testPassed: false })
    expect((await serviceRow(high)).state).toBe("TEST_REQUIRED")
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0021fit", {
      createdAt: new Date(Date.parse(started) - 30000).toISOString(),
      boundAt: started,
      windowStartsAt: new Date(Date.parse(started) - 60000).toISOString(),
      windowEndsAt: new Date(Date.parse(started) + 30 * 60 * 1000).toISOString(),
    })
    expect(await verify(armed, high, { evidence: { callId: "call0021fit", startedAt: started, endedAt: ended } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION", forwardingVerified: false })
    const customer = JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(customer).toContain(passedConversation)
    expect(customer).not.toContain("call0021fit")
    expect(customer).not.toContain("call0021bare")
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
  })

  it("opens a controlled web call only from the server response and leaves the service unactivated", async () => {
    const source = readFileSync(new URL("../../../../supabase/migrations/20261106200000_admin_commercial_initiate_agent_test_call_v1.sql", import.meta.url), "utf8")
    expect(source).toContain("Do not apply 20261106200000 to hosted DEV")
    expect(source).toContain("Do not apply 20261106200000 to Production")
    expect(source).not.toContain("commercial_agent_test_trust_call_v1")
    expect(source).not.toContain("p_call_id")
    expect(source).not.toContain("state = 'LIVE'")
    expect(source).not.toContain("INSERT INTO public.telloya_voice_number_bindings")
    expect(source).not.toMatch(/\bretell\b/i)
    for (const state of ["INTENT_RECORDED", "CREATION_IN_PROGRESS", "PROVIDER_CREATED", "BOUND", "REQUIRES_RECONCILIATION", "FAILED_BEFORE_CREATION", "COMPLETED"]) {
      expect(source).toContain(state)
    }
    expect(source).not.toContain("commercial_agent_test_connection_secrets")
    expect(source).not.toContain("connection_token")
    expect(source).not.toContain("ice_servers")
    expect(source).not.toContain("accessToken")
    expect(source).toContain("commercial_agent_test_attempts_active_location_uidx")
    expect(source).toContain("interval '60 minutes'")
    expect(source).toContain("interval '24 hours'")
    expect(await rows<{ name: string }>(
      `select proname as name from pg_proc
       where prokind = 'f' and pronamespace = 'public'::regnamespace
         and prosrc ilike '%insert into admin_private.commercial_agent_test_bindings%'
       order by proname`,
    )).toEqual([{ name: "admin_commercial_bind_agent_test_call_v1" }])
    expect(await rows<{ allowed: boolean }>(
      `select has_function_privilege('anon', 'public.admin_commercial_prepare_agent_test_call_v1(text,uuid,uuid,integer,text,jsonb)', 'execute') as allowed`,
    )).toEqual([{ allowed: false }])
    expect(await rows<{ allowed: boolean }>(
      `select has_function_privilege('service_role', 'public.admin_commercial_bind_agent_test_call_v1(text,uuid,uuid,integer,text,jsonb)', 'execute') as allowed`,
    )).toEqual([{ allowed: true }])

    const denied = await pay({ locations: [high] })
    expect(await begin(denied)).toMatchObject({ status: "success" })
    expect(await confirm(denied, high)).toMatchObject({ status: "success" })
    expect(await configure(denied, high, { revision: "note-0004", agentRef: "agent-0021" })).toMatchObject({ status: "success" })
    expect(await allocate(denied, high, { revision: "note-0004", agentRef: "agent-0021", e164: "+441632960691" })).toMatchObject({ status: "success" })
    expect(await instruct(denied, high, { status: "SHARED" })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
    const deniedRequest = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken,
      deniedRequest,
      denied.prepared.subscription,
      (await versions(denied.prepared.subscription)).subscription_version,
      "dev",
      JSON.stringify(await initiationContext(denied, high)),
    ])).toMatchObject({ status: "denied", reason: "revision" })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_intents where initiation_request_id = $1`,
      [deniedRequest],
    )).toEqual([{ count: 0 }])

    const armed = await shared(yard, "+441632960692", { ready: { business: twin }, agentRef: "agent-0026" })
    const request = randomUUID()
    const context = await initiationContext(armed, yard)
    const prepared = await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken,
      request,
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      "dev",
      JSON.stringify(context),
    ])
    expect(prepared).toMatchObject({ status: "prepared", attemptState: "INTENT_RECORDED", agentRef: "agent-0026", agentVersion: 4, environment: "dev" })
    expect(prepared).not.toHaveProperty("callId")
    expect(prepared).not.toHaveProperty("accessToken")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 0 }])
    expect((await serviceRow(yard)).state).toBe("TEST_REQUIRED")
    const version = (await versions(armed.prepared.subscription)).subscription_version
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "denied", reason: "attempt" })
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify({ ...context, providerCallId: "calltyped001" }),
    ])).toMatchObject({ status: "invalid" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "claimed", attemptState: "CREATION_IN_PROGRESS", agentRef: "agent-0026" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "creation", attemptState: "CREATION_IN_PROGRESS" })
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(createdRecord("calldockweb1")),
    ])).toMatchObject({ status: "recorded", attemptState: "PROVIDER_CREATED" })
    const bound = await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(bound).toMatchObject({
      status: "success",
      attemptState: "BOUND",
      callId: "calldockweb1",
      agentVersion: 4,
      providerConfirmedAgent: false,
      providerConfirmedVersion: false,
      provisionState: "TEST_REQUIRED",
      forwardingVerified: false,
      testPassed: false,
      maxDurationSeconds: 600,
    })
    expect(bound).not.toHaveProperty("accessToken")
    expect(bound).not.toHaveProperty("iceServers")
    expect(JSON.stringify(bound)).not.toContain("join-token")
    const binding = (await rows<{ bound_at: string | Date }>(
      `select bound_at from admin_private.commercial_agent_test_bindings where provider_call_id = 'calldockweb1'`,
    ))[0]
    const started = binding.bound_at instanceof Date ? binding.bound_at.toISOString() : new Date(binding.bound_at).toISOString()
    const ended = new Date(Date.parse(started) + 60_000).toISOString()
    expect(await verify(armed, yard, {
      evidence: { callId: "calldockweb1", agentId: "agent-0026", agentVersion: 4, startedAt: started, endedAt: ended },
    })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION", forwardingVerified: false, testPassed: true })
    const replay = await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(replay).toMatchObject({ status: "bound", callId: "calldockweb1" })
    expect(replay).not.toHaveProperty("accessToken")
    expect(JSON.stringify(replay)).not.toContain("join-token")
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "conflict", reason: "active" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 1 }])
    expect(await rows<{ name: string | null }>(
      `select to_regclass('admin_private.commercial_agent_test_connection_secrets')::text as name`,
    )).toEqual([{ name: null }])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_command_receipts
       where response::text ilike '%join-token%' or response::text ilike '%ice_servers%' or response::text ilike '%connection_token%'`,
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
  })

  it("fails closed for uncertain creation, a changed version, and a revoked membership", async () => {
    const armed = await shared(dock, "+441632960693", { ready: { business: bakery }, agentRef: "agent-0022" })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await initiationContext(armed, dock)
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "production", JSON.stringify(context),
    ])).toMatchObject({ status: "denied", reason: "environment" })
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify({ ...context, locationId: high }),
    ])).toMatchObject({ status: "denied", reason: "location" })
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const request = randomUUID()
      expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "prepared", attemptState: "INTENT_RECORDED" })
      expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "claimed" })
      const outcome = attempt === 2
        ? { outcome: "uncertain" }
        : { outcome: "rejected" }
      expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(outcome),
      ])).toMatchObject({ status: "recorded", attemptState: attempt === 2 ? "REQUIRES_RECONCILIATION" : "FAILED_BEFORE_CREATION" })
    }
    expect(await rows<{ call_id: string | null }>(
      `select provider_call_id as call_id from admin_private.commercial_agent_test_attempts where location_id = $1 and state = 'REQUIRES_RECONCILIATION'`,
      [dock],
    )).toEqual([{ call_id: null }])
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "conflict", reason: "active" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 0 }])
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")

    const echoed = await shared(yard, "+441632960694", { ready: { business: twin }, agentRef: "agent-0026" })
    const echoedVersion = (await versions(echoed.prepared.subscription)).subscription_version
    const echoedContext = await initiationContext(echoed, yard)
    const echoedRequest = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev", JSON.stringify(echoedContext),
    ])).toMatchObject({ status: "prepared" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev", JSON.stringify(echoedContext),
    ])).toMatchObject({ status: "claimed" })
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev",
      JSON.stringify(createdRecord("callecho0001", { echoedAgentVersion: 9 })),
    ])).toMatchObject({ status: "recorded", attemptState: "PROVIDER_CREATED" })
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev", JSON.stringify(echoedContext),
    ])).toMatchObject({ status: "denied", reason: "revision", providerConfirmedVersion: false })
    await db.exec(`update public.business_memberships set status = 'revoked', verified_at = null, verified_by = null where business_id = '${twin}'`)
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev", JSON.stringify(echoedContext),
    ])).toMatchObject({ status: "denied", reason: "revoked" })
    await db.exec(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = '${adminToken}'`)
    const stale = await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, echoedRequest, echoed.prepared.subscription, echoedVersion, "dev", JSON.stringify(echoedContext),
    ])
    expect(stale).toMatchObject({ status: "reauth_required" })
    expect(stale).not.toHaveProperty("accessToken")
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
  })

  it("stops a location after three controlled attempts", async () => {
    const armed = await shared(dock, "+441632960695", { ready: { business: bakery }, agentRef: "agent-0022" })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await initiationContext(armed, dock)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const request = randomUUID()
      expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "prepared" })
      expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "claimed" })
      expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify({ outcome: "rejected" }),
      ])).toMatchObject({ attemptState: "FAILED_BEFORE_CREATION" })
    }
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "denied", reason: "rate" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 0 }])
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")
  })

  it("omits connection secrets and starts another test only after provider evidence completes a failed conversation", async () => {
    const secret = "join-token-value-123456"
    const armed = await shared(dock, "+441632960696", { ready: { business: bakery }, agentRef: "agent-0022" })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await initiationContext(armed, dock)
    const request = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "prepared" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "claimed" })
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...createdRecord("calldocklife1"), connectionToken: secret, iceServers: [{ urls: "stun:example.invalid", credential: "turn-secret" }] }),
    ])).toMatchObject({ status: "invalid" })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_attempts where state = 'CREATION_IN_PROGRESS' and location_id = $1`,
      [dock],
    )).toEqual([{ count: 1 }])
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(createdRecord("calldocklife1")),
    ])).toMatchObject({ status: "recorded", attemptState: "PROVIDER_CREATED" })
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "success", attemptState: "BOUND", callId: "calldocklife1" })
    const durable = JSON.stringify(await rows(
      `select response::text as response from admin_private.commercial_command_receipts
       union all
       select state || coalesce(provider_call_id, '') || coalesce(transport, '') || coalesce(reason, '') || coalesce(completion_basis, '')
       from admin_private.commercial_agent_test_attempts
       union all
       select provider_call_id from admin_private.commercial_agent_test_bindings
       union all
       select agent_ref || provider_revision from admin_private.commercial_agent_test_intents`,
    ))
    expect(durable).not.toContain(secret)
    expect(durable).not.toContain("turn-secret")
    expect(durable).not.toContain("iceServers")
    expect(await rows<{ name: string | null }>(
      `select to_regclass('admin_private.commercial_agent_test_connection_secrets')::text as name`,
    )).toEqual([{ name: null }])
    const binding = (await rows<{ bound_at: string | Date }>(
      `select bound_at from admin_private.commercial_agent_test_bindings where provider_call_id = 'calldocklife1'`,
    ))[0]
    const started = binding.bound_at instanceof Date ? binding.bound_at.toISOString() : new Date(binding.bound_at).toISOString()
    const ended = new Date(Date.parse(started) + 60_000).toISOString()
    expect(await verify(armed, dock, {
      evidence: { callId: "calldocklife1", agentId: "agent-0022", agentVersion: 4, startedAt: started, endedAt: ended },
      qa: { greeting: false },
    })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED", testPassed: false })
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")
    const evidenceCount = (await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_evidence`))[0].count
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "conflict", reason: "active" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "ongoing", providerCallId: "calldocklife1", callType: "web_call", callStatus: "ongoing", locationId: dock }),
    ])).toMatchObject({ status: "ongoing", attemptState: "BOUND" })
    expect(await rpc<Row>("admin_commercial_authorize_agent_test_cancel_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callother001" }),
    ])).toMatchObject({ status: "denied", reason: "call" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "cancelled", providerCallId: "calldocklife1", callType: "phone_call", callStatus: "ended", locationId: dock }),
    ])).toMatchObject({ status: "denied", reason: "route", attemptState: "BOUND" })
    expect(await rows<{ state: string }>(
      `select state from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ state: "BOUND" }])
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "ended", providerCallId: "calldocklife1", callType: "web_call", callStatus: "ended", locationId: dock }),
    ])).toMatchObject({ status: "completed", attemptState: "COMPLETED", completionBasis: "provider_ended" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_bindings`)).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_intents`)).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_evidence`)).toEqual([{ count: evidenceCount }])
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "prepared", attemptState: "INTENT_RECORDED" })

    const uncertain = await shared(yard, "+441632960697", { ready: { business: twin }, agentRef: "agent-0026" })
    const uncertainVersion = (await versions(uncertain.prepared.subscription)).subscription_version
    const uncertainContext = await initiationContext(uncertain, yard)
    const uncertainRequest = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev", JSON.stringify(uncertainContext),
    ])).toMatchObject({ status: "prepared" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev", JSON.stringify(uncertainContext),
    ])).toMatchObject({ status: "claimed" })
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev", JSON.stringify(createdRecord("callyardlife1")),
    ])).toMatchObject({ status: "recorded" })
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev", JSON.stringify(uncertainContext),
    ])).toMatchObject({ status: "success" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev",
      JSON.stringify({ outcome: "uncertain", providerCallId: "callyardlife1", callType: "web_call", callStatus: "ongoing", locationId: yard }),
    ])).toMatchObject({ status: "reconciliation", attemptState: "REQUIRES_RECONCILIATION" })
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), uncertain.prepared.subscription, uncertainVersion, "dev", JSON.stringify(uncertainContext),
    ])).toMatchObject({ status: "conflict", reason: "active" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, uncertainRequest, uncertain.prepared.subscription, uncertainVersion, "dev",
      JSON.stringify({ outcome: "cancelled", providerCallId: "callyardlife1", callType: "web_call", callStatus: "ended", locationId: yard }),
    ])).toMatchObject({ status: "completed", completionBasis: "provider_cancelled" })
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings`)).toEqual([{ count: 0 }])
    expect((await serviceRow(dock)).state).toBe("TEST_REQUIRED")
  })

  it("claims one provider stop and reads the active attempt without accepting a typed call id", async () => {
    const armed = await shared(oven, "+441632960698", { ready: { business: kitchen }, agentRef: "agent-0024" })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await initiationContext(armed, oven)
    const request = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "prepared" })
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "claimed" })
    expect(await rpc<Row>("admin_commercial_authorize_agent_test_cancel_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callovenlife1" }),
    ])).toMatchObject({ status: "pending", reason: "binding", attemptState: "CREATION_IN_PROGRESS" })
    expect(await rows<{ state: string }>(
      `select state from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ state: "CREATION_IN_PROGRESS" }])
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(createdRecord("callovenlife1")),
    ])).toMatchObject({ status: "recorded", attemptState: "PROVIDER_CREATED" })
    expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "success", attemptState: "BOUND", callId: "callovenlife1" })
    await db.exec("SAVEPOINT unconnected_recovery")
    expect(await rows<{ seconds: number }>(
      `select max_duration_seconds as seconds from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ seconds: 600 }])
    const settle = (payload: Record<string, unknown>) => rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(payload),
    ])
    expect(await settle({
      outcome: "unconnected", providerCallId: "callovenlife1", callType: "web_call",
      callStatus: "error", disconnectionReason: "error_unknown", locationId: oven,
    })).toMatchObject({ status: "denied", reason: "open", testPassed: false })
    expect(await settle({
      outcome: "unconnected", providerCallId: "callovenlife1", callType: "web_call",
      callStatus: "not_connected", disconnectionReason: "error_user_not_joined", locationId: oven,
    })).toMatchObject({ status: "denied", reason: "open" })
    expect(await settle({
      outcome: "unconnected", providerCallId: "callovenlife1", callType: "phone_call",
      callStatus: "not_connected", disconnectionReason: "dial_no_answer", locationId: oven,
    })).toMatchObject({ status: "denied", reason: "route", testPassed: false })
    expect(await rows<{ state: string }>(
      `select state from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ state: "BOUND" }])
    expect(await settle({
      outcome: "unconnected", providerCallId: "callovenlife1", callType: "web_call",
      callStatus: "error", disconnectionReason: "error_user_not_joined", locationId: oven,
    })).toMatchObject({ status: "completed", completionBasis: "provider_unconnected", testPassed: false, forwardingVerified: false })
    expect(await rows<{ state: string; basis: string; reason: string }>(
      `select state, completion_basis as basis, reason from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ state: "COMPLETED", basis: "provider_unconnected", reason: "error_user_not_joined" }])
    expect(await rows<{ state: string; passed: Date | null }>(
      `select state, agent_test_passed_at as passed from public.service_provisions where location_id = $1`,
      [oven],
    )).toEqual([{ state: "TEST_REQUIRED", passed: null }])
    const recovered = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, recovered, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "prepared" })
    await db.exec("ROLLBACK TO SAVEPOINT unconnected_recovery")
    await db.exec("SAVEPOINT unconnected_timeout")
    expect(await settle({
      outcome: "unconnected", providerCallId: "callovenlife1", callType: "web_call",
      callStatus: "error", disconnectionReason: "registered_call_timeout", locationId: oven,
    })).toMatchObject({ status: "completed", completionBasis: "provider_unconnected", testPassed: false })
    await db.exec("ROLLBACK TO SAVEPOINT unconnected_timeout")
    const visible = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(visible).toMatchObject({
      status: "found",
      attemptState: "BOUND",
      requestId: request,
      callId: "callovenlife1",
      locationId: oven,
      forwardingVerified: false,
      testPassed: false,
    })
    expect(String(visible.sessionRef)).toMatch(/^TS-[0-9]{2}-[A-F0-9]{8}$/)
    expect(visible).not.toHaveProperty("accessToken")
    expect(await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callovenlife1" }),
    ])).toMatchObject({ status: "invalid" })
    expect(await rpc<Row>("admin_commercial_authorize_agent_test_cancel_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callovenlife1" }),
    ])).toMatchObject({ status: "authorized", callId: "callovenlife1" })
    expect(await rpc<Row>("admin_commercial_authorize_agent_test_cancel_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callovenlife1" }),
    ])).toMatchObject({ status: "stopping", attemptState: "BOUND" })
    expect(await rpc<Row>("admin_commercial_authorize_agent_test_cancel_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...context, providerCallId: "callother001" }),
    ])).toMatchObject({ status: "denied", reason: "call" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "release", providerCallId: "callovenlife1", locationId: oven }),
    ])).toMatchObject({ status: "released", attemptState: "BOUND" })
    expect(await rows<{ claimed: Date | null }>(
      `select provider_stop_claimed_at as claimed from admin_private.commercial_agent_test_attempts where initiation_request_id = $1`,
      [request],
    )).toEqual([{ claimed: null }])
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "ongoing", providerCallId: "callovenlife1", callType: "web_call", callStatus: "ongoing", locationId: oven }),
    ])).toMatchObject({ status: "ongoing", attemptState: "BOUND" })
    expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev",
      JSON.stringify({ outcome: "ended", providerCallId: "callovenlife1", callType: "web_call", callStatus: "ended", locationId: oven }),
    ])).toMatchObject({ status: "completed", completionBasis: "provider_ended" })
    const restored = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(restored).toMatchObject({
      status: "found",
      attemptState: "COMPLETED",
      completionBasis: "provider_ended",
      callId: "callovenlife1",
      verificationStatus: "awaiting_qa",
      forwardingVerified: false,
      testPassed: false,
    })
    expect(restored).not.toHaveProperty("accessToken")
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "denied", reason: "awaiting_verification", testPassed: false })
    expect((await serviceRow(oven)).state).toBe("TEST_REQUIRED")
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    expect(await rows<{ allowed: boolean }>(
      `select has_function_privilege('service_role', 'public.admin_commercial_read_agent_test_attempt_v1(text,uuid,uuid,integer,text,jsonb)', 'execute') as allowed`,
    )).toEqual([{ allowed: true }])
    expect(await rows<{ allowed: boolean }>(
      `select has_function_privilege('anon', 'public.admin_commercial_read_agent_test_attempt_v1(text,uuid,uuid,integer,text,jsonb)', 'execute') as allowed`,
    )).toEqual([{ allowed: false }])
  })

  it("selects a newer conversation after a failed assessment and records the next configuration through the admin command", async () => {
    const armed = await ready([counter], { business: kitchen })
    expect(await confirm(armed, counter, {
      version: 1,
      patch: { preferences: { greeting: "Thank you for calling the corrected counter." } },
    })).toMatchObject({ status: "success", preferenceVersion: 2 })
    expect(await configure(armed, counter, {
      preferenceVersion: 2,
      configurationVersion: 1,
      agentRef: "agent-0025",
    })).toMatchObject({ status: "success", configurationVersion: 2, preferenceVersion: 2 })
    expect(await rows<{ version: number }>(
      `select version from admin_private.commercial_location_configurations where location_id = $1 order by version`,
      [counter],
    )).toEqual([{ version: 1 }, { version: 2 }])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_configuration_events where location_id = $1 and operation = 'preferences_superseded'`,
      [counter],
    )).toEqual([{ count: 1 }])
    expect(await allocate(armed, counter, {
      agentRef: "agent-0025",
      e164: "+441632960701",
      preferenceVersion: 2,
      configurationVersion: 2,
    })).toMatchObject({ status: "success" })
    expect(await instruct(armed, counter, {
      status: "SHARED",
      preferenceVersion: 2,
      configurationVersion: 2,
    })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = {
      ...(await initiationContext(armed, counter)),
      preferenceVersion: 2,
      configurationVersion: 2,
    }
    const finish = async (callId: string) => {
      const request = randomUUID()
      expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "prepared" })
      expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "claimed" })
      expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(createdRecord(callId)),
      ])).toMatchObject({ status: "recorded" })
      expect(await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
      ])).toMatchObject({ status: "success", callId })
      expect(await rpc<Row>("admin_commercial_settle_agent_test_call_v1", [
        adminToken, request, armed.prepared.subscription, version, "dev",
        JSON.stringify({ outcome: "ended", providerCallId: callId, callType: "web_call", callStatus: "ended", locationId: counter }),
      ])).toMatchObject({ status: "completed", completionBasis: "provider_ended", testPassed: false })
      return request
    }
    const assessed = async (callId: string, qa: Record<string, unknown> = {}) => {
      const binding = (await rows<{ bound_at: string | Date }>(
        `select bound_at from admin_private.commercial_agent_test_bindings where provider_call_id = $1`,
        [callId],
      ))[0]
      const started = binding.bound_at instanceof Date ? binding.bound_at.toISOString() : new Date(binding.bound_at).toISOString()
      const ended = new Date(Date.parse(started) + 60_000).toISOString()
      return verify(armed, counter, {
        preferenceVersion: 2,
        configurationVersion: 2,
        evidence: { callId, agentId: "agent-0025", agentVersion: 4, startedAt: started, endedAt: ended },
        qa,
      })
    }
    await finish("callfailed01")
    expect(await assessed("callfailed01", { greeting: false })).toMatchObject({ evidenceOutcome: "VERIFIED_FAILED", testPassed: false })
    const failedProjection = (await rows<{ value: Row }>(
      `select admin_private.commercial_agent_test_projection_v1($1::uuid) as value`,
      [armed.prepared.subscription],
    ))[0].value
    expect((failedProjection.admin as { locations: Row[] }).locations.find(location => location.locationId === counter)).toMatchObject({
      status: "failed",
      latestOutcome: "VERIFIED_FAILED",
      providerCallId: "callfailed01",
      configurationVersion: 2,
      attemptCount: 1,
      allowanceExhausted: false,
    })
    await finish("callnext0001")
    const restored = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(restored).toMatchObject({
      status: "found",
      attemptState: "COMPLETED",
      completionBasis: "provider_ended",
      callId: "callnext0001",
      configurationVersion: 2,
      attemptCount: 2,
      allowanceExhausted: false,
      verificationStatus: "awaiting_qa",
      forwardingVerified: false,
      testPassed: false,
    })
    expect(JSON.stringify(restored)).not.toContain("callfailed01")
    const staleConfiguration = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify({ ...context, configurationVersion: 1 }),
    ])
    expect(staleConfiguration).toMatchObject({ status: "none", testPassed: false })
    expect(staleConfiguration).not.toHaveProperty("callId")
    expect(JSON.stringify(staleConfiguration)).not.toContain("callnext0001")
    const signedInAgain = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(signedInAgain).toMatchObject({ status: "found", callId: "callnext0001", verificationStatus: "awaiting_qa", testPassed: false })
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "denied", reason: "awaiting_verification", testPassed: false })
    const projection = (await rows<{ value: Row }>(
      `select admin_private.commercial_agent_test_projection_v1($1::uuid) as value`,
      [armed.prepared.subscription],
    ))[0].value
    const admin = projection.admin as { locations: Row[] }
    const customer = projection.customer as { locations: Row[] }
    expect(admin.locations.find(location => location.locationId === counter)).toMatchObject({
      status: "awaiting_qa",
      providerCallId: "callnext0001",
      latestOutcome: "VERIFIED_FAILED",
      configurationVersion: 2,
      attemptCount: 2,
      allowanceExhausted: false,
      verificationStatus: "awaiting_qa",
    })
    expect(customer.locations.find(location => location.locationId === counter)).toMatchObject({ status: "needed" })
    expect(JSON.stringify(customer)).not.toContain("callnext0001")
    expect(JSON.stringify(customer)).not.toContain("callfailed01")
    expect(await assessed("callnext0001")).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", testPassed: true, forwardingVerified: false })
    const afterAssessment = await rpc<Row>("admin_commercial_read_agent_test_attempt_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(afterAssessment).toMatchObject({ status: "none", testPassed: false })
    expect(afterAssessment).not.toHaveProperty("callId")
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_attempts where location_id = $1`,
      [counter],
    )).toEqual([{ count: 2 }])
    expect(await configure(armed, counter, {
      preferenceVersion: 2,
      configurationVersion: 2,
      agentRef: "agent-0025",
    })).toMatchObject({ status: "denied", reason: "setup" })
    expect(await rows<{ version: number }>(
      `select version from admin_private.commercial_location_configurations where location_id = $1 order by version`,
      [counter],
    )).toEqual([{ version: 1 }, { version: 2 }])
    expect((await serviceRow(counter)).state).not.toBe("LIVE")
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
  })
})

function createdRecord(callId: string, extra: Record<string, unknown> = {}) {
  return {
    outcome: "created",
    providerCallId: callId,
    transport: "gateway",
    echoedAgentId: null,
    echoedAgentVersion: null,
    ...extra,
  }
}

async function initiationContext(armed: Awaited<ReturnType<typeof pay>>, location: string) {
  const current = await versions(armed.prepared.subscription)
  const allocation = (await rows<{ id: string; version: number }>(
    `select id::text as id, version from admin_private.commercial_location_allocations
     where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
    [armed.prepared.subscription, location],
  ))[0]
  const instruction = (await rows<{ id: string; version: number }>(
    `select id::text as id, version from admin_private.commercial_forwarding_instructions
     where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
    [armed.prepared.subscription, location],
  ))[0]
  return {
    customerId: alex,
    businessId: armed.prepared.business,
    onboardingRequestId: current.request_id,
    onboardingVersion: current.request_version,
    locationId: location,
    preferenceVersion: 1,
    provisionVersion: await provisionVersion(armed.prepared.subscription, location),
    configurationVersion: 1,
    allocationId: allocation.id,
    allocationVersion: allocation.version,
    instructionId: instruction?.id ?? null,
    instructionVersion: instruction?.version ?? 0,
    confirmedCharge: true,
  }
}

async function markManaged(subscription: string) {
  await db.query(
    `insert into admin_private.commercial_offer_managed_number(subscription_id, amount_minor, routing_minutes, connection_method)
     values ($1, 999, 1000, 'managed_business_number')`,
    [subscription],
  )
}

async function evidenceIds(location: string) {
  const entitlement = (await rows<{ id: string }>(
    `select entitlement_id::text as id from public.service_provisions where location_id = $1`,
    [location],
  ))[0]
  const configuration = (await rows<{ id: string }>(
    `select id::text as id from admin_private.commercial_location_configurations where location_id = $1 order by version desc limit 1`,
    [location],
  ))[0]
  const allocation = (await rows<{ id: string }>(
    `select id::text as id from admin_private.commercial_location_allocations where location_id = $1 order by version desc limit 1`,
    [location],
  ))[0]
  return { entitlementId: entitlement.id, configurationId: configuration.id, allocationId: allocation.id }
}

async function insertEvidence(options: {
  subscription: string
  location: string
  entitlementId?: string
  configurationId?: string
  allocationId?: string
  instructionId: string | null
  instructionVersion: number | null
  connectionMethod: "existing_forwarding" | "managed_business_number"
  callId: string
  version: number
}) {
  const ids = options.entitlementId && options.configurationId && options.allocationId
    ? { entitlementId: options.entitlementId, configurationId: options.configurationId, allocationId: options.allocationId }
    : await evidenceIds(options.location)
  return db.query(
    `insert into admin_private.commercial_agent_test_evidence(
       subscription_id, customer_id, business_id, entitlement_id, location_id,
       configuration_id, configuration_version, environment, agent_ref,
       allocation_id, allocation_version, instruction_id, instruction_version, connection_method,
       provider_call_id, test_scope, outcome, provider_status, qa, evidence_source,
       attestation, request_id, version
     ) values (
       $1, $2, $3, $4, $5, $6, 1, 'dev', 'agent-0021', $7, 1, $8, $9, $10,
       $11, 'AGENT_DIRECT', 'REQUIRES_REVIEW', 'retrieved', '{}'::jsonb, 'PROVIDER_RETRIEVAL',
       'This attestation is long enough to satisfy the evidence check.', $12, $13
     )`,
    [
      options.subscription, alex, bakery, ids.entitlementId, options.location,
      ids.configurationId, ids.allocationId, options.instructionId, options.instructionVersion,
      options.connectionMethod, options.callId, randomUUID(), options.version,
    ],
  )
}

async function rejectEvidence(options: Parameters<typeof insertEvidence>[0]) {
  await db.exec("SAVEPOINT evidence_constraint")
  try {
    await insertEvidence(options)
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT evidence_constraint")
    const message = error instanceof Error ? error.message : String(error)
    expect(message).toMatch(/commercial_agent_test_evidence_instruction_ref/)
    return
  }
  await db.exec("ROLLBACK TO SAVEPOINT evidence_constraint")
  throw new Error("expected evidence instruction_ref rejection")
}

async function managedContext(armed: Awaited<ReturnType<typeof pay>>, location: string) {
  const context = await initiationContext(armed, location)
  return { ...context, instructionId: null, instructionVersion: 0 }
}

async function provisionSnapshot(location: string) {
  return (await rows<{
    state: string
    forwarding: string | null
    test_ref: string | null
    outcome: string | null
    tested: string | null
    record_version: number
  }>(
    `select state, forwarding_instructed_at::text as forwarding, provider_test_call_ref as test_ref,
            provider_test_outcome as outcome, agent_test_passed_at::text as tested, record_version
     from public.service_provisions where location_id = $1`,
    [location],
  ))[0]
}

describe("Managed Business Number controlled tests do not require customer forwarding", () => {
  const provisioningSql = readFileSync(new URL("../../../../supabase/migrations/20261222180000_telloya_mbn_provisioning_progress_v1.sql", import.meta.url), "utf8")

  it("does not mutate a provision before the authenticated command finishes its checks", () => {
    expect(provisioningSql).not.toContain("telloya_mbn_open_controlled_test_v1")
    expect(provisioningSql).not.toContain("admin_commercial_prepare_agent_test_call_core_v1")
    expect(provisioningSql).toContain("commercial_agent_test_evidence_instruction_ref")
    expect(provisioningSql).toContain("instruction_version IS NOT NULL")
    expect(provisioningSql).toContain("managed_business_number")
    expect(provisioningSql).toContain("Telephone number and forwarding")
    expect(provisioningSql).toContain("Record forwarding instructions")
    expect(provisioningSql).not.toContain("Configure the Managed Business Number")
    expect(provisioningSql).not.toContain("Assign the Managed Business Number")
    expect(provisioningSql).toContain("Authorisation, payload, version, entitlement, payment, environment, idempotency and location checks complete before any write")
  })

  it("keeps standard forwarding on SHARED instructions and rejects a missing instruction", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { e164: "+441632960801" })).toMatchObject({ status: "success" })
    expect((await provisionSnapshot(high)).state).toBe("FORWARDING_REQUIRED")
    const before = await provisionSnapshot(high)
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = { ...(await initiationContext(armed, high)), instructionId: null, instructionVersion: 0 }
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "invalid" })
    expect(await provisionSnapshot(high)).toEqual(before)
    expect(await instruct(armed, high, { status: "SHARED", e164: "+441632960801" })).toMatchObject({
      status: "success",
      provisionState: "TEST_REQUIRED",
    })
    const sharedContext = await initiationContext(armed, high)
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev",
      JSON.stringify({ ...sharedContext, instructionId: null, instructionVersion: 0 }),
    ])).toMatchObject({ status: "invalid" })
    expect((await provisionSnapshot(high)).state).toBe("TEST_REQUIRED")
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(sharedContext),
    ])).toMatchObject({ status: "prepared", attemptState: "INTENT_RECORDED" })
    expect((await provisionSnapshot(high)).state).toBe("TEST_REQUIRED")
    expect((await serviceRow(high)).tested).toBeNull()
  })

  it("records SHARED instruction ids on standard forwarding evidence", async () => {
    const armed = await shared(high, "+441632960804")
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "callfwdpass1", { agentRef: `agent-${high.slice(-4)}` })
    const binding = (await rows<{ bound_at: string | Date }>(
      `select bound_at from admin_private.commercial_agent_test_bindings where provider_call_id = 'callfwdpass1'`,
    ))[0]
    const started = binding.bound_at instanceof Date ? binding.bound_at.toISOString() : new Date(binding.bound_at).toISOString()
    const ended = new Date(Date.parse(started) + 60_000).toISOString()
    expect(await verify(armed, high, {
      evidence: { callId: "callfwdpass1", agentId: `agent-${high.slice(-4)}`, agentVersion: 4, startedAt: started, endedAt: ended },
    })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION", testPassed: true })
    const evidence = (await rows<{
      instruction_id: string | null
      instruction_version: number | null
      connection_method: string
    }>(
      `select instruction_id::text as instruction_id, instruction_version, connection_method
       from admin_private.commercial_agent_test_evidence
       where subscription_id = $1 and location_id = $2
       order by version desc limit 1`,
      [armed.prepared.subscription, high],
    ))[0]
    expect(evidence.connection_method).toBe("existing_forwarding")
    expect(evidence.instruction_id).toEqual(expect.any(String))
    expect(evidence.instruction_version).toBeGreaterThanOrEqual(1)
  })

  it("leaves MBN provisioning unchanged for unauthorized, invalid, stale and reauth requests", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { e164: "+441632960802" })).toMatchObject({ status: "success" })
    await markManaged(armed.prepared.subscription)
    const before = await provisionSnapshot(high)
    expect(before).toMatchObject({ state: "FORWARDING_REQUIRED", forwarding: null, test_ref: null, outcome: null, tested: null })
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await managedContext(armed, high)
    const request = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      "b".repeat(64), request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "unauthorized" })
    expect(await rpc<Row>("admin_commercial_verify_agent_test_call_v1", [
      "b".repeat(64), randomUUID(), armed.prepared.subscription, version, JSON.stringify({
        ...context, evidence: await evidenceBody(high, { callId: "callmbnunauth" }), qa: assessment(),
      }),
    ])).toMatchObject({ status: "unauthorized" })
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify({ ...context, locationId: "not-a-uuid" }),
    ])).toMatchObject({ status: "invalid" })
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version + 1, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "conflict", reason: "version" })
    expect(await verify(armed, high, {
      instructionId: randomUUID(),
      instructionVersion: 1,
      evidence: { callId: "callmbnfake01" },
    })).toMatchObject({ status: "invalid" })
    await db.query(
      `update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`,
      [adminToken],
    )
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "reauth_required" })
    expect(await verify(armed, high, {
      instructionId: null,
      instructionVersion: 0,
      evidence: { callId: "callmbnreauth" },
    })).toMatchObject({ status: "reauth_required" })
    expect(await provisionSnapshot(high)).toEqual(before)
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_intents where subscription_id = $1`,
      [armed.prepared.subscription],
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_evidence where subscription_id = $1`,
      [armed.prepared.subscription],
    )).toEqual([{ count: 0 }])
  })

  it("completes prepare, bind and passed verify for MBN without forwarding and without a synthetic TEST_REQUIRED hop", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { e164: "+441632960803", agentRef: "agent-0021" })).toMatchObject({ status: "success" })
    await markManaged(armed.prepared.subscription)
    expect((await provisionSnapshot(high)).state).toBe("FORWARDING_REQUIRED")
    expect((await serviceRow(high)).forwarding).toBeNull()
    const version = (await versions(armed.prepared.subscription)).subscription_version
    const context = await managedContext(armed, high)
    const request = randomUUID()
    expect(await rpc<Row>("admin_commercial_prepare_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "prepared", attemptState: "INTENT_RECORDED" })
    expect((await provisionSnapshot(high)).state).toBe("FORWARDING_REQUIRED")
    expect(await rpc<Row>("admin_commercial_claim_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])).toMatchObject({ status: "claimed", attemptState: "CREATION_IN_PROGRESS" })
    expect(await rpc<Row>("admin_commercial_record_agent_test_creation_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(createdRecord("callmbnpass1")),
    ])).toMatchObject({ status: "recorded", attemptState: "PROVIDER_CREATED" })
    const bound = await rpc<Row>("admin_commercial_bind_agent_test_call_v1", [
      adminToken, request, armed.prepared.subscription, version, "dev", JSON.stringify(context),
    ])
    expect(bound).toMatchObject({
      status: "success",
      attemptState: "BOUND",
      callId: "callmbnpass1",
      provisionState: "FORWARDING_REQUIRED",
      forwardingVerified: false,
      testPassed: false,
    })
    expect((await provisionSnapshot(high)).state).toBe("FORWARDING_REQUIRED")
    const binding = (await rows<{ bound_at: string | Date }>(
      `select bound_at from admin_private.commercial_agent_test_bindings where provider_call_id = 'callmbnpass1'`,
    ))[0]
    const started = binding.bound_at instanceof Date ? binding.bound_at.toISOString() : new Date(binding.bound_at).toISOString()
    const ended = new Date(Date.parse(started) + 60_000).toISOString()
    expect(await verify(armed, high, {
      instructionId: null,
      instructionVersion: 0,
      evidence: { callId: "callmbnpass1", agentId: "agent-0021", agentVersion: 4, startedAt: started, endedAt: ended },
    })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
      provisionState: "AWAITING_CONFIRMATION",
      forwardingVerified: false,
      testPassed: true,
    })
    expect((await serviceRow(high)).forwarding).toBeNull()
    expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
    expect((await serviceRow(high)).live).toBeNull()
    const evidence = (await rows<{
      instruction_id: string | null
      instruction_version: number | null
      connection_method: string
      outcome: string
    }>(
      `select instruction_id::text as instruction_id, instruction_version, connection_method, outcome
       from admin_private.commercial_agent_test_evidence
       where subscription_id = $1 and location_id = $2
       order by version desc limit 1`,
      [armed.prepared.subscription, high],
    ))[0]
    expect(evidence).toEqual({
      instruction_id: null,
      instruction_version: null,
      connection_method: "managed_business_number",
      outcome: "VERIFIED_PASSED",
    })
    await rejectEvidence({
      subscription: armed.prepared.subscription,
      location: high,
      instructionId: randomUUID(),
      instructionVersion: 1,
      connectionMethod: "managed_business_number",
      callId: "callmbnbadref",
      version: 99,
    })
  })

  it("keeps command handover contracts through a genuine Managed Business Number journey from payment to blocked activation", async () => {
    const oakfieldDid = "+441216306954"
    const dest = "+447700900954"
    const caller = "+447700900955"
    const agent = "agent-0021"
    const armed = await pay({ locations: [high], managed: true })
    expect(armed.amount).toBe(8899)
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_offer_managed_number where subscription_id = $1`,
      [armed.prepared.subscription],
    )).toEqual([{ n: 1 }])
    expect(await begin(armed)).toMatchObject({ status: "success" })
    expect(await confirm(armed, high)).toMatchObject({ status: "success", preferenceVersion: 1 })
    expect(await confirm(armed, high, {
      version: 1,
      patch: { preferences: { greeting: "Thank you for calling Oakfield Garage." } },
    })).toMatchObject({ status: "success", preferenceVersion: 2 })
    expect(await confirm(armed, high, {
      version: 2,
      patch: { preferences: { greeting: "Thank you for calling Oakfield Garage in Birmingham." } },
    })).toMatchObject({ status: "success", preferenceVersion: 3 })
    const configured = await configure(armed, high, { preferenceVersion: 3, agentRef: agent })
    expect(configured).toMatchObject({
      status: "success",
      preferenceVersion: 3,
      configurationComplete: true,
      nextAction: "Record provider and number allocation",
    })
    const afterConfig = (await rows<{ value: Row }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [armed.prepared.subscription],
    ))[0].value
    expect(afterConfig.nextAction).toBe("Record provider and number allocation")
    expect((afterConfig.checklist as Row[]).find(step => step.key === "number")).toMatchObject({
      label: "Telephone number and forwarding",
      state: "planned",
    })
    const allocated = await allocate(armed, high, {
      preferenceVersion: 3,
      e164: oakfieldDid,
      agentRef: agent,
    })
    expect(allocated).toMatchObject({
      status: "success",
      allocationComplete: true,
      nextAction: "Record forwarding instructions",
      provisionState: "FORWARDING_REQUIRED",
    })
    const afterAllocation = (await rows<{ value: Row }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [armed.prepared.subscription],
    ))[0].value
    expect(afterAllocation.nextAction).toBe("Record forwarding instructions")
    expect((afterAllocation.checklist as Row[]).find(step => step.key === "number")).toMatchObject({
      label: "Telephone number and forwarding",
      state: "planned",
    })
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const queued = queue.items.find(item => item.reference === armed.prepared.ref)
    expect(queued).toMatchObject({
      connectionMethod: "managed_business_number",
      nextAction: "Record forwarding instructions",
    })
    expect((queued?.checklist as Row[]).find(step => step.key === "number")?.label).toBe("Telephone number and forwarding")
    expect((await provisionSnapshot(high)).state).toBe("FORWARDING_REQUIRED")
    expect((await serviceRow(high)).forwarding).toBeNull()
    expect(await rpc<Row>("telloya_managed_number_setup_command_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, 0,
      JSON.stringify({
        preferredDiallingArea: "Birmingham",
        destinationMobileE164: dest,
        assignedNumberE164: oakfieldDid,
        providerAllocationRef: "T750067",
        configurationStatus: "configured",
        testResult: "pending",
      }),
    ])).toMatchObject({ status: "success", recordVersion: 1 })
    expect(await rpc<Row>("telloya_managed_routing_verify_provider_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, 1,
      JSON.stringify({
        locationId: high,
        assignedE164: oakfieldDid,
        agentRef: agent,
        agentVersion: 4,
        inboundContext: "voipline-inbound-test",
        canonicalExtension: "441216306954",
        voiplineEndpoint: "voipline-outbound",
        retellEndpoint: "retell-rd",
        inboundWebhookUrl: "https://example.test/api/webhooks/retell",
        attestation: "Operator attested VoIPline/Asterisk inbound context voipline-inbound-test for this dedicated DID.",
        approveProviderVerification: "true",
      }),
    ])).toMatchObject({ status: "ok", verified: true, source: "asterisk_voipline_attested", live: false })
    expect(await rpc<Row>("telloya_managed_routing_open_test_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, 1,
      JSON.stringify({ locationId: high, approvedCaller: caller }),
    ])).toMatchObject({ status: "ok", allocatedE164: oakfieldDid, controlledTest: true, live: false })
    expect(await rpc<Row>("telloya_managed_routing_admit_v1", [{
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_mbn_jour_mobile",
      fromNumber: caller,
      withheld: false,
    }])).toMatchObject({ action: "ring_mobile", reason: "controlled_setup", controlledTest: true })
    expect(await rpc<Row>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_mbn_jour_mobile",
      subscriptionId: armed.prepared.subscription,
      numberE164: oakfieldDid,
      callId: "call_mbn_jour_mobile",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      outcome: "accepted",
      controlledTest: true,
      startedAt: "2026-12-24T12:00:00.000Z",
      endedAt: "2026-12-24T12:00:40.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true })
    expect(await rpc<Row>("telloya_managed_routing_admit_v1", [{
      environment: "dev",
      purpose: "operational",
      numberE164: oakfieldDid,
      callId: "call_mbn_jour_ai",
      fromNumber: caller,
      withheld: false,
    }])).toMatchObject({ action: "ring_mobile", controlledTest: true })
    expect(await rpc<Row>("telloya_managed_routing_ingest_event_v1", [{
      eventId: "evt_call_mbn_jour_ai",
      subscriptionId: armed.prepared.subscription,
      numberE164: oakfieldDid,
      callId: "call_mbn_jour_ai",
      billableSeconds: 25,
      carrierBillableSeconds: 25,
      outcome: "ai",
      retellConnected: true,
      controlledTest: true,
      startedAt: "2026-12-24T12:02:00.000Z",
      endedAt: "2026-12-24T12:02:25.000Z",
    }])).toMatchObject({ status: "success", minutes: 0, controlledTest: true, retellConnected: true })
    expect(await rpc<Row>("telloya_managed_routing_confirm_observation_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, 1,
      JSON.stringify({
        locationId: high,
        callId: "call_mbn_jour_mobile",
        facet: "caller_identity",
        observedCaller: caller,
        attestation: "Operator observed the authorised caller on this controlled routing test.",
      }),
    ])).toMatchObject({ status: "ok", facet: "caller_identity", live: false })
    expect(await rpc<Row>("telloya_managed_routing_confirm_observation_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, 1,
      JSON.stringify({
        locationId: high,
        callId: "call_mbn_jour_mobile",
        facet: "two_way_audio",
        audioObservation: "two_way",
        attestation: "Operator heard two-way audio on this controlled routing test.",
      }),
    ])).toMatchObject({ status: "ok", facet: "two_way_audio", complete: true, live: false })
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_agent_test_evidence
       where subscription_id = $1`,
      [armed.prepared.subscription],
    )).toEqual([{ n: 0 }])
    expect(await rpc<Row>("telloya_managed_routing_evidence_v1", [adminToken, armed.prepared.subscription])).toMatchObject({
      status: "ready",
      complete: true,
      live: false,
    })
    expect((await serviceRow(high)).forwarding).toBeNull()
    expect((await serviceRow(high)).live).toBeNull()
    const afterTest = (await rows<{ value: Row }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [armed.prepared.subscription],
    ))[0].value
    expect(afterTest.nextAction).toBe("Record forwarding instructions")
    expect((afterTest.checklist as Row[]).find(step => step.key === "number")?.label).toBe("Telephone number and forwarding")
    expect((afterTest.demonstrationProgress as { locations: Row[] }).locations[0]).toMatchObject({
      internalQa: "passed",
      demonstrationStatus: "not_arranged",
      acceptanceStatus: "awaiting",
    })
    const demonstrate = (operation: string, demonstrationVersion: number) => {
      return versions(armed.prepared.subscription).then(current => rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
        JSON.stringify({ operation, locationId: high, configurationVersion: 1, demonstrationVersion }),
      ]))
    }
    expect(await demonstrate("arrange", 0)).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate("complete", 1)).toMatchObject({ status: "ok", demonstrationStatus: "completed" })
    expect(await demonstrate("request_approval", 2)).toMatchObject({
      status: "ok",
      demonstrationStatus: "approval_requested",
      live: false,
    })
    const current = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
      JSON.stringify({
        locationId: high,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["Emergency callouts"],
        faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference: armed.prepared.ref,
        locationId: high,
        configurationVersion: 1,
        ...(await cycleFields(session, armed.prepared.ref, high)),
        decision: "accepted",
        comment: "Looks right.",
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false, forwardingVerified: false })
    const afterApproval = await serviceRow(high)
    expect(afterApproval.state).toBe("READY_FOR_PROVIDER_VERIFICATION")
    expect(afterApproval.confirmed).toBeTruthy()
    expect(afterApproval.live).toBeNull()
    const later = await versions(armed.prepared.subscription)
    const handover = (await rows<{ value: Row }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [armed.prepared.subscription],
    ))[0].value
    expect((handover.checklist as Row[]).find(step => step.key === "number")?.label).toBe("Telephone number and forwarding")
    expect((handover.demonstrationProgress as Row).readyForTelephoneVerification).toBe(true)
    expect(await rpc<Row>("admin_commercial_activation_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, later.subscription_version,
    ])).toMatchObject({ status: "closed", reason: "live_activation_closed", live: false })
    expect(await rows<{ state: string; live: string | null }>(
      `select state, live_at::text as live from public.service_provisions where location_id = $1`,
      [high],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION", live: null }])
    const readyQueue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const readyItem = readyQueue.items.find(item => item.reference === armed.prepared.ref)
    expect(readyItem?.connectionMethod).toBe("managed_business_number")
    expect((readyItem?.activationReadiness as Row).activationPermitted).toBe(false)
    expect((readyItem?.activationReadiness as Row).blocker).toBe("live_activation_closed")
  })

  it("rejects existing-forwarding evidence when either instruction field is missing and keeps MBN evidence null-null", async () => {
    const armed = await shared(high, "+441632960805")
    const ids = await evidenceIds(high)
    const instruction = (await rows<{ id: string; version: number }>(
      `select id::text as id, version from admin_private.commercial_forwarding_instructions
       where location_id = $1 order by version desc limit 1`,
      [high],
    ))[0]
    await rejectEvidence({
      ...ids,
      subscription: armed.prepared.subscription,
      location: high,
      instructionId: instruction.id,
      instructionVersion: null,
      connectionMethod: "existing_forwarding",
      callId: "callfwdmissver",
      version: 91,
    })
    await rejectEvidence({
      ...ids,
      subscription: armed.prepared.subscription,
      location: high,
      instructionId: null,
      instructionVersion: instruction.version,
      connectionMethod: "existing_forwarding",
      callId: "callfwdmissid",
      version: 92,
    })
    await rejectEvidence({
      ...ids,
      subscription: armed.prepared.subscription,
      location: high,
      instructionId: instruction.id,
      instructionVersion: instruction.version,
      connectionMethod: "managed_business_number",
      callId: "callmbnbothset",
      version: 93,
    })
    await insertEvidence({
      ...ids,
      subscription: armed.prepared.subscription,
      location: high,
      instructionId: null,
      instructionVersion: null,
      connectionMethod: "managed_business_number",
      callId: "callmbnnullok",
      version: 94,
    })
    expect(await rows<{ instruction_id: string | null; instruction_version: number | null; connection_method: string }>(
      `select instruction_id::text as instruction_id, instruction_version, connection_method
       from admin_private.commercial_agent_test_evidence
       where provider_call_id = 'callmbnnullok'`,
    )).toEqual([{ instruction_id: null, instruction_version: null, connection_method: "managed_business_number" }])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_agent_test_evidence
       where provider_call_id in ('callfwdmissver', 'callfwdmissid', 'callmbnbothset')`,
    )).toEqual([{ count: 0 }])
  })
})

describe("a recorded allocation stays complete through later setup stages", () => {
  async function picture(subscription: string) {
    const handover = (await rows<{ value: Row }>(
      `select admin_private.commercial_setup_handover_v1($1) as value`,
      [subscription],
    ))[0].value
    const allocation = handover.allocationProgress as { recordedCount: number; locationCount: number; locations: { locationId: string; status: string }[] }
    const forwarding = handover.forwardingProgress as { sharedCount: number; locationCount: number; locations: { locationId: string; status: string }[] }
    const configuration = handover.configurationProgress as { recordedCount: number; locationCount: number }
    const preferences = handover.preferenceProgress as { confirmedCount: number; locationCount: number }
    const testing = handover.testProgress as { passedCount: number; locationCount: number }
    const locks = await rows<{ location_id: string; state: string; authoritative: string | null; persistent: string | null }>(
      `select provision.location_id::text as location_id, provision.state,
              admin_private.commercial_authoritative_allocation_id_v1(entitlement.id)::text as authoritative,
              admin_private.commercial_persistent_allocation_id_v1(entitlement.id)::text as persistent
       from public.product_entitlements entitlement
       join public.service_provisions provision on provision.entitlement_id = entitlement.id
       where entitlement.commercial_subscription_id = $1
       order by provision.location_id`,
      [subscription],
    )
    return { handover, allocation, forwarding, configuration, preferences, testing, locks }
  }

  function recorded(view: Awaited<ReturnType<typeof picture>>, location: string) {
    return view.allocation.locations.find(entry => entry.locationId === location)?.status
  }

  it("keeps every earlier stage complete after forwarding, testing, and later states", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960701" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960702" })).toMatchObject({ status: "success" })
    let view = await picture(armed.prepared.subscription)
    expect(view.preferences).toMatchObject({ confirmedCount: 2, locationCount: 2 })
    expect(view.configuration).toMatchObject({ recordedCount: 2, locationCount: 2 })
    expect(view.allocation).toMatchObject({ recordedCount: 2, locationCount: 2 })
    expect(recorded(view, high)).toBe("recorded")
    expect(recorded(view, dock)).toBe("recorded")
    expect(view.locks.every(row => row.state === "FORWARDING_REQUIRED" && row.authoritative === row.persistent && row.persistent !== null)).toBe(true)

    expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
    view = await picture(armed.prepared.subscription)
    expect(view.preferences.confirmedCount).toBe(2)
    expect(view.configuration.recordedCount).toBe(2)
    expect(recorded(view, high)).toBe("recorded")
    expect(recorded(view, dock)).toBe("recorded")
    expect(view.allocation.recordedCount).toBe(2)
    expect(view.forwarding.locations.find(entry => entry.locationId === high)?.status).toBe("shared")
    expect(view.locks.find(row => row.location_id === high)).toMatchObject({ state: "TEST_REQUIRED", authoritative: null })
    expect(view.locks.find(row => row.location_id === high)?.persistent).toBeTruthy()
    expect(view.handover.nextAction).not.toBe("Record provider and number allocation")

    expect(await instruct(armed, dock, { status: "SHARED" })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
    view = await picture(armed.prepared.subscription)
    expect(view.allocation).toMatchObject({ recordedCount: 2, locationCount: 2 })
    expect(view.forwarding).toMatchObject({ sharedCount: 2, locationCount: 2 })
    expect(view.preferences.confirmedCount).toBe(2)
    expect(view.configuration.recordedCount).toBe(2)
    expect(view.handover.nextAction).toBe("Verify AI receptionist test call")
    expect(view.locks.every(row => row.authoritative === null && row.persistent !== null)).toBe(true)
    expect(await allocate(armed, high, {
      agentRef: "agent-0021",
      e164: "+441632960703",
      allocationVersion: 1,
      configurationVersion: 1,
      provisionVersion: await provisionVersion(armed.prepared.subscription, high),
    })).toMatchObject({ status: "denied", reason: "setup" })

    await simulateProviderCreatedTest(armed.prepared.subscription, high, "call0701ok")
    await simulateProviderCreatedTest(armed.prepared.subscription, dock, "call0702ok")
    expect(await verify(armed, high, { evidence: { callId: "call0701ok" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION" })
    expect(await verify(armed, dock, { evidence: { callId: "call0702ok", agentId: "agent-0022" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED", provisionState: "AWAITING_CONFIRMATION" })
    view = await picture(armed.prepared.subscription)
    expect(view.allocation.recordedCount).toBe(2)
    expect(view.forwarding.sharedCount).toBe(2)
    expect(view.testing.passedCount).toBe(2)
    expect(view.preferences.confirmedCount).toBe(2)
    expect(view.configuration.recordedCount).toBe(2)
    expect(view.handover.nextAction).toBe("Arrange customer demonstration")
    expect(view.locks.every(row => row.state === "AWAITING_CONFIRMATION" && row.authoritative === null && row.persistent !== null)).toBe(true)

    await db.query(
      `update public.service_provisions set state = 'READY_FOR_PROVIDER_VERIFICATION'
       where location_id in ($1, $2)`,
      [high, dock],
    )
    view = await picture(armed.prepared.subscription)
    expect(view.allocation.recordedCount).toBe(2)
    expect(view.forwarding.sharedCount).toBe(2)
    expect(view.testing.passedCount).toBe(2)
    expect(view.locks.every(row => row.state === "READY_FOR_PROVIDER_VERIFICATION" && row.persistent !== null)).toBe(true)

    await db.query(
      `update public.service_provisions
       set state = 'SUSPENDED', suspended_at = now(), suspension_reason = 'The service is paused without releasing the recorded number.'
       where location_id in ($1, $2)`,
      [high, dock],
    )
    view = await picture(armed.prepared.subscription)
    expect(view.allocation.recordedCount).toBe(2)
    expect(view.locks.every(row => row.persistent !== null && row.authoritative === null)).toBe(true)

    await db.exec("SAVEPOINT changed_configuration")
    await db.query(
      `insert into admin_private.commercial_location_configurations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, version, business_name, location_name, timezone, opening_hours,
         exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
         urgent_rules, direct_contact_rules, special_instructions, voice_presentation, accent, spoken_language,
         additional_languages, pronunciation_notes, provider, environment, agent_ref, provider_revision,
         configuration_fingerprint, chosen_voice, chosen_language, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, version + 1, business_name, location_name, timezone, opening_hours,
         exceptional_hours, out_of_hours, 'Thank you for calling the changed Harbour Bakery.',
         enquiry_details, callback_instructions, callback_windows, urgent_rules, direct_contact_rules,
         special_instructions, voice_presentation, accent, spoken_language, additional_languages, pronunciation_notes,
         provider, environment, agent_ref, provider_revision, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
         chosen_voice, chosen_language, verification_basis, attestation, recorded_by, $3
       from admin_private.commercial_location_configurations
       where subscription_id = $1 and location_id = $2 and version = 1`,
      [armed.prepared.subscription, high, randomUUID()],
    )
    view = await picture(armed.prepared.subscription)
    expect(recorded(view, high)).toBe("review")
    expect(recorded(view, dock)).toBe("recorded")
    expect(view.allocation.recordedCount).toBe(1)
    await db.exec("ROLLBACK TO SAVEPOINT changed_configuration")

    await db.exec("SAVEPOINT incorrect_reference")
    await db.query(
      `update public.service_provisions set provider_binding_ref = $2 where location_id = $1`,
      [high, `alloc:${randomUUID()}`],
    )
    view = await picture(armed.prepared.subscription)
    expect(recorded(view, high)).toBe("review")
    expect(view.locks.find(row => row.location_id === high)?.persistent).toBeNull()
    expect(recorded(view, dock)).toBe("recorded")
    await db.exec("ROLLBACK TO SAVEPOINT incorrect_reference")

    await db.exec("SAVEPOINT location_mismatch")
    const mismatched = (await rows<{ id: string }>(
      `insert into admin_private.commercial_location_allocations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, $3, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, '+441632960798', 'evidence-other-location', verification_basis, attestation,
         recorded_by, $4
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2 and version = 1
       returning id::text as id`,
      [armed.prepared.subscription, high, oven, randomUUID()],
    ))[0].id
    await db.query(
      `update public.service_provisions set provider_binding_ref = $2 where location_id = $1`,
      [high, `alloc:${mismatched}`],
    )
    view = await picture(armed.prepared.subscription)
    expect(recorded(view, high)).toBe("review")
    expect(view.locks.find(row => row.location_id === high)?.persistent).toBeNull()
    expect(recorded(view, dock)).toBe("recorded")
    await db.exec("ROLLBACK TO SAVEPOINT location_mismatch")

    await db.exec("SAVEPOINT stale_allocation")
    await db.query(
      `insert into admin_private.commercial_location_allocations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version + 1, provider, environment,
         agent_ref, provider_revision, '+441632960799', 'evidence-stale-02', verification_basis, attestation,
         recorded_by, $3
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2 and version = 1`,
      [armed.prepared.subscription, high, randomUUID()],
    )
    view = await picture(armed.prepared.subscription)
    expect(recorded(view, high)).toBe("review")
    expect(view.locks.find(row => row.location_id === high)?.persistent).toBeNull()
    expect(view.locks.find(row => row.location_id === high)?.authoritative).toBeNull()
    expect(recorded(view, dock)).toBe("recorded")
    await db.exec("ROLLBACK TO SAVEPOINT stale_allocation")

    view = await picture(armed.prepared.subscription)
    expect(view.allocation.recordedCount).toBe(2)
    expect(view.forwarding.sharedCount).toBe(2)
    expect(view.testing.passedCount).toBe(2)
    expect(view.preferences.confirmedCount).toBe(2)
    expect(view.configuration.recordedCount).toBe(2)
  })
})

describe("customer demonstration and receptionist acceptance", () => {
  const reviewMessage = "Your AI receptionist has passed its internal test and is ready for your review. It is not answering live calls."

  async function projection(subscription: string) {
    return (await rows<{ value: Row }>(`select admin_private.commercial_receptionist_review_projection_v1($1) as value`, [subscription]))[0].value
  }

  async function referenceOf(subscription: string) {
    return (await rows<{ public_ref: string }>(`select public_ref from public.commercial_subscriptions where id = $1`, [subscription]))[0].public_ref
  }

  async function demonstrate(armed: Awaited<ReturnType<typeof shared>>, location: string, operation: string, version: number) {
    const current = await versions(armed.prepared.subscription)
    return rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      current.subscription_version,
      JSON.stringify({ operation, locationId: location, configurationVersion: 1, demonstrationVersion: version }),
    ])
  }

  async function passed(location: string, agentRef: string, callId: string, ready?: NonNullable<Parameters<typeof shared>[2]>["ready"]) {
    const armed = await shared(location, `+44163296${callId.slice(-4)}`, { agentRef, ready })
    await simulateProviderCreatedTest(armed.prepared.subscription, location, callId)
    expect(await verify(armed, location, { evidence: { callId, agentId: agentRef } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
      provisionState: "AWAITING_CONFIRMATION",
      nextAction: "Arrange customer demonstration",
    })
    return armed
  }

  it("opens a passed internal test at customer demonstration and records acceptance without going live", async () => {
    const armed = await passed(high, "agent-0021", "call5b833011")
    const before = await serviceRow(high)
    expect(before.confirmed).toBeNull()
    expect(before.state).toBe("AWAITING_CONFIRMATION")
    expect(before.live).toBeNull()
    const opened = await projection(armed.prepared.subscription)
    expect(opened.acceptedCount).toBe(0)
    expect((opened.locations as Row[])[0]).toMatchObject({
      internalQa: "passed",
      demonstrationStatus: "not_arranged",
      acceptanceStatus: "awaiting",
      configurationVersion: 1,
    })
    const handover = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(handover.nextAction).toBe("Arrange customer demonstration")
    expect(handover.message).toBe(reviewMessage)
    expect((handover.demonstrationProgress as Row).locationCount).toBe(1)

    expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok", demonstrationStatus: "completed" })
    const requested = await demonstrate(armed, high, "request_approval", 2)
    expect(requested).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested", notification: "template_approval_required", live: false })
    const again = await demonstrate(armed, high, "request_approval", 3)
    expect(again).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested" })

    const reference = await referenceOf(armed.prepared.subscription)
    const review = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
    expect(review.status).toBe("ready")
    expect(review.live).toBe(false)
    expect(JSON.stringify(review)).not.toContain("call5b833011")
    expect(JSON.stringify(review)).not.toContain("agent-0021")
    expect(((review.locations as Row[])[0].snapshot as Row).complete).toBe(false)
    expect(((review.locations as Row[])[0].snapshot as Row).missing).toEqual(expect.arrayContaining(["faqs", "services", "notifications"]))
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session,
      randomUUID(),
      JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "accepted", comment: "Looks right.",
        snapshotAttestationId: randomUUID(), approvalCycleSeq: 1,
      }),
    ])).toMatchObject({ status: "denied", reason: "snapshot", live: false, forwardingVerified: false })
    const currentVersions = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      currentVersions.subscription_version,
      JSON.stringify({
        locationId: high,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["Emergency callouts", "Boiler servicing"],
        faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const adminPublished = (await rows<{ value: Row }>(`select admin_private.commercial_receptionist_review_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    const adminSnapshot = ((adminPublished.locations as Row[])[0].publishedSnapshot as Row)
    expect(adminSnapshot.complete).toBe(true)
    expect(adminSnapshot.personality).toBe("Calm and direct")
    expect(JSON.stringify(adminSnapshot)).not.toContain("@")
    const published = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
    const snapshot = ((published.locations as Row[])[0].snapshot as Row)
    expect(snapshot.complete).toBe(true)
    expect(snapshot.greeting).toEqual(expect.any(String))
    expect(snapshot.personality).toBe("Calm and direct")
    expect(snapshot.faqs).toEqual([{ question: "What areas do you cover?", answer: "The local area agreed during setup." }])
    expect(JSON.stringify(published)).not.toContain("agent-0021")
    const hidden = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect(hidden.live).toBe(false)
    expect(hidden.forwardingVerified).toBe(false)
    expect((hidden.locations as Row[])[0]).toMatchObject({ stage: "before_acceptance", e164: null, verified: false, live: false })
    const request = randomUUID()
    const accepted = await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session,
      request,
      JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "accepted", comment: "Looks right.",
        ...(await cycleFields(session, reference, high)),
      }),
    ])
    expect(accepted).toMatchObject({ status: "ok", decision: "accepted", live: false, forwardingVerified: false })
    const replay = await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session,
      request,
      JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "accepted", comment: "Looks right.",
        ...(await cycleFields(session, reference, high)),
      }),
    ])
    expect(replay).toEqual(accepted)
    const after = await serviceRow(high)
    expect(after.state).toBe("READY_FOR_PROVIDER_VERIFICATION")
    expect(after.confirmed).toBeTruthy()
    expect(after.live).toBeNull()
    expect(after.test_ref).toBe("call5b833011")
    const closed = (await rows<{ value: Row }>(`select admin_private.commercial_setup_handover_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(closed.nextAction).toBe("Telephone connection verification")
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    const waiting = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((waiting.locations as Row[])[0]).toMatchObject({ stage: "waiting_for_telloya", e164: null, releaseId: null, verified: false, live: false })
    const beforeRelease = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((beforeRelease.locations as Row[])[0]).toMatchObject({ releaseReady: false, releaseId: null })
    expect((beforeRelease.locations as Row[])[0].releaseBlockers).toEqual(expect.arrayContaining(["business_number", "unsafe_instruction", "revert_plan"]))
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", reason: "not_ready", live: false, forwardingVerified: false })
    const allocatedForSafe = "+441632963011"
    const safeInstruction = `Forward unanswered calls from the business number to ${allocatedForSafe}. If this controlled test fails, turn forwarding off with the telephone provider so calls return to the business number. This note does not enable live answering and does not change the customer's telephone line by itself. The receptionist stays off until a later approved activation.`
    expect(await rpc<Row>("admin_commercial_record_connection_preparation_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({
        locationId: high,
        configurationVersion: 1,
        customerTelephone: "+441242555010",
        instructionText: safeInstruction,
        provider: "twilio",
        lineType: "voip",
        revertRecorded: true,
        attestation: "The operator recorded the business number and the revert instruction.",
      }),
    ])).toMatchObject({ status: "ok", live: false, forwardingVerified: false })
    const preparedRelease = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((preparedRelease.locations as Row[])[0]).toMatchObject({ releaseReady: false, businessNumber: "+441242555010", releaseId: null })
    expect((preparedRelease.locations as Row[])[0].releaseBlockers).toEqual(expect.arrayContaining(["provider_admission"]))
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId: randomUUID() }),
    ])).toMatchObject({ status: "denied", reason: "not_released", live: false, forwardingVerified: false })
    const openedRelease = await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])
    expect(openedRelease).toMatchObject({ status: "denied", reason: "not_ready", live: false, forwardingVerified: false })
    const releaseRow = (await rows<{ id: string }>(
      `insert into admin_private.commercial_connection_test_releases(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
      )
      select alloc.subscription_id, alloc.customer_id, alloc.business_id, alloc.location_id, alloc.configuration_version,
        alloc.id, alloc.version, instr.id, instr.version, alloc.e164, $2, gen_random_uuid()
      from admin_private.commercial_location_allocations alloc
      join admin_private.commercial_forwarding_instructions instr
        on instr.subscription_id = alloc.subscription_id and instr.location_id = alloc.location_id and instr.status = 'SHARED'
      where alloc.subscription_id = $1 and alloc.location_id = $3
      order by instr.version desc, alloc.version desc
      limit 1
      returning id`,
      [armed.prepared.subscription, adminUser, high],
    ))[0]
    const releaseId = releaseRow.id
    await db.query(
      `insert into admin_private.commercial_connection_test_readiness(
         subscription_id, location_id, configuration_version, allocation_id, allocation_version,
         instruction_version, entitlement_id, expires_at
       )
       select release.subscription_id, release.location_id, release.configuration_version,
         release.allocation_id, release.allocation_version, release.instruction_version, alloc.entitlement_id,
         pg_catalog.now() + interval '2 hours'
       from admin_private.commercial_connection_test_releases release
       join admin_private.commercial_location_allocations alloc on alloc.id = release.allocation_id
       where release.id = $1`,
      [releaseId],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0].e164).toBeNull()
    const adminReleased = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(adminReleased.forwardingEvidence).toBe("unavailable")
    expect((adminReleased.locations as Row[])[0]).toMatchObject({ releaseReady: false, releaseId })
    const released = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((released.locations as Row[])[0].stage).toBe("waiting_for_telloya")
    expect((released.locations as Row[])[0].e164).toBeNull()
    expect((released.locations as Row[])[0].releaseId).toBeNull()
    expect(released.activationPermitted).toBe(false)
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId }),
    ])).toMatchObject({ status: "invalid", reason: "confirmation", live: false, forwardingVerified: false })
    const confirmRequest = randomUUID()
    const confirmed = await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      confirmRequest,
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId, originalSettingsKept: true, restorationKnown: true }),
    ])
    expect(confirmed).toMatchObject({ status: "ok", forwardingVerified: false, live: false, verificationStatus: "forwarding_confirmed" })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      confirmRequest,
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId, originalSettingsKept: true, restorationKnown: true }),
    ])).toEqual(confirmed)
    const againConfirmed = await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId, originalSettingsKept: true, restorationKnown: true }),
    ])
    expect(againConfirmed).toMatchObject({ status: "ok", alreadyRecorded: true, forwardingVerified: false, live: false })
    expect(await rpc<Row>("admin_commercial_open_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high, approvedCaller: "+447700900111" }),
    ])).toMatchObject({ status: "denied", reason: "provider_admission_unverified", live: false, forwardingVerified: false })
    const telephoneSession = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, opened_by, request_id
      )
      select release.subscription_id, release.customer_id, release.business_id, release.location_id, release.id,
        release.configuration_version, release.instruction_version, instr.customer_telephone, release.e164, alloc.agent_ref,
        '+447700900111', alloc.environment, 'open', now() + interval '30 minutes', $2, gen_random_uuid()
      from admin_private.commercial_connection_test_releases release
      join admin_private.commercial_forwarding_instructions instr on instr.id = release.instruction_id
      join admin_private.commercial_location_allocations alloc on alloc.id = release.allocation_id
      where release.id = $1
      returning id`,
      [releaseId, adminUser],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, recorded_outcome, recorded_at, request_id, created_at
      )
      select subscription_id, customer_id, business_id, location_id, gen_random_uuid(),
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, 'recorded', now() + interval '30 minutes', 'passed', now(), gen_random_uuid(), now()
      from admin_private.commercial_telephone_test_sessions
      where id = $1`,
      [telephoneSession.id],
    )
    const currentTest = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(((currentTest.locations as Row[])[0].telephoneTest as Row).id).toBe(telephoneSession.id)
    expect(((currentTest.locations as Row[])[0].telephoneTest as Row).outcome).toBeNull()
    await db.query(
      `insert into public.telloya_voice_leads(
        environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
        finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
      )
      select environment, business_id, location_id, 'call_voice_forward',
        'Controlled test. The carrier forwarding record is still unverified.', false, 'completed',
        true, 'analysis', 42, 'user_hangup', false, now(), 'controlled_telephone_test'
      from admin_private.commercial_telephone_test_sessions where id = $1`,
      [telephoneSession.id],
    )
    await db.query(
      `insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
       select environment, 'call_voice_forward', 'call_ended', $2, 'accepted'
       from admin_private.commercial_telephone_test_sessions where id = $1`,
      [telephoneSession.id, "ab".repeat(32)],
    )
    await db.query(
      `insert into admin_private.commercial_telephone_test_call_refs(
        environment, provider_call_id, session_id, from_number, forwarded_from, forwarding_source, accepted
      )
      select environment, 'call_voice_forward', id, approved_caller_e164, business_e164, 'provider_call_field', true
      from admin_private.commercial_telephone_test_sessions where id = $1`,
      [telephoneSession.id],
    )
    expect(await rpc<Row>("admin_commercial_record_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ sessionId: telephoneSession.id, operation: "failed", providerCallRef: "call_other_session" }),
    ])).toMatchObject({ status: "denied", reason: "call_not_for_this_test", live: false, forwardingVerified: false })
    expect(await rpc<Row>("admin_commercial_record_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ sessionId: telephoneSession.id, operation: "passed", providerCallRef: "call_voice_forward" }),
    ])).toMatchObject({ status: "ok", outcome: "passed", live: false, forwardingVerified: true })
    const stillOpen = await rows<{ status: string }>(
      "select status from admin_private.commercial_telephone_test_sessions where id = $1",
      [telephoneSession.id],
    )
    expect(stillOpen).toEqual([{ status: "recorded" }])
    await db.query(
      `insert into admin_private.commercial_telephone_test_summaries(
        session_id, lead_id, customer_id, business_id, location_id, summary, label
      )
      select session.id, lead.id, session.customer_id, session.business_id, session.location_id,
        'ABC Plumbing test summary for the authorised customer.', 'controlled_test'
      from admin_private.commercial_telephone_test_sessions session
      join public.telloya_voice_leads lead on lead.provider_call_ref = 'call_voice_forward'
      where session.id = $1`,
      [telephoneSession.id],
    )
    const evidenceBeforeRead = (await rows<{ value: Row }>(
      "select admin_private.connection_call_evidence_v1($1, $2, null) as value",
      [armed.prepared.subscription, high],
    ))[0].value
    expect(evidenceBeforeRead).toMatchObject({
      recorded: true,
      routingMatches: true,
      completed: true,
      summaryStored: true,
      customerSummaryVerified: false,
      forwardingProven: true,
    })
    const otherSession = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, recorded_outcome, recorded_at, request_id
      )
      select subscription_id, $2, business_id, location_id, gen_random_uuid(),
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, 'recorded', now() + interval '30 minutes', 'passed', now(), gen_random_uuid()
      from admin_private.commercial_telephone_test_sessions where id = $1
      returning id`,
      [telephoneSession.id, blake],
    ))[0]
    const otherLead = (await rows<{ id: string }>(
      `insert into public.telloya_voice_leads(
        environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
        finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
      )
      select environment, business_id, location_id, 'call_voice_other_customer',
        'Another customer test summary.', false, 'completed', true, 'analysis', 12, 'user_hangup', false, now(), 'controlled_telephone_test'
      from admin_private.commercial_telephone_test_sessions where id = $1
      returning id`,
      [otherSession.id],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_test_summaries(
        session_id, lead_id, customer_id, business_id, location_id, summary, label
      ) values ($1, $2, $3, (select business_id from admin_private.commercial_telephone_test_sessions where id = $1), $4, 'Other customer summary.', 'controlled_test')`,
      [otherSession.id, otherLead.id, blake, high],
    )
    const beforeReads = await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")
    const ownSummary = await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, null, false])
    expect(ownSummary.label).toBe("controlled_test")
    expect(ownSummary.summaries).toEqual([expect.objectContaining({ summary: "ABC Plumbing test summary for the authorised customer.", label: "controlled_test" })])
    expect(JSON.stringify(ownSummary)).not.toContain("Other customer summary.")
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual(beforeReads)
    const shownSummaryId = String((ownSummary.summaries as Row[])[0].summaryId)
    await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, high, true, shownSummaryId])
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual([{ count: beforeReads[0].count + 1 }])
    await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, high, true, shownSummaryId])
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual([{ count: beforeReads[0].count + 1 }])
    expect((await rows<{ args: string }>(
      "select pg_get_function_identity_arguments(oid) as args from pg_proc where proname = 'customer_portal_telloya_test_summary_v1'",
    ))[0].args).toBe("p_token_hash text, p_reference text, p_location uuid, p_record boolean, p_summary uuid")
    expect((await rows<{ status: string }>(
      "select status from admin_private.communication_templates where template_key = 'TELLOYA_TEST_SUMMARY' and version = 2",
    ))[0].status).toBe("DRAFT")
    const secondSummarySession = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, recorded_outcome, recorded_at, request_id
      )
      select subscription_id, customer_id, business_id, location_id, gen_random_uuid(),
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, 'recorded', now() + interval '30 minutes', 'passed', now(), gen_random_uuid()
      from admin_private.commercial_telephone_test_sessions where id = $1
      returning id`,
      [telephoneSession.id],
    ))[0]
    const secondLead = (await rows<{ id: string }>(
      `insert into public.telloya_voice_leads(
        environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
        finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
      )
      select environment, business_id, location_id, 'call_voice_second_summary',
        'Second location summary for the same customer.', false, 'completed', true, 'analysis', 20, 'user_hangup', false, now(), 'controlled_telephone_test'
      from admin_private.commercial_telephone_test_sessions where id = $1
      returning id`,
      [secondSummarySession.id],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_test_summaries(
        session_id, lead_id, customer_id, business_id, location_id, summary, label
      )
      select $1, $2, customer_id, business_id, location_id, 'Second location summary for the same customer.', 'controlled_test'
      from admin_private.commercial_telephone_test_sessions where id = $1`,
      [secondSummarySession.id, secondLead.id],
    )
    const readsWithTwo = await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")
    const bothSummaries = await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, null, false])
    expect(bothSummaries.summaries).toHaveLength(2)
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual(readsWithTwo)
    await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, high, true])
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual(readsWithTwo)
    const secondShownId = String((bothSummaries.summaries as Row[]).find(row => row.summary === "Second location summary for the same customer.")?.summaryId)
    await rpc<Row>("customer_portal_telloya_test_summary_v1", [session, null, high, true, secondShownId])
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads")).toEqual([{ count: readsWithTwo[0].count + 1 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_telephone_test_summary_reads where summary_id = $1",
      [shownSummaryId],
    )).toEqual([{ count: 1 }])
    const health = await rpc<Row>("admin_telloya_voice_health_v1", [adminToken, 5])
    expect(health.status).toBe("ready")
    expect(String(health.note)).toContain("Not recorded / awaiting reconciliation")
    expect(JSON.stringify(health)).not.toContain("+447")
    expect(JSON.stringify(health)).not.toContain("transcript")
    expect((await rows<{ ok: boolean }>(
      "select admin_private.telloya_test_notice_html_ok_v1($1, $2, $3, $4) as ok",
      ["<p><script>alert(1)</script></p>", "View your test summary", "https://profilerelaunch-customer-git-develop-abc.vercel.app/portal/onboarding/setup/VC-26-W6WUPJ/connection", "summary"],
    ))[0].ok).toBe(false)
    const evidenceAfterRead = (await rows<{ value: Row }>(
      "select admin_private.connection_call_evidence_v1($1, $2, 'call_voice_forward') as value",
      [armed.prepared.subscription, high],
    ))[0].value
    expect(evidenceAfterRead).toMatchObject({
      recorded: true,
      routingMatches: true,
      completed: true,
      customerSummaryVerified: true,
      forwardingProven: true,
      unrelated: false,
    })
    expect((await rows<{ value: Row }>(
      "select admin_private.connection_call_evidence_v1($1, $2, 'call_not_this_test') as value",
      [armed.prepared.subscription, high],
    ))[0].value).toMatchObject({ recorded: false, unrelated: true, forwardingProven: false })
    const projectedSummary = (await rows<{ value: Row }>(
      "select admin_private.commercial_connection_projection_v1($1) as value",
      [armed.prepared.subscription],
    ))[0].value
    const projectedPlace = (projectedSummary.locations as Row[]).find(row => row.locationId === high)
    expect(projectedPlace?.testSummary).toEqual({
      summary: "ABC Plumbing test summary for the authorised customer.",
      label: "controlled_test",
      customerRead: true,
    })
    expect(projectedPlace?.routingVerified).toBe(true)
    expect(projectedPlace?.callProcessing).toBe("completed")
    const blakeSession = await portalSession("blake.begin@example.com", blakeAuth)
    const blakeSummary = await rpc<Row>("customer_portal_telloya_test_summary_v1", [blakeSession])
    expect(JSON.stringify(blakeSummary)).not.toContain("ABC Plumbing test summary")
    expect(blakeSummary.summaries).toEqual([expect.objectContaining({ summary: "Other customer summary." })])
    const communicationsBefore = await rows<{ count: number }>("select count(*)::int as count from public.communications")
    expect(await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, randomUUID(), armed.prepared.subscription,
    ])).toMatchObject({ status: "skipped_draft_template", queued: false, delivered: false, live: false })
    expect(await rows<{ count: number }>("select count(*)::int as count from public.communications")).toEqual(communicationsBefore)
    await db.query(
      `update admin_private.communication_templates
       set status = 'APPROVED', approval_source = 'ADMIN', approved_by = $1, approved_at = now(), record_version = record_version + 1
       where template_key = 'TELLOYA_TEST_SUMMARY' and version = 1`,
      [adminUser],
    )
    expect(await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, randomUUID(), armed.prepared.subscription,
    ])).toMatchObject({ status: "denied", reason: "authorization_required", queued: false, delivered: false })
    const summaryId = (await rows<{ id: string }>(
      "select id from admin_private.commercial_telephone_test_summaries where session_id = $1",
      [telephoneSession.id],
    ))[0].id
    const noticePayload = {
      authorizeTestDelivery: true,
      summaryId,
      locationId: high,
      customerOrigin: "https://profilerelaunch-customer-git-develop-abc.vercel.app",
    }
    expect(await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, JSON.stringify(noticePayload),
    ])).toMatchObject({ status: "denied", reason: "preview_stale", queued: false })
    expect(await rows<{ count: number }>("select count(*)::int as count from public.communications")).toEqual(communicationsBefore)
    const noticeReference = (await rows<{ public_ref: string }>(
      "select public_ref from public.commercial_subscriptions where id = $1",
      [armed.prepared.subscription],
    ))[0].public_ref
    const noticeOrigin = "https://profilerelaunch-customer-git-develop-abc.vercel.app"
    const noticeLink = `${noticeOrigin}/portal/onboarding/setup/${noticeReference}/connection`
    const noticeSummary = "ABC Plumbing test summary for the authorised customer."
    const versionOne = renderVersionOne(noticeSummary, noticeLink)
    const noticeFingerprint = (await rows<{ value: string }>(
      "select admin_private.telloya_test_notice_fingerprint_v1(1, $1, $2, $3, admin_private.normalize_email_v1('alex.begin@example.com'), $4, $5) as value",
      [summaryId, high, armed.prepared.subscription, versionOne.html, versionOne.text],
    ))[0].value
    const boundPayload = { ...noticePayload, templateVersion: 1, contentFingerprint: noticeFingerprint }
    const noticeRequest = randomUUID()
    const queuedNotice = await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, noticeRequest, armed.prepared.subscription, JSON.stringify(boundPayload),
    ])
    expect(queuedNotice).toMatchObject({ status: "queued", deliveryStatus: "NONE", queued: true, delivered: false, live: false })
    const noticeId = String(queuedNotice.communicationId)
    expect(await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, noticeRequest, armed.prepared.subscription, JSON.stringify(boundPayload),
    ])).toEqual(queuedNotice)
    expect(await rpc<Row>("admin_commercial_prepare_test_notice_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, JSON.stringify(boundPayload),
    ])).toMatchObject({ status: "replay", communicationId: noticeId })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.communications where template_key = 'TELLOYA_TEST_SUMMARY'",
    )).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.job_outbox where aggregate_id = $1 and topic = 'SEND_EMAIL'",
      [noticeId],
    )).toEqual([{ count: 1 }])
    const noticeBody = (await rows<{ body_text: string; recipient: string; delivery_status: string }>(
      "select body_text, recipient, delivery_status from public.communications where id = $1",
      [noticeId],
    ))[0]
    expect(noticeBody.body_text.startsWith("ABC Plumbing test summary for the authorised customer.")).toBe(true)
    expect(noticeBody.body_text).toContain("/portal/onboarding/setup/")
    expect(noticeBody.body_text).toContain("/connection")
    expect(noticeBody.recipient).toBe("alex.begin@example.com")
    expect(noticeBody.delivery_status).toBe("NONE")
    const html = (await rows<{ body_html: string }>("select body_html from public.communications where id = $1", [noticeId]))[0].body_html
    expect(html).toContain("Open the controlled test record")
    expect(html).not.toContain("<script")
    const claimed = await rpc<Row>("dev_mail_dispatch_claim_v1", [
      noticeId, "https://profilerelaunch-customer-git-develop-abc.vercel.app",
    ])
    expect(claimed).toMatchObject({ status: "success" })
    expect(await rpc<Row>("dev_mail_dispatch_claim_v1", [
      noticeId, "https://profilerelaunch-customer-git-develop-abc.vercel.app",
    ])).toMatchObject({ status: "conflict", reason: "leased" })
    const acceptedNotice = await rpc<Row>("communication_mark_provider_accepted_v1", [
      noticeId, "resend", "msg_voice_test_summary", `send-email:${noticeId}:v1`,
    ])
    expect(acceptedNotice).toMatchObject({ status: "success", deliveryStatus: "PROVIDER_ACCEPTED" })
    const acceptedReadiness = (await rows<{ value: Row }>(
      "select admin_private.commercial_activation_readiness_v1($1) as value",
      [armed.prepared.subscription],
    ))[0].value
    expect((acceptedReadiness.requirements as Row[]).find(row => row.id === "notification")?.status).toBe("outstanding")
    expect(await rpc<Row>("communication_apply_provider_event_v1", [
      "resend", "evt_voice_test_delivered", "email.delivered", "msg_voice_test_summary", "2026-12-09T18:00:00.000Z",
    ])).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(await rpc<Row>("communication_apply_provider_event_v1", [
      "resend", "evt_voice_test_delivered", "email.delivered", "msg_voice_test_summary", "2026-12-09T18:00:00.000Z",
    ])).toMatchObject({ duplicate: true })
    expect((await rows<{ delivery_status: string }>(
      "select delivery_status from public.communications where id = $1",
      [noticeId],
    ))[0].delivery_status).toBe("DELIVERED")
    const preflightRequest = randomUUID()
    const preflight = await rpc<Row>("admin_commercial_activation_preflight_v1", [
      adminToken, preflightRequest, armed.prepared.subscription, (await versions(armed.prepared.subscription)).subscription_version,
    ])
    expect(preflight).toMatchObject({
      status: "closed",
      reason: "live_activation_closed",
      activationPermitted: false,
      providerOperation: "none",
      live: false,
    })
    expect(String(preflight.rollback)).toContain("nothing to roll back")
    expect((preflight.requirements as Row[]).find(row => row.id === "operational_admission")).toMatchObject({ status: "outstanding" })
    expect(await rpc<Row>("admin_commercial_activation_preflight_v1", [
      adminToken, preflightRequest, armed.prepared.subscription, (await versions(armed.prepared.subscription)).subscription_version,
    ])).toEqual(preflight)
    const afterEvidence = (await rows<{ value: Row }>(`select admin_private.commercial_activation_readiness_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(afterEvidence.activationPermitted).toBe(false)
    const requirementStatus = (id: string) => (afterEvidence.requirements as Row[]).find(row => row.id === id)?.status
    expect(requirementStatus("forwarding_verified")).toBe("met")
    expect(requirementStatus("call_summary")).toBe("met")
    expect(requirementStatus("usage")).toBe("met")
    expect(requirementStatus("notification")).toBe("met")
    expect(String((afterEvidence.requirements as Row[]).find(row => row.id === "notification")?.explanation)).toMatch(/recorded as delivered/)
    const rehearsalDenied = await rpc<Row>("admin_telloya_activation_rehearsal_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      high,
      (await versions(armed.prepared.subscription)).subscription_version,
      "dev",
    ])
    expect(rehearsalDenied).toMatchObject({
      status: "closed",
      reason: "live_constraint_present",
      live: false,
      activationPermitted: false,
      rehearsal: "denied",
    })
    await db.query(
      `insert into admin_private.telloya_pilot_rehearsal_grants(environment, subscription_id, location_id)
       values ('dev', $1, $2)`,
      [armed.prepared.subscription, high],
    )
    expect(await rpc<Row>("admin_telloya_activation_rehearsal_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      high,
      (await versions(armed.prepared.subscription)).subscription_version,
      "dev",
    ])).toMatchObject({
      status: "closed",
      reason: "live_constraint_present",
      live: false,
      activationPermitted: false,
      rehearsal: "recorded",
      providerLive: false,
    })
    expect(await rows<{ state: string; live_at: string | null }>(
      "select state, live_at from public.service_provisions where location_id = $1",
      [high],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION", live_at: null }])
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set status = 'revoked', recorded_outcome = null, recorded_at = null, recorded_call_id = null
       where id = $1 and status = 'open'`,
      [telephoneSession.id],
    )
    const allocated = (await rows<{ e164: string; agent_ref: string }>(
      `select e164, agent_ref from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
      [armed.prepared.subscription, high],
    ))[0]
    const providerRead = {
      phone_number: allocated.e164,
      phone_number_type: "custom",
      inbound_agent_id: null,
      outbound_agent_id: null,
      inbound_webhook_url: "https://dev-hooks.profilerelaunch.com/api/webhooks/retell",
      agent_id: allocated.agent_ref,
      version: 0,
    }
    await db.query(
      `update admin_private.commercial_telephone_provider_configurations
       set revoked_at = pg_catalog.now()
       where e164 = $1 and revoked_at is null`,
      [allocated.e164],
    )
    expect(await rpc<Row>("admin_commercial_record_provider_configuration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({
        locationId: high,
        approveProviderConfiguration: true,
        backupRoutingDisabled: true,
        diversionIsTrunkDid: true,
        trunkName: "profilerelaunch-retell-test",
        agentVersion: 0,
        providerRead: { ...providerRead, inbound_agent_id: "agent_still_assigned" },
      }),
    ])).toMatchObject({ status: "denied", reason: "default_inbound_agent", live: false, callPlaced: false })
    expect(await rpc<Row>("admin_commercial_record_provider_configuration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({
        locationId: high,
        approveProviderConfiguration: true,
        backupRoutingDisabled: true,
        diversionIsTrunkDid: true,
        trunkName: "profilerelaunch-retell-test",
        agentVersion: 0,
        providerRead,
      }),
    ])).toMatchObject({ status: "ok", agentVersion: 0, live: false, forwardingVerified: false, callPlaced: false })
    await db.query(
      `insert into admin_private.commercial_connection_test_readiness(
         subscription_id, location_id, configuration_version, allocation_id, allocation_version,
         instruction_version, entitlement_id, expires_at
       )
       select session.subscription_id, session.location_id, session.configuration_version,
         alloc.id, alloc.version, session.instruction_version, alloc.entitlement_id,
         pg_catalog.now() + interval '2 hours'
       from admin_private.commercial_telephone_test_sessions session
       join admin_private.commercial_location_allocations alloc
         on alloc.subscription_id = session.subscription_id
        and alloc.location_id = session.location_id
        and alloc.e164 = session.allocated_e164
       where session.subscription_id = $1
         and session.location_id = $2
         and session.intent = 'FORWARDED_CONNECTION'
         and session.recorded_outcome = 'passed'
         and not exists (
           select 1 from admin_private.commercial_connection_test_readiness ready
           where ready.subscription_id = session.subscription_id
             and ready.location_id = session.location_id
             and ready.revoked_at is null
             and ready.expires_at > pg_catalog.now()
         )
       order by session.recorded_at desc, alloc.version desc
       limit 1`,
      [armed.prepared.subscription, high],
    )
    await db.query("SAVEPOINT pilot_activation")
    try {
      await db.exec(readFileSync(new URL("../../../../supabase/pilot/telloya_dev_pilot_release.sql", import.meta.url), "utf8"))
      await db.query(
        `select set_config('telloya.pilot_approval', 'approve-dev-only', true),
                set_config('telloya.pilot_subscription', $1, true),
                set_config('telloya.pilot_location', $2, true)`,
        [armed.prepared.subscription, high],
      )
      const otherSubscription = (await db.query<{ id: string }>(
        `insert into public.commercial_subscriptions(
           public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
           amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref,
           cancel_at_period_end
         )
         select 'VC-26-ABC234', customer_id, business_id, plan_family, plan_version_id, grant_kind, 'DRAFT',
           amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref, false
         from public.commercial_subscriptions where id = $1
         returning id::text`,
        [armed.prepared.subscription],
      )).rows[0]
      await db.query("SAVEPOINT other_subscription_release")
      try {
        await db.query("select set_config('telloya.pilot_subscription', $1, true)", [otherSubscription.id])
        await db.query("select admin_private.telloya_dev_pilot_release_v1()")
        throw new Error("other subscription release should fail")
      } catch (error) {
        expect(String(error)).toContain("provision entitlement is not this subscription")
        await db.query("ROLLBACK TO SAVEPOINT other_subscription_release")
      }
      await db.query("RELEASE SAVEPOINT other_subscription_release")
      const unlocked = (await db.query<{ value: Row }>("select admin_private.telloya_dev_pilot_release_v1() as value")).rows[0].value
      expect(unlocked).toMatchObject({ status: "released", live: false, locationId: high })
      const version = (await versions(armed.prepared.subscription)).subscription_version
      const catalogueInstruction = (await db.query<{ id: string; version: number }>(
        `insert into admin_private.commercial_forwarding_instructions(
           subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
           allocation_id, allocation_version, configuration_version, preference_version, version,
           e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
           instruction_text, instruction_revision, status, shared_at,
           verification_basis, attestation, recorded_by, request_id
         )
         select instruction.subscription_id, instruction.customer_id, instruction.business_id, instruction.onboarding_request_id,
           instruction.location_id, instruction.entitlement_id, instruction.allocation_id, instruction.allocation_version,
           instruction.configuration_version, instruction.preference_version, instruction.version + 1,
           instruction.e164, instruction.forwarding_mode, true, evidence.carrier_name, instruction.customer_telephone,
           pg_catalog.replace(evidence.activation_template, '{number}', instruction.e164)
             || E'\n\n' || evidence.restoration_text
             || E'\n\nForward unanswered calls to ' || instruction.e164 || '.',
           instruction.instruction_revision, 'SHARED', pg_catalog.now(),
           instruction.verification_basis, instruction.attestation, instruction.recorded_by, gen_random_uuid()
         from admin_private.commercial_forwarding_instructions instruction
         cross join admin_private.connection_service_evidence_v1() evidence
         where instruction.subscription_id = $1
           and instruction.location_id = $2
           and instruction.status = 'SHARED'
           and evidence.catalogue_slug = 'bt-business'
         order by instruction.version desc
         limit 1
         returning id, version`,
        [armed.prepared.subscription, high],
      )).rows[0]
      await db.query(
        `insert into admin_private.commercial_connection_preparations(
           subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
           evidence_basis, catalogue_slug, service_name, restoration_text
         )
         select $1, $2, $3, 'custom', evidence.line_type, instruction.customer_telephone, true,
           'catalogue', evidence.catalogue_slug, evidence.service_name, evidence.restoration_text
         from admin_private.connection_service_evidence_v1() evidence
         join admin_private.commercial_forwarding_instructions instruction on instruction.id = $4
         where evidence.catalogue_slug = 'bt-business'`,
        [armed.prepared.subscription, high, catalogueInstruction.version, catalogueInstruction.id],
      )
      const catalogueRelease = (await db.query<{ id: string }>(
        `insert into admin_private.commercial_connection_test_releases(
           subscription_id, customer_id, business_id, location_id, configuration_version,
           allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
         )
         select subscription_id, customer_id, business_id, location_id, configuration_version,
           allocation_id, allocation_version, $3, $4, e164, released_by, gen_random_uuid()
         from admin_private.commercial_connection_test_releases
         where subscription_id = $1 and location_id = $2
         order by created_at desc
         limit 1
         returning id`,
        [armed.prepared.subscription, high, catalogueInstruction.id, catalogueInstruction.version],
      )).rows[0]
      await db.query(
        `update admin_private.commercial_telephone_test_sessions
         set instruction_version = $3, release_id = $4
         where subscription_id = $1 and location_id = $2
           and intent = 'FORWARDED_CONNECTION' and recorded_outcome = 'passed'`,
        [armed.prepared.subscription, high, catalogueInstruction.version, catalogueRelease.id],
      )
      await db.query(
        `update admin_private.commercial_connection_test_readiness
         set instruction_version = $3
         where subscription_id = $1 and location_id = $2 and revoked_at is null`,
        [armed.prepared.subscription, high, catalogueInstruction.version],
      )
      const activated = await rpc<Row>("admin_telloya_activation_command_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, high, version, "dev", "release", null,
      ])
      expect(activated).toMatchObject({ status: "live", live: true, activationPermitted: true, providerLive: true })
      expect(await rows<{ location_id: string; state: string }>(
        `select provision.location_id::text, provision.state
         from public.service_provisions provision
         join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
         where entitlement.commercial_subscription_id = $1`,
        [armed.prepared.subscription],
      )).toEqual([{ location_id: high, state: "LIVE" }])
      const suspended = await rpc<Row>("admin_telloya_activation_command_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, high, version, "dev", "suspend", null,
      ])
      expect(suspended).toMatchObject({ status: "suspended", live: false, suspended: true })
      expect(await rows<{ state: string }>("select state from public.service_provisions where location_id = $1", [high])).toEqual([{ state: "SUSPENDED" }])
      const recovered = await rpc<Row>("admin_telloya_activation_command_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, high, version, "dev", "recover", null,
      ])
      expect(recovered).toMatchObject({ status: "live", live: true, recovered: true })
      expect(await rows<{ state: string }>("select state from public.service_provisions where location_id = $1", [high])).toEqual([{ state: "LIVE" }])
      expect(await rpc<Row>("admin_telloya_activation_command_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, dock, version, "dev", "release", null,
      ])).toMatchObject({ live: false })
      expect(await rows<{ location_id: string; state: string }>(
        `select provision.location_id::text, provision.state
         from public.service_provisions provision
         join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
         where entitlement.commercial_subscription_id = $1`,
        [armed.prepared.subscription],
      )).toEqual([{ location_id: high, state: "LIVE" }])
      await db.query(
        `update public.service_provisions
         set state = 'ENDED', live_at = null
         where location_id = $1 and business_id = (
           select business_id from public.commercial_subscriptions where id = $2
         )`,
        [high, armed.prepared.subscription],
      )
      await db.query(
        `update public.product_entitlements
         set state = 'EXPIRED'
         where commercial_subscription_id = $1 and location_id = $2 and component_code = 'TELLOYA'`,
        [armed.prepared.subscription, high],
      )
      const otherEntitlement = (await db.query<{ id: string }>(
        `insert into public.product_entitlements(
           business_id, location_id, component_code, source_kind, commercial_subscription_id, state
         )
         select business_id, $2, 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', id, 'PENDING'
         from public.commercial_subscriptions where id = $1
         returning id::text`,
        [otherSubscription.id, high],
      )).rows[0]
      await db.query(
        `insert into public.service_provisions(entitlement_id, business_id, location_id, state)
         select $1, business_id, id, 'READY_FOR_PROVIDER_VERIFICATION'
         from public.locations where id = $2`,
        [otherEntitlement.id, high],
      )
      await db.query("SAVEPOINT other_subscription_live")
      try {
        await db.query(
          `update public.service_provisions
           set state = 'LIVE', live_at = pg_catalog.now()
           where entitlement_id = $1`,
          [otherEntitlement.id],
        )
        throw new Error("other subscription live should fail")
      } catch (error) {
        expect(String(error)).toContain("Telloya LIVE requires the named DEV grant")
        await db.query("ROLLBACK TO SAVEPOINT other_subscription_live")
      }
      await db.query("RELEASE SAVEPOINT other_subscription_live")
      await db.query(
        `update public.service_provisions
         set state = 'SUSPENDED', suspended_at = pg_catalog.now(),
             suspension_reason = 'Other subscription stays outside this rollback.', live_at = null
         where entitlement_id = $1`,
        [otherEntitlement.id],
      )
      await db.query(
        `select set_config('telloya.pilot_approval', 'approve-dev-only', true),
                set_config('telloya.pilot_subscription', $1, true),
                set_config('telloya.pilot_location', $2, true)`,
        [armed.prepared.subscription, high],
      )
      expect((await db.query<{ value: Row }>("select admin_private.telloya_dev_pilot_rollback_v1() as value")).rows[0].value).toMatchObject({
        status: "rolled_back", live: false,
      })
      expect(await rows<{ state: string }>(
        "select state from public.service_provisions where entitlement_id = $1",
        [otherEntitlement.id],
      )).toEqual([{ state: "SUSPENDED" }])
      expect(await rows<{ state: string }>(
        `select provision.state
         from public.service_provisions provision
         join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
         where entitlement.commercial_subscription_id = $1 and entitlement.location_id = $2`,
        [armed.prepared.subscription, high],
      )).toEqual([{ state: "ENDED" }])
    } finally {
      await db.query("ROLLBACK TO SAVEPOINT pilot_activation")
      await db.query("RELEASE SAVEPOINT pilot_activation")
    }
    expect(await rows<{ state: string; live_at: string | null }>(
      "select state, live_at from public.service_provisions where location_id = $1",
      [high],
    )).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION", live_at: null }])
    const direct = await rpc<Row>("admin_commercial_open_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high, approvedCaller: "+447700900111", intent: "direct", authorizeDirectTest: true }),
    ])
    expect(direct).toMatchObject({ status: "ok", intent: "DIRECT_REACHABILITY", live: false, forwardingVerified: false, callPlaced: false })
    const reservePayload = {
      environment: "dev",
      toNumber: allocated.e164,
      approvedCallerE164: "+447700900111",
      providerCallRef: "call_direct_once",
      eventTimestamp: 1780012672105,
      assertedSubscriptionId: "44444444-4444-4444-8444-444444444441",
    }
    expect(await rpc<Row>("commercial_telephone_reserve_inbound_v1", [
      JSON.stringify({ ...reservePayload, eventTimestamp: null }),
    ])).toMatchObject({ status: "denied", reason: "missing_event_timestamp", billable: false })
    expect(await rpc<Row>("commercial_telephone_reserve_inbound_v1", [
      JSON.stringify({ ...reservePayload, approvedCallerE164: "+447700900222" }),
    ])).toMatchObject({ status: "denied", reason: "unexpected_caller", billable: false })
    const reserved = await rpc<Row>("commercial_telephone_reserve_inbound_v1", [JSON.stringify(reservePayload)])
    expect(reserved).toMatchObject({ status: "admitted", billable: false, controlledTest: true, agentRef: allocated.agent_ref, agentVersion: 0 })
    expect(String(reserved.admissionRef)).toMatch(/^adm_[0-9a-f]{32}$/)
    expect(await rpc<Row>("commercial_telephone_reserve_inbound_v1", [
      JSON.stringify({ ...reservePayload, providerCallRef: "call_direct_ignored" }),
    ])).toMatchObject({
      status: "replay", decision: "admitted", admissionRef: reserved.admissionRef, billable: false,
    })
    expect(await rpc<Row>("commercial_telephone_reserve_inbound_v1", [
      JSON.stringify({ ...reservePayload, eventTimestamp: 1780012673105 }),
    ])).toMatchObject({ status: "denied", reason: "window_already_bound", billable: false })
    expect(await rows<{ provider_call_id: string | null }>(
      "select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = $1",
      [String(reserved.admissionRef)],
    )).toEqual([{ provider_call_id: null }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_usage_events where call_scope = 'customer_phone' and provider_call_ref = 'call_direct_once'",
    )).toEqual([{ count: 0 }])
    await db.query("update admin_private.commercial_telephone_test_sessions set status = 'revoked' where id = $1", [String(direct.sessionId)])
    await db.query(
      "update admin_private.commercial_telephone_provider_configurations set status = 'revoked', revoked_at = now() where e164 = $1",
      [allocated.e164],
    )
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 9, releaseId }),
    ])).toMatchObject({ status: "conflict", live: false, forwardingVerified: false })
    const withdrawn = await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "withdraw", reference, locationId: high, configurationVersion: 1, releaseId }),
    ])
    expect(withdrawn).toMatchObject({ status: "ok", verificationStatus: "withdrawn", forwardingVerified: false, live: false })
    const afterWithdraw = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((afterWithdraw.locations as Row[])[0]).toMatchObject({ stage: "waiting_for_telloya", e164: null, customerConfirmed: false, withdrawn: true, verified: false, live: false })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session,
      randomUUID(),
      JSON.stringify({ operation: "confirm", reference, locationId: high, configurationVersion: 1, releaseId: randomUUID() }),
    ])).toMatchObject({ status: "denied", reason: "not_released", live: false })
    const seen = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((seen.locations as Row[])[0]).toMatchObject({ stage: "waiting_for_telloya", e164: null, customerConfirmed: false, withdrawn: true, verified: false, live: false })
    const adminWithdrawn = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((adminWithdrawn.locations as Row[])[0]).toMatchObject({ verificationStatus: "withdrawn", releaseId: null, releaseReady: false })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_test_releases where id = $1",
      [releaseId],
    )).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(`select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null`)).toEqual([{ count: 0 }])
    const rebound = await rpc<Row>("admin_commercial_reconcile_voice_binding_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high }),
    ])
    expect(rebound).toMatchObject({ status: "ok", active: false, live: false })
    const activeBindings = await rows<{ count: number }>(`select count(*)::int as count from public.telloya_voice_number_bindings where active = true`)
    expect(activeBindings).toEqual([{ count: 0 }])
    const openedSession = await rpc<Row>("admin_commercial_open_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ locationId: high, approvedCaller: "+447700900111" }),
    ])
    expect(openedSession).toMatchObject({ status: "denied", reason: "confirmation_withdrawn", live: false, forwardingVerified: false })
    expect(await rpc<Row>("admin_commercial_record_telephone_test_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      (await versions(armed.prepared.subscription)).subscription_version,
      JSON.stringify({ sessionId: randomUUID(), operation: "passed", providerCallRef: "call_missing_forward" }),
    ])).toMatchObject({ status: "denied", reason: "session_missing", live: false, forwardingVerified: false })
    const readiness = (await rows<{ value: Row }>(`select admin_private.commercial_activation_readiness_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect(readiness.activationPermitted).toBe(false)
    expect(readiness.blocker).toBe("live_activation_closed")
  })

  it("publishes an empty service and answer list without inventing them, and withholds the number until release", async () => {
    const armed = await passed(high, "agent-0021", "call5b833019")
    const current = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", reason: "not_ready", live: false, forwardingVerified: false })
    const blocked = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [armed.prepared.subscription]))[0].value
    expect((blocked.locations as Row[])[0].releaseReady).toBe(false)
    expect((blocked.locations as Row[])[0].releaseBlockers).toEqual(expect.arrayContaining(["acceptance"]))
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
      JSON.stringify({
        locationId: high, configurationVersion: 1, personality: "Calm and direct",
        services: [], faqs: [],
        notifications: "Email to the business address on the account",
        attestation: "No services or approved answers were published with this receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const reference = await referenceOf(armed.prepared.subscription)
    const review = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
    const snapshot = ((review.locations as Row[])[0].snapshot as Row)
    expect(snapshot.services).toEqual([])
    expect(snapshot.faqs).toEqual([])
    expect(snapshot.missing).not.toEqual(expect.arrayContaining(["services", "faqs", "notifications"]))
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), "a033a000-0000-4000-8000-000000009999", current.subscription_version,
      JSON.stringify({
        locationId: high, configurationVersion: 1, personality: "Calm and direct",
        services: [], faqs: [],
        notifications: "Email to the business address on the account",
        attestation: "No services or approved answers were published with this receptionist.",
      }),
    ])).toMatchObject({ status: "conflict" })
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
      JSON.stringify({
        locationId: high, configurationVersion: 9, personality: "Calm and direct",
        services: [], faqs: [],
        notifications: "Email to the business address on the account",
        attestation: "No services or approved answers were published with this receptionist.",
      }),
    ])).toMatchObject({ status: "denied", reason: "version" })
  })

  it("keeps a change request on the published version and requires a new test after revision", async () => {
    const armed = await passed(high, "agent-0021", "call5b833012")
    expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, high, "request_approval", 2)).toMatchObject({ status: "ok" })
    const currentSnapshot = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, currentSnapshot.subscription_version,
      JSON.stringify({
        locationId: high, configurationVersion: 1, personality: "Calm and direct",
        services: ["Emergency callouts"], faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok" })
    const reference = await referenceOf(armed.prepared.subscription)
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session,
      randomUUID(),
      JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "changes_requested",
        comment: "Please shorten the greeting.",
        ...(await cycleFields(session, reference, high)),
      }),
    ])).toMatchObject({ status: "ok", decision: "changes_requested" })
    expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
    expect((await serviceRow(high)).confirmed).toBeNull()
    const attempts = (await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_attempts where location_id = $1`, [high]))[0].count
    const current = await versions(armed.prepared.subscription)
    const place = ((await projection(armed.prepared.subscription)).locations as Row[])[0]
    const revised = await rpc<Row>("admin_commercial_revise_published_configuration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      current.subscription_version,
      JSON.stringify({
        locationId: high,
        configurationVersion: 1,
        provisionVersion: place.provisionVersion,
        agentRef: "agent-0021",
        revision: "rev-0005",
        attestation: "I published this revised receptionist in the provider console.",
        staffConfirmed: true,
      }),
    ])
    expect(revised).toMatchObject({ status: "ok", configurationVersion: 2, numberPreserved: true, testPassed: false, live: false })
    expect((await rows<{ count: number }>(`select count(*)::int as count from admin_private.commercial_agent_test_attempts where location_id = $1`, [high]))[0].count).toBe(attempts)
    const after = await serviceRow(high)
    expect(after.state).toBe("TEST_REQUIRED")
    expect(after.outcome).toBeNull()
    expect(after.confirmed).toBeNull()
    expect(after.allocated).toBeTruthy()
    expect(after.binding).toBeTruthy()
    const next = await projection(armed.prepared.subscription)
    expect((next.locations as Row[])[0]).toMatchObject({ configurationVersion: 2, internalQa: "needed", acceptanceStatus: "awaiting" })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_receptionist_acceptances where location_id = $1 and configuration_version = 1 and decision = 'changes_requested'`,
      [high],
    )).toEqual([{ count: 1 }])
  })

  it("waits for every location before telephone connection verification", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960801" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960802" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, dock, { status: "SHARED" })).toMatchObject({ status: "success" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "callhigh801")
    await simulateProviderCreatedTest(armed.prepared.subscription, dock, "calldock802")
    expect(await verify(armed, high, { evidence: { callId: "callhigh801" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
    expect(await verify(armed, dock, { evidence: { callId: "calldock802", agentId: "agent-0022" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
    for (const location of [high, dock]) {
      expect(await demonstrate(armed, location, "arrange", 0)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, location, "complete", 1)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, location, "request_approval", 2)).toMatchObject({ status: "ok" })
    }
    const reference = await referenceOf(armed.prepared.subscription)
    for (const location of [high, dock]) {
      const current = await versions(armed.prepared.subscription)
      expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
        JSON.stringify({
          locationId: location, configurationVersion: 1, personality: "Calm and direct",
          services: ["Emergency callouts"], faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
          notifications: "Email to the business address on the account",
          attestation: "I checked these details against the published receptionist.",
        }),
      ])).toMatchObject({ status: "ok" })
    }
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "accepted", comment: "",
        ...(await cycleFields(session, reference, high)),
      }),
    ])).toMatchObject({ status: "ok" })
    expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
    expect((await serviceRow(dock)).state).toBe("AWAITING_CONFIRMATION")
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference, locationId: dock, configurationVersion: 1, decision: "accepted", comment: "",
        ...(await cycleFields(session, reference, dock)),
      }),
    ])).toMatchObject({ status: "ok" })
    expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
    expect((await serviceRow(dock)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
    expect((await serviceRow(high)).live).toBeNull()
  })

  it("rejects unauthorised, cross-tenant, stale, and unpaid review requests", async () => {
    const armed = await passed(high, "agent-0021", "call5b833013")
    expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, high, "request_approval", 2)).toMatchObject({ status: "ok" })
    const reference = await referenceOf(armed.prepared.subscription)
    expect(await rpc<Row | null>("customer_portal_receptionist_review_v1", ["b".repeat(64), reference])).toBeNull()
    const blake = await portalSession("blake.begin@example.com", blakeAuth)
    expect(await rpc<Row>("customer_portal_receptionist_review_v1", [blake, reference])).toMatchObject({ status: "unavailable" })
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({ reference, locationId: high, configurationVersion: 99, decision: "accepted", comment: "" }),
    ])).toMatchObject({ status: "invalid" })
    const current = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
      "not-a-session", randomUUID(), armed.prepared.subscription, current.subscription_version,
      JSON.stringify({ operation: "arrange", locationId: high, configurationVersion: 1, demonstrationVersion: 3 }),
    ])).toMatchObject({ status: "unauthorized" })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = $1`, [armed.prepared.subscription])
    await db.query(`update public.commercial_payment_evidence set period_end = now() - interval '1 day' where subscription_id = $1`, [armed.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference, locationId: high, configurationVersion: 1, decision: "accepted", comment: "",
        snapshotAttestationId: randomUUID(), approvalCycleSeq: 1,
      }),
    ])).toMatchObject({ status: "denied", reason: "payment" })
    expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
  })

  it("keeps demonstration as the queue action and does not repeat an unchanged demonstration", async () => {
    const armed = await passed(high, "agent-0021", "call5b833014")
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into admin_private.commercial_setup_configuration_readiness(
         subscription_id, review_id, review_version, status, configuration_input
       )
       select review.subscription_id, review.id, review.review_version, 'input_ready', '{}'::jsonb
       from admin_private.commercial_setup_preference_reviews review
       where review.subscription_id = $1
       order by review.review_version desc
       limit 1
       on conflict (subscription_id) do update set status = 'input_ready'`,
      [armed.prepared.subscription],
    )
    await db.exec("set local session_replication_role = origin")
    const reference = await referenceOf(armed.prepared.subscription)
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    expect(queue.items.find(row => row.reference === reference)?.nextAction).toBe("Arrange customer demonstration")

    expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok", demonstrationVersion: 1 })
    expect(await demonstrate(armed, high, "arrange", 1)).toMatchObject({ status: "ok", demonstrationVersion: 1, notification: "none" })
    expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok", demonstrationVersion: 2 })
    expect(await demonstrate(armed, high, "complete", 2)).toMatchObject({ status: "ok", demonstrationVersion: 2 })
    expect(await demonstrate(armed, high, "request_approval", 2)).toMatchObject({ notification: "template_approval_required", demonstrationVersion: 3 })
    expect(await demonstrate(armed, high, "request_approval", 3)).toMatchObject({ notification: "template_approval_required", demonstrationVersion: 3 })
    expect(await rows<{ operation: string; count: number }>(
      `select operation, count(*)::int as count
       from admin_private.commercial_receptionist_review_events
       where subscription_id = $1
       group by operation
       order by operation`,
      [armed.prepared.subscription],
    )).toEqual([
      { operation: "arrange_demonstration", count: 1 },
      { operation: "complete_demonstration", count: 1 },
      { operation: "request_approval", count: 1 },
    ])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from public.communications where template_key = 'SETUP_RECEPTIONIST_REVIEW'`,
    )).toEqual([{ count: 0 }])
  })

  it("reschedules an arranged demonstration and records the new date", async () => {
    const armed = await passed(high, "agent-0021", "call5b833015")
    const current = await versions(armed.prepared.subscription)
    const firstAt = "2026-12-10T15:00:00.000Z"
    const nextAt = "2026-12-12T09:30:00.000Z"
    const arrange = (version: number, arrangedFor: string, request: string) => rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
      adminToken,
      request,
      armed.prepared.subscription,
      current.subscription_version,
      JSON.stringify({
        operation: "arrange",
        locationId: high,
        configurationVersion: 1,
        demonstrationVersion: version,
        arrangedFor,
      }),
    ])
    const firstRequest = randomUUID()
    const nextRequest = randomUUID()
    const first = await arrange(0, firstAt, firstRequest)
    const moved = await arrange(1, nextAt, nextRequest)
    expect(first).toMatchObject({ status: "ok", demonstrationStatus: "arranged", demonstrationVersion: 1 })
    expect(moved).toMatchObject({ status: "ok", demonstrationStatus: "arranged", demonstrationVersion: 2 })
    expect(new Date(String(first.arrangedFor)).toISOString()).toBe(firstAt)
    expect(new Date(String(moved.arrangedFor)).toISOString()).toBe(nextAt)
    expect(await rows<{ matches: boolean; record_version: number }>(
      `select (arranged_for = $3::timestamptz) as matches, record_version
       from admin_private.commercial_receptionist_demonstrations
       where subscription_id = $1 and location_id = $2`,
      [armed.prepared.subscription, high, nextAt],
    )).toEqual([{ matches: true, record_version: 2 }])
    expect(await rows<{ request_id: string; operation: string }>(
      `select request_id::text, operation
       from admin_private.commercial_receptionist_review_events
       where subscription_id = $1
       order by id`,
      [armed.prepared.subscription],
    )).toEqual([
      { request_id: firstRequest, operation: "arrange_demonstration" },
      { request_id: nextRequest, operation: "arrange_demonstration" },
    ])
  })

  it("clears an arranged demonstration time when the date is explicitly removed", async () => {
    const armed = await passed(high, "agent-0021", "call5b833023")
    const current = await versions(armed.prepared.subscription)
    const arrange = (version: number, arrangedFor: string | null) => rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      current.subscription_version,
      JSON.stringify({
        operation: "arrange",
        locationId: high,
        configurationVersion: 1,
        demonstrationVersion: version,
        arrangedFor,
      }),
    ])
    expect(await arrange(0, "2026-12-10T15:00:00.000Z")).toMatchObject({ status: "ok", demonstrationVersion: 1 })
    const cleared = await arrange(1, null)
    expect(cleared).toMatchObject({ status: "ok", demonstrationStatus: "arranged", demonstrationVersion: 2, arrangedFor: null })
    expect(await rows<{ arranged_for: string | null; record_version: number }>(
      `select arranged_for, record_version
       from admin_private.commercial_receptionist_demonstrations
       where subscription_id = $1 and location_id = $2`,
      [armed.prepared.subscription, high],
    )).toEqual([{ arranged_for: null, record_version: 2 }])
  })

  async function acceptCurrent(location: string, agentRef: string, callId: string, ready?: NonNullable<Parameters<typeof shared>[2]>["ready"]) {
    const armed = await passed(location, agentRef, callId, ready)
    expect(await demonstrate(armed, location, "arrange", 0)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, location, "complete", 1)).toMatchObject({ status: "ok" })
    expect(await demonstrate(armed, location, "request_approval", 2)).toMatchObject({ status: "ok", notification: "template_approval_required" })
    const attested = await versions(armed.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), armed.prepared.subscription, attested.subscription_version,
      JSON.stringify({
        locationId: location, configurationVersion: 1, personality: "Calm and direct",
        services: ["Emergency callouts"], faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    const reference = await referenceOf(armed.prepared.subscription)
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session,
      randomUUID(),
      JSON.stringify({
        reference, locationId: location, configurationVersion: 1, decision: "accepted",
        ...(await cycleFields(session, reference, location)),
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false })
    return armed
  }

  function connect(subscription: string, version: number, payload: Record<string, unknown>, request = randomUUID()) {
    return rpc<Row>("admin_commercial_connection_verification_v1", [
      adminToken,
      request,
      subscription,
      version,
      JSON.stringify(payload),
    ])
  }

  it("omits an absent demonstration note and rejects a null note", async () => {
    const armed = await passed(high, "agent-0021", "call5b833016")
    const current = await versions(armed.prepared.subscription)
    const rejected = await rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
      adminToken,
      randomUUID(),
      armed.prepared.subscription,
      current.subscription_version,
      JSON.stringify({
        operation: "complete",
        locationId: high,
        configurationVersion: 1,
        demonstrationVersion: 0,
        staffNote: null,
      }),
    ])
    expect(rejected.status).toBe("invalid")
    expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok", demonstrationStatus: "completed", live: false })
  })

  it("keeps telephone verification pending and activation closed after acceptance", async () => {
    const source = readFileSync(new URL("../../../../supabase/migrations/20261208210000_telloya_connection_readiness_v1.sql", import.meta.url), "utf8")
    expect(source).toContain("Do not apply 20261208210000")
    expect(source).not.toContain("state = 'LIVE'")
    const armed = await acceptCurrent(high, "agent-0021", "call5b833017")
    const current = await versions(armed.prepared.subscription)
    const base = {
      locationId: high,
      configurationVersion: 1,
      verificationVersion: 0,
    }
    const confirmed = await connect(armed.prepared.subscription, current.subscription_version, { ...base, operation: "confirm_forwarding" })
    expect(confirmed).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", forwardingVerified: false, live: false })
    const again = await connect(armed.prepared.subscription, current.subscription_version, { ...base, operation: "confirm_forwarding", verificationVersion: 1 })
    expect(again).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", verificationVersion: 1 })
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "call-not-recorded",
      verificationVersion: 1,
    })).toMatchObject({ status: "denied", reason: "call_not_for_this_test", forwardingVerified: false })
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "call5b833017",
      verificationVersion: 1,
    })).toMatchObject({ status: "denied", reason: "call_not_recorded", forwardingVerified: false })
    const business = (await rows<{ business_id: string }>(`select business_id::text from public.commercial_subscriptions where id = $1`, [armed.prepared.subscription]))[0].business_id
    const number = (await rows<{ e164: string }>(`select e164 from admin_private.commercial_location_allocations where subscription_id = $1 and location_id = $2 order by version desc limit 1`, [armed.prepared.subscription, high]))[0].e164
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', $1, 'agent-0021', $2, $3, true)`,
      [number, business, high],
    )
    await db.query(
      `insert into public.telloya_voice_leads(environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status, finalised, finalised_by, created_at)
       values ('dev', $1, $2, 'call5b833017', 'Customer asked about a boiler visit.', false, 'completed', true, 'analysis', now())`,
      [business, high],
    )
    await db.query(
      `insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
       values ('dev', 'call5b833017', 'call_ended', $1, 'accepted')`,
      ["ab".repeat(32)],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "passed",
      providerCallRef: "call5b833017",
      verificationVersion: 1,
    })).toMatchObject({ status: "denied", reason: "forwarding_evidence_unavailable", forwardingVerified: false, live: false })
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_leads(environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status, finalised, finalised_by, created_at)
       values ('dev', $1, $2, 'callwrong01', 'This call belongs to another location.', false, 'completed', true, 'analysis', now())`,
      [business, dock],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "callwrong01",
      verificationVersion: 1,
    })).toMatchObject({ status: "denied", reason: "call_not_for_this_test", forwardingVerified: false, live: false })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_connection_verifications where provider_call_ref = 'callwrong01'`,
    )).toEqual([{ count: 0 }])
    const request = randomUUID()
    const firstFailure = await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "callwrong01",
      verificationVersion: 1,
    }, request)
    expect(firstFailure).toMatchObject({ status: "denied", reason: "call_not_for_this_test" })
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      ...base,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "callwrong01",
      verificationVersion: 1,
    }, request)).toEqual(firstFailure)
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      locationId: yard,
      configurationVersion: 1,
      verificationVersion: 0,
      operation: "confirm_forwarding",
    })).toMatchObject({ status: "denied", reason: "setup" })
    const closed = await rpc<Row>("admin_commercial_activation_v1", [adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version])
    expect(closed).toMatchObject({ status: "closed", reason: "live_activation_closed", live: false })
    expect(await rows<{ state: string }>(`select state from public.service_provisions where location_id = $1`, [high])).toEqual([{ state: "READY_FOR_PROVIDER_VERIFICATION" }])
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const reference = await referenceOf(armed.prepared.subscription)
    const item = queue.items.find(row => row.reference === reference)
    expect(item?.nextActionId).toBe("telephone_connection")
    expect(item?.nextAction).toBe("Telephone connection verification")
    const readiness = item?.activationReadiness as Row
    expect(readiness.activationPermitted).toBe(false)
    expect(readiness.blocker).toBe("live_activation_closed")
    const requirements = readiness.requirements as Row[]
    expect(requirements.find(requirement => requirement.id === "forwarding_verified")).toMatchObject({ status: "outstanding" })
    expect(requirements.find(requirement => requirement.id === "notification")).toMatchObject({ status: "outstanding" })
    expect(requirements.find(requirement => requirement.id === "acceptance")).toMatchObject({ status: "met" })
    expect(requirements.find(requirement => requirement.id === "routing")).toMatchObject({ status: "met" })
    expect(requirements.find(requirement => requirement.id === "call_processing")).toMatchObject({ status: "met" })
    expect(requirements.find(requirement => requirement.id === "call_summary")).toMatchObject({ status: "outstanding" })
    expect(requirements.find(requirement => requirement.id === "controls")).toMatchObject({ status: "outstanding" })
    expect(String(requirements.find(requirement => requirement.id === "call_summary")?.explanation)).toMatch(/not proof the customer can see it/)
    expect(String(requirements.find(requirement => requirement.id === "controls")?.explanation)).toMatch(/not evidence that privacy or operational controls are ready/)
  })

  async function recordLocationCall(
    subscription: string,
    location: string,
    callRef: string,
    options: { stale?: boolean; place?: string; businessId?: string } = {},
  ) {
    const allocation = (await rows<{ e164: string; agent_ref: string; environment: string; business_id: string; recorded_at: string | Date }>(
      `select allocation.e164, allocation.agent_ref, allocation.environment, allocation.business_id::text as business_id, config.recorded_at
       from admin_private.commercial_location_allocations allocation
       join admin_private.commercial_location_configurations config on config.id = allocation.configuration_id
       where allocation.subscription_id = $1 and allocation.location_id = $2
       order by allocation.version desc
       limit 1`,
      [subscription, location],
    ))[0]
    const recordedAt = new Date(allocation.recorded_at)
    const createdAt = options.stale ? new Date(recordedAt.getTime() - 60 * 60 * 1000).toISOString() : new Date().toISOString()
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       select $1, $2, $3, $4, $5, true
       where not exists (
         select 1 from public.telloya_voice_number_bindings existing
         where existing.environment = $1 and existing.inbound_to_number = $2 and existing.active
       )`,
      [allocation.environment, allocation.e164, allocation.agent_ref, allocation.business_id, location],
    )
    await db.query(
      `insert into public.telloya_voice_leads(environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status, finalised, finalised_by, created_at)
       values ($1, $2, $3, $4, 'Stored summary for a boiler visit.', false, 'completed', true, 'analysis', $5)`,
      [allocation.environment, options.businessId ?? allocation.business_id, options.place ?? location, callRef, createdAt],
    )
    await db.query(
      `insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
       values ($1, $2, 'call_ended', $3, 'accepted')`,
      [allocation.environment, callRef, createHash("sha256").update(callRef).digest("hex")],
    )
    await db.exec("set local session_replication_role = origin")
  }

  function requirement(readiness: Row, id: string) {
    return (readiness.requirements as Row[]).find(row => row.id === id)
  }

  async function readinessFor(subscription: string) {
    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const reference = await referenceOf(subscription)
    return queue.items.find(row => row.reference === reference)?.activationReadiness as Row
  }

  it("records incorrect routing only for the controlled test call", async () => {
    const armed = await acceptCurrent(high, "agent-0021", "call5b833020")
    const current = await versions(armed.prepared.subscription)
    await recordLocationCall(armed.prepared.subscription, high, "call5b833020", { place: dock })
    expect(await connect(armed.prepared.subscription, current.subscription_version, {
      locationId: high,
      configurationVersion: 1,
      verificationVersion: 0,
      operation: "record_outcome",
      outcome: "failed",
      providerCallRef: "call5b833020",
    })).toMatchObject({ status: "ok", verificationStatus: "failed", failureReason: "incorrect_routing", forwardingVerified: false, live: false })
    expect(await rows<{ provider_call_ref: string }>(
      `select provider_call_ref from admin_private.commercial_connection_verifications where subscription_id = $1 and location_id = $2`,
      [armed.prepared.subscription, high],
    )).toEqual([{ provider_call_ref: "call5b833020" }])
  })

  it("does not attach an unrelated, historical, stale, or cross-tenant call", async () => {
    const armed = await acceptCurrent(high, "agent-0021", "call5b833021")
    const current = await versions(armed.prepared.subscription)
    const config = (await rows<{ id: string; customer_id: string; business_id: string; entitlement_id: string; agent_ref: string; provider_revision: string; environment: string }>(
      `select id::text as id, customer_id::text as customer_id, business_id::text as business_id, entitlement_id::text as entitlement_id,
              agent_ref, provider_revision, environment
       from admin_private.commercial_location_configurations
       where subscription_id = $1 and location_id = $2
       order by version desc limit 1`,
      [armed.prepared.subscription, high],
    ))[0]
    const intent = (await rows<{ id: string }>(
      `insert into admin_private.commercial_agent_test_intents(
         subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id,
         configuration_id, configuration_version, agent_ref, provider_revision, environment,
         window_starts_at, window_ends_at, test_session_ref, created_at
       ) values ($1,$2,$3,$4,$5,$6,$7,9,$8,$9,$10, now() - interval '2 minutes', now() + interval '30 minutes', $11, now() - interval '1 minute')
       returning id::text as id`,
      [armed.prepared.subscription, config.customer_id, config.business_id, config.entitlement_id, high, adminUser, config.id, config.agent_ref, config.provider_revision, config.environment, `TS-26-${randomBytes(4).toString("hex").toUpperCase()}`],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_agent_test_bindings(intent_id, provider_call_id, bound_at) values ($1, 'callhist901', now())`,
      [intent.id],
    )
    await recordLocationCall(armed.prepared.subscription, high, "callhist901", { place: dock })
    await recordLocationCall(armed.prepared.subscription, high, "call5b833021", { stale: true })
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_leads(environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status, finalised, finalised_by, created_at)
       values ('dev', $1, $2, 'calltenant1', 'This call belongs to another customer.', false, 'completed', true, 'analysis', now())`,
      [twin, yard],
    )
    await db.exec("set local session_replication_role = origin")
    const base = { locationId: high, configurationVersion: 1, verificationVersion: 0, operation: "record_outcome", outcome: "failed" }
    for (const providerCallRef of ["callhist901", "call5b833021", "calltenant1"]) {
      expect(await connect(armed.prepared.subscription, current.subscription_version, { ...base, providerCallRef })).toMatchObject({
        status: "denied",
        reason: "call_not_for_this_test",
        forwardingVerified: false,
        live: false,
      })
    }
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_connection_verifications
       where provider_call_ref in ('callhist901', 'call5b833021', 'calltenant1')`,
    )).toEqual([{ count: 0 }])
    const readiness = await readinessFor(armed.prepared.subscription)
    expect(requirement(readiness, "call_processing")).toMatchObject({ status: "outstanding" })
    expect(requirement(readiness, "routing")).toMatchObject({ status: "outstanding" })
    expect(requirement(readiness, "call_summary")).toMatchObject({ status: "outstanding" })
    expect(String(requirement(readiness, "routing")?.explanation)).toMatch(/provider binding is recorded/i)
  })

  it("keeps call processing outstanding until every location has current routed evidence", async () => {
    const armed = await ready([high, dock])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632960811" })).toMatchObject({ status: "success" })
    expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632960812" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success" })
    expect(await instruct(armed, dock, { status: "SHARED" })).toMatchObject({ status: "success" })
    await simulateProviderCreatedTest(armed.prepared.subscription, high, "callpart801")
    await simulateProviderCreatedTest(armed.prepared.subscription, dock, "callpart802")
    expect(await verify(armed, high, { evidence: { callId: "callpart801" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
    expect(await verify(armed, dock, { evidence: { callId: "callpart802", agentId: "agent-0022" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
    for (const location of [high, dock]) {
      expect(await demonstrate(armed, location, "arrange", 0)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, location, "complete", 1)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, location, "request_approval", 2)).toMatchObject({ status: "ok" })
    }
    const reference = await referenceOf(armed.prepared.subscription)
    for (const location of [high, dock]) {
      const current = await versions(armed.prepared.subscription)
      expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
        JSON.stringify({
          locationId: location, configurationVersion: 1, personality: "Calm and direct",
          services: ["Emergency callouts"], faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
          notifications: "Email to the business address on the account",
          attestation: "I checked these details against the published receptionist.",
        }),
      ])).toMatchObject({ status: "ok" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: location, configurationVersion: 1, decision: "accepted", comment: "",
          ...(await cycleFields(session, reference, location)),
        }),
      ])).toMatchObject({ status: "ok" })
    }
    const before = await readinessFor(armed.prepared.subscription)
    expect(requirement(before, "routing")?.status).toBe("outstanding")
    expect(requirement(before, "call_processing")?.status).toBe("outstanding")
    expect(requirement(before, "call_summary")?.status).toBe("outstanding")
    expect(requirement(before, "controls")?.status).toBe("outstanding")
    expect(before.activationPermitted).toBe(false)
    await recordLocationCall(armed.prepared.subscription, high, "callstale81", { stale: true })
    await recordLocationCall(armed.prepared.subscription, dock, "callstale82", { stale: true })
    const stale = await readinessFor(armed.prepared.subscription)
    expect(requirement(stale, "routing")?.status).toBe("outstanding")
    expect(requirement(stale, "call_processing")?.status).toBe("outstanding")
    await recordLocationCall(armed.prepared.subscription, high, "callpart811")
    const partial = await readinessFor(armed.prepared.subscription)
    expect(requirement(partial, "routing")?.status).toBe("outstanding")
    expect(requirement(partial, "call_processing")?.status).toBe("outstanding")
    expect(requirement(partial, "call_summary")?.status).toBe("outstanding")
    await recordLocationCall(armed.prepared.subscription, dock, "callpart812")
    const complete = await readinessFor(armed.prepared.subscription)
    expect(requirement(complete, "routing")).toMatchObject({ status: "met" })
    expect(requirement(complete, "call_processing")).toMatchObject({ status: "met" })
    expect(requirement(complete, "call_summary")).toMatchObject({ status: "outstanding" })
    expect(requirement(complete, "controls")).toMatchObject({ status: "outstanding" })
    expect(requirement(complete, "forwarding_verified")).toMatchObject({ status: "outstanding" })
    expect(complete.activationPermitted).toBe(false)
    expect(complete.blocker).toBe("live_activation_closed")
  })

  it("denies connection commands when payment or entitlement is no longer valid", async () => {
    const expired = await acceptCurrent(yard, "agent-0026", "call5b833018", { business: twin })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = $1`, [expired.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    const expiredVersion = await versions(expired.prepared.subscription)
    expect(await connect(expired.prepared.subscription, expiredVersion.subscription_version, {
      locationId: yard,
      configurationVersion: 1,
      verificationVersion: 0,
      operation: "confirm_forwarding",
    })).toMatchObject({ status: "denied", reason: "expired", live: false })

    const unpaid = await acceptCurrent(oven, "agent-0024", "call5b833019", { product: "COMPLETE", business: kitchen })
    await db.exec("set local session_replication_role = replica")
    await db.query(`update public.product_entitlements set state = 'EXPIRED' where commercial_subscription_id = $1`, [unpaid.prepared.subscription])
    await db.exec("set local session_replication_role = origin")
    const unpaidVersion = await versions(unpaid.prepared.subscription)
    expect(await connect(unpaid.prepared.subscription, unpaidVersion.subscription_version, {
      locationId: oven,
      configurationVersion: 1,
      verificationVersion: 0,
      operation: "confirm_forwarding",
    })).toMatchObject({ status: "denied", live: false })
    expect(await rpc<Row>("admin_commercial_activation_v1", [adminToken, randomUUID(), unpaid.prepared.subscription, unpaidVersion.subscription_version])).toMatchObject({ status: "denied", live: false })
  })

  describe("receptionist reapproval after setup invalidation", () => {
    const snapshotPayload = (locationId: string, personality = "Calm and direct") => ({
      locationId,
      configurationVersion: 1,
      personality,
      services: ["Emergency callouts"],
      faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
      notifications: "Email to the business address on the account",
      attestation: "I checked these details against the published receptionist.",
    })

    async function latestInstruction(subscription: string, location: string) {
      return (await rows<{ id: string; version: number }>(
        `select id::text as id, version
         from admin_private.commercial_forwarding_instructions
         where subscription_id = $1 and location_id = $2
         order by version desc limit 1`,
        [subscription, location],
      ))[0]
    }

    async function restageNumber(
      armed: Awaited<ReturnType<typeof shared>>,
      location: string,
      options: { e164: string; callId: string; agentRef: string; allocationRef: string },
    ) {
      const allocation = await latestAllocation(armed.prepared.subscription, location)
      expect(await allocate(armed, location, {
        agentRef: options.agentRef,
        e164: options.e164,
        allocationRef: options.allocationRef,
        allocationVersion: allocation.version,
      })).toMatchObject({ status: "success", e164: options.e164, provisionState: "FORWARDING_REQUIRED" })
      const instruction = await latestInstruction(armed.prepared.subscription, location)
      expect(await instruct(armed, location, {
        status: "SHARED",
        e164: options.e164,
        instructionVersion: instruction.version,
      })).toMatchObject({ status: "success", provisionState: "TEST_REQUIRED" })
      await simulateProviderCreatedTest(armed.prepared.subscription, location, options.callId, { agentRef: options.agentRef })
      expect(await verify(armed, location, { evidence: { callId: options.callId, agentId: options.agentRef } })).toMatchObject({
        evidenceOutcome: "VERIFIED_PASSED",
        provisionState: "AWAITING_CONFIRMATION",
        testPassed: true,
      })
    }

    it("keeps the migration source-only and does not delete historical acceptances", () => {
      const source = readFileSync(new URL("../../../../supabase/migrations/20261223180000_telloya_receptionist_reapproval_v1.sql", import.meta.url), "utf8")
      expect(source).toContain("Do not apply 20261223180000 to hosted DEV")
      expect(source).toContain("Do not apply 20261223180000 to Production")
      expect(source).toContain("current_receptionist_acceptance_v1")
      expect(source).toContain("current_receptionist_approval_cycle_seq_v1")
      expect(source).toContain("current_receptionist_qa_passed_v1")
      expect(source).toContain("snapshot_attestation_id")
      expect(source).toContain("approvalCycleSeq")
      expect(source).toContain("commercial_approval_cycle_seq")
      expect(source).toContain("admin_commercial_connection_verification_v1")
      expect(source).toContain("admin_commercial_open_telephone_test_v1")
      expect(source).toContain("admin_commercial_revise_published_configuration_v1")
      expect(source).toContain("customer_portal_telloya_settings_v1")
      expect(source).not.toContain("DELETE FROM admin_private.commercial_receptionist_acceptances")
      expect(source).not.toContain("configuration_version = configuration_version + 1")
      expect(source).not.toContain("admin_telloya_activation_command_v1")
      expect(source).not.toMatch(/\bretell\b/i)
    })

    it("records first-time approval against the current published snapshot", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8811")
      const review = await projection(armed.prepared.subscription)
      expect(review).toMatchObject({
        acceptedCount: 1,
        awaitingCount: 0,
        readyForTelephoneVerification: true,
      })
      expect((review.locations as Row[])[0]).toMatchObject({
        acceptanceStatus: "accepted",
        configurationVersion: 1,
        provisionState: "READY_FOR_PROVIDER_VERIFICATION",
      })
      expect((await serviceRow(high)).confirmed).toBeTruthy()
      expect((await serviceRow(high)).live).toBeNull()
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from public.service_provisions where location_id = $1 and (state = 'LIVE' or live_at is not null)`,
        [high],
      )).toEqual([{ count: 0 }])
    })

    it("reopens review after test-number release and records a new approval without deleting history", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8801")
      const reference = await referenceOf(armed.prepared.subscription)
      expect(await connect(armed.prepared.subscription, (await versions(armed.prepared.subscription)).subscription_version, {
        locationId: high,
        configurationVersion: 1,
        verificationVersion: 0,
        operation: "confirm_forwarding",
      })).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", forwardingVerified: false, live: false })
      expect(((await rows<{ value: Row }>(
        `select admin_private.commercial_connection_projection_v1($1) as value`,
        [armed.prepared.subscription],
      ))[0].value.locations as Row[])[0].verificationStatus).toBe("forwarding_confirmed")
      const historical = await rows<{ id: string; decided_at: string }>(
        `select id::text as id, decided_at::text as decided_at
         from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2
         order by decided_at`,
        [armed.prepared.subscription, high],
      )
      expect(historical).toHaveLength(1)
      expect(await releaseNumber(armed, high)).toMatchObject({ status: "success", provisionState: "NUMBER_REQUIRED" })
      expect((await serviceRow(high)).confirmed).toBeNull()
      const afterRelease = await projection(armed.prepared.subscription)
      expect(afterRelease).toMatchObject({
        acceptedCount: 0,
        awaitingCount: 1,
        readyForTelephoneVerification: false,
      })
      expect((afterRelease.locations as Row[])[0]).toMatchObject({
        acceptanceStatus: "awaiting",
        configurationVersion: 1,
        demonstrationStatus: "approval_requested",
      })
      expect(await rows<{ decision: string }>(
        `select decision from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2
         order by decided_at`,
        [armed.prepared.subscription, high],
      )).toEqual([{ decision: "accepted" }])
      await restageNumber(armed, high, {
        e164: "+441632968802",
        callId: "callrx8802",
        agentRef: "agent-0021",
        allocationRef: "evidence-rx-8802",
      })
      expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
      expect((await serviceRow(high)).confirmed).toBeNull()
      const customerReview = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
      expect(customerReview.status).toBe("ready")
      expect(customerReview.customerStage).toBe("approval")
      expect((customerReview.locations as Row[])[0]).toMatchObject({
        acceptanceStatus: "awaiting",
        demonstrationStatus: "approval_requested",
        internalQa: "passed",
        provisionState: "AWAITING_CONFIRMATION",
        configurationVersion: 1,
      })
      expect((customerReview.locations as Row[])[0].snapshotAttestationId).toEqual(expect.any(String))
      expect(((await rows<{ value: Row }>(
        `select admin_private.commercial_connection_projection_v1($1) as value`,
        [armed.prepared.subscription],
      ))[0].value.locations as Row[])[0].verificationStatus).toBe("pending")
      const currentIds = {
        snapshotAttestationId: (customerReview.locations as Row[])[0].snapshotAttestationId,
        approvalCycleSeq: (customerReview.locations as Row[])[0].approvalCycleSeq,
      }
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
        }),
      ])).toMatchObject({ status: "invalid" })
      const stale = await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          snapshotAttestationId: randomUUID(),
          approvalCycleSeq: currentIds.approvalCycleSeq,
        }),
      ])
      expect(stale).toMatchObject({ status: "denied", reason: "snapshot", live: false })
      const replayId = randomUUID()
      const accepted = await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, replayId, JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...currentIds,
          comment: "Looks right after the new number.",
        }),
      ])
      expect(accepted).toMatchObject({ status: "ok", decision: "accepted", live: false, forwardingVerified: false })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, replayId, JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...currentIds,
          comment: "Looks right after the new number.",
        }),
      ])).toEqual(accepted)
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...currentIds,
        }),
      ])).toMatchObject({ status: "ok", decision: "accepted", alreadyRecorded: true, live: false })
      const after = await serviceRow(high)
      expect(after.state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect(after.confirmed).toBeTruthy()
      expect(after.live).toBeNull()
      expect(await rows<{ count: number; versions: number }>(
        `select count(*)::int as count, count(distinct configuration_version)::int as versions
         from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2 and decision = 'accepted'`,
        [armed.prepared.subscription, high],
      )).toEqual([{ count: 2, versions: 1 }])
      expect(await rows<{ id: string }>(
        `select id::text as id from admin_private.commercial_receptionist_acceptances where id = $1`,
        [historical[0].id],
      )).toEqual([{ id: historical[0].id }])
      const current = await projection(armed.prepared.subscription)
      expect(current).toMatchObject({
        acceptedCount: 1,
        awaitingCount: 0,
        readyForTelephoneVerification: true,
      })
      expect(await rpc<Row>("admin_commercial_activation_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, (await versions(armed.prepared.subscription)).subscription_version,
      ])).toMatchObject({ status: "closed", reason: "live_activation_closed", live: false })
      expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(high)).live).toBeNull()
      const notices = await rows<{ count: number }>(
        `select count(*)::int as count from public.communications
         where commercial_subscription_id = $1 and template_key = 'SETUP_RECEPTIONIST_REVIEW'`,
        [armed.prepared.subscription],
      )
      expect(await demonstrate(armed, high, "request_approval", 3)).toMatchObject({ status: "ok", demonstrationStatus: "approval_requested" })
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from public.communications
         where commercial_subscription_id = $1 and template_key = 'SETUP_RECEPTIONIST_REVIEW'`,
        [armed.prepared.subscription],
      )).toEqual(notices)
    })

    it("requires a new approval after a newly published snapshot on the same configuration version", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8803")
      const reference = await referenceOf(armed.prepared.subscription)
      const before = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
      const previousAttestation = (before.locations as Row[])[0].snapshotAttestationId
      expect(previousAttestation).toEqual(expect.any(String))
      const current = await versions(armed.prepared.subscription)
      expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
        JSON.stringify(snapshotPayload(high, "Warm and brief")),
      ])).toMatchObject({ status: "ok", live: false })
      expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
      expect((await serviceRow(high)).confirmed).toBeNull()
      const reopened = await projection(armed.prepared.subscription)
      expect(reopened).toMatchObject({
        acceptedCount: 0,
        awaitingCount: 1,
        readyForTelephoneVerification: false,
      })
      const review = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
      expect((review.locations as Row[])[0].snapshotAttestationId).not.toBe(previousAttestation)
      expect(((review.locations as Row[])[0].snapshot as Row).personality).toBe("Warm and brief")
      const currentIds = {
        snapshotAttestationId: (review.locations as Row[])[0].snapshotAttestationId,
        approvalCycleSeq: (review.locations as Row[])[0].approvalCycleSeq,
      }
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          snapshotAttestationId: previousAttestation,
          approvalCycleSeq: currentIds.approvalCycleSeq,
        }),
      ])).toMatchObject({ status: "denied", reason: "snapshot", live: false })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 99, decision: "accepted",
          ...currentIds,
        }),
      ])).toMatchObject({ status: "denied", reason: "setup" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...currentIds,
        }),
      ])).toMatchObject({ status: "ok", decision: "accepted", live: false })
      expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(high)).live).toBeNull()
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2 and configuration_version = 1`,
        [armed.prepared.subscription, high],
      )).toEqual([{ count: 2 }])
    })

    it("waits for every location after one location is released and reapproved", async () => {
      const armed = await ready([high, dock])
      expect(await allocate(armed, high, { agentRef: "agent-0021", e164: "+441632968821" })).toMatchObject({ status: "success" })
      expect(await allocate(armed, dock, { agentRef: "agent-0022", e164: "+441632968822" })).toMatchObject({ status: "success" })
      expect(await instruct(armed, high, { status: "SHARED" })).toMatchObject({ status: "success" })
      expect(await instruct(armed, dock, { status: "SHARED" })).toMatchObject({ status: "success" })
      await simulateProviderCreatedTest(armed.prepared.subscription, high, "callrx8821")
      await simulateProviderCreatedTest(armed.prepared.subscription, dock, "callrx8822", { agentRef: "agent-0022" })
      expect(await verify(armed, high, { evidence: { callId: "callrx8821" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
      expect(await verify(armed, dock, { evidence: { callId: "callrx8822", agentId: "agent-0022" } })).toMatchObject({ evidenceOutcome: "VERIFIED_PASSED" })
      for (const location of [high, dock]) {
        expect(await demonstrate(armed, location, "arrange", 0)).toMatchObject({ status: "ok" })
        expect(await demonstrate(armed, location, "complete", 1)).toMatchObject({ status: "ok" })
        expect(await demonstrate(armed, location, "request_approval", 2)).toMatchObject({ status: "ok" })
        const current = await versions(armed.prepared.subscription)
        expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
          adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
          JSON.stringify(snapshotPayload(location)),
        ])).toMatchObject({ status: "ok" })
      }
      const reference = await referenceOf(armed.prepared.subscription)
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...(await cycleFields(session, reference, high)),
        }),
      ])).toMatchObject({ status: "ok" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: dock, configurationVersion: 1, decision: "accepted",
          ...(await cycleFields(session, reference, dock)),
        }),
      ])).toMatchObject({ status: "ok" })
      expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(dock)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect(await releaseNumber(armed, high)).toMatchObject({ status: "success", provisionState: "NUMBER_REQUIRED" })
      expect((await serviceRow(dock)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      await restageNumber(armed, high, {
        e164: "+441632968823",
        callId: "callrx8823",
        agentRef: "agent-0021",
        allocationRef: "evidence-rx-8823",
      })
      const split = await projection(armed.prepared.subscription)
      expect(split).toMatchObject({
        acceptedCount: 1,
        awaitingCount: 1,
        readyForTelephoneVerification: false,
      })
      expect((split.locations as Row[]).find(row => row.locationId === high)?.acceptanceStatus).toBe("awaiting")
      expect((split.locations as Row[]).find(row => row.locationId === dock)?.acceptanceStatus).toBe("accepted")
      expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
      expect((await serviceRow(dock)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...(await cycleFields(session, reference, high)),
        }),
      ])).toMatchObject({ status: "ok" })
      expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(dock)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(high)).live).toBeNull()
      expect((await projection(armed.prepared.subscription)).readyForTelephoneVerification).toBe(true)
    })

    it("rejects cross-tenant reapproval and keeps change requests available", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8804")
      const reference = await referenceOf(armed.prepared.subscription)
      expect(await releaseNumber(armed, high)).toMatchObject({ status: "success" })
      await restageNumber(armed, high, {
        e164: "+441632968805",
        callId: "callrx8805",
        agentRef: "agent-0021",
        allocationRef: "evidence-rx-8805",
      })
      const blakeSession = await portalSession("blake.begin@example.com", blakeAuth)
      expect(await rpc<Row>("customer_portal_receptionist_review_v1", [blakeSession, reference])).toMatchObject({ status: "unavailable" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        blakeSession, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          snapshotAttestationId: randomUUID(), approvalCycleSeq: 1,
        }),
      ])).toMatchObject({ status: "unavailable" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "changes_requested",
          comment: "Please shorten the greeting.",
          ...(await cycleFields(session, reference, high)),
        }),
      ])).toMatchObject({ status: "ok", decision: "changes_requested", live: false })
      expect((await serviceRow(high)).state).toBe("AWAITING_CONFIRMATION")
      expect((await serviceRow(high)).confirmed).toBeNull()
      expect((await serviceRow(high)).live).toBeNull()
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2`,
        [armed.prepared.subscription, high],
      )).toEqual([{ count: 2 }])
    })

    it("rejects an omitted or stale cycle after number reassignment when the snapshot is unchanged", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8806")
      const reference = await referenceOf(armed.prepared.subscription)
      const before = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
      const previousAttestation = (before.locations as Row[])[0].snapshotAttestationId
      const previousCycle = (before.locations as Row[])[0].approvalCycleSeq
      expect(previousAttestation).toEqual(expect.any(String))
      expect(Number(previousCycle)).toBeGreaterThan(0)
      expect(await releaseNumber(armed, high)).toMatchObject({ status: "success" })
      await restageNumber(armed, high, {
        e164: "+441632968806",
        callId: "callrx8807",
        agentRef: "agent-0021",
        allocationRef: "evidence-rx-8807",
      })
      const review = await rpc<Row>("customer_portal_receptionist_review_v1", [session, reference])
      const currentIds = {
        snapshotAttestationId: (review.locations as Row[])[0].snapshotAttestationId,
        approvalCycleSeq: (review.locations as Row[])[0].approvalCycleSeq,
      }
      expect(currentIds.snapshotAttestationId).toBe(previousAttestation)
      expect(Number(currentIds.approvalCycleSeq)).not.toBe(Number(previousCycle))
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
        }),
      ])).toMatchObject({ status: "invalid" })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          snapshotAttestationId: previousAttestation,
          approvalCycleSeq: previousCycle,
        }),
      ])).toMatchObject({ status: "denied", reason: "cycle", live: false })
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...currentIds,
        }),
      ])).toMatchObject({ status: "ok", decision: "accepted", live: false })
      expect((await serviceRow(high)).state).toBe("READY_FOR_PROVIDER_VERIFICATION")
      expect((await serviceRow(high)).live).toBeNull()
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2 and decision = 'accepted'`,
        [armed.prepared.subscription, high],
      )).toEqual([{ count: 2 }])
    })

    it("rejects acceptance when later QA evidence failed for the same configuration version", async () => {
      const armed = await passed(high, "agent-0021", "callrx8808")
      expect(await demonstrate(armed, high, "arrange", 0)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, high, "complete", 1)).toMatchObject({ status: "ok" })
      expect(await demonstrate(armed, high, "request_approval", 2)).toMatchObject({ status: "ok" })
      const current = await versions(armed.prepared.subscription)
      expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, current.subscription_version,
        JSON.stringify(snapshotPayload(high)),
      ])).toMatchObject({ status: "ok" })
      expect((await projection(armed.prepared.subscription)).locations as Row[]).toEqual([
        expect.objectContaining({ internalQa: "passed", acceptanceStatus: "awaiting" }),
      ])
      await db.query(
        `insert into admin_private.commercial_agent_test_evidence (
           subscription_id, customer_id, business_id, entitlement_id, location_id,
           configuration_id, configuration_version, environment, agent_ref,
           allocation_id, allocation_version, instruction_id, instruction_version,
           provider_call_id, test_scope, outcome, provider_status, qa, verified_at, verifier_id,
           evidence_source, attestation, request_id, version
         )
         select subscription_id, customer_id, business_id, entitlement_id, location_id,
           configuration_id, configuration_version, environment, agent_ref,
           allocation_id, allocation_version, instruction_id, instruction_version,
           'callrx8808fail', test_scope, 'VERIFIED_FAILED', provider_status, qa, now(), verifier_id,
           evidence_source, attestation, gen_random_uuid(), version + 1
         from admin_private.commercial_agent_test_evidence
         where subscription_id = $1 and location_id = $2
         order by version desc
         limit 1`,
        [armed.prepared.subscription, high],
      )
      expect((await projection(armed.prepared.subscription)).locations as Row[]).toEqual([
        expect.objectContaining({ internalQa: "needed", acceptanceStatus: "awaiting" }),
      ])
      const reference = await referenceOf(armed.prepared.subscription)
      expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
        session, randomUUID(), JSON.stringify({
          reference, locationId: high, configurationVersion: 1, decision: "accepted",
          ...(await cycleFields(session, reference, high)),
        }),
      ])).toMatchObject({ status: "denied", reason: "setup" })
      expect(await rows<{ outcome: string }>(
        `select outcome from admin_private.commercial_agent_test_evidence
         where subscription_id = $1 and location_id = $2 order by version`,
        [armed.prepared.subscription, high],
      )).toEqual([{ outcome: "VERIFIED_PASSED" }, { outcome: "VERIFIED_FAILED" }])
      expect((await serviceRow(high)).confirmed).toBeNull()
      expect((await serviceRow(high)).live).toBeNull()
    })

    it("does not let historical acceptance satisfy current connection, telephone, settings, or revision gates", async () => {
      const armed = await acceptCurrent(high, "agent-0021", "callrx8809")
      const reference = await referenceOf(armed.prepared.subscription)
      const current = await versions(armed.prepared.subscription)
      expect(await connect(armed.prepared.subscription, current.subscription_version, {
        locationId: high, configurationVersion: 1, verificationVersion: 0, operation: "confirm_forwarding",
      })).toMatchObject({ status: "ok" })
      const selector = await locationSelector(high)
      const settingsBefore = await rpc<Row>("customer_portal_telloya_settings_v1", [session, selector, "dev"])
      expect(settingsBefore.status).toBe("ready")
      expect((settingsBefore.settings as Row).published).toEqual(expect.any(Object))
      expect(await releaseNumber(armed, high)).toMatchObject({ status: "success" })
      await restageNumber(armed, high, {
        e164: "+441632968810",
        callId: "callrx8810",
        agentRef: "agent-0021",
        allocationRef: "evidence-rx-8810",
      })
      const later = await versions(armed.prepared.subscription)
      expect(await connect(armed.prepared.subscription, later.subscription_version, {
        locationId: high, configurationVersion: 1, verificationVersion: 0, operation: "confirm_forwarding",
      })).toMatchObject({ status: "denied", reason: "setup", live: false })
      expect(await rpc<Row>("admin_commercial_open_telephone_test_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, later.subscription_version,
        JSON.stringify({ locationId: high, approvedCaller: "+447700900111", intent: "direct", authorizeDirectTest: true }),
      ])).toMatchObject({ status: "denied", reason: "acceptance", live: false, callPlaced: false })
      const settingsAfter = await rpc<Row>("customer_portal_telloya_settings_v1", [session, selector, "dev"])
      expect(settingsAfter.status).toBe("ready")
      expect((settingsAfter.settings as Row).published).toBeNull()
      const place = ((await projection(armed.prepared.subscription)).locations as Row[])[0]
      expect(await rpc<Row>("admin_commercial_revise_published_configuration_v1", [
        adminToken, randomUUID(), armed.prepared.subscription, later.subscription_version,
        JSON.stringify({
          locationId: high,
          configurationVersion: 1,
          provisionVersion: place.provisionVersion,
          agentRef: "agent-0021",
          revision: "rev-stale-01",
          attestation: "I published this revised receptionist in the provider console.",
          staffConfirmed: true,
        }),
      ])).toMatchObject({ status: "denied", reason: "setup" })
      expect(await rows<{ count: number }>(
        `select count(*)::int as count from admin_private.commercial_receptionist_acceptances
         where subscription_id = $1 and location_id = $2 and decision = 'accepted'`,
        [armed.prepared.subscription, high],
      )).toEqual([{ count: 1 }])
      expect((await serviceRow(high)).live).toBeNull()
    })
  })
})

describe("connection preparation draft and record", () => {
  const allocated = "+441632960811"
  const business = "+441242555010"

  async function save(subscription: string, payload: Record<string, unknown>, request = randomUUID()) {
    const current = await versions(subscription)
    return rpc<Row>("admin_commercial_save_connection_preparation_v1", [
      adminToken,
      request,
      subscription,
      current.subscription_version,
      JSON.stringify(payload),
    ])
  }

  async function readDraft(subscription: string) {
    return rpc<Row>("admin_commercial_read_connection_preparation_draft_v1", [adminToken, subscription, high, 1])
  }

  function draftPayload(extra: Record<string, unknown> = {}) {
    return {
      mode: "draft",
      locationId: high,
      configurationVersion: 1,
      draftVersion: null,
      carrierName: "EE",
      customerTelephone: business,
      lineType: "mobile",
      activationText: "Turn it on.",
      restorationText: "Switch it off.",
      ...extra,
    }
  }

  function recordPayload(extra: Record<string, unknown> = {}) {
    return {
      mode: "record",
      locationId: high,
      configurationVersion: 1,
      carrierName: "EE",
      customerTelephone: business,
      lineType: "mobile",
      activationText: "Turn it on.",
      restorationText: "Switch it off.",
      provider: "twilio",
      planStanding: "confirmed",
      providerConfirmed: true,
      restorationConfirmed: true,
      revertRecorded: true,
      ...extra,
    }
  }

  async function readyToRecord(subscription: string) {
    await db.query(
      `update public.service_provisions
       set state = 'READY_FOR_PROVIDER_VERIFICATION', live_at = null
       where location_id = $1`,
      [high],
    )
    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
         subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
       )
       select id, customer_id, business_id, $2, 1, 'accepted', gen_random_uuid()
       from public.commercial_subscriptions
       where id = $1
         and not exists (
           select 1
           from admin_private.current_receptionist_acceptance_v1(id, $2, 1)
         )`,
      [subscription, high],
    )
  }

  it("saves, updates, reads and clears a draft without releasing the number", async () => {
    const armed = await shared(high, allocated)
    const subscription = armed.prepared.subscription
    const request = randomUUID()
    const created = await save(subscription, draftPayload(), request)
    expect(created).toMatchObject({ status: "ok", mode: "draft", found: true, draftVersion: 1, live: false, forwardingVerified: false })
    expect(await save(subscription, draftPayload(), request)).toEqual(created)
    const changed = await save(subscription, draftPayload({ customerTelephone: "+441242555011" }), randomUUID())
    expect(changed).toMatchObject({ status: "conflict", reason: "draft", live: false, forwardingVerified: false })
    const updated = await save(subscription, draftPayload({ draftVersion: 1, customerTelephone: "+441242555011" }))
    expect(updated).toMatchObject({ status: "ok", draftVersion: 2, live: false, forwardingVerified: false })
    const cleared = await save(subscription, draftPayload({
      draftVersion: 2,
      carrierName: "",
      customerTelephone: "",
      lineType: "",
      activationText: "",
      restorationText: "",
    }))
    expect(cleared).toMatchObject({
      status: "ok",
      found: true,
      draftVersion: 3,
      draft: { carrierName: null, businessNumber: null, lineType: null, activationText: null, restorationText: null },
      live: false,
      forwardingVerified: false,
    })
    expect(await readDraft(subscription)).toMatchObject({
      status: "ok",
      found: true,
      draftVersion: 3,
      draft: { carrierName: null, businessNumber: null },
      live: false,
      forwardingVerified: false,
    })
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_connection_test_releases")).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>("select count(*)::int as count from public.service_provisions where state = 'LIVE' or live_at is not null")).toEqual([{ count: 0 }])
  })

  it("rejects a missing mode, a bad type, another location and a stale configuration", async () => {
    const armed = await shared(high, allocated)
    const subscription = armed.prepared.subscription
    const before = await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_connection_preparation_drafts")
    expect(await save(subscription, draftPayload({ mode: null }))).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    expect(await save(subscription, { ...draftPayload(), mode: undefined, locationId: 12 })).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    expect(await save(subscription, draftPayload({ configurationVersion: true }))).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    expect(await save(subscription, draftPayload({ locationId: dock }))).toMatchObject({ status: "denied", live: false, forwardingVerified: false })
    expect(await save(subscription, draftPayload({ configurationVersion: 9 }))).toMatchObject({ status: "conflict", reason: "version", live: false, forwardingVerified: false })
    expect(await rpc<Row>("admin_commercial_save_connection_preparation_v1", [
      "b".repeat(64),
      randomUUID(),
      subscription,
      (await versions(subscription)).subscription_version,
      JSON.stringify(draftPayload()),
    ])).toMatchObject({ status: "unauthorized", live: false, forwardingVerified: false })
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_connection_preparation_drafts")).toEqual(before)
    expect(await readDraft(subscription)).toMatchObject({ status: "ok", found: false, draftVersion: null, draft: null, forwardingVerified: false })
  })

  it("records a short restoration for the current instruction and still refuses release", async () => {
    const armed = await shared(high, allocated)
    const subscription = armed.prepared.subscription
    await readyToRecord(subscription)
    expect(await save(subscription, recordPayload({ providerConfirmed: "true", restorationConfirmed: true, revertRecorded: true }))).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({ providerConfirmed: true, restorationConfirmed: false, revertRecorded: true }))).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({ planStanding: "unknown" }))).toMatchObject({ status: "invalid", live: false, forwardingVerified: false })
    const before = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_forwarding_instructions where subscription_id = $1 and location_id = $2",
      [subscription, high],
    )
    const recorded = await save(subscription, recordPayload())
    expect(recorded).toMatchObject({ status: "ok", mode: "record", live: false, forwardingVerified: false })
    const requestId = randomUUID()
    const again = await save(subscription, recordPayload(), requestId)
    expect(again).toMatchObject({ status: "ok", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload(), requestId)).toEqual(again)
    expect(again.instructionVersion).not.toBe(recorded.instructionVersion)
    const stored = await rows<{ instruction_text: string; configuration_version: number; allocation_id: string; allocation_version: number; carrier_name: string; customer_telephone: string }>(
      `select instruction_text, configuration_version, allocation_id::text, allocation_version, carrier_name, customer_telephone
       from admin_private.commercial_forwarding_instructions
       where subscription_id = $1 and location_id = $2
       order by version desc
       limit 1`,
      [subscription, high],
    )
    expect(stored[0].instruction_text).toContain("Switch it off.")
    expect(stored[0].instruction_text).not.toContain("To turn forwarding off:")
    expect(stored[0].customer_telephone).toBe(business)
    expect(stored[0].carrier_name).toBe("EE")
    expect(stored[0].configuration_version).toBe(1)
    const currentAllocation = await rows<{ id: string; version: number }>(
      `select id::text, version
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2 and configuration_version = 1
       order by version desc
       limit 1`,
      [subscription, high],
    )
    expect(stored[0].allocation_id).toBe(currentAllocation[0].id)
    expect(stored[0].allocation_version).toBe(currentAllocation[0].version)
    const preparation = await rows<{ instruction_version: number; business_e164: string }>(
      `select instruction_version, business_e164
       from admin_private.commercial_connection_preparations
       where subscription_id = $1 and location_id = $2
       order by instruction_version desc
       limit 1`,
      [subscription, high],
    )
    expect(preparation[0].business_e164).toBe(business)
    expect(preparation[0].instruction_version).toBe(again.instructionVersion)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_forwarding_instructions where subscription_id = $1 and location_id = $2",
      [subscription, high],
    )).toEqual([{ count: before[0].count + 2 }])
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken,
      randomUUID(),
      subscription,
      (await versions(subscription)).subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", live: false, forwardingVerified: false })
    expect(await rows<{ count: number }>("select count(*)::int as count from admin_private.commercial_connection_test_releases where subscription_id = $1", [subscription])).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>("select count(*)::int as count from public.service_provisions where location_id = $1 and (state = 'LIVE' or live_at is not null)", [high])).toEqual([{ count: 0 }])

    await db.query(
      `insert into admin_private.commercial_location_allocations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version + 1, provider, environment,
         agent_ref, provider_revision, e164, 'stale-preparation-allocation', verification_basis, attestation,
         recorded_by, $3
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2
       order by version desc
       limit 1`,
      [subscription, high, randomUUID()],
    )
    const afterDecoy = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_forwarding_instructions where subscription_id = $1",
      [subscription],
    )
    expect(await save(subscription, recordPayload())).toMatchObject({ status: "denied", reason: "setup", live: false, forwardingVerified: false })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_forwarding_instructions where subscription_id = $1",
      [subscription],
    )).toEqual(afterDecoy)
  })

  it("shares a guide for any provider, then releases only an attested catalogue service", async () => {
    const armed = await shared(high, allocated)
    const subscription = armed.prepared.subscription
    const agentRef = (await rows<{ agent_ref: string }>(
      `select agent_ref from admin_private.commercial_location_allocations where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
      [subscription, high],
    ))[0].agent_ref
    await simulateProviderCreatedTest(subscription, high, "call5b833811")
    expect(await verify(armed, high, { evidence: { callId: "call5b833811", agentId: agentRef } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
    })
    await readyToRecord(subscription)
    const reference = (await rows<{ public_ref: string }>(`select public_ref from public.commercial_subscriptions where id = $1`, [subscription]))[0].public_ref
    const shareRequest = randomUUID()
    const sharedGuide = await save(subscription, {
      mode: "share",
      locationId: high,
      configurationVersion: 1,
      carrierName: "EE",
      customerTelephone: business,
      lineType: "mobile",
      catalogueSlug: "ee",
      serviceName: "Pay monthly",
    }, shareRequest)
    expect(sharedGuide).toMatchObject({ status: "ok", mode: "share", released: false, live: false, forwardingVerified: false })
    expect(await save(subscription, {
      mode: "share",
      locationId: high,
      configurationVersion: 1,
      carrierName: "EE",
      customerTelephone: business,
      lineType: "mobile",
      catalogueSlug: "ee",
      serviceName: "Pay monthly",
    }, shareRequest)).toEqual(sharedGuide)
    const guideText = await rows<{ instruction_text: string; evidence_basis: string }>(
      `select instruction.instruction_text, preparation.evidence_basis
       from admin_private.commercial_forwarding_instructions instruction
       join admin_private.commercial_connection_preparations preparation
         on preparation.subscription_id = instruction.subscription_id
        and preparation.location_id = instruction.location_id
        and preparation.instruction_version = instruction.version
       where instruction.subscription_id = $1 and instruction.location_id = $2
       order by instruction.version desc
       limit 1`,
      [subscription, high],
    )
    expect(guideText[0].evidence_basis).toBe("guide")
    expect(guideText[0].instruction_text).not.toContain(allocated)
    expect(guideText[0].instruction_text).not.toMatch(/forward unanswered calls/i)
    const seenGuide = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((seenGuide.locations as Row[])[0]).toMatchObject({
      stage: "ready", guideShared: true, e164: null, releaseId: null, carrierName: "EE", verified: false, live: false,
    })
    const guideHandover = await rpc<Row>("customer_portal_setup_handover_v1", [session])
    expect(JSON.stringify(guideHandover)).not.toContain(allocated)
    const parsedGuide = parseSetupHandover(guideHandover)
    expect(parsedGuide?.[0].financialStatus).toBe("verified")
    expect(parsedGuide?.[0].serviceForwarding?.locations[0]).toMatchObject({
      connectionEvidence: "guide",
      e164: null,
    })
    expect(JSON.stringify(parsedGuide)).not.toContain(allocated)
    const confirmGuide = randomUUID()
    const guideConfirmed = await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, confirmGuide,
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        guideConfirmation: true, originalSettingsKept: true, restorationKnown: true,
      }),
    ])
    expect(guideConfirmed).toMatchObject({ status: "ok", verificationStatus: "guide_acknowledged", forwardingVerified: false, live: false })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_verifications where subscription_id = $1 and status = 'forwarding_confirmed'",
      [subscription],
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_events where subscription_id = $1 and operation = 'confirm_forwarding'",
      [subscription],
    )).toEqual([{ count: 0 }])
    const acknowledgedHandover = parseSetupHandover(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(acknowledgedHandover?.[0].serviceForwarding?.locations[0]).toMatchObject({
      connectionEvidence: "guide",
      e164: null,
    })
    expect(JSON.stringify(acknowledgedHandover)).not.toContain(allocated)
    expect(await rows<{ operation: string; instruction_version: number }>(
      `select operation, instruction_version
       from admin_private.commercial_connection_events
       where subscription_id = $1 and location_id = $2
       order by id desc
       limit 1`,
      [subscription, high],
    )).toEqual([{ operation: "acknowledge_guide", instruction_version: sharedGuide.instructionVersion }])
    const acknowledged = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((acknowledged.locations as Row[])[0]).toMatchObject({
      stage: "ready", guideAcknowledged: false, guideShared: true, customerConfirmed: false, e164: null, releaseId: null,
    })
    const adminAcknowledged = (await rows<{ value: Row }>(`select admin_private.commercial_connection_projection_v1($1) as value`, [subscription]))[0].value
    expect((adminAcknowledged.locations as Row[])[0]).toMatchObject({
      guideAcknowledged: true, verificationStatus: "pending", releaseId: null,
    })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, confirmGuide,
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        guideConfirmation: true, originalSettingsKept: true, restorationKnown: true,
      }),
    ])).toEqual(guideConfirmed)
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, randomUUID(),
      JSON.stringify({ operation: "withdraw", reference, locationId: high, configurationVersion: 1, guideConfirmation: true }),
    ])).toMatchObject({ status: "ok", verificationStatus: "guide_withdrawn", forwardingVerified: false, live: false })
    const afterGuide = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((afterGuide.locations as Row[])[0]).toMatchObject({
      guideShared: true, guideAcknowledged: false, e164: null, releaseId: null, customerConfirmed: false, stage: "ready",
    })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_verifications where subscription_id = $1 and status = 'forwarding_confirmed'",
      [subscription],
    )).toEqual([{ count: 0 }])
    expect(await save(subscription, recordPayload({ evidenceBasis: "assisted", send: "true" }))).toMatchObject({
      status: "denied", reason: "operation", live: false, forwardingVerified: false,
    })
    expect(await save(subscription, recordPayload({
      evidenceBasis: "catalogue", catalogueSlug: "ee", serviceName: "Pay monthly", accountAttested: true,
    }))).toMatchObject({ status: "denied", reason: "assistance", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({
      carrierName: "BT Business", lineType: "voip", evidenceBasis: "catalogue",
      catalogueSlug: "bt-business", serviceName: "Traditional business phone line",
    }))).toMatchObject({ status: "denied", reason: "attestation", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({
      carrierName: "Vodafone", lineType: "mobile", evidenceBasis: "catalogue",
      catalogueSlug: "vodafone", serviceName: "Pay monthly", accountAttested: true,
    }))).toMatchObject({ status: "denied", reason: "assistance", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({
      carrierName: "EE", lineType: "landline", evidenceBasis: "catalogue",
      catalogueSlug: "bt-business", serviceName: "Traditional business phone line", accountAttested: true,
    }))).toMatchObject({ status: "denied", reason: "carrier", live: false, forwardingVerified: false })
    expect(await save(subscription, recordPayload({
      carrierName: "BT Business", lineType: "voip", evidenceBasis: "catalogue",
      catalogueSlug: "bt-business", serviceName: "Traditional business phone line", accountAttested: true,
    }))).toMatchObject({ status: "invalid", field: "lineType", reason: "mismatch", live: false, forwardingVerified: false })
    const recorded = await save(subscription, recordPayload({
      carrierName: "BT Business", lineType: "landline", evidenceBasis: "catalogue",
      catalogueSlug: "bt-business", serviceName: "Traditional business phone line", accountAttested: true,
    }))
    expect(recorded).toMatchObject({ status: "ok", mode: "record", live: false, forwardingVerified: false })
    expect(recorded.released).toBeUndefined()
    const catalogue = await rows<{ instruction_text: string; line_type: string; evidence_basis: string }>(
      `select instruction.instruction_text, preparation.line_type, preparation.evidence_basis
       from admin_private.commercial_forwarding_instructions instruction
       join admin_private.commercial_connection_preparations preparation
         on preparation.subscription_id = instruction.subscription_id
        and preparation.location_id = instruction.location_id
        and preparation.instruction_version = instruction.version
       where instruction.subscription_id = $1 and instruction.location_id = $2
       order by instruction.version desc limit 1`,
      [subscription, high],
    )
    expect(catalogue[0].evidence_basis).toBe("catalogue")
    expect(catalogue[0].line_type).toBe("landline")
    expect(catalogue[0].instruction_text).toContain(`*61*${allocated}#`)
    expect(catalogue[0].instruction_text).not.toMatch(/Digital Voice|Call Director|test call/i)
    const hidden = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((hidden.locations as Row[])[0]).toMatchObject({ e164: null, releaseId: null, live: false })
    const current = await versions(subscription)
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", reason: "provider_admission_unverified", live: false, forwardingVerified: false })
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 9 }),
    ])).toMatchObject({ status: "denied", reason: "not_ready", live: false, forwardingVerified: false })
    await db.query(
      `insert into admin_private.commercial_telephone_provider_configurations(
         environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
         inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
         webhook_url, provider_read, source, status, approved_by, request_id
       ) values (
         'dev', $1, $4, 0, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
         'https://example.test/api/webhooks/retell', '{}'::jsonb, 'provider_api_read', 'current', $2, $3
       )`,
      [allocated, adminUser, randomUUID(), agentRef],
    )
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", reason: "route_isolation", live: false, forwardingVerified: false })
    await db.query(
      `update admin_private.commercial_telephone_provider_configurations
       set provider_read = jsonb_build_object(
         'phone_number', e164,
         'phone_number_type', 'custom',
         'inbound_webhook_url', webhook_url,
         'inbound_fallback_enabled', false
       )
       where e164 = $1 and revoked_at is null`,
      [allocated],
    )
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "denied", reason: "test_line", live: false, forwardingVerified: false })
    await db.query(
      `insert into admin_private.telloya_controlled_test_lines(
         environment, subscription_id, location_id, business_id, e164, basis, recorded_by
       )
       select 'dev', id, $2, business_id, $3, 'operator_owned_test_line', $4
       from public.commercial_subscriptions where id = $1`,
      [subscription, high, business, adminUser],
    )
    await db.query(
      `update admin_private.commercial_connection_preparations
       set provider = 'custom'
       where subscription_id = $1 and location_id = $2 and provider = 'unconfirmed'`,
      [subscription, high],
    )
    const releaseRequest = randomUUID()
    const released = await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, releaseRequest, subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])
    expect(released).toMatchObject({ status: "ok", alreadyRecorded: false, live: false, forwardingVerified: false })
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, releaseRequest, subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toEqual(released)
    expect(await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])).toMatchObject({ status: "ok", alreadyRecorded: true, releaseId: released.releaseId, live: false, forwardingVerified: false })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_test_releases where subscription_id = $1",
      [subscription],
    )).toEqual([{ count: 1 }])
    const visible = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((visible.locations as Row[])[0]).toMatchObject({
      stage: "ready", e164: allocated, releaseId: released.releaseId, guideShared: false, verified: false, live: false,
    })
    const releasedHandover = await rpc<Row>("customer_portal_setup_handover_v1", [session])
    expect(JSON.stringify(releasedHandover)).toContain(allocated)
    const parsedReleased = parseSetupHandover(releasedHandover)
    expect(parsedReleased?.[0].serviceForwarding?.locations[0]).toMatchObject({
      connectionEvidence: "released",
      e164: allocated,
    })
    expect(JSON.stringify(parsedReleased)).not.toMatch(/call forwarding verified|receptionist is answering calls|service activated/i)
    await db.exec("SAVEPOINT changed_business_number")
    const currentSession = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, recorded_outcome, recorded_at, request_id
      )
      select release.subscription_id, release.customer_id, release.business_id, release.location_id, release.id,
        release.configuration_version, release.instruction_version, instruction.customer_telephone, release.e164, $2,
        '+447700900111', 'dev', 'recorded', now() + interval '30 minutes', 'passed', now(), gen_random_uuid()
      from admin_private.commercial_connection_test_releases release
      join admin_private.commercial_forwarding_instructions instruction on instruction.id = release.instruction_id
      where release.id = $1
      returning id`,
      [released.releaseId, agentRef],
    ))[0]
    await db.query(
      `insert into public.telloya_voice_leads(
        environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
        finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
      )
      select environment, business_id, location_id, 'call_current_business_number',
        'Forwarded test for the current business number.', false, 'completed',
        true, 'analysis', 18, 'user_hangup', false, now(), 'controlled_telephone_test'
      from admin_private.commercial_telephone_test_sessions where id = $1`,
      [currentSession.id],
    )
    await db.query(
      `insert into admin_private.commercial_telephone_test_call_refs(
        environment, provider_call_id, session_id, from_number, forwarded_from, forwarding_source, accepted
      )
      select environment, 'call_current_business_number', id, approved_caller_e164, business_e164, 'provider_sip_header', true
      from admin_private.commercial_telephone_test_sessions where id = $1`,
      [currentSession.id],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0].checkStatus).toBe("verified")
    expect((await rows<{ value: Row }>(
      "select admin_private.connection_call_evidence_v1($1, $2, 'call_current_business_number') as value",
      [subscription, high],
    ))[0].value.forwardingProven).toBe(true)
    await db.query(
      `insert into admin_private.commercial_forwarding_instructions(
        subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        allocation_id, allocation_version, configuration_version, preference_version, version,
        e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
        instruction_text, instruction_revision, status, shared_at,
        verification_basis, attestation, recorded_by, request_id
      )
      select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
        allocation_id, allocation_version, configuration_version, preference_version, version + 1,
        e164, forwarding_mode, carrier_known, carrier_name, '+441242555099',
        instruction_text, instruction_revision, status, now(),
        verification_basis, attestation, recorded_by, gen_random_uuid()
      from admin_private.commercial_forwarding_instructions
      where subscription_id = $1 and location_id = $2 and status = 'SHARED'
      order by version desc
      limit 1`,
      [subscription, high],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0].checkStatus).not.toBe("verified")
    expect(JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))).not.toContain(allocated)
    expect((await rows<{ value: Row }>(
      "select admin_private.connection_call_evidence_v1($1, $2, 'call_current_business_number') as value",
      [subscription, high],
    ))[0].value.forwardingProven).toBe(false)
    await db.exec("ROLLBACK TO SAVEPOINT changed_business_number")
    await db.exec("RELEASE SAVEPOINT changed_business_number")
    await db.query(
      `update admin_private.commercial_connection_test_readiness
       set expires_at = null
       where subscription_id = $1 and location_id = $2`,
      [subscription, high],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0]).toMatchObject({
      e164: null, releaseId: null,
    })
    expect(JSON.stringify(await rpc<Row>("customer_portal_setup_handover_v1", [session]))).not.toContain(allocated)
    await db.query(
      `update admin_private.commercial_connection_test_readiness
       set expires_at = pg_catalog.now() - interval '1 minute'
       where subscription_id = $1 and location_id = $2`,
      [subscription, high],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0]).toMatchObject({
      e164: null,
    })
    await db.query(
      `update admin_private.commercial_connection_test_readiness
       set expires_at = pg_catalog.now() + interval '2 hours'
       where subscription_id = $1 and location_id = $2`,
      [subscription, high],
    )
    const confirmRelease = randomUUID()
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, confirmRelease,
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        releaseId: released.releaseId, originalSettingsKept: true, restorationKnown: true,
      }),
    ])).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", forwardingVerified: false, live: false })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, randomUUID(),
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        guideConfirmation: true, originalSettingsKept: true, restorationKnown: true,
      }),
    ])).toMatchObject({ status: "denied", reason: "forwarding_recorded", live: false, forwardingVerified: false })
    expect(await rows<{ status: string }>(
      "select status from admin_private.commercial_connection_verifications where subscription_id = $1 and location_id = $2",
      [subscription, high],
    )).toEqual([{ status: "forwarding_confirmed" }])
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, confirmRelease,
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        releaseId: released.releaseId, originalSettingsKept: true, restorationKnown: true,
      }),
    ])).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", forwardingVerified: false, live: false })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, randomUUID(),
      JSON.stringify({ operation: "withdraw", reference, locationId: high, configurationVersion: 1, releaseId: released.releaseId }),
    ])).toMatchObject({ status: "ok", verificationStatus: "withdrawn", forwardingVerified: false, live: false })
    await db.query(
      `insert into admin_private.commercial_location_allocations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version + 1, provider, environment,
         agent_ref, provider_revision, '+441632960449', 'reallocated-after-release', verification_basis, attestation,
         recorded_by, $3
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2
       order by version desc
       limit 1`,
      [subscription, high, randomUUID()],
    )
    expect(((await rpc<Row>("customer_portal_connection_v1", [session, reference])).locations as Row[])[0]).toMatchObject({
      e164: null, releaseId: null,
    })
    await db.query(
      `update admin_private.commercial_telephone_provider_configurations
       set revoked_at = pg_catalog.now()
       where e164 = $1 and revoked_at is null`,
      [allocated],
    )
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_connection_test_readiness
       where subscription_id = $1 and location_id = $2 and revoked_at is null`,
      [subscription, high],
    )).toEqual([{ count: 0 }])
    const hiddenAgain = await rpc<Row>("customer_portal_connection_v1", [session, reference])
    expect((hiddenAgain.locations as Row[])[0]).toMatchObject({ e164: null, releaseId: null, live: false })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_test_releases where subscription_id = $1",
      [subscription],
    )).toEqual([{ count: 1 }])
    expect(await save(subscription, {
      mode: "share", locationId: high, configurationVersion: 9,
      carrierName: "EE", customerTelephone: business, lineType: "mobile",
    })).toMatchObject({ status: "conflict", reason: "version", live: false, forwardingVerified: false })
    expect(await rows<{ count: number }>("select count(*)::int as count from public.service_provisions where location_id = $1 and (state = 'LIVE' or live_at is not null)", [high])).toEqual([{ count: 0 }])
  })

  it("keeps a stale share and a superseded confirmation readable without an unreleased number", async () => {
    const armed = await shared(high, allocated)
    const subscription = armed.prepared.subscription
    const agentRef = (await rows<{ agent_ref: string }>(
      `select agent_ref from admin_private.commercial_location_allocations where subscription_id = $1 and location_id = $2 order by version desc limit 1`,
      [subscription, high],
    ))[0].agent_ref
    await simulateProviderCreatedTest(subscription, high, "call5b833820")
    expect(await verify(armed, high, { evidence: { callId: "call5b833820", agentId: agentRef } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
    })
    await readyToRecord(subscription)
    const reference = (await rows<{ public_ref: string }>(`select public_ref from public.commercial_subscriptions where id = $1`, [subscription]))[0].public_ref
    const sharedGuide = await save(subscription, {
      mode: "share",
      locationId: high,
      configurationVersion: 1,
      carrierName: "EE",
      customerTelephone: business,
      lineType: "mobile",
    })
    expect(sharedGuide).toMatchObject({ status: "ok", mode: "share", released: false, live: false, forwardingVerified: false })
    const guideHandover = parseSetupHandover(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(guideHandover?.[0].serviceForwarding?.locations[0]).toMatchObject({
      status: "shared",
      connectionEvidence: "guide",
      e164: null,
    })
    expect(JSON.stringify(guideHandover)).not.toContain(allocated)

    await db.exec("SAVEPOINT stale_configuration")
    await db.query(
      `insert into admin_private.commercial_location_configurations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, version, business_name, location_name, timezone, opening_hours,
         exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions, callback_windows,
         urgent_rules, direct_contact_rules, special_instructions, voice_presentation, accent, spoken_language,
         additional_languages, pronunciation_notes, provider, environment, agent_ref, provider_revision,
         configuration_fingerprint, chosen_voice, chosen_language, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, version + 1, business_name, location_name, timezone, opening_hours,
         exceptional_hours, out_of_hours, 'Thank you for calling the changed Harbour Bakery.',
         enquiry_details, callback_instructions, callback_windows, urgent_rules, direct_contact_rules,
         special_instructions, voice_presentation, accent, spoken_language, additional_languages, pronunciation_notes,
         provider, environment, agent_ref, provider_revision, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
         chosen_voice, chosen_language, verification_basis, attestation, recorded_by, $3
       from admin_private.commercial_location_configurations
       where subscription_id = $1 and location_id = $2 and version = 1`,
      [subscription, high, randomUUID()],
    )
    const staleConfiguration = parseSetupHandover(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(staleConfiguration, JSON.stringify(staleConfiguration)).not.toBeNull()
    expect(staleConfiguration?.[0].serviceForwarding?.locations[0]).toMatchObject({
      status: "review",
      connectionEvidence: "waiting",
      e164: null,
      instruction: null,
    })
    expect(JSON.stringify(staleConfiguration)).not.toContain(allocated)
    await db.exec("ROLLBACK TO SAVEPOINT stale_configuration")
    await db.exec("RELEASE SAVEPOINT stale_configuration")

    await db.exec("SAVEPOINT stale_reallocation")
    await db.query(
      `insert into admin_private.commercial_location_allocations(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version, provider, environment,
         agent_ref, provider_revision, e164, allocation_ref, verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         configuration_id, configuration_version, preference_version, version + 1, provider, environment,
         agent_ref, provider_revision, '+441632960449', 'stale-handover-reallocation', verification_basis, attestation,
         recorded_by, $3
       from admin_private.commercial_location_allocations
       where subscription_id = $1 and location_id = $2
       order by version desc
       limit 1`,
      [subscription, high, randomUUID()],
    )
    const reallocated = parseSetupHandover(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(reallocated, JSON.stringify(reallocated)).not.toBeNull()
    expect(reallocated?.[0].serviceForwarding?.locations[0]).toMatchObject({
      status: "review",
      connectionEvidence: "waiting",
      e164: null,
      instruction: null,
    })
    expect(JSON.stringify(reallocated)).not.toContain(allocated)
    expect(JSON.stringify(reallocated)).not.toContain("+441632960449")
    await db.exec("ROLLBACK TO SAVEPOINT stale_reallocation")
    await db.exec("RELEASE SAVEPOINT stale_reallocation")

    const recorded = await save(subscription, recordPayload({
      carrierName: "BT Business", lineType: "landline", evidenceBasis: "catalogue",
      catalogueSlug: "bt-business", serviceName: "Traditional business phone line", accountAttested: true,
    }))
    expect(recorded).toMatchObject({ status: "ok", mode: "record", live: false, forwardingVerified: false })
    const current = await versions(subscription)
    await db.query(
      `insert into admin_private.commercial_telephone_provider_configurations(
         environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
         inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
         webhook_url, provider_read, source, status, approved_by, request_id, unexpected_calls_isolated
       ) values (
         'dev', $1, $4, 0, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
         'https://example.test/api/webhooks/retell', jsonb_build_object(
           'phone_number', $1::text,
           'phone_number_type', 'custom',
           'inbound_webhook_url', 'https://example.test/api/webhooks/retell',
           'inbound_fallback_enabled', false
         ), 'provider_api_read', 'current', $2, $3, true
       )`,
      [allocated, adminUser, randomUUID(), agentRef],
    )
    await db.query(
      `insert into admin_private.telloya_controlled_test_lines(
         environment, subscription_id, location_id, business_id, e164, basis, recorded_by
       )
       select 'dev', id, $2, business_id, $3, 'operator_owned_test_line', $4
       from public.commercial_subscriptions where id = $1`,
      [subscription, high, business, adminUser],
    )
    await db.query(
      `update admin_private.commercial_connection_preparations
       set provider = 'custom'
       where subscription_id = $1 and location_id = $2 and provider = 'unconfirmed'`,
      [subscription, high],
    )
    const released = await rpc<Row>("admin_commercial_release_connection_test_v1", [
      adminToken, randomUUID(), subscription, current.subscription_version,
      JSON.stringify({ locationId: high, configurationVersion: 1 }),
    ])
    expect(released, JSON.stringify(released)).toMatchObject({ status: "ok", alreadyRecorded: false, live: false, forwardingVerified: false })
    expect(await rpc<Row>("customer_portal_forwarding_confirmation_v1", [
      session, randomUUID(),
      JSON.stringify({
        operation: "confirm", reference, locationId: high, configurationVersion: 1,
        releaseId: released.releaseId, originalSettingsKept: true, restorationKnown: true,
      }),
    ])).toMatchObject({ status: "ok", verificationStatus: "forwarding_confirmed", forwardingVerified: false, live: false })
    const confirmed = parseSetupHandover(await rpc<Row>("customer_portal_setup_handover_v1", [session]))
    expect(confirmed?.[0].serviceForwarding?.locations[0]).toMatchObject({
      status: "shared",
      connectionEvidence: "confirmed",
      e164: allocated,
    })

    const superseded = "+441632960778"
    const nextInstruction = (await rows<{ id: string; version: number }>(
      `insert into admin_private.commercial_forwarding_instructions(
         subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         allocation_id, allocation_version, configuration_version, preference_version, version,
         e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
         instruction_text, instruction_revision, status, shared_at,
         verification_basis, attestation, recorded_by, request_id
       )
       select subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         allocation_id, allocation_version, configuration_version, preference_version, version + 1,
         e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
         $3, instruction_revision, status, now(),
         verification_basis, attestation, recorded_by, $4
       from admin_private.commercial_forwarding_instructions
       where subscription_id = $1 and location_id = $2 and status = 'SHARED'
       order by version desc
       limit 1
       returning id::text, version`,
      [
        subscription,
        high,
        "Follow the published EE guide. Keep the original settings and restore them yourself. An earlier line +441632960778 is not authorised for this release.",
        randomUUID(),
      ],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_connection_test_readiness(
         subscription_id, location_id, configuration_version, allocation_id, allocation_version,
         instruction_version, entitlement_id, expires_at, expected_caller_e164, correlation_token, opened_by
       )
       select subscription_id, location_id, configuration_version, allocation_id, allocation_version,
         $3, entitlement_id, expires_at, expected_caller_e164, correlation_token, opened_by
       from admin_private.commercial_connection_test_readiness
       where subscription_id = $1 and location_id = $2 and revoked_at is null
       order by created_at desc
       limit 1`,
      [subscription, high, nextInstruction.version],
    )
    await db.query(
      `insert into admin_private.commercial_connection_test_releases(
         subscription_id, customer_id, business_id, location_id, configuration_version,
         allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
       )
       select subscription_id, customer_id, business_id, location_id, configuration_version,
         allocation_id, allocation_version, $2, $3, e164, released_by, $4
       from admin_private.commercial_connection_test_releases
       where id = $1`,
      [released.releaseId, nextInstruction.id, nextInstruction.version, randomUUID()],
    )
    const supersededHandover = await rpc<Row>("customer_portal_setup_handover_v1", [session])
    const parsedSuperseded = parseSetupHandover(supersededHandover)
    expect(parsedSuperseded, JSON.stringify(supersededHandover)).not.toBeNull()
    expect(parsedSuperseded?.[0].serviceForwarding?.locations[0]).toMatchObject({
      status: "shared",
      connectionEvidence: "released",
      e164: allocated,
      instruction: null,
    })
    expect(JSON.stringify(parsedSuperseded)).toContain(allocated)
    expect(JSON.stringify(parsedSuperseded)).not.toContain(superseded)
    expect(JSON.stringify(supersededHandover)).not.toContain(superseded)
  })

  it("creates the forwarding instruction for a fresh customer without an admin share", async () => {
    const armed = await ready([high])
    const allocated = await allocate(armed, high, { e164: "+441632960551", allocationRef: "fresh-customer-line" })
    expect(allocated.status).toBe("success")
    const subscription = armed.prepared.subscription
    await db.query(
      `insert into admin_private.commercial_receptionist_acceptances(
         subscription_id, customer_id, business_id, location_id, configuration_version, decision, request_id
       )
       select id, customer_id, business_id, $2, 1, 'accepted', $3
       from public.commercial_subscriptions where id = $1`,
      [subscription, high, randomUUID()],
    )
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_forwarding_instructions where subscription_id = $1",
      [subscription],
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_connection_events where subscription_id = $1 and operation = 'acknowledge_guide'",
      [subscription],
    )).toEqual([{ count: 0 }])
    const reference = (await rows<{ public_ref: string }>(
      "select public_ref from public.commercial_subscriptions where id = $1",
      [subscription],
    ))[0].public_ref
    const saved = await rpc<Row>("customer_portal_save_connection_v1", [
      session,
      randomUUID(),
      JSON.stringify({
        reference,
        locationId: high,
        configurationVersion: 1,
        businessTelephone: "+441242555019",
        carrierName: "EE",
      }),
    ])
    expect(saved, JSON.stringify(saved)).toMatchObject({ status: "ok" })
    expect(saved.e164).toBeUndefined()
    const instruction = await rows<{ recorded_by: string; customer_telephone: string }>(
      "select recorded_by::text, customer_telephone from admin_private.commercial_forwarding_instructions where subscription_id = $1",
      [subscription],
    )
    expect(instruction).toEqual([{ recorded_by: alex, customer_telephone: "+441242555019" }])
    expect(await rows<{ provider: string }>(
      "select provider from admin_private.commercial_connection_preparations where subscription_id = $1",
      [subscription],
    )).toEqual([{ provider: "unconfirmed" }])
  })
})

const releaseSqlPath = new URL("../../../../supabase/migrations/20261222210000_telloya_dev_test_number_release_v1.sql", import.meta.url)
const releaseReason = "Release this DEV test number so another test customer can receive it."
const testNumber = "+447380328705"

async function latestAllocation(subscription: string, location: string) {
  return (await rows<{ id: string; version: number; e164: string; agent_ref: string }>(
    `select id::text as id, version, e164, agent_ref
     from admin_private.commercial_location_allocations
     where subscription_id = $1 and location_id = $2
     order by version desc limit 1`,
    [subscription, location],
  ))[0]
}

async function releaseNumber(
  armed: Awaited<ReturnType<typeof pay>>,
  location: string,
  options: {
    request?: string
    token?: string
    subscriptionVersion?: number
    allocationVersion?: number
    provisionVersion?: number
    e164?: string
    reason?: string
    staffConfirmed?: boolean
    confirmRelease?: boolean
  } = {},
) {
  const current = await versions(armed.prepared.subscription)
  const allocation = await latestAllocation(armed.prepared.subscription, location)
  const body: Record<string, unknown> = {
    allocationVersion: options.allocationVersion ?? allocation?.version ?? 1,
    confirmRelease: options.confirmRelease ?? true,
    e164: options.e164 ?? allocation?.e164 ?? testNumber,
    environment: "dev",
    locationId: location,
    provisionVersion: options.provisionVersion ?? await provisionVersion(armed.prepared.subscription, location),
    reason: options.reason ?? releaseReason,
    staffConfirmed: options.staffConfirmed ?? true,
  }
  return rpc<Row>("admin_commercial_release_test_number_v1", [
    options.token ?? adminToken,
    options.request ?? randomUUID(),
    armed.prepared.subscription,
    options.subscriptionVersion ?? current.subscription_version,
    JSON.stringify(body),
  ])
}

async function ingestCall(callId: string, toNumber: string, agentId: string) {
  return rpc<Row>("telloya_operational_ingest_event_v1", [JSON.stringify({
    environment: "dev",
    event: "call_analyzed",
    callId,
    bodySha256: hash(`body:${callId}`),
    toNumber,
    agentId,
    callScope: "customer_phone",
    durationSeconds: 90,
    disconnectionReason: "user_hangup",
    providerError: false,
    callerName: "Ada Baker",
    callbackNumber: "+447700900123",
    serviceRequested: "Boiler repair",
    jobLocation: "SW1A 1AA",
    callbackWindow: "Tomorrow morning",
    summary: "Caller asked about a boiler repair.",
    incomplete: false,
    callStatus: "completed",
    finalised: true,
    finalisedBy: "analysis",
    createdAt: "2026-12-05T12:01:30.000Z",
    endedAt: "2026-12-05T12:01:30.000Z",
    enquiryKind: "actionable_enquiry",
    followUpRequested: true,
    captureComplete: true,
    capturedAnswers: { preferred_time: "Tomorrow morning" },
    analysisPending: false,
  })])
}

describe("audited DEV test-number release", () => {
  it("keeps the command source-only, service-role only, and off Retell", async () => {
    const source = readFileSync(releaseSqlPath, "utf8")
    expect(source).toContain("Do not apply 20261222210000 to hosted DEV")
    expect(source).toContain("Do not apply 20261222210000 to Production")
    expect(source).toContain("admin_commercial_release_test_number_v1")
    expect(source).toContain("commercial_provider_number_occupancies")
    expect(source).toContain("release_test_number")
    expect(source).toContain("AND binding.released_at IS NULL")
    expect(source).toContain("occupancy.environment IS DISTINCT FROM NEW.environment")
    expect(source).toContain("receipt.actor_id IS DISTINCT FROM actor")
    expect(source).toContain("'telloya-voice-agent:' || held_agent")
    expect(source).toContain("'telloya-voice-agent:' || agent")
    expect(source).not.toMatch(/\bretell\b|\bResend\b|voice_id/i)
    expect(source).not.toContain("DELETE FROM admin_private.commercial_location_allocations")
    expect(source).not.toContain("DELETE FROM public.commercial_payment_evidence")
    expect(source).not.toContain("state = 'LIVE'")
    const privilege = await rows<{ anon: boolean; authenticated: boolean; service: boolean }>(
      `select has_function_privilege('anon', 'public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb)', 'execute') as authenticated,
              has_function_privilege('service_role', 'public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb)', 'execute') as service`,
    )
    expect(privilege[0]).toEqual({ anon: false, authenticated: false, service: true })
  })

  it("releases a DEV number, preserves history, and lets another DEV customer receive it", async () => {
    const first = await ready([high])
    expect(await allocate(first, high, { agentRef: "agent-0021", e164: testNumber, allocationRef: "evidence-abc-01" })).toMatchObject({
      status: "success",
      allocationVersion: 1,
      provisionState: "FORWARDING_REQUIRED",
    })
    const firstCall = await ingestCall("call_abc_released_01", testNumber, "agent-0021")
    expect(firstCall).toMatchObject({ outcome: "unknown_binding" })
    const payments = await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_payment_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )
    const approvals = await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_offer_acceptances where subscription_id = $1",
      [first.prepared.subscription],
    )
    const allocationsBefore = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_location_allocations where subscription_id = $1",
      [first.prepared.subscription],
    )
    const eventsBefore = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.onboarding_request_events where onboarding_request_id = $1",
      [first.prepared.request],
    )
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_leads(environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status, finalised, finalised_by, created_at, call_scope)
       values ('dev', $1, $2, 'call_abc_history_01', 'ABC Plumbing asked about a boiler visit.', false, 'completed', true, 'analysis', now(), 'customer_phone')`,
      [bakery, high],
    )
    await db.query(
      `insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
       values ('dev', 'call_abc_history_01', 'call_analyzed', $1, 'accepted')`,
      ["cd".repeat(32)],
    )
    await db.exec("set local session_replication_role = origin")
    const leadsBefore = await rows<{ count: number }>(
      "select count(*)::int as count from public.telloya_voice_leads where provider_call_ref = 'call_abc_history_01' and location_id = $1",
      [high],
    )
    expect(payments[0].count).toBeGreaterThan(0)
    expect(approvals[0].count).toBe(1)
    expect(allocationsBefore[0].count).toBe(1)
    expect(leadsBefore[0].count).toBe(1)
    const request = randomUUID()
    const allocation = await latestAllocation(first.prepared.subscription, high)
    const replay = {
      request,
      allocationVersion: allocation.version,
      provisionVersion: await provisionVersion(first.prepared.subscription, high),
      subscriptionVersion: (await versions(first.prepared.subscription)).subscription_version,
    }
    const released = await releaseNumber(first, high, replay)
    expect(released).toMatchObject({
      status: "success",
      e164: testNumber,
      environment: "dev",
      provisionState: "NUMBER_REQUIRED",
      routingActive: false,
    })
    expect(await releaseNumber(first, high, replay)).toEqual(released)
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `update admin_private.commercial_command_receipts set actor_id = $1 where request_id = $2`,
      [actor, request],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await releaseNumber(first, high, replay)).toMatchObject({ status: "conflict" })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_provider_number_owners where e164 = $1",
      [testNumber],
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_provider_number_occupancies where e164 = $1 and environment = 'dev'",
      [testNumber],
    )).toEqual([{ count: 1 }])
    expect(await rows<{ state: string; allocated: string | null; binding: string | null; configured: string | null }>(
      `select state, number_allocated_at::text as allocated, provider_binding_ref as binding, agent_configured_at::text as configured
       from public.service_provisions where location_id = $1`,
      [high],
    )).toEqual([expect.objectContaining({ state: "NUMBER_REQUIRED", allocated: null, binding: null })])
    expect((await rows<{ configured: string | null }>(
      "select agent_configured_at::text as configured from public.service_provisions where location_id = $1",
      [high],
    ))[0].configured).toBeTruthy()
    expect(await rows<{ complete: boolean }>(
      "select (admin_private.commercial_allocation_projection_v1($1) ->> 'complete')::boolean as complete",
      [first.prepared.subscription],
    )).toEqual([{ complete: false }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_payment_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(payments)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_offer_acceptances where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(approvals)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_location_allocations where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(allocationsBefore)
    expect(await rows<{ business: string; location: string; scope: string }>(
      `select business_id::text as business, location_id::text as location, call_scope as scope
       from public.telloya_voice_leads where provider_call_ref = 'call_abc_history_01'`,
    )).toEqual([{ business: bakery, location: high, scope: "customer_phone" }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.telloya_voice_event_receipts where provider_call_ref = 'call_abc_history_01'",
    )).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_test_number_releases where e164 = $1 and subscription_id = $2",
      [testNumber, first.prepared.subscription],
    )).toEqual([{ count: 1 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.onboarding_request_events where onboarding_request_id = $1",
      [first.prepared.request],
    )).toEqual([{ count: eventsBefore[0].count + 1 }])
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.onboarding_request_events
       where onboarding_request_id = $1 and operation = 'release_test_number'`,
      [first.prepared.request],
    )).toEqual([{ count: 1 }])
    await db.exec("SAVEPOINT occupancy_env")
    await expect(db.query(
      `insert into admin_private.commercial_provider_number_owners(
         provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
       ) values ('telloya_voice', $1, 'production', $2, $3, $4, $5, 'agent-prod01')`,
      [testNumber, alex, bakery, high, first.prepared.subscription],
    )).rejects.toThrow(/provider number owner conflict/)
    await db.exec("ROLLBACK TO SAVEPOINT occupancy_env")
    await db.exec("SAVEPOINT occupancy_binding")
    await expect(db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('production', $1, 'agent-prod01', $2, $3, true)`,
      [testNumber, bakery, high],
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT occupancy_binding")

    const lane = randomUUID()
    const laneAgent = `agent-${lane.slice(-4)}`
    await db.query(
      `insert into public.locations(id, business_id, country, location_name) values ($1, $2, 'GB', 'Lane')`,
      [lane, other],
    )
    const blakeSession = await portalSession("blake.begin@example.com", blakeAuth)
    const second = await ready([lane], { business: other, customer: blake, portalSession: blakeSession })
    const reassigned = await allocate(second, lane, { agentRef: laneAgent, e164: testNumber, allocationRef: "evidence-willow-01" })
    expect(reassigned).toMatchObject({
      status: "success",
      allocationVersion: 1,
      e164: testNumber,
      provisionState: "FORWARDING_REQUIRED",
    })
    expect(await rows<{ customer: string; location: string; agent: string }>(
      `select customer_id::text as customer, location_id::text as location, agent_ref as agent
       from admin_private.commercial_provider_number_owners where e164 = $1`,
      [testNumber],
    )).toEqual([{ customer: blake, location: lane, agent: laneAgent }])
    expect(await allocate(first, high, {
      agentRef: "agent-0021",
      e164: testNumber,
      allocationRef: "evidence-abc-02",
      allocationVersion: 1,
    })).toMatchObject({ status: "denied", reason: "number" })
    const delayed = await ingestCall("call_abc_delayed_02", testNumber, "agent-0021")
    expect(delayed).toMatchObject({ outcome: "unknown_binding" })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.telloya_voice_leads where provider_call_ref in ('call_abc_released_01', 'call_abc_delayed_02')",
    )).toEqual([{ count: 0 }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.telloya_voice_leads where business_id = $1",
      [other],
    )).toEqual([{ count: 0 }])
  })

  it("rejects an unauthorised or stale session, a live service, and active routing", async () => {
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: testNumber, allocationRef: "evidence-abc-03" })).toMatchObject({ status: "success" })
    expect(await releaseNumber(armed, high, { token: "b".repeat(64) })).toMatchObject({ status: "unauthorized" })
    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await releaseNumber(armed, high)).toMatchObject({ status: "reauth_required" })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])

    await db.exec("set local session_replication_role = replica")
    await db.query(
      `update public.service_provisions set live_at = now() where location_id = $1`,
      [high],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await releaseNumber(armed, high)).toMatchObject({ status: "denied", reason: "live" })
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `update public.service_provisions set live_at = null where location_id = $1`,
      [high],
    )
    await db.exec("set local session_replication_role = origin")

    await db.exec("set local session_replication_role = replica")
    await db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('dev', $1, 'agent-0021', $2, $3, true)`,
      [testNumber, bakery, high],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await releaseNumber(armed, high)).toMatchObject({ status: "denied", reason: "routing" })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_provider_number_owners where e164 = $1",
      [testNumber],
    )).toEqual([{ count: 1 }])
  })

  it("rejects a production occupancy and keeps standard forwarding coverage", async () => {
    const source = readFileSync(releaseSqlPath, "utf8")
    expect(source).toContain("Record forwarding instructions")
    expect(source).not.toContain("telloya_mbn_open_controlled_test_v1")
    const armed = await ready([high])
    expect(await allocate(armed, high, { agentRef: "agent-0021", e164: testNumber, allocationRef: "evidence-abc-04" })).toMatchObject({ status: "success" })
    await db.exec("set local session_replication_role = replica")
    await db.query(
      `update admin_private.commercial_provider_number_owners set environment = 'production' where e164 = $1`,
      [testNumber],
    )
    await db.query(
      `update admin_private.commercial_location_allocations set environment = 'production' where e164 = $1`,
      [testNumber],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await releaseNumber(armed, high)).toMatchObject({ status: "denied", reason: "environment" })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_provider_number_owners where e164 = $1",
      [testNumber],
    )).toEqual([{ count: 1 }])
  })

  it("releases ABC Plumbing from READY_FOR_PROVIDER_VERIFICATION and reallocates the number", async () => {
    const first = await ready([high])
    expect(await allocate(first, high, { agentRef: "agent-0021", e164: testNumber, allocationRef: "evidence-abc-05" })).toMatchObject({
      status: "success",
      allocationVersion: 1,
      provisionState: "FORWARDING_REQUIRED",
    })
    expect(await instruct(first, high, { status: "SHARED", e164: testNumber })).toMatchObject({
      status: "success",
      provisionState: "TEST_REQUIRED",
    })
    await simulateProviderCreatedTest(first.prepared.subscription, high, "callabc8705")
    expect(await verify(first, high, { evidence: { callId: "callabc8705" } })).toMatchObject({
      evidenceOutcome: "VERIFIED_PASSED",
      provisionState: "AWAITING_CONFIRMATION",
      testPassed: true,
    })
    const demonstrate = async (operation: string, demonstrationVersion: number) => {
      const current = await versions(first.prepared.subscription)
      return rpc<Row>("admin_commercial_receptionist_demonstration_v1", [
        adminToken, randomUUID(), first.prepared.subscription, current.subscription_version,
        JSON.stringify({ operation, locationId: high, configurationVersion: 1, demonstrationVersion }),
      ])
    }
    expect(await demonstrate("arrange", 0)).toMatchObject({ status: "ok", demonstrationStatus: "arranged" })
    expect(await demonstrate("complete", 1)).toMatchObject({ status: "ok", demonstrationStatus: "completed" })
    expect(await demonstrate("request_approval", 2)).toMatchObject({
      status: "ok",
      demonstrationStatus: "approval_requested",
      live: false,
    })
    const snapshotVersion = await versions(first.prepared.subscription)
    expect(await rpc<Row>("admin_commercial_receptionist_snapshot_v1", [
      adminToken, randomUUID(), first.prepared.subscription, snapshotVersion.subscription_version,
      JSON.stringify({
        locationId: high,
        configurationVersion: 1,
        personality: "Calm and direct",
        services: ["Emergency callouts"],
        faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
        notifications: "Email to the business address on the account",
        attestation: "I checked these details against the published receptionist.",
      }),
    ])).toMatchObject({ status: "ok", live: false })
    expect(await rpc<Row>("customer_portal_receptionist_decision_v1", [
      session, randomUUID(), JSON.stringify({
        reference: first.prepared.ref,
        locationId: high,
        configurationVersion: 1,
        ...(await cycleFields(session, first.prepared.ref, high)),
        decision: "accepted",
        comment: "Looks right.",
      }),
    ])).toMatchObject({ status: "ok", decision: "accepted", live: false })
    const before = await serviceRow(high)
    expect(before).toMatchObject({
      state: "READY_FOR_PROVIDER_VERIFICATION",
      outcome: "PASSED",
      test_ref: "callabc8705",
      live: null,
    })
    expect(before.tested).toBeTruthy()
    expect(before.confirmed).toBeTruthy()
    expect(before.allocated).toBeTruthy()
    expect(before.forwarding).toBeTruthy()
    const payments = await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_payment_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )
    const approvals = await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_offer_acceptances where subscription_id = $1",
      [first.prepared.subscription],
    )
    const allocations = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_location_allocations where subscription_id = $1",
      [first.prepared.subscription],
    )
    const evidence = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_agent_test_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )
    const acceptances = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_receptionist_acceptances where subscription_id = $1",
      [first.prepared.subscription],
    )
    const events = await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.onboarding_request_events where onboarding_request_id = $1",
      [first.prepared.request],
    )
    expect(payments[0].count).toBeGreaterThan(0)
    expect(approvals[0].count).toBe(1)
    expect(allocations[0].count).toBe(1)
    expect(evidence[0].count).toBe(1)
    expect(acceptances[0].count).toBe(1)
    const released = await releaseNumber(first, high)
    expect(released).toMatchObject({
      status: "success",
      e164: testNumber,
      environment: "dev",
      provisionState: "NUMBER_REQUIRED",
      routingActive: false,
    })
    const after = await serviceRow(high)
    expect(after).toEqual({
      state: "NUMBER_REQUIRED",
      allocated: null,
      binding: null,
      forwarding: null,
      test_ref: null,
      outcome: null,
      tested: null,
      confirmed: null,
      live: null,
    })
    expect(await rows<{ complete: boolean }>(
      "select (admin_private.commercial_allocation_projection_v1($1) ->> 'complete')::boolean as complete",
      [first.prepared.subscription],
    )).toEqual([{ complete: false }])
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_payment_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(payments)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from public.commercial_offer_acceptances where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(approvals)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_location_allocations where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(allocations)
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.commercial_agent_test_evidence where subscription_id = $1",
      [first.prepared.subscription],
    )).toEqual(evidence)
    expect(await rows<{ decision: string }>(
      `select decision from admin_private.commercial_receptionist_acceptances
       where subscription_id = $1 and location_id = $2`,
      [first.prepared.subscription, high],
    )).toEqual([{ decision: "accepted" }])
    const afterReleaseReview = (await rows<{ value: Row }>(
      `select admin_private.commercial_receptionist_review_projection_v1($1) as value`,
      [first.prepared.subscription],
    ))[0].value
    expect(afterReleaseReview).toMatchObject({
      acceptedCount: 0,
      awaitingCount: 1,
      readyForTelephoneVerification: false,
    })
    expect((afterReleaseReview.locations as Row[])[0]).toMatchObject({
      acceptanceStatus: "awaiting",
      configurationVersion: 1,
      demonstrationStatus: "approval_requested",
    })
    expect(await rows<{ count: number }>(
      "select count(*)::int as count from admin_private.onboarding_request_events where onboarding_request_id = $1",
      [first.prepared.request],
    )).toEqual([{ count: events[0].count + 1 }])
    await db.exec("SAVEPOINT occupancy_binding_abc")
    await expect(db.query(
      `insert into public.telloya_voice_number_bindings(environment, inbound_to_number, agent_id, business_id, location_id, active)
       values ('production', $1, 'agent-prod01', $2, $3, true)`,
      [testNumber, bakery, high],
    )).rejects.toThrow(/telloya_voice_rejected/)
    await db.exec("ROLLBACK TO SAVEPOINT occupancy_binding_abc")
    const lane = randomUUID()
    const laneAgent = `agent-${lane.slice(-4)}`
    await db.query(
      `insert into public.locations(id, business_id, country, location_name) values ($1, $2, 'GB', 'Lane')`,
      [lane, other],
    )
    const blakeSession = await portalSession("blake.begin@example.com", blakeAuth)
    const second = await ready([lane], { business: other, customer: blake, portalSession: blakeSession })
    expect(await allocate(second, lane, { agentRef: laneAgent, e164: testNumber, allocationRef: "evidence-willow-05" })).toMatchObject({
      status: "success",
      allocationVersion: 1,
      e164: testNumber,
      provisionState: "FORWARDING_REQUIRED",
    })
    expect(await rows<{ customer: string; location: string; agent: string }>(
      `select customer_id::text as customer, location_id::text as location, agent_ref as agent
       from admin_private.commercial_provider_number_owners where e164 = $1`,
      [testNumber],
    )).toEqual([{ customer: blake, location: lane, agent: laneAgent }])
    expect(await serviceRow(high)).toMatchObject({
      state: "NUMBER_REQUIRED",
      allocated: null,
      binding: null,
      confirmed: null,
      tested: null,
    })
  })
})

