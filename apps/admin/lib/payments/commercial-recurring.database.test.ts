import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"

const db = new PGlite()
const alex = "a033a000-0000-4000-8000-0000000000a1"
const alexAuth = "a033a000-0000-4000-8000-0000000000d4"
const actor = "a033a000-0000-4000-8000-0000000000aa"
const bakery = "a033a000-0000-4000-8000-000000000011"
const high = "a033a000-0000-4000-8000-000000000021"
const dock = "a033a000-0000-4000-8000-000000000022"
const stripeCustomer = "cus_NffrFeUfNV2Hib"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const renewalStart = "2027-01-01T00:00:00.000Z"
const renewalEnd = "2027-02-01T00:00:00.000Z"

type Row = Record<string, unknown>
let session = ""
let planNumber = 180
const refs = ["VC-26-REN2AB", "VC-26-REN2AC", "VC-26-REN2AD", "VC-26-REN2AE", "VC-26-REN2AF", "VC-26-REN2AG", "VC-26-REN2AH", "VC-26-REN2AJ", "VC-26-REN2AK", "VC-26-REN2AL", "VC-26-REN2AM", "VC-26-REN2AN", "VC-26-REN2AP", "VC-26-REN2AQ", "VC-26-REN2AR", "VC-26-REN2AS"]
let refNumber = 0

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function portalSession() {
  const pending = hash(randomBytes(32).toString("hex"))
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", ["alex.renew@example.com", pending])
  if (started.status !== "ok") throw new Error(started.status)
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(confirmed.status)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, alexAuth, "alex.renew@example.com"])
  if (finished.status !== "ok") throw new Error(JSON.stringify(finished))
  return sessionHash
}

async function agreement(versionRef: string) {
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, 'TELLOYA', $2, 'Telloya service agreement',
      'This agreement covers the named Telloya service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'TELLOYA', $2, 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.', $3::jsonb
      ),
      $3::jsonb, 'APPROVED', $4, now()
    )`,
    [randomUUID(), versionRef, confirmations, actor],
  )
}

async function offer(amount: number, selectedGuardLocations: string[] = []) {
  const ref = refs[refNumber]
  refNumber += 1
  if (!ref) throw new Error("test reference exhausted")
  const terms = `TELLOYA-REN-${ref.slice(-4)}`
  const guardQuantity = selectedGuardLocations.length
  const planAmount = amount - 999 * guardQuantity
  const id = randomUUID()
  const version = ++planNumber
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', $2, 'DRAFT', now() - interval '30 days' + make_interval(mins => $2), 'MONTH', 'GBP', $3, 'NOT_APPLICABLE', $4)`,
    [id, version, planAmount, terms],
  )
  await db.query(`insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values ($1, 'TELLOYA', 2, 'LOCATION')`, [id])
  await db.query(
    `update public.plan_versions set effective_to = now() - interval '30 days' + make_interval(mins => $1)
     where product_code = 'TELLOYA' and status = 'APPROVED' and effective_to is null`,
    [version],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])
  await agreement(terms)
  const guardUnit = guardQuantity > 0 ? 999 : null
  const base = amount - (guardUnit ?? 0) * guardQuantity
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
  const subscription = randomUUID()
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', 'NOT_APPLICABLE', 'MONTH', $7)`,
    [subscription, ref, alex, bakery, id, amount, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 2)`,
    [subscription],
  )
  if (guardQuantity > 0) {
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'GUARD', $2, $2)`,
      [subscription, guardQuantity],
    )
  }
  for (const locationId of selectedGuardLocations) {
    await db.query(
      `insert into admin_private.commercial_offer_guard_locations(subscription_id, location_id) values ($1, $2)`,
      [subscription, locationId],
    )
  }
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const request = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.renew@example.com', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [request, alex, bakery, subscription],
  )
  await db.query(`insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`, [request, high])
  const versionRow = await rows<{ record_version: number }>(`select record_version from public.commercial_subscriptions where id = $1`, [subscription])
  return {
    subscription, ref, amount, request, version: versionRow[0].record_version,
    conditions: {
      tier: "Growth", includedMinutes: 300, minutesRollover: false, baseAmountMinor: base,
      guardIncluded: guardQuantity > 0, guardUnitMinor: guardUnit, guardQuantity,
      overagePermitted: true, overageRateMinor: 25,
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
    agreementRef: `TELLOYA-REN-${prepared.ref.slice(-4)}`,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations: { business_authority: true },
    conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
  }
}

