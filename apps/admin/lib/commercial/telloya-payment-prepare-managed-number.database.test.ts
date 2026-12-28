/**
 * PGlite rehearsal of payment preparation after Managed Business Number
 * acceptance. Applies 20261221140000 in this disposable database only.
 * Does not apply SQL to DEV or Production. Does not collect payment,
 * create Stripe Checkout, or mutate live records.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { migrationHead, pendingMigrations } from "../recovery/manifest"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { installTelloyaCatalogueFixture } from "./telloya-catalogue.fixture"

const db = new PGlite()
const admin = "c21c1400-0000-4000-8000-00000000a101"
const token = "c1".repeat(32)
const reason = "Approve the saved quotation after the offline demonstration."
const alex = "a033a000-0000-4000-8000-0000000000a1"
const alexAuth = "a033a000-0000-4000-8000-0000000000d4"
const actor = "a033a000-0000-4000-8000-0000000000aa"
const kitchen = "a033a000-0000-4000-8000-000000000015"
const oven = "a033a000-0000-4000-8000-000000000024"
const stripeCustomer = "cus_NffrFeUfNV2Hib"
const periodStart = "2026-12-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const renewalStart = "2027-01-01T00:00:00.000Z"
const renewalEnd = "2027-02-01T00:00:00.000Z"

type Result = Record<string, unknown>
let completeSession = ""
let planNumber = 240

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(randomBytes(32).toString("hex"))
  const started = await rpc<Result>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(`login did not start: ${JSON.stringify(started)}`)
  const confirmed = await rpc<Result>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${JSON.stringify(confirmed)}`)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<Result>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function readyEnquiry(email: string) {
  const payload = {
    fullName: "Alex Owner",
    email,
    phone: "07123456789",
    businessName: "Willowbrook salon",
    websiteUrl: "",
    country: "United Kingdom",
    service: "telloya",
    subject: "Telloya receptionist",
    details: "Please set up Telloya.",
    source: "telloya",
    planTier: "growth",
    locations: "Willowbrook salon",
    guardInterested: false,
    guardLocationCount: 0,
  }
  const enquiryId = (await db.query<{ id: string }>(
    `insert into public.enquiries(submission_key, fingerprint, source, payload, internal_status, ack_status)
     values (gen_random_uuid(), md5($1::text), 'telloya', $1::jsonb, 'SKIPPED', 'SKIPPED') returning id`,
    [JSON.stringify(payload)],
  )).rows[0].id
  const publicRef = `TY-26-${enquiryId.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6).padEnd(6, "2")}`
  await db.query("update public.enquiries set public_ref = $2 where id = $1", [enquiryId, publicRef])
  await db.query(
    `insert into admin_private.telloya_admin_demos(enquiry_id, status, completed_at, timezone, note, record_version)
     values ($1, 'COMPLETED', now(), 'Europe/London', 'Finished offline.', 2)`,
    [enquiryId],
  )
  expect((await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "bootstrap", { enquiryId },
  ])).status).toBe("success")
  let current = (await rows<{ id: string; record_version: number; customer_id: string; business_id: string }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1, 'email', $2, $3, $4)`,
    [current.customer_id, email, admin, reason],
  )
  const membershipVersion = (await rows<{ record_version: number }>(
    "select record_version from public.business_memberships where customer_id = $1 and business_id = $2",
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect((await rpc<Result>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion, "verified", reason, randomUUID(),
  ])).status).toBe("success")
  expect((await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: "Willowbrook salon",
      country: "United Kingdom",
    },
  ])).status).toBe("success")
  const guard = (await db.query<{ id: string }>(
    `insert into public.locations(business_id, location_name, country)
     values ($1, 'Guard annex', 'United Kingdom') returning id`,
    [current.business_id],
  )).rows[0].id
  current = (await rows<{ id: string; record_version: number; customer_id: string; business_id: string }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  await db.exec(syntheticPurchasingEstablishmentSql(current.business_id, admin, "GB"))
  return { enquiryId, ...current, guardId: guard }
}

async function saveDraft(input: {
  enquiryId: string
  managed: boolean
  guardIds: string[]
}) {
  const saved = await rpc<Result>("telloya_offer_draft_command_v1", [
    token, randomUUID(), "save", {
      enquiryId: input.enquiryId,
      expectedVersion: 0,
      planTier: "growth",
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: "",
      proposedGuardQuantity: input.guardIds.length,
      guardLocationIds: input.guardIds,
      proposedManagedBusinessNumber: input.managed,
      overageOptIn: false,
      overageCapPence: null,
      notes: "Quotation for payment-prepare Managed Business Number coverage.",
    },
  ])
  expect(saved).toMatchObject({ status: "success", version: 1 })
  return saved
}

async function issue(enquiryId: string, amount: number) {
  const prepared = await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
    token, randomUUID(), enquiryId, 1, reason,
  ])
  expect(prepared).toMatchObject({ status: "success", amountMinor: amount })
  const offer = (await rows<{
    id: string
    public_ref: string
    amount_minor: number
    customer_id: string
    business_id: string
  }>(
    `select sub.id, sub.public_ref, sub.amount_minor, sub.customer_id, sub.business_id
     from public.onboarding_requests request
     join public.commercial_subscriptions sub on sub.id = request.commercial_subscription_id
     where request.enquiry_id = $1`,
    [enquiryId],
  ))[0]
  return { ...prepared, offer }
}

async function acceptOffer(session: string, selector: string, priceMinor: number) {
  const readyOffer = await rpc<Result>("customer_portal_commercial_offer_v1", [session, selector])
  if (readyOffer.status !== "ready") throw new Error(`offer not ready ${JSON.stringify(readyOffer)}`)
  const agreement = readyOffer.agreement as { versionRef: string }
  const conditions = readyOffer.conditions as Record<string, unknown>
  const accepted = await rpc<Result>("customer_portal_commercial_offer_command_v1", [
    session, randomUUID(), selector, JSON.stringify({
      offerVersion: readyOffer.offerVersion,
      priceMinor,
      taxBehaviour: readyOffer.taxBehaviour,
      taxMinor: readyOffer.taxMinor,
      cadence: readyOffer.cadence,
      agreementRef: agreement.versionRef,
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: { business_authority: true },
      conditions: { ...conditions, overageOptIn: false, overageCapMinor: null },
    }),
  ])
  if (accepted.status !== "success") throw new Error(`accept ${JSON.stringify(accepted)}`)
  return accepted
}

async function acceptedGrowth(email: string, amount: number, managed: boolean, withGuard: boolean) {
  const opened = await readyEnquiry(email)
  await saveDraft({ enquiryId: opened.enquiryId, managed, guardIds: withGuard ? [opened.guardId] : [] })
  const issued = await issue(opened.enquiryId, amount)
  const authId = randomUUID()
  await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [authId, email])
  const session = await portalSession(email, authId)
  await acceptOffer(session, issued.offer.public_ref, amount)
  const billed = (await rows<{ billed: number }>(
    "select admin_private.commercial_billable_amount_v1($1) as billed",
    [issued.offer.id],
  ))[0].billed
  expect(billed).toBe(amount)
  return { ...issued, enquiryId: opened.enquiryId, session, customerId: issued.offer.customer_id }
}

function prepare(session: string, selector: string, request = randomUUID()) {
  return rpc<Result | null>("customer_portal_commercial_payment_prepare_v1", [session, request, selector])
}

async function counts(subscriptionId?: string) {
  const found = await rows<{
    preparations: number
    prices: number
    checkouts: number
    evidence: number
    receipts: number
  }>(
    `select
      (select count(*)::int from public.commercial_checkout_preparations
        where $1::uuid is null or subscription_id = $1) as preparations,
      (select count(*)::int from public.provider_operations
        where purpose = 'COMMERCIAL_PRICE' and ($1::uuid is null or commercial_subscription_id = $1)) as prices,
      (select count(*)::int from public.provider_operations
        where purpose = 'COMMERCIAL_CHECKOUT' and ($1::uuid is null or commercial_subscription_id = $1)) as checkouts,
      (select count(*)::int from public.commercial_payment_evidence
        where $1::uuid is null or subscription_id = $1) as evidence,
      (select count(*)::int from admin_private.customer_commercial_command_receipts) as receipts`,
    [subscriptionId ?? null],
  )
  return found[0]
}

async function completeOffer(ref: string, amount: number) {
  const terms = `COMPLETE-PAY-${ref.slice(-4)}`
  const id = randomUUID()
  const version = ++planNumber
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'COMPLETE', $2, 'DRAFT', now() - interval '30 days' + make_interval(mins => $2), 'MONTH', 'GBP', $3, 'NOT_APPLICABLE', $4)`,
    [id, version, amount, terms],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', 1, 'LOCATION'), ($1, 'GUARD', 1, 'LOCATION')`,
    [id],
  )
  await db.query(
    `update public.plan_versions set effective_to = now() - interval '30 days' + make_interval(mins => $2)
     where product_code = $1 and status = 'APPROVED' and effective_to is null`,
    ["COMPLETE", version],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, 'COMPLETE', $2, 'Complete service agreement',
      'This agreement covers the named Complete service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'COMPLETE', $2, 'Complete service agreement',
        'This agreement covers the named Complete service for the selected locations only.',
        'Cancel in writing before the next billing date.', $3::jsonb
      ),
      $3::jsonb, 'APPROVED', $4, now()
    )`,
    [randomUUID(), terms, confirmations, actor],
  )
  const base = amount - 999
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'GROWTH', 'Growth', 300, false, $3, 999, 25,
      admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, $3, 999, 25),
      'APPROVED', $4, now()
    )`,
    [randomUUID(), id, base, actor],
  )
  const subscription = randomUUID()
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', 'NOT_APPLICABLE', 'MONTH', $7)`,
    [subscription, ref, alex, kitchen, id, amount, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 1), ($1, 'GUARD', 1, 1)`,
    [subscription],
  )
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const request = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.pay@example.com', 'COMPLETE', 'VOICE', 'OFFERED', $4)`,
    [request, alex, kitchen, subscription],
  )
  await db.query(
    `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
    [request, oven],
  )
  const versionRow = await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  )
  return {
    subscription, ref, terms, amount, version: versionRow[0].record_version,
    conditions: {
      tier: "Growth", includedMinutes: 300, minutesRollover: false, baseAmountMinor: base,
      guardIncluded: true, guardUnitMinor: 999, guardQuantity: 1, overagePermitted: true, overageRateMinor: 25,
    },
  }
}

async function acceptComplete(prepared: Awaited<ReturnType<typeof completeOffer>>) {
  const accepted = await rpc<Result>("customer_portal_commercial_offer_command_v1", [
    completeSession, randomUUID(), prepared.ref, JSON.stringify({
      offerVersion: prepared.version,
      priceMinor: prepared.amount,
      taxBehaviour: "NOT_APPLICABLE",
      taxMinor: null,
      cadence: "MONTH",
      agreementRef: prepared.terms,
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: { business_authority: true },
      conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
    }),
  ])
  if (accepted.status !== "success") throw new Error(`complete accept ${JSON.stringify(accepted)}`)
}

function commercialIdentity(input: {
  customerId: string
  subscriptionId: string
  acceptanceId: string
  operationId: string
}) {
  return {
    commercialCustomerId: input.customerId,
    commercialSubscriptionId: input.subscriptionId,
    acceptanceId: input.acceptanceId,
    checkoutOperationId: input.operationId,
    checkoutMode: "subscription",
    checkoutStatus: "complete",
    checkoutPaymentStatus: "paid",
    checkoutLivemode: false,
    checkoutCustomerId: stripeCustomer,
    conflictingMetadata: false,
    checkoutMetadataCustomerId: input.customerId,
    checkoutMetadataSubscriptionId: input.subscriptionId,
    checkoutMetadataAcceptanceId: input.acceptanceId,
    checkoutMetadataOperationId: input.operationId,
    subscriptionMetadataCustomerId: input.customerId,
    subscriptionMetadataSubscriptionId: input.subscriptionId,
    subscriptionMetadataAcceptanceId: input.acceptanceId,
    subscriptionMetadataOperationId: input.operationId,
  }
}

function invoiceFacts(options: {
  eventId: string
  invoiceId: string
  priceId: string
  sessionId: string
  amount: number
  identity: ReturnType<typeof commercialIdentity>
  overrides?: Record<string, unknown>
}) {
  const subscriptionId = "sub_1P2abcDEF3ghiMBN"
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

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261227160000_intake_preserve_customer_identity_v1.sql", "20261228120000_customer_portal_message_action_status_v1.sql"])
  expect(migrationHead.filename).toBe("20261228120000_customer_portal_message_action_status_v1.sql")
  expect(migrationHead.appliedToDev).toBe(false)
  expect(migrationHead.containsDataChange).toBe(false)
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ('${alexAuth}', 'alex.pay@example.com', now()),
      ('${actor}', 'actor.pay@example.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${alex}', 'Alex Baker', 'alex.pay@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${alex}', 'email', 'alex.pay@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values ('${kitchen}', 'Complete Kitchen');
    insert into public.locations(id, business_id, country, location_name)
      values ('${oven}', '${kitchen}', 'GB', 'Oven');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
      values ('${alex}', '${kitchen}', 'verified', now(), '${actor}', 'Mailbox already proved for Kitchen');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(kitchen, actor, "GB"))
  await installTelloyaCatalogueFixture(db, admin)
  completeSession = await portalSession("alex.pay@example.com", alexAuth)
}, 180_000)

beforeEach(async () => {
  await db.exec("SAVEPOINT payment_mbn")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT payment_mbn")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("Telloya payment preparation includes Managed Business Number", () => {
  it("keeps the helper and prepare command away from browser roles", async () => {
    const privilege = await rows<{
      helper_anon: boolean
      helper_auth: boolean
      helper_service: boolean
      prepare_anon: boolean
      prepare_auth: boolean
      prepare_service: boolean
    }>(
      `select
        has_function_privilege('anon', 'admin_private.commercial_managed_number_charge_v1(uuid, boolean, integer, integer)', 'EXECUTE') as helper_anon,
        has_function_privilege('authenticated', 'admin_private.commercial_managed_number_charge_v1(uuid, boolean, integer, integer)', 'EXECUTE') as helper_auth,
        has_function_privilege('service_role', 'admin_private.commercial_managed_number_charge_v1(uuid, boolean, integer, integer)', 'EXECUTE') as helper_service,
        has_function_privilege('anon', 'public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean)', 'EXECUTE') as prepare_anon,
        has_function_privilege('authenticated', 'public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean)', 'EXECUTE') as prepare_auth,
        has_function_privilege('service_role', 'public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean)', 'EXECUTE') as prepare_service`,
    )
    expect(privilege[0]).toEqual({
      helper_anon: false, helper_auth: false, helper_service: false,
      prepare_anon: false, prepare_auth: false, prepare_service: true,
    })
  })

  it("prepares Growth with no add-ons at £79.00", async () => {
    const ready = await acceptedGrowth("growth.none@example.test", 7900, false, false)
    const started = await prepare(ready.session, ready.offer.public_ref)
    expect(started).toMatchObject({ status: "success", existing: false, amountMinor: 7900, guardQuantity: 0, guardChargeMinor: 0 })
    expect((await counts(ready.offer.id)).preparations).toBe(1)
  })

  it("prepares Growth plus Managed Business Number at £88.99 and reports payment as eligible", async () => {
    const ready = await acceptedGrowth("growth.mbn@example.test", 8899, true, false)
    const panel = await rpc<Result>("telloya_offer_admin_v1", [token, ready.enquiryId])
    expect(panel).toMatchObject({
      status: "ready",
      state: "ACCEPTED",
      amountMinor: 8899,
      managedBusinessNumberIncluded: true,
      managedBusinessNumberAmountMinor: 999,
      managedRoutingMinutes: 1000,
      paymentStatus: "none",
      paymentEligible: true,
      agreementAccepted: true,
    })
    const before = await counts(ready.offer.id)
    expect(before.preparations).toBe(0)
    expect(before.prices).toBe(0)
    expect(before.checkouts).toBe(0)
    expect(before.evidence).toBe(0)
    const request = randomUUID()
    const first = await prepare(ready.session, ready.offer.public_ref, request)
    expect(first).toMatchObject({
      status: "success",
      existing: false,
      state: "PAYMENT_PENDING",
      amountMinor: 8899,
      currency: "GBP",
      cadence: "MONTH",
      productName: "Telloya",
      guardQuantity: 0,
      guardChargeMinor: 0,
    })
    const replay = await prepare(ready.session, ready.offer.public_ref, request)
    expect(replay).toEqual({ ...first, existing: true })
    const duplicate = await prepare(ready.session, ready.offer.public_ref)
    expect(duplicate).toMatchObject({
      status: "success",
      existing: true,
      amountMinor: 8899,
      providerOperationId: first?.providerOperationId,
      priceOperationId: first?.priceOperationId,
    })
    const after = await counts(ready.offer.id)
    expect(after.preparations).toBe(1)
    expect(after.prices).toBe(1)
    expect(after.checkouts).toBe(1)
    expect(after.evidence).toBe(0)
    const pendingPanel = await rpc<Result>("telloya_offer_admin_v1", [token, ready.enquiryId])
    expect(pendingPanel).toMatchObject({ paymentStatus: "verifying", paymentEligible: true, state: "PAYMENT_PENDING" })
  })

  it("prepares Growth plus one Guard at £88.99 without Managed Business Number", async () => {
    const ready = await acceptedGrowth("growth.guard@example.test", 8899, false, true)
    const started = await prepare(ready.session, ready.offer.public_ref)
    expect(started).toMatchObject({ status: "success", amountMinor: 8899, guardQuantity: 1, guardChargeMinor: 999 })
  })

  it("prepares Growth plus both add-ons at £98.98", async () => {
    const ready = await acceptedGrowth("growth.both@example.test", 9898, true, true)
    const billed = (await rows<{ billed: number }>(
      "select admin_private.commercial_billable_amount_v1($1) as billed",
      [ready.offer.id],
    ))[0].billed
    expect(billed).toBe(9898)
    const started = await prepare(ready.session, ready.offer.public_ref)
    expect(started).toMatchObject({ status: "success", amountMinor: 9898, guardQuantity: 1, guardChargeMinor: 999 })
  })

  it("refuses a mismatched Managed Business Number amount", async () => {
    const ready = await acceptedGrowth("growth.mismatch@example.test", 8899, true, false)
    await db.exec("set local session_replication_role = replica")
    await db.exec(`
      alter table public.commercial_offer_acceptances
        drop constraint if exists commercial_offer_acceptances_managed_shape,
        drop constraint if exists commercial_offer_acceptances_price_composition
    `)
    await db.query(
      `update public.commercial_offer_acceptances
       set managed_business_number_amount_minor = 500
       where subscription_id = $1`,
      [ready.offer.id],
    )
    await db.exec("set local session_replication_role = origin")
    expect(await prepare(ready.session, ready.offer.public_ref)).toMatchObject({ status: "conflict" })
    expect((await counts(ready.offer.id)).preparations).toBe(0)
  })

  it("refuses an accepted Managed Business Number without its routing row", async () => {
    const missing = await acceptedGrowth("growth.missingrow@example.test", 8899, true, false)
    await db.exec("set local session_replication_role = replica")
    await db.query("delete from admin_private.commercial_offer_managed_number where subscription_id = $1", [missing.offer.id])
    await db.exec("set local session_replication_role = origin")
    expect(await prepare(missing.session, missing.offer.public_ref)).toMatchObject({ status: "conflict" })
    expect((await counts(missing.offer.id)).preparations).toBe(0)
  })

  it("replays a stored conflict receipt and still allows a fresh request UUID", async () => {
    const ready = await acceptedGrowth("growth.fresh@example.test", 8899, true, false)
    const staleRequest = randomUUID()
    await db.query(
      `insert into admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
       values ($1, $2, $3, '{"status":"conflict"}'::jsonb)`,
      [staleRequest, ready.customerId, `${ready.offer.public_ref}|unset`],
    )
    expect(await prepare(ready.session, ready.offer.public_ref, staleRequest)).toMatchObject({ status: "conflict" })
    expect((await counts(ready.offer.id)).preparations).toBe(0)
    const stored = await rows<{ response: Result }>(
      `select response from admin_private.customer_commercial_command_receipts where request_id = $1`,
      [staleRequest],
    )
    expect(stored[0].response).toEqual({ status: "conflict" })
    const fresh = await prepare(ready.session, ready.offer.public_ref, randomUUID())
    expect(fresh).toMatchObject({ status: "success", existing: false, amountMinor: 8899 })
    expect((await counts(ready.offer.id)).preparations).toBe(1)
  })

  it("still prepares Complete without Managed Business Number", async () => {
    const prepared = await completeOffer("VC-26-CMP2AB", 14900)
    await acceptComplete(prepared)
    const started = await prepare(completeSession, prepared.ref)
    expect(started).toMatchObject({
      status: "success",
      productName: "Complete",
      amountMinor: 14900,
      guardQuantity: 1,
      guardChargeMinor: 999,
    })
  })

  it("settles the initial invoice and a renewal at the Managed Business Number total", async () => {
    const ready = await acceptedGrowth("growth.settle@example.test", 8899, true, false)
    const started = await prepare(ready.session, ready.offer.public_ref)
    expect(started?.status).toBe("success")
    const priceId = "price_1P2abcDEF3ghiMBN"
    const sessionId = "cs_test_a1B2c3D4e5F6g7H8i9J0kMBN"
    const initialEvent = "evt_1P2abcDEF3ghiMBN"
    const initialInvoice = "in_1P2abcDEF3ghiMBN"
    const renewalEvent = "evt_1P2abcDEF3ghiMBR"
    const renewalInvoice = "in_1P2abcDEF3ghiMBR"
    expect((await rpc<Result>("commercial_payment_record_price_v1", [
      started?.priceOperationId, priceId, "prod_mbnsettle01",
    ])).status).toBe("success")
    await db.query(
      `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1, $2)`,
      [ready.customerId, stripeCustomer],
    )
    expect((await rpc<Result>("commercial_payment_record_checkout_v1", [
      started?.providerOperationId, sessionId,
    ])).status).toBe("success")
    const identity = commercialIdentity({
      customerId: ready.customerId,
      subscriptionId: ready.offer.id,
      acceptanceId: String(started?.acceptanceId),
      operationId: String(started?.providerOperationId),
    })
    await rpc("payment_receive_stripe_event_v1", [initialEvent, "invoice.paid", initialInvoice, false])
    const leased = await rpc<Result>("commercial_payment_invoice_claim_v1", [initialEvent, priceId, stripeCustomer])
    expect(leased.status).toBe("success")
    const initial = invoiceFacts({
      eventId: initialEvent,
      invoiceId: initialInvoice,
      priceId,
      sessionId,
      amount: 8899,
      identity,
    })
    expect(await rpc<Result>("commercial_payment_settle_initial_invoice_v1", [
      leased.jobId, leased.leaseToken, JSON.stringify(initial),
    ])).toMatchObject({ status: "settled", state: "ACTIVE" })
    expect((await counts(ready.offer.id)).evidence).toBe(1)
    expect((await rows<{ state: string; amount_minor: number }>(
      "select state, amount_minor from public.commercial_subscriptions where id = $1",
      [ready.offer.id],
    ))[0]).toEqual({ state: "ACTIVE", amount_minor: 8899 })

    await rpc("payment_receive_stripe_event_v1", [renewalEvent, "invoice.paid", renewalInvoice, false])
    const renewalLease = await rpc<Result>("commercial_payment_invoice_claim_v1", [renewalEvent, priceId, stripeCustomer])
    expect(renewalLease.status).toBe("success")
    const renewal = invoiceFacts({
      eventId: renewalEvent,
      invoiceId: renewalInvoice,
      priceId,
      sessionId,
      amount: 8899,
      identity,
      overrides: {
        billingReason: "subscription_cycle",
        periodStart: renewalStart,
        periodEnd: renewalEnd,
        subscriptionPeriodStart: renewalStart,
        subscriptionPeriodEnd: renewalEnd,
      },
    })
    expect(await rpc<Result>("commercial_payment_settle_renewal_invoice_v1", [
      renewalLease.jobId, renewalLease.leaseToken, JSON.stringify(renewal),
    ])).toMatchObject({ status: "settled", state: "ACTIVE" })
    expect((await counts(ready.offer.id)).evidence).toBe(2)
  })
})