async function preparedCheckout(options: {
  amount?: number
  guardLocationIds?: string[]
  priceId?: string
  sessionId?: string
}) {
  const prepared = await offer(options.amount ?? 7900, options.guardLocationIds ?? [])
  const accepted = await rpc<Row>("customer_portal_commercial_offer_command_v1", [
    session, randomUUID(), prepared.ref, JSON.stringify(consent(prepared)),
  ])
  if (accepted?.status !== "success") throw new Error(`accept ${JSON.stringify(accepted)}`)
  const started = await rpc<Row>("customer_portal_commercial_payment_prepare_v1", [session, randomUUID(), prepared.ref])
  if (started?.status !== "success") throw new Error(`prepare ${JSON.stringify(started)}`)
  const priceId = options.priceId ?? "price_1P2abcDEF3ghiJKL"
  const sessionId = options.sessionId ?? "cs_test_a1B2c3D4e5F6g7H8i9J0k1L2"
  const priced = await rpc<Row>("commercial_payment_record_price_v1", [started.priceOperationId, priceId, `prod_${priceId.slice(6, 18)}`])
  if (priced?.status !== "success") throw new Error(`price ${JSON.stringify(priced)}`)
  await db.query(
    `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1, $2) on conflict (customer_id) do nothing`,
    [alex, stripeCustomer],
  )
  const recorded = await rpc<Row>("commercial_payment_record_checkout_v1", [started.providerOperationId, sessionId])
  if (recorded?.status !== "success") throw new Error(`checkout ${JSON.stringify(recorded)}`)
  return { prepared, started, priceId, sessionId, amount: prepared.amount }
}

function commercialIdentity(armed: { prepared: { subscription: string }; started: Row }) {
  const customerId = alex
  const subscriptionId = armed.prepared.subscription
  const acceptanceId = String(armed.started.acceptanceId)
  const operationId = String(armed.started.providerOperationId)
  return {
    commercialCustomerId: customerId,
    commercialSubscriptionId: subscriptionId,
    acceptanceId,
    checkoutOperationId: operationId,
    checkoutMode: "subscription",
    checkoutStatus: "complete",
    checkoutPaymentStatus: "paid",
    checkoutLivemode: false,
    checkoutCustomerId: stripeCustomer,
    conflictingMetadata: false,
    checkoutMetadataCustomerId: customerId,
    checkoutMetadataSubscriptionId: subscriptionId,
    checkoutMetadataAcceptanceId: acceptanceId,
    checkoutMetadataOperationId: operationId,
    subscriptionMetadataCustomerId: customerId,
    subscriptionMetadataSubscriptionId: subscriptionId,
    subscriptionMetadataAcceptanceId: acceptanceId,
    subscriptionMetadataOperationId: operationId,
  }
}

function facts(options: {
  eventId: string
  invoiceId: string
  priceId: string
  sessionId: string
  amount: number
  identity: ReturnType<typeof commercialIdentity>
  overrides?: Record<string, unknown>
}) {
  const subscriptionId = "sub_1P2abcDEF3ghiJKL"
  return {
    eventId: options.eventId,
    invoiceId: options.invoiceId,
    checkoutSessionId: options.sessionId,
    stripeCustomerId: stripeCustomer,
    stripeSubscriptionId: subscriptionId,
    checkoutSubscriptionId: subscriptionId,
    stripePriceId: options.priceId,
    currency: "gbp",
    invoiceStatus: "paid",
    amountDueMinor: options.amount,
    amountPaidMinor: options.amount,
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
    subscriptionCustomerId: stripeCustomer,
    subscriptionPriceId: options.priceId,
    subscriptionQuantity: 1,
    subscriptionPeriodStart: periodStart,
    subscriptionPeriodEnd: periodEnd,
    ...options.identity,
    ...options.overrides,
  }
}

async function receive(eventId: string, objectId: string, type = "invoice.paid") {
  return rpc<Row>("payment_receive_stripe_event_v1", [eventId, type, objectId, false])
}

async function claim(eventId: string, priceId: string) {
  return rpc<Row>("commercial_payment_invoice_claim_v1", [eventId, priceId, stripeCustomer])
}

async function settleInitial(jobId: unknown, lease: unknown, body: Record<string, unknown>) {
  return rpc<Row>("commercial_payment_settle_initial_invoice_v1", [jobId, lease, JSON.stringify(body)])
}

async function settleRenewal(jobId: unknown, lease: unknown, body: Record<string, unknown>) {
  return rpc<Row>("commercial_payment_settle_renewal_invoice_v1", [jobId, lease, JSON.stringify(body)])
}

async function recordFailure(jobId: unknown, lease: unknown, body: Record<string, unknown>) {
  return rpc<Row>("commercial_payment_record_payment_failure_v1", [jobId, lease, JSON.stringify(body)])
}

async function applyLifecycle(jobId: unknown, lease: unknown, body: Record<string, unknown>) {
  return rpc<Row>("commercial_payment_apply_subscription_lifecycle_v1", [jobId, lease, JSON.stringify(body)])
}

async function activate(armed: Awaited<ReturnType<typeof preparedCheckout>>, eventId = "evt_1P2abcDEF3ghiJKL", invoiceId = "in_1P2abcDEF3ghiJKL") {
  await receive(eventId, invoiceId)
  const leased = await claim(eventId, armed.priceId)
  expect(leased.status).toBe("success")
  const body = facts({
    eventId, invoiceId, priceId: armed.priceId, sessionId: armed.sessionId, amount: armed.amount,
    identity: commercialIdentity(armed),
  })
  expect(await settleInitial(leased.jobId, leased.leaseToken, body)).toMatchObject({ status: "settled", state: "ACTIVE" })
  return body
}

async function evidenceCount() {
  return (await rows<{ count: number }>("select count(*)::int as count from public.commercial_payment_evidence"))[0].count
}

async function effects() {
  return (await rows<{
    entitlements: number
    provisions: number
    communications: number
    guard_subscriptions: number
    guard_coverages: number
    evidence: number
  }>(
    `select
      (select count(*)::int from public.product_entitlements) as entitlements,
      (select count(*)::int from public.service_provisions) as provisions,
      (select count(*)::int from public.communications) as communications,
      (select count(*)::int from public.guard_subscriptions) as guard_subscriptions,
      (select count(*)::int from public.guard_coverages) as guard_coverages,
      (select count(*)::int from public.commercial_payment_evidence) as evidence`,
  ))[0]
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.renew@example.com', now()),
      ('${actor}', 'actor.renew@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.renew@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.renew@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values ('${bakery}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT'),
      ('COMPLETE', 'Complete', 'BUNDLE', 'DRAFT')
     on conflict (code) do nothing`,
  )
  session = await portalSession()
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT recurring")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT recurring")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("commercial recurring billing reconciliation", () => {
  it("settles an initial invoice then one renewal without activating voice or Guard", async () => {
    const before = await effects()
    const armed = await preparedCheckout({})
    await activate(armed)
    const renewalEvent = "evt_1P2abcDEF3ghiJKN"
    const renewalInvoice = "in_1P2abcDEF3ghiJKN"
    await receive(renewalEvent, renewalInvoice)
    const leased = await claim(renewalEvent, armed.priceId)
    expect(leased.status).toBe("success")
    const body = facts({
      eventId: renewalEvent, invoiceId: renewalInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: armed.amount, identity: commercialIdentity(armed),
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await settleRenewal(leased.jobId, leased.leaseToken, body)).toMatchObject({ status: "settled", state: "ACTIVE" })
    expect(await evidenceCount()).toBe(2)
    expect(await settleRenewal(leased.jobId, randomUUID(), body)).toMatchObject({ status: "already_processed" })
    expect(await effects()).toEqual({ ...before, evidence: before.evidence + 2 })
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261128120000_commercial_recurring_billing_v1.sql", import.meta.url), "utf8")
    expect(sql).not.toContain("INSERT INTO public.product_entitlements")
    expect(sql).not.toContain("INSERT INTO public.service_provisions")
    expect(sql).not.toContain("INSERT INTO public.communications")
    expect(sql).not.toContain("INSERT INTO public.guard_coverages")
  })

  for (const scenario of [
    { count: 1, total: 8899, locations: [high], priceId: "price_1P2abcDEF3ghiJKN", sessionId: "cs_test_c3D4e5F6g7H8i9J0k1L2m3N4", eventId: "evt_1P2abcDEF3ghiJKP", invoiceId: "in_1P2abcDEF3ghiJKP", renewEvent: "evt_1P2abcDEF3ghiJKQ", renewInvoice: "in_1P2abcDEF3ghiJKQ" },
    { count: 2, total: 9898, locations: [high, dock], priceId: "price_1P2abcDEF3ghiJKR", sessionId: "cs_test_d4E5f6G7h8I9j0K1l2M3n4P5", eventId: "evt_1P2abcDEF3ghiJKR", invoiceId: "in_1P2abcDEF3ghiJKR", renewEvent: "evt_1P2abcDEF3ghiJKS", renewInvoice: "in_1P2abcDEF3ghiJKS" },
  ]) {
    it(`renews Telloya Growth + ${scenario.count} Guard at ${scenario.total} pence without coverage activation`, async () => {
      const before = await effects()
      const armed = await preparedCheckout({
        amount: scenario.total, guardLocationIds: scenario.locations,
        priceId: scenario.priceId, sessionId: scenario.sessionId,
      })
      await activate(armed, scenario.eventId, scenario.invoiceId)
      await receive(scenario.renewEvent, scenario.renewInvoice)
      const leased = await claim(scenario.renewEvent, armed.priceId)
      const body = facts({
        eventId: scenario.renewEvent, invoiceId: scenario.renewInvoice, priceId: armed.priceId,
        sessionId: armed.sessionId, amount: armed.amount, identity: commercialIdentity(armed),
        overrides: {
          billingReason: "subscription_cycle",
          periodStart: renewalStart, periodEnd: renewalEnd,
          subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
        },
      })
      expect(await settleRenewal(leased.jobId, leased.leaseToken, body)).toMatchObject({ status: "settled" })
      expect(await effects()).toEqual({ ...before, evidence: before.evidence + 2 })
    })
  }

  it("records payment failure then settles a retry paid renewal", async () => {
    const armed = await preparedCheckout({})
    await activate(armed)
    const failEvent = "evt_1P2abcDEF3ghiFAIL"
    const failInvoice = "in_1P2abcDEF3ghiFAIL"
    await receive(failEvent, failInvoice, "invoice.payment_failed")
    const failLease = await claim(failEvent, armed.priceId)
    const failBody = facts({
      eventId: failEvent, invoiceId: failInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: armed.amount, identity: commercialIdentity(armed),
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await recordFailure(failLease.jobId, failLease.leaseToken, failBody)).toMatchObject({
      status: "settled", state: "PAST_DUE",
    })
    expect(await evidenceCount()).toBe(1)
    const state = await rows<{ state: string }>(`select state from public.commercial_subscriptions where id = $1`, [armed.prepared.subscription])
    expect(state[0].state).toBe("PAST_DUE")

    const retryEvent = "evt_1P2abcDEF3ghiRTRY"
    const retryInvoice = "in_1P2abcDEF3ghiRTRY"
    await receive(retryEvent, retryInvoice)
    const retryLease = await claim(retryEvent, armed.priceId)
    const retryBody = facts({
      eventId: retryEvent, invoiceId: retryInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: armed.amount, identity: commercialIdentity(armed),
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await settleRenewal(retryLease.jobId, retryLease.leaseToken, retryBody)).toMatchObject({
      status: "settled", state: "ACTIVE",
    })
    expect(await evidenceCount()).toBe(2)
  })

  it("keeps a cancellation request separate from provider CAPE and terminal cancel", async () => {
    const armed = await preparedCheckout({})
    await activate(armed)
    const requestId = randomUUID()
    expect(await rpc<Row>("commercial_request_cancellation_v1", [armed.prepared.subscription, requestId, alex])).toMatchObject({
      status: "settled",
      requestedCancelAtPeriodEnd: true,
    })
    const afterRequest = await rows<{ requested_cancel_at_period_end: boolean; cancel_at_period_end: boolean; state: string }>(
      `select requested_cancel_at_period_end, cancel_at_period_end, state from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(afterRequest[0]).toEqual({
      requested_cancel_at_period_end: true,
      cancel_at_period_end: false,
      state: "ACTIVE",
    })

    const capeEvent = "evt_1P2abcDEF3ghiCAPE"
    await receive(capeEvent, "sub_1P2abcDEF3ghiJKL", "customer.subscription.updated")
    const capeLease = await claim(capeEvent, armed.priceId)
    const identity = commercialIdentity(armed)
    expect(await applyLifecycle(capeLease.jobId, capeLease.leaseToken, {
      eventId: capeEvent,
      eventType: "customer.subscription.updated",
      stripeSubscriptionId: "sub_1P2abcDEF3ghiJKL",
      stripeCustomerId: stripeCustomer,
      stripePriceId: armed.priceId,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: true,
      livemode: false,
      conflictingMetadata: false,
      commercialCustomerId: identity.commercialCustomerId,
      commercialSubscriptionId: identity.commercialSubscriptionId,
      acceptanceId: identity.acceptanceId,
      checkoutOperationId: identity.checkoutOperationId,
      subscriptionMetadataCustomerId: identity.subscriptionMetadataCustomerId,
      subscriptionMetadataSubscriptionId: identity.subscriptionMetadataSubscriptionId,
      subscriptionMetadataAcceptanceId: identity.subscriptionMetadataAcceptanceId,
      subscriptionMetadataOperationId: identity.subscriptionMetadataOperationId,
    })).toMatchObject({ status: "settled", state: "CANCEL_AT_PERIOD_END" })

    const deletedEvent = "evt_1P2abcDEF3ghiDEL1"
    await receive(deletedEvent, "sub_1P2abcDEF3ghiJKL", "customer.subscription.deleted")
    const deletedLease = await claim(deletedEvent, armed.priceId)
    expect(await applyLifecycle(deletedLease.jobId, deletedLease.leaseToken, {
      eventId: deletedEvent,
      eventType: "customer.subscription.deleted",
      stripeSubscriptionId: "sub_1P2abcDEF3ghiJKL",
      stripeCustomerId: stripeCustomer,
      stripePriceId: armed.priceId,
      subscriptionStatus: "canceled",
      cancelAtPeriodEnd: false,
      livemode: false,
      conflictingMetadata: false,
      commercialCustomerId: identity.commercialCustomerId,
      commercialSubscriptionId: identity.commercialSubscriptionId,
      acceptanceId: identity.acceptanceId,
      checkoutOperationId: identity.checkoutOperationId,
      subscriptionMetadataCustomerId: identity.subscriptionMetadataCustomerId,
      subscriptionMetadataSubscriptionId: identity.subscriptionMetadataSubscriptionId,
      subscriptionMetadataAcceptanceId: identity.subscriptionMetadataAcceptanceId,
      subscriptionMetadataOperationId: identity.subscriptionMetadataOperationId,
    })).toMatchObject({ status: "settled", state: "CANCELED" })
  })

  it("rejects mismatched amount, Guard quantity, currency, and overlapping periods on renewal", async () => {
    const armed = await preparedCheckout({})
    await activate(armed)
    const renewalEvent = "evt_1P2abcDEF3ghiJKN"
    await receive(renewalEvent, "in_1P2abcDEF3ghiJKN")
    const leased = await claim(renewalEvent, armed.priceId)
    const base = () => facts({
      eventId: renewalEvent, invoiceId: "in_1P2abcDEF3ghiJKN", priceId: armed.priceId, sessionId: armed.sessionId,
      amount: armed.amount, identity: commercialIdentity(armed),
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    for (const [overrides, reason] of [
      [{ amountPaidMinor: 1, amountDueMinor: 1 }, "amount"],
      [{ currency: "usd" }, "currency"],
      [{ periodStart, periodEnd, subscriptionPeriodStart: periodStart, subscriptionPeriodEnd: periodEnd }, "prior_settlement"],
      [{ stripeCustomerId: "cus_WrongCustomer111", subscriptionCustomerId: "cus_WrongCustomer111", checkoutCustomerId: "cus_WrongCustomer111" }, "customer"],
      [{ quantity: 2, subscriptionQuantity: 2 }, "quantity"],
      [{ livemode: true }, "livemode"],
      [{ commercialCustomerId: "a033a000-0000-4000-8000-0000000000b2" }, "metadata_customer"],
    ] as Array<[Record<string, unknown>, string]>) {
      await db.exec("SAVEPOINT mismatch")
      expect(await settleRenewal(leased.jobId, leased.leaseToken, { ...base(), ...overrides })).toMatchObject({ reason })
      expect(await evidenceCount()).toBe(1)
      await db.exec("ROLLBACK TO SAVEPOINT mismatch")
    }
  })

  it("keeps claim leases exclusive under concurrent renewal attempts", async () => {
    const armed = await preparedCheckout({})
    await activate(armed)
    const renewalEvent = "evt_1P2abcDEF3ghiJKN"
    await receive(renewalEvent, "in_1P2abcDEF3ghiJKN")
    const first = await claim(renewalEvent, armed.priceId)
    const second = await claim(renewalEvent, armed.priceId)
    expect(first.status).toBe("success")
    expect(second).toMatchObject({ status: "conflict", reason: "leased" })
  })

  it("settles a £49 renewal, keeps a later failure for that period from rewinding it, and lists both receipts", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49A",
      sessionId: "cs_test_e5F6g7H8i9J0k1L2m3N4p5Q6",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49A", "in_1P2abcDEF3ghi49A")
    const renewalEvent = "evt_1P2abcDEF3ghi49B"
    const renewalInvoice = "in_1P2abcDEF3ghi49B"
    await receive(renewalEvent, renewalInvoice)
    const leased = await claim(renewalEvent, armed.priceId)
    const renewal = facts({
      eventId: renewalEvent, invoiceId: renewalInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await settleRenewal(leased.jobId, leased.leaseToken, renewal)).toMatchObject({ status: "settled", state: "ACTIVE" })
    const paid = await rows<{ state: string; current_period_end: string; amount_minor: number }>(
      `select state, current_period_end, amount_minor from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(paid[0].state).toBe("ACTIVE")
    expect(paid[0].amount_minor).toBe(4900)
    expect(new Date(paid[0].current_period_end).toISOString()).toBe(renewalEnd)

    const staleEvent = "evt_1P2abcDEF3ghi49C"
    const staleInvoice = "in_1P2abcDEF3ghi49C"
    await receive(staleEvent, staleInvoice, "invoice.payment_failed")
    const staleLease = await claim(staleEvent, armed.priceId)
    const stale = facts({
      eventId: staleEvent, invoiceId: staleInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await recordFailure(staleLease.jobId, staleLease.leaseToken, stale)).toMatchObject({
      status: "already_processed",
      reason: "period_already_paid",
      state: "ACTIVE",
    })
    const after = await rows<{ state: string; current_period_end: string }>(
      `select state, current_period_end from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(after[0].state).toBe("ACTIVE")
    expect(new Date(after[0].current_period_end).toISOString()).toBe(renewalEnd)
    expect(await evidenceCount()).toBe(2)

    const listed = await rpc<{ receipts: Array<{ amountMinor: number; selector: string }> }>("customer_portal_commercial_receipts_v1", [session])
    expect(listed.receipts).toHaveLength(2)
    expect(listed.receipts.every(item => item.amountMinor === 4900)).toBe(true)
    const billing = await rpc<{ subscriptions: Array<Record<string, unknown>> }>("customer_portal_commercial_billing_v1", [session])
    expect(billing.subscriptions).toEqual([expect.objectContaining({
      offerRef: armed.prepared.ref,
      amountMinor: 4900,
      currency: "GBP",
      state: "ACTIVE",
      requestedCancelAtPeriodEnd: false,
      cancelAtPeriodEnd: false,
    })])
    expect(JSON.stringify(billing)).not.toMatch(/cus_|sub_|evt_|cs_/)
    const renewalReceipt = await rpc<Record<string, unknown>>("customer_portal_commercial_receipt_v1", [session, listed.receipts[0].selector])
    const scopes = [
      renewalReceipt.paymentScope,
      (await rpc<Record<string, unknown>>("customer_portal_commercial_receipt_v1", [session, listed.receipts[1].selector])).paymentScope,
    ].sort()
    expect(scopes).toEqual(["initial_settlement", "renewal_settlement"])
    expect(await rpc("customer_portal_commercial_billing_v1", ["not-a-session"])).toBeNull()
  })

  it("leaves the subscription unchanged when a provider update is not a cancellation", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49D",
      sessionId: "cs_test_f6G7h8I9j0K1l2M3n4P5q6R7",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49D", "in_1P2abcDEF3ghi49D")
    const eventId = "evt_1P2abcDEF3ghi49E"
    await receive(eventId, "sub_1P2abcDEF3ghiJKL", "customer.subscription.updated")
    const leased = await claim(eventId, armed.priceId)
    const identity = commercialIdentity(armed)
    expect(await applyLifecycle(leased.jobId, leased.leaseToken, {
      eventId,
      eventType: "customer.subscription.updated",
      stripeSubscriptionId: "sub_1P2abcDEF3ghiJKL",
      stripeCustomerId: stripeCustomer,
      stripePriceId: armed.priceId,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: false,
      livemode: false,
      conflictingMetadata: false,
      commercialCustomerId: identity.commercialCustomerId,
      commercialSubscriptionId: identity.commercialSubscriptionId,
      acceptanceId: identity.acceptanceId,
      checkoutOperationId: identity.checkoutOperationId,
      subscriptionMetadataCustomerId: identity.subscriptionMetadataCustomerId,
      subscriptionMetadataSubscriptionId: identity.subscriptionMetadataSubscriptionId,
      subscriptionMetadataAcceptanceId: identity.subscriptionMetadataAcceptanceId,
      subscriptionMetadataOperationId: identity.subscriptionMetadataOperationId,
    })).toMatchObject({ status: "pending", reason: "subscription_noop" })
    const state = await rows<{ state: string }>(`select state from public.commercial_subscriptions where id = $1`, [armed.prepared.subscription])
    expect(state[0].state).toBe("ACTIVE")
  })

  it("rejects a lifecycle event for a different Stripe subscription", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49F",
      sessionId: "cs_test_g7H8i9J0k1L2m3N4p5Q6r7S8",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49F", "in_1P2abcDEF3ghi49F")
    const eventId = "evt_1P2abcDEF3ghi49G"
    await receive(eventId, "sub_1P2abcDEF3ghiOTH", "customer.subscription.updated")
    const leased = await claim(eventId, armed.priceId)
    const identity = commercialIdentity(armed)
    expect(await applyLifecycle(leased.jobId, leased.leaseToken, {
      eventId,
      eventType: "customer.subscription.updated",
      stripeSubscriptionId: "sub_1P2abcDEF3ghiOTH",
      stripeCustomerId: stripeCustomer,
      stripePriceId: armed.priceId,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: true,
      livemode: false,
      conflictingMetadata: false,
      commercialCustomerId: identity.commercialCustomerId,
      commercialSubscriptionId: identity.commercialSubscriptionId,
      acceptanceId: identity.acceptanceId,
      checkoutOperationId: identity.checkoutOperationId,
      subscriptionMetadataCustomerId: identity.subscriptionMetadataCustomerId,
      subscriptionMetadataSubscriptionId: identity.subscriptionMetadataSubscriptionId,
      subscriptionMetadataAcceptanceId: identity.subscriptionMetadataAcceptanceId,
      subscriptionMetadataOperationId: identity.subscriptionMetadataOperationId,
    })).toMatchObject({ status: "mismatch", reason: "subscription" })
    const state = await rows<{ state: string; cancel_at_period_end: boolean }>(
      `select state, cancel_at_period_end from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(state[0]).toEqual({ state: "ACTIVE", cancel_at_period_end: false })
  })

  it("does not claim a renewal event that was never received", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49H",
      sessionId: "cs_test_h8I9j0K1l2M3n4P5q6R7s8T9",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49H", "in_1P2abcDEF3ghi49H")
    expect(await claim("evt_1P2abcDEF3ghiMIS", armed.priceId)).toMatchObject({ status: "denied", reason: "missing" })
    expect(await evidenceCount()).toBe(1)
  })

  it("shows payment failure, an unconfirmed cancellation, and a suspended admission to staff only", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49J",
      sessionId: "cs_test_i9J0k1L2m3N4p5Q6r7S8t9U0",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49J", "in_1P2abcDEF3ghi49J")
    const failEvent = "evt_1P2abcDEF3ghi49K"
    const failInvoice = "in_1P2abcDEF3ghi49K"
    await receive(failEvent, failInvoice, "invoice.payment_failed")
    const failLease = await claim(failEvent, armed.priceId)
    expect(await recordFailure(failLease.jobId, failLease.leaseToken, facts({
      eventId: failEvent, invoiceId: failInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    }))).toMatchObject({ status: "settled", state: "PAST_DUE" })
    expect(await rpc<Row>("commercial_request_cancellation_v1", [armed.prepared.subscription, randomUUID(), alex])).toMatchObject({
      status: "settled",
      requestedCancelAtPeriodEnd: true,
    })
    const still = await rows<{ state: string; cancel_at_period_end: boolean; current_period_end: string }>(
      `select state, cancel_at_period_end, current_period_end from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(still[0].state).toBe("PAST_DUE")
    expect(still[0].cancel_at_period_end).toBe(false)
    expect(new Date(still[0].current_period_end).toISOString()).toBe(periodEnd)
    await db.query(
      `insert into admin_private.telloya_activation_controls(
        environment, subscription_id, location_id, business_id, state, live
      ) values ('dev', $1, $2, $3, 'suspended', false)`,
      [armed.prepared.subscription, high, bakery],
    )
    const adminUser = "a033a000-0000-4000-8000-0000000000bb"
    const adminToken = hash("staff-lifecycle-session")
    await db.query(
      `insert into auth.users(id, email, email_confirmed_at) values ($1, 'admin@profilerelaunch.com', now())`,
      [adminUser],
    )
    await db.query(`update public.admin_identity set auth_user_id = $1, enabled = true where singleton`, [adminUser])
    await db.query(
      `insert into public.admin_sessions(token_hash, auth_user_id, last_seen_at, expires_at)
       values ($1, $2, now(), now() + interval '8 hours')`,
      [adminToken, adminUser],
    )
    const exceptions = await rpc<{ exceptions: Array<{ kind: string }> }>("admin_commercial_billing_exceptions_v1", [adminToken])
    expect(exceptions.exceptions.map(item => item.kind).sort()).toEqual([
      "cancellation_requested",
      "payment_needs_attention",
      "service_suspended",
    ])
    expect(JSON.stringify(exceptions)).not.toMatch(/cus_|sub_|evt_|in_/)
    expect(await rpc("admin_commercial_billing_exceptions_v1", [hash("someone-else")])).toBeNull()
    const posture = await rpc<{ subscriptions: Array<Record<string, unknown>> }>("customer_portal_commercial_billing_v1", [session])
    expect(posture.subscriptions[0]).toMatchObject({
      state: "PAST_DUE",
      requestedCancelAtPeriodEnd: true,
      cancelAtPeriodEnd: false,
      amountMinor: 4900,
    })
    const receipts = await rpc<{ receipts: unknown[] }>("customer_portal_commercial_receipts_v1", [session])
    expect(receipts.receipts).toHaveLength(1)
  })

  it("accepts only an exact paid cycle or the next unpaid cycle", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49L",
      sessionId: "cs_test_j0K1l2M3n4P5q6R7s8T9u0V1",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49L", "in_1P2abcDEF3ghi49L")
    const renewalEvent = "evt_1P2abcDEF3ghi49M"
    const renewalInvoice = "in_1P2abcDEF3ghi49M"
    await receive(renewalEvent, renewalInvoice)
    const renewalLease = await claim(renewalEvent, armed.priceId)
    expect(await settleRenewal(renewalLease.jobId, renewalLease.leaseToken, facts({
      eventId: renewalEvent, invoiceId: renewalInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    }))).toMatchObject({ status: "settled", state: "ACTIVE" })

    const closedEvent = "evt_1P2abcDEF3ghi49N"
    const closedInvoice = "in_1P2abcDEF3ghi49N"
    await receive(closedEvent, closedInvoice, "invoice.payment_failed")
    const closedLease = await claim(closedEvent, armed.priceId)
    const closed = (overrides: Record<string, unknown>) => facts({
      eventId: closedEvent, invoiceId: closedInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
        ...overrides,
      },
    })
    const unchanged = async () => {
      const state = await rows<{ state: string; current_period_end: string }>(
        `select state, current_period_end from public.commercial_subscriptions where id = $1`,
        [armed.prepared.subscription],
      )
      expect(state[0].state).toBe("ACTIVE")
      expect(new Date(state[0].current_period_end).toISOString()).toBe(renewalEnd)
      expect(await evidenceCount()).toBe(2)
    }
    const missing: Record<string, unknown> = { ...closed({}) }
    delete missing.periodStart
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, missing)).toMatchObject({
      status: "pending", reason: "provider_incomplete", retryable: true,
    })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      periodStart: "not-a-date", subscriptionPeriodStart: "not-a-date",
    }))).toMatchObject({ status: "mismatch", reason: "period", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      periodStart: renewalEnd, periodEnd: renewalStart,
      subscriptionPeriodStart: renewalEnd, subscriptionPeriodEnd: renewalStart,
    }))).toMatchObject({ status: "mismatch", reason: "period", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      subscriptionPeriodStart: "2027-02-01T00:00:00.000Z",
      subscriptionPeriodEnd: "2027-03-01T00:00:00.000Z",
    }))).toMatchObject({ status: "mismatch", reason: "period", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      amountDueMinor: 1,
      periodStart: "2027-02-01T00:00:00.000Z",
      periodEnd: "2027-03-01T00:00:00.000Z",
      subscriptionPeriodStart: "2027-02-01T00:00:00.000Z",
      subscriptionPeriodEnd: "2027-03-01T00:00:00.000Z",
    }))).toMatchObject({ status: "mismatch", reason: "amount", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      periodStart: "2027-01-15T00:00:00.000Z",
      periodEnd: "2027-02-15T00:00:00.000Z",
      subscriptionPeriodStart: "2027-01-15T00:00:00.000Z",
      subscriptionPeriodEnd: "2027-02-15T00:00:00.000Z",
    }))).toMatchObject({ status: "mismatch", reason: "period_overlap", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({
      periodStart: "2027-03-01T00:00:00.000Z",
      periodEnd: "2027-04-01T00:00:00.000Z",
      subscriptionPeriodStart: "2027-03-01T00:00:00.000Z",
      subscriptionPeriodEnd: "2027-04-01T00:00:00.000Z",
    }))).toMatchObject({ status: "mismatch", reason: "period", retryable: false })
    await unchanged()
    expect(await recordFailure(closedLease.jobId, closedLease.leaseToken, closed({}))).toMatchObject({
      status: "already_processed", reason: "period_already_paid", state: "ACTIVE",
    })
    await unchanged()

    const nextEvent = "evt_1P2abcDEF3ghi49P"
    const nextInvoice = "in_1P2abcDEF3ghi49P"
    await receive(nextEvent, nextInvoice, "invoice.payment_failed")
    const nextLease = await claim(nextEvent, armed.priceId)
    expect(await recordFailure(nextLease.jobId, nextLease.leaseToken, facts({
      eventId: nextEvent, invoiceId: nextInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity: commercialIdentity(armed),
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: "2027-02-01T00:00:00.000Z",
        periodEnd: "2027-03-01T00:00:00.000Z",
        subscriptionPeriodStart: "2027-02-01T00:00:00.000Z",
        subscriptionPeriodEnd: "2027-03-01T00:00:00.000Z",
      },
    }))).toMatchObject({ status: "settled", state: "PAST_DUE" })
    const moved = await rows<{ state: string; current_period_end: string }>(
      `select state, current_period_end from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(moved[0].state).toBe("PAST_DUE")
    expect(new Date(moved[0].current_period_end).toISOString()).toBe(renewalEnd)
    expect(await evidenceCount()).toBe(2)
  })

  it("keeps a confirmed cancellation visible when payment later needs attention", async () => {
    const armed = await preparedCheckout({
      amount: 4900,
      priceId: "price_1P2abcDEF3ghi49Q",
      sessionId: "cs_test_k1L2m3N4p5Q6r7S8t9U0v1W2",
    })
    await activate(armed, "evt_1P2abcDEF3ghi49Q", "in_1P2abcDEF3ghi49Q")
    const capeEvent = "evt_1P2abcDEF3ghi49R"
    await receive(capeEvent, "sub_1P2abcDEF3ghiJKL", "customer.subscription.updated")
    const capeLease = await claim(capeEvent, armed.priceId)
    const identity = commercialIdentity(armed)
    expect(await applyLifecycle(capeLease.jobId, capeLease.leaseToken, {
      eventId: capeEvent,
      eventType: "customer.subscription.updated",
      stripeSubscriptionId: "sub_1P2abcDEF3ghiJKL",
      stripeCustomerId: stripeCustomer,
      stripePriceId: armed.priceId,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: true,
      livemode: false,
      conflictingMetadata: false,
      commercialCustomerId: identity.commercialCustomerId,
      commercialSubscriptionId: identity.commercialSubscriptionId,
      acceptanceId: identity.acceptanceId,
      checkoutOperationId: identity.checkoutOperationId,
      subscriptionMetadataCustomerId: identity.subscriptionMetadataCustomerId,
      subscriptionMetadataSubscriptionId: identity.subscriptionMetadataSubscriptionId,
      subscriptionMetadataAcceptanceId: identity.subscriptionMetadataAcceptanceId,
      subscriptionMetadataOperationId: identity.subscriptionMetadataOperationId,
    })).toMatchObject({ status: "settled", state: "CANCEL_AT_PERIOD_END" })
    const failEvent = "evt_1P2abcDEF3ghi49S"
    const failInvoice = "in_1P2abcDEF3ghi49S"
    await receive(failEvent, failInvoice, "invoice.payment_failed")
    const failLease = await claim(failEvent, armed.priceId)
    expect(await recordFailure(failLease.jobId, failLease.leaseToken, facts({
      eventId: failEvent, invoiceId: failInvoice, priceId: armed.priceId, sessionId: armed.sessionId,
      amount: 4900, identity,
      overrides: {
        eventType: "invoice.payment_failed",
        invoiceStatus: "open",
        amountPaidMinor: 0,
        billingReason: "subscription_cycle",
        subscriptionStatus: "past_due",
        periodStart: renewalStart, periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart, subscriptionPeriodEnd: renewalEnd,
      },
    }))).toMatchObject({ status: "settled", state: "PAST_DUE" })
    const stored = await rows<{ state: string; cancel_at_period_end: boolean }>(
      `select state, cancel_at_period_end from public.commercial_subscriptions where id = $1`,
      [armed.prepared.subscription],
    )
    expect(stored[0]).toEqual({ state: "PAST_DUE", cancel_at_period_end: true })
    const adminUser = "a033a000-0000-4000-8000-0000000000bc"
    const adminToken = hash("staff-combined-session")
    await db.query(
      `insert into auth.users(id, email, email_confirmed_at) values ($1, 'admin@profilerelaunch.com', now())`,
      [adminUser],
    )
    await db.query(`update public.admin_identity set auth_user_id = $1, enabled = true where singleton`, [adminUser])
    await db.query(
      `insert into public.admin_sessions(token_hash, auth_user_id, last_seen_at, expires_at)
       values ($1, $2, now(), now() + interval '8 hours')`,
      [adminToken, adminUser],
    )
    const exceptions = await rpc<{ exceptions: Array<{ kind: string; state: string; cancelAtPeriodEnd: boolean }> }>(
      "admin_commercial_billing_exceptions_v1",
      [adminToken],
    )
    const kinds = exceptions.exceptions.map(item => item.kind).sort()
    expect(kinds).toContain("payment_needs_attention")
    expect(kinds).toContain("cancellation_confirmed")
    expect(exceptions.exceptions.find(item => item.kind === "cancellation_confirmed")).toMatchObject({
      state: "PAST_DUE",
      cancelAtPeriodEnd: true,
    })
    const posture = await rpc<{ subscriptions: Array<Record<string, unknown>> }>("customer_portal_commercial_billing_v1", [session])
    expect(posture.subscriptions[0]).toMatchObject({
      state: "PAST_DUE",
      cancelAtPeriodEnd: true,
      requestedCancelAtPeriodEnd: false,
    })
  })
})
