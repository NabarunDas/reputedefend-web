import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { defaultWeeklyHours, emptyQuestionnaireAnswers } from "./setup-questionnaire-types"

const db = new PGlite()
const alex = "a044a200-0000-4000-8000-0000000000a1"
const alexAuth = "a044a200-0000-4000-8000-0000000000d4"
const blake = "a044a200-0000-4000-8000-0000000000b2"
const blakeAuth = "a044a200-0000-4000-8000-0000000000d5"
const actor = "a044a200-0000-4000-8000-0000000000aa"
const adminUser = "11111111-1111-4111-8111-111111111111"
const bakery = "a044a200-0000-4000-8000-000000000011"
const other = "a044a200-0000-4000-8000-000000000012"
const high = "a044a200-0000-4000-8000-000000000021"
const dock = "a044a200-0000-4000-8000-000000000022"
const yard = "a044a200-0000-4000-8000-000000000023"
const stripeCustomer = "cus_NffrPref04"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const adminToken = "c".repeat(64)
const sqlPath = new URL("../../../../supabase/migrations/20261204200000_commercial_setup_preference_review_v1.sql", import.meta.url)

type Row = Record<string, unknown>
let session = ""
let blakeSession = ""
let planNumber = 900
let refNumber = 0
let serial = 0
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function nextRef() {
  let cursor = refNumber + 210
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
    priceId: `price_Prf${suffix}`,
    sessionId: `cs_test_prf${suffix}`,
    eventId: `evt_prf${suffix}`,
    invoiceId: `in_prf${suffix}`,
    stripeSubscriptionId: `sub_prf${suffix}`,
  }
}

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

async function portalSession(email: string, authUser: string) {
  const pending = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])).status).toBe("ok")
  expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])).status).toBe("ok")
  const sessionHash = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])).status).toBe("ok")
  return sessionHash
}

async function agreement(versionRef: string) {
  const title = "Telloya service agreement"
  const body = "This agreement covers the named Telloya service for the selected locations only."
  const cancellation = "Cancel in writing before the next billing date."
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, 'TELLOYA', $2, $3, $4, $5,
      admin_private.commercial_agreement_hash_v1('TELLOYA', $2, $3, $4, $5, $6::jsonb),
      $6::jsonb, 'APPROVED', $7, now()
    )`,
    [randomUUID(), versionRef, title, body, cancellation, confirmations, actor],
  )
}

async function offer(business: string, locations: string[], amount: number) {
  const ref = nextRef()
  const terms = `TELLOYA-PRF-${ref.slice(-4)}`
  const id = randomUUID()
  const version = ++planNumber
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', $2, 'DRAFT', now() - interval '30 days' + make_interval(mins => $2), 'MONTH', 'GBP', $3, 'NOT_APPLICABLE', $4)`,
    [id, version, amount, terms],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', $2, 'LOCATION')`,
    [id, locations.length],
  )
  await db.query(
    `update public.plan_versions set effective_to = now() - interval '30 days' + make_interval(mins => $2)
     where product_code = $1 and status = 'APPROVED' and effective_to is null`,
    ["TELLOYA", version],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])
  await agreement(terms)
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'BASIC', 'Basic', 100, false, $3, null, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 100, false, $3, null, 25),
      'APPROVED', $4, now()
    )`,
    [randomUUID(), id, amount, actor],
  )
  const subscription = randomUUID()
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', 'NOT_APPLICABLE', null, 'MONTH', $7)`,
    [subscription, ref, alex, business, id, amount, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', $2, $2)`,
    [subscription, locations.length],
  )
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const requestRow = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.pref04@example.com', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [requestRow, alex, business, subscription],
  )
  for (const location of locations) {
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [requestRow, location],
    )
  }
  const recordVersion = (await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  ))[0].record_version
  return { ref, subscription, business, amount, version: recordVersion, terms }
}

function consent(prepared: Awaited<ReturnType<typeof offer>>) {
  return {
    offerVersion: prepared.version,
    priceMinor: prepared.amount,
    taxBehaviour: "NOT_APPLICABLE",
    taxMinor: null,
    cadence: "MONTH",
    agreementRef: prepared.terms,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations: { business_authority: true },
    conditions: {
      tier: "Basic",
      includedMinutes: 100,
      minutesRollover: false,
      baseAmountMinor: prepared.amount,
      guardIncluded: false,
      guardUnitMinor: null,
      guardQuantity: 0,
      overagePermitted: true,
      overageRateMinor: 25,
      overageOptIn: false,
      overageCapMinor: null,
    },
  }
}

async function prepareCheckout(options: { business?: string; locations?: string[]; amount?: number } = {}) {
  const ids = stripeIds()
  const prepared = await offer(options.business ?? bakery, options.locations ?? [high, dock], options.amount ?? 4900)
  const accepted = await rpc<Row>("customer_portal_commercial_offer_command_v1", [
    session, randomUUID(), prepared.ref, JSON.stringify(consent(prepared)),
  ])
  expect(accepted?.status).toBe("success")
  const started = await rpc<Row>("customer_portal_commercial_payment_prepare_v1", [session, randomUUID(), prepared.ref])
  expect(started?.status).toBe("success")
  const priced = await rpc<Row>("commercial_payment_record_price_v1", [started.priceOperationId, ids.priceId, `prod_${ids.priceId.slice(6, 18)}`])
  expect(priced?.status).toBe("success")
  await db.query(
    `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1, $2) on conflict (customer_id) do nothing`,
    [alex, stripeCustomer],
  )
  const recorded = await rpc<Row>("commercial_payment_record_checkout_v1", [started.providerOperationId, ids.sessionId])
  expect(recorded?.status).toBe("success")
  return { prepared, started, ...ids, amount: prepared.amount }
}

function facts(armed: Awaited<ReturnType<typeof prepareCheckout>>, overrides: Record<string, unknown> = {}) {
  return {
    eventId: armed.eventId,
    invoiceId: armed.invoiceId,
    checkoutSessionId: armed.sessionId,
    stripeCustomerId: stripeCustomer,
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
    subscriptionCustomerId: stripeCustomer,
    subscriptionPriceId: armed.priceId,
    subscriptionQuantity: 1,
    subscriptionPeriodStart: periodStart,
    subscriptionPeriodEnd: periodEnd,
    commercialCustomerId: alex,
    commercialSubscriptionId: armed.prepared.subscription,
    acceptanceId: String(armed.started.acceptanceId),
    checkoutOperationId: String(armed.started.providerOperationId),
    checkoutMode: "subscription",
    checkoutStatus: "complete",
    checkoutPaymentStatus: "paid",
    checkoutLivemode: false,
    checkoutCustomerId: stripeCustomer,
    conflictingMetadata: false,
    checkoutMetadataCustomerId: alex,
    checkoutMetadataSubscriptionId: armed.prepared.subscription,
    checkoutMetadataAcceptanceId: String(armed.started.acceptanceId),
    checkoutMetadataOperationId: String(armed.started.providerOperationId),
    subscriptionMetadataCustomerId: alex,
    subscriptionMetadataSubscriptionId: armed.prepared.subscription,
    subscriptionMetadataAcceptanceId: String(armed.started.acceptanceId),
    subscriptionMetadataOperationId: String(armed.started.providerOperationId),
    ...overrides,
  }
}

async function beginSetup(subscription: string, business: string) {
  const current = await rows<{ subscription_version: number; request_id: string; request_version: number }>(
    `select subscription.record_version as subscription_version, request.id as request_id,
            request.record_version as request_version
     from public.commercial_subscriptions subscription
     join public.onboarding_requests request on request.commercial_subscription_id = subscription.id
     where subscription.id = $1 and request.state not in ('CLOSED', 'DECLINED')`,
    [subscription],
  )
  return rpc<Row>("admin_commercial_begin_setup_v1", [
    adminToken,
    randomUUID(),
    subscription,
    current[0].subscription_version,
    JSON.stringify({
      customerId: alex,
      businessId: business,
      onboardingRequestId: current[0].request_id,
      onboardingVersion: current[0].request_version,
      reason: "Begin setup after the verified payment.",
    }),
  ])
}

async function pay(options: Parameters<typeof prepareCheckout>[0] = {}) {
  const armed = await prepareCheckout(options)
  await rpc("payment_receive_stripe_event_v1", [armed.eventId, "invoice.paid", armed.invoiceId, false])
  const leased = await rpc<Row>("commercial_payment_invoice_claim_v1", [armed.eventId, armed.priceId, stripeCustomer])
  const settled = await rpc<Row>("commercial_payment_settle_initial_invoice_v1", [
    leased.jobId, leased.leaseToken, JSON.stringify(facts(armed)),
  ])
  expect(settled?.status).toBe("settled")
  return armed
}

function sampleAnswers(tradingName = "Harbour Bakery") {
  const answers = emptyQuestionnaireAnswers()
  answers.business.tradingName = tradingName
  answers.business.description = "Local bakery for the neighbourhood."
  answers.business.faqs = [
    { question: "Do you take cake orders?", answer: "Yes, with two days’ notice." },
    { question: "Evening cover?", answer: "" },
  ]
  answers.hours.timezone = "Europe/London"
  answers.hours.openingHours = defaultWeeklyHours()
  answers.receptionist.greeting = "Thank you for calling Harbour Bakery. How can I help you today?"
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.calls.callbackRequests = "offer_callback"
  answers.calls.urgentEnquiries = "escalate_urgently"
  answers.calls.escalation = "share_approved_contact"
  answers.receptionist.personality = "friendly"
  answers.calls.newEnquiries = "capture_details_and_message"
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
  answers.notifications.primaryRecipientName = "Alex Baker"
  answers.notifications.primaryRecipientEmail = "alex.pref04@example.com"
  return answers
}

async function saveQuestionnaire(ref: string, expectedVersion: number, answers = sampleAnswers()) {
  return rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
    session, randomUUID(), ref, "save", expectedVersion, "review", answers, {}, [],
  ])
}

async function adminSaveQuestionnaire(subscription: string, expectedVersion: number, answers = sampleAnswers(), overrides: unknown[] = []) {
  return rpc<Row>("admin_commercial_setup_questionnaire_command_v1", [
    adminToken, randomUUID(), subscription, expectedVersion, "review", answers, {}, overrides,
  ])
}

async function adminConsult(subscription: string, operation: string, expectedVersion: number, payload: Record<string, unknown>, request = randomUUID()) {
  return rpc<Row>("admin_commercial_setup_consultation_command_v1", [
    adminToken, request, subscription, operation, expectedVersion, payload,
  ])
}

async function adminReview(subscription: string, operation: string, expectedVersion: number, payload: Record<string, unknown> = {}, request = randomUUID()) {
  return rpc<Row>("admin_commercial_setup_preference_review_command_v1", [
    adminToken, request, subscription, operation, expectedVersion, payload,
  ])
}

async function customerReview(selector: string, operation: "confirm" | "request_changes", expectedReviewVersion: number, payload: Record<string, unknown> = {}, token = session, request = randomUUID()) {
  return rpc<Row>("customer_portal_setup_preference_review_command_v1", [
    token, request, selector, operation, expectedReviewVersion, payload,
  ])
}

async function completeConsultation(subscription: string, expectedVersion: number, reviewedVersion: number) {
  const arranged = await adminConsult(subscription, "arrange", expectedVersion, {
    arrangedAt: "2026-12-10T15:00:00.000Z",
    arrangedTimezone: "Europe/London",
    contactMethod: "telephone",
    meetingDetails: "Call the bakery landline.",
    customerNotes: "Prefer afternoon.",
  })
  expect(arranged).toMatchObject({ status: "ok" })
  const completed = await adminConsult(subscription, "complete", Number(arranged.recordVersion), {
    reviewedQuestionnaireVersion: reviewedVersion,
    outstandingInformation: "Need holiday hours",
    agreedNextActions: "Publish after hours",
    internalNotes: "Do not show this",
  })
  expect(completed).toMatchObject({ status: "ok", consultationStatus: "completed" })
  return completed
}

async function noSideEffects(subscription: string) {
  const found = await rows<{ prefs: number; live: number; mail: number; numbers: number }>(
    `select
      (select count(*)::int from admin_private.commercial_location_preferences where subscription_id = $1) as prefs,
      (select count(*)::int from public.service_provisions provision
        join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
        where entitlement.commercial_subscription_id = $1 and provision.state = 'LIVE') as live,
      (select count(*)::int from public.communications where template_key in (
        'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 'SETUP_CONSULTATION_ARRANGED', 'SETUP_CONSULTATION_RESCHEDULED',
        'SETUP_CONSULTATION_CANCELLED', 'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED',
        'SETUP_RECEPTIONIST_REVIEW'
      )) as mail,
      (select count(*)::int from admin_private.commercial_location_configurations where subscription_id = $1) as numbers`,
    [subscription],
  )
  expect(found[0].live).toBe(0)
  expect(found[0].mail).toBe(0)
  expect(found[0].numbers).toBe(0)
  expect(found[0].prefs).toBeGreaterThanOrEqual(0)
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.pref04@example.com', now()),
      ('${blakeAuth}', 'blake.pref04@example.com', now()),
      ('${actor}', 'actor.pref04@example.com', now()),
      ('${adminUser}', 'admin@profilerelaunch.com', now())
    on conflict (id) do nothing;
    update public.admin_identity set auth_user_id = '${adminUser}', enabled = true where singleton;
    insert into public.customers(id, full_name, email, phone) values
      ('${alex}', 'Alex Baker', 'alex.pref04@example.com', '02079460958'),
      ('${blake}', 'Blake Porter', 'blake.pref04@example.com', null);
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.pref04@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${blake}', 'email', 'blake.pref04@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values
      ('${bakery}', 'Harbour Bakery'),
      ('${other}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock'),
      ('${yard}', '${other}', 'GB', 'Yard');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
      ('${alex}', '${other}', 'verified', now(), '${actor}', 'Mailbox already proved for Other Bakery'),
      ('${blake}', '${other}', 'verified', now(), '${actor}', 'Mailbox already proved for Other Bakery');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(other, actor, "GB"))
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
     on conflict (code) do nothing`,
  )
  session = await portalSession("alex.pref04@example.com", alexAuth)
  blakeSession = await portalSession("blake.pref04@example.com", blakeAuth)
  await db.query(
    `insert into public.admin_sessions(token_hash, auth_user_id, created_at, last_seen_at, expires_at)
     values ($1, $2, now(), now(), now() + interval '12 hours')`,
    [adminToken, adminUser],
  )
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT setup_pref")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT setup_pref")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("commercial setup preference review", () => {
  it("keeps RPCs service-role only, templates draft, and private tables closed", async () => {
    const source = readFileSync(sqlPath, "utf8")
    expect(source).toContain("Do not apply this file to hosted DEV or Production without")
    expect(source).toContain("does not call Retell")
    expect(source).toContain("provisioningAllowed")
    expect(source).toContain("'DRAFT'")
    const privilege = await rows<{
      customer_anon: boolean
      customer_auth: boolean
      customer_service: boolean
      admin_service: boolean
      tables_service: boolean
    }>(
      `select
        has_function_privilege('anon', 'public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)', 'EXECUTE') as customer_anon,
        has_function_privilege('authenticated', 'public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)', 'EXECUTE') as customer_auth,
        has_function_privilege('service_role', 'public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)', 'EXECUTE') as customer_service,
        has_function_privilege('service_role', 'public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)', 'EXECUTE') as admin_service,
        has_table_privilege('service_role', 'admin_private.commercial_setup_preference_reviews', 'SELECT') as tables_service`,
    )
    expect(privilege[0]).toEqual({
      customer_anon: false,
      customer_auth: false,
      customer_service: true,
      admin_service: true,
      tables_service: false,
    })
    const templates = await rows<{ template_key: string; status: string }>(
      `select distinct template_key, status from admin_private.communication_templates
       where template_key like 'SETUP_%' order by template_key`,
    )
    expect(templates.map(row => row.template_key)).toEqual([
      "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
      "SETUP_CONSULTATION_ARRANGED",
      "SETUP_CONSULTATION_CANCELLED",
      "SETUP_CONSULTATION_RESCHEDULED",
      "SETUP_PREFERENCES_CONFIRMED",
      "SETUP_PREFERENCES_READY",
      "SETUP_RECEPTIONIST_REVIEW",
    ])
    expect(templates.every(row => row.status === "DRAFT")).toBe(true)
  })

  it("covers self-serve and assisted paths, confirmation, change requests, stale versions, and no side effects", async () => {
    const unpaid = await prepareCheckout({ business: other, locations: [yard] })
    expect(await rpc<Row>("admin_commercial_setup_preference_review_v1", [adminToken, unpaid.prepared.subscription])).toMatchObject({
      status: "denied",
    })

    const armed = await pay()
    const subscription = armed.prepared.subscription
    const ref = armed.prepared.ref
    expect(await beginSetup(subscription, bakery)).toMatchObject({ status: "success", entitlementCount: 2 })

    expect(await rpc<Row>("customer_portal_setup_preference_review_v1", [session, ref])).toMatchObject({
      status: "ready",
      customerState: "none",
    })
    expect(await adminReview(subscription, "prepare", 0)).toMatchObject({ status: "invalid", reason: "consultation" })

    const saved = await saveQuestionnaire(ref, 0)
    expect(saved).toMatchObject({ status: "ok", recordVersion: 1 })
    const submitted = await rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
      session, randomUUID(), ref, "submit", 1, "review", sampleAnswers(), {}, [],
    ])
    expect(submitted).toMatchObject({ status: "ok", draftStatus: "submitted" })

    const arrangedOnly = await adminConsult(subscription, "arrange", 1, {
      arrangedAt: "2026-12-10T15:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Call the bakery.",
      customerNotes: null,
    })
    expect(arrangedOnly).toMatchObject({ status: "ok" })
    expect(await adminReview(subscription, "prepare", 0)).toMatchObject({ status: "invalid", reason: "consultation" })

    const completed = await adminConsult(subscription, "complete", Number(arrangedOnly.recordVersion), {
      reviewedQuestionnaireVersion: 2,
      outstandingInformation: "Need holiday hours",
      agreedNextActions: "Publish after hours",
      internalNotes: "Do not show this",
    })
    expect(completed).toMatchObject({ status: "ok" })

    const beforePrepare = await rpc<Row>("customer_portal_setup_preference_review_v1", [session, ref])
    expect(beforePrepare).toMatchObject({ customerState: "preparing" })
    expect(JSON.stringify(beforePrepare)).not.toMatch(/Do not show this|internalNotes|internal_notes/)

    const prepared = await adminReview(subscription, "prepare", 0)
    expect(prepared).toMatchObject({ status: "ok", reviewStatus: "draft", reviewVersion: 1, recordVersion: 1 })
    const replayKey = randomUUID()
    const firstPrepare = await adminReview(subscription, "prepare", 1, {}, replayKey)
    expect(firstPrepare).toMatchObject({ status: "ok", recordVersion: 2 })
    expect(await adminReview(subscription, "prepare", 1, {}, replayKey)).toEqual(firstPrepare)

    const assisted = await adminSaveQuestionnaire(subscription, 2, {
      ...sampleAnswers(),
      business: { ...sampleAnswers().business, description: "Admin captured remaining hours." },
    }, [{ locationId: high, locationName: "High Street", hours: { timezone: "Europe/London", holidayNotes: "Closed bank holidays." } }])
    expect(assisted).toMatchObject({ status: "ok" })

    const refreshed = await adminReview(subscription, "prepare", 2)
    expect(refreshed).toMatchObject({ status: "ok", reviewStatus: "draft" })

    const savedDraft = await adminReview(subscription, "save_draft", Number(refreshed.recordVersion), {
      answers: sampleAnswers(),
      uncertainty: {},
      locationOverrides: [{ locationId: high, locationName: "High Street", hours: { timezone: "Europe/London", holidayNotes: "Closed bank holidays." } }],
      outstandingInformation: "Showroom cover still to confirm.",
      agreedNextActions: "Publish for customer review.",
    })
    expect(savedDraft).toMatchObject({ status: "ok", reviewStatus: "draft" })

    const stolenOverride = await adminReview(subscription, "save_draft", Number(savedDraft.recordVersion), {
      answers: sampleAnswers(),
      uncertainty: {},
      locationOverrides: [{ locationId: yard, locationName: "Yard", hours: { timezone: "Europe/London" } }],
    })
    expect(stolenOverride).toMatchObject({ status: "invalid", reason: "location" })

    const published = await adminReview(subscription, "publish", Number(savedDraft.recordVersion))
    expect(published).toMatchObject({ status: "ok", reviewStatus: "ready_for_review", reviewVersion: 1 })

    const customerReady = await rpc<Row>("customer_portal_setup_preference_review_v1", [session, ref])
    expect(customerReady).toMatchObject({ customerState: "ready_for_review" })
    expect(JSON.stringify(customerReady)).not.toMatch(/Do not show this|internalNotes|internal_notes|prepared_by_staff/)
    expect(((customerReady.review as Row).answers as Row).business).toMatchObject({ tradingName: "Harbour Bakery" })

    expect(await customerReview(ref, "confirm", 1, {}, blakeSession)).toMatchObject({ status: "unavailable" })
    expect(await customerReview(ref, "confirm", 99)).toMatchObject({ status: "stale" })

    const changeKey = randomUUID()
    const requested = await customerReview(ref, "request_changes", 1, { notes: "Please use a calmer greeting." }, session, changeKey)
    expect(requested).toMatchObject({ status: "ok", reviewStatus: "change_requested" })
    expect(await customerReview(ref, "request_changes", 1, { notes: "Please use a calmer greeting." }, session, changeKey)).toEqual(requested)
    expect(await customerReview(ref, "confirm", 1)).toMatchObject({ status: "invalid" })

    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const queued = queue.items.find(item => item.reference === ref)
    expect(queued).toMatchObject({
      preferenceReviewStatus: "change_requested",
      setupFilter: "preferences_change_requested",
      nextAction: "Review requested preference changes",
    })

    const revised = await adminReview(subscription, "revise", Number(requested.recordVersion))
    expect(revised).toMatchObject({ status: "ok", reviewStatus: "draft", reviewVersion: 2 })
    const republished = await adminReview(subscription, "publish", Number(revised.recordVersion))
    expect(republished).toMatchObject({ status: "ok", reviewStatus: "ready_for_review", reviewVersion: 2 })

    const staleConfirm = await customerReview(ref, "confirm", 1)
    expect(staleConfirm).toMatchObject({ status: "stale" })

    const confirmed = await customerReview(ref, "confirm", 2)
    expect(confirmed).toMatchObject({ status: "ok", reviewStatus: "confirmed", readinessStatus: "input_ready" })
    expect(confirmed.adoption).toMatchObject({ status: "recorded" })
    const adopted = await rows<{ accent: string; callback: string; urgent: string; direct: string }>(
      `select accent, callback_instructions as callback, urgent_rules as urgent, direct_contact_rules as direct
       from admin_private.commercial_location_preferences where subscription_id = $1`,
      [subscription],
    )
    expect(adopted).toHaveLength(2)
    expect(adopted.every(row => row.accent === "No preference")).toBe(true)
    expect(adopted.every(row => row.callback === "Offer a callback. No preferred callback time was approved, so do not promise a time.")).toBe(true)
    expect(adopted.every(row => row.urgent === "Treat the call as urgent and escalate using only approved instructions. Do not invent emergency cover or a response time.")).toBe(true)
    expect(adopted.every(row => row.direct === "No direct telephone number was approved. Do not share a number or invent one.")).toBe(true)
    expect(adopted.every(row => row.callback !== "offer_callback")).toBe(true)
    const recovered = await rpc<Row>("admin_commercial_record_confirmed_preferences_v1", [adminToken, randomUUID(), subscription])
    expect(recovered).toMatchObject({ status: "already_recorded" })
    expect(await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_location_preferences where subscription_id = $1`,
      [subscription],
    )).toEqual([{ count: 2 }])
    expect(await customerReview(ref, "confirm", 2)).toMatchObject({ status: "invalid" })

    const afterConfirm = await rpc<Row>("customer_portal_setup_preference_review_v1", [session, ref])
    expect(afterConfirm).toMatchObject({ customerState: "preparing_receptionist" })

    const laterEdit = await saveQuestionnaire(ref, Number(assisted.recordVersion), sampleAnswers("Would overwrite confirmed snapshot"))
    expect(laterEdit.status === "ok" || laterEdit.status === "stale" || laterEdit.status === "invalid").toBe(true)
    const snapshot = await rows<{ trading: string; status: string }>(
      `select answers -> 'business' ->> 'tradingName' as trading, status
       from admin_private.commercial_setup_preference_reviews
       where subscription_id = $1 and status = 'confirmed'`,
      [subscription],
    )
    expect(snapshot[0]).toMatchObject({ trading: "Harbour Bakery", status: "confirmed" })

    const readiness = await rows<{ status: string; allowed: boolean; faqs: unknown }>(
      `select status,
              (configuration_input ->> 'provisioningAllowed')::boolean as allowed,
              configuration_input -> 'customerPreferences' -> 'business' -> 'faqs' as faqs
       from admin_private.commercial_setup_configuration_readiness where subscription_id = $1`,
      [subscription],
    )
    expect(readiness[0].status).toBe("input_ready")
    expect(readiness[0].allowed).toBe(false)
    expect(readiness[0].faqs).toEqual([{ question: "Do you take cake orders?", answer: "Yes, with two days’ notice." }])

    const queuedReady = (await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])).items.find(item => item.reference === ref)
    expect(queuedReady).toMatchObject({
      setupFilter: "preparing_receptionist",
      configurationReadinessStatus: "input_ready",
    })

    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await adminReview(subscription, "prepare", 0)).toMatchObject({ status: "reauth_required" })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])

    await noSideEffects(subscription)
    const operational = await rows<{ state: string }>(`select state from public.commercial_subscriptions where id = $1`, [subscription])
    expect(operational[0].state).toBe("ACTIVE")
  })

  it("refuses to publish blocking incomplete facts and keeps confirmed snapshots after later questionnaire edits", async () => {
    const armed = await pay({ locations: [high] })
    const subscription = armed.prepared.subscription
    const incomplete = emptyQuestionnaireAnswers()
    incomplete.business.tradingName = "Harbour Bakery"
    const saved = await saveQuestionnaire(armed.prepared.ref, 0, incomplete)
    expect(saved).toMatchObject({ status: "ok" })
    const submitted = await rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
      session, randomUUID(), armed.prepared.ref, "submit", 1, "review", incomplete, {}, [],
    ])
    expect(submitted).toMatchObject({ status: "ok" })
    await completeConsultation(subscription, 1, Number(submitted.recordVersion))
    const prepared = await adminReview(subscription, "prepare", 0)
    expect(prepared).toMatchObject({ status: "ok", reviewStatus: "draft" })
    expect(await adminReview(subscription, "publish", Number(prepared.recordVersion))).toMatchObject({
      status: "invalid",
      reason: "blocking",
    })
    const working = await rows<{ status: string }>(
      `select status from admin_private.commercial_setup_preference_reviews where subscription_id = $1`,
      [subscription],
    )
    expect(working).toEqual([{ status: "draft" }])

    const cleared = await adminReview(subscription, "save_draft", Number(prepared.recordVersion), {
      answers: sampleAnswers(),
      uncertainty: {},
      locationOverrides: [{ locationId: high, locationName: "High Street", hours: { openingHours: null } }],
    })
    expect(cleared).toMatchObject({ status: "ok" })
    const gaps = ((cleared.completeness as Row).blocking as Row[])
    expect(gaps.some(item => String(item.path).includes(`${high}.hours.openingHours`))).toBe(true)
    expect(await adminReview(subscription, "publish", Number(cleared.recordVersion))).toMatchObject({
      status: "invalid",
      reason: "blocking",
    })
  })

  it("maps confirmed selections to receptionist instructions and isolates a location override", async () => {
    const answers = sampleAnswers("ABC Plumbing")
    const mapped = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, '[]'::jsonb, $2::uuid) as value`,
      [JSON.stringify(answers), high],
    )
    const preferences = (mapped[0].value.preferences as Row)
    expect(mapped[0].value.ok).toBe(true)
    expect(preferences.accent).toBe("No preference")
    expect(preferences.callbackInstructions).toBe("Offer a callback. No preferred callback time was approved, so do not promise a time.")
    expect(preferences.urgentRules).toBe("Treat the call as urgent and escalate using only approved instructions. Do not invent emergency cover or a response time.")
    expect(preferences.directContactRules).toBe("No direct telephone number was approved. Do not share a number or invent one.")
    expect(preferences.directContactRules).not.toMatch(/\d{5,}/)
    const otherLocation = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, $2::jsonb, $3::uuid) as value`,
      [JSON.stringify(answers), JSON.stringify([{ locationId: dock, hours: { openingHours: [] } }]), high],
    )
    expect(otherLocation[0].value.ok).toBe(true)
    const blocked = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, $2::jsonb, $3::uuid) as value`,
      [JSON.stringify(answers), JSON.stringify([{ locationId: dock, hours: { openingHours: [] } }]), dock],
    )
    expect(blocked[0].value.ok).toBe(false)
    expect(blocked[0].value.missing).toEqual([
      { path: "hours.openingHours", label: "Opening hours", reason: "missing" },
    ])
  })

  it("maps structured callback windows and does not treat holiday notes as callback times", async () => {
    const answers = sampleAnswers("Willowbrook Plumbing")
    answers.hours.holidayNotes = "Weekdays 9am–5pm"
    answers.hours.exceptionalHours = "Open 10:00–14:00 on 24 December."
    const none = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, '[]'::jsonb, $2::uuid) as value`,
      [JSON.stringify(answers), high],
    )
    expect(none[0].value.ok).toBe(true)
    expect((none[0].value.preferences as Row).callbackWindows).toEqual([])
    expect((none[0].value.preferences as Row).callbackInstructions).toBe(
      "Offer a callback. No preferred callback time was approved, so do not promise a time.",
    )
    expect(JSON.stringify(none[0].value)).not.toContain("Weekdays 9am–5pm")
    expect((none[0].value.preferences as Row).exceptionalHours).toBe("Open 10:00–14:00 on 24 December.")

    const holidayOnly = sampleAnswers("Willowbrook Plumbing")
    holidayOnly.hours.holidayNotes = "Closed on bank holidays."
    holidayOnly.hours.exceptionalHours = null
    const genuine = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, '[]'::jsonb, $2::uuid) as value`,
      [JSON.stringify(holidayOnly), high],
    )
    expect((genuine[0].value.preferences as Row).exceptionalHours).toBe("Closed on bank holidays.")
    expect((genuine[0].value.preferences as Row).callbackWindows).toEqual([])

    answers.hours.callbackWindows = [
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "tue", starts: "09:00", ends: "17:00" },
    ]
    const mapped = await rows<{ value: Row }>(
      `select admin_private.map_confirmed_location_preferences_v1($1::jsonb, '[]'::jsonb, $2::uuid) as value`,
      [JSON.stringify(answers), high],
    )
    expect(mapped[0].value.ok).toBe(true)
    const preferences = mapped[0].value.preferences as Row
    expect(preferences.callbackWindows).toEqual([
      { day: "monday", starts: "09:00", ends: "17:00" },
      { day: "tuesday", starts: "09:00", ends: "17:00" },
    ])
    expect(String(preferences.callbackInstructions)).toContain("Offer a callback only inside these approved windows: Monday 09:00–17:00, Tuesday 09:00–17:00")
    expect(String(preferences.callbackInstructions)).not.toContain("No preferred callback time was approved")
    expect(preferences.exceptionalHours).toBe("Open 10:00–14:00 on 24 December.")
  })

  it("corrects confirmed preferences through prepare, publish, reconfirm and adoption without fabricating a consultation", async () => {
    const armed = await pay({ locations: [high] })
    const subscription = armed.prepared.subscription
    const ref = armed.prepared.ref
    expect(await beginSetup(subscription, bakery)).toMatchObject({ status: "success" })

    const first = sampleAnswers("Harbour Bakery")
    first.hours.holidayNotes = "Weekdays 9am–5pm"
    first.hours.exceptionalHours = null
    first.hours.callbackWindows = null
    const saved = await saveQuestionnaire(ref, 0, first)
    expect(saved).toMatchObject({ status: "ok" })
    const submitted = await rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
      session, randomUUID(), ref, "submit", Number(saved.recordVersion), "review", first, {}, [],
    ])
    expect(submitted).toMatchObject({ status: "ok" })
    await completeConsultation(subscription, 1, Number(submitted.recordVersion))

    const prepared = await adminReview(subscription, "prepare", 0)
    expect(prepared).toMatchObject({ status: "ok", reviewStatus: "draft", reviewVersion: 1 })
    const published = await adminReview(subscription, "publish", Number(prepared.recordVersion))
    expect(published).toMatchObject({ status: "ok", reviewStatus: "ready_for_review", reviewVersion: 1 })
    const confirmed = await customerReview(ref, "confirm", 1)
    expect(confirmed).toMatchObject({ status: "ok", reviewStatus: "confirmed", readinessStatus: "input_ready" })

    const firstAdopted = await rows<{ exceptional: string; callback: unknown; windows: unknown }>(
      `select exceptional_hours as exceptional, callback_instructions as callback, callback_windows as windows
       from admin_private.commercial_location_preferences where subscription_id = $1`,
      [subscription],
    )
    expect(firstAdopted).toHaveLength(1)
    expect(firstAdopted[0].exceptional).toBe("No exceptional or holiday hours were recorded.")
    expect(JSON.stringify(firstAdopted[0])).not.toContain("Weekdays 9am–5pm")
    expect(firstAdopted[0].windows).toEqual([])

    const questionnaire = await rows<{ record_version: number }>(
      `select record_version from admin_private.commercial_setup_questionnaire_drafts where subscription_id = $1`,
      [subscription],
    )
    const corrected = sampleAnswers("Harbour Bakery")
    corrected.hours.holidayNotes = "Closed on bank holidays."
    corrected.hours.exceptionalHours = "Open 10:00–14:00 on 24 December."
    corrected.hours.callbackWindows = [
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "fri", starts: "09:00", ends: "12:00" },
    ]
    const edited = await adminSaveQuestionnaire(subscription, questionnaire[0].record_version, corrected)
    expect(edited).toMatchObject({ status: "ok" })

    expect(await adminReview(subscription, "prepare", Number(confirmed.recordVersion))).toMatchObject({ status: "stale" })
    const nextDraft = await adminReview(subscription, "prepare", 0)
    expect(nextDraft).toMatchObject({ status: "ok", reviewStatus: "draft" })
    expect(Number(nextDraft.reviewVersion)).toBeGreaterThan(1)

    const view = await rpc<Row>("admin_commercial_setup_preference_review_v1", [adminToken, subscription])
    const completeness = (view.review as Row)?.completeness as Row
    expect(((completeness.incomplete as Row[]) ?? []).some(item => item.reason === "consultation_evidence_mismatch")).toBe(true)
    expect(completeness.publishable).toBe(true)

    const readiness = await rows<{ status: string; review_version: number }>(
      `select status, review_version from admin_private.commercial_setup_configuration_readiness where subscription_id = $1`,
      [subscription],
    )
    expect(readiness[0].status).toBe("input_blocked")

    const queued = (await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])).items.find(item => item.reference === ref)
    expect(queued?.setupFilter).not.toBe("preparing_receptionist")
    expect(queued).toMatchObject({
      preferenceReviewStatus: "draft",
      setupFilter: "preferences_preparing",
    })

    const republished = await adminReview(subscription, "publish", Number(nextDraft.recordVersion))
    expect(republished).toMatchObject({ status: "ok", reviewStatus: "ready_for_review" })
    const reconfirmed = await customerReview(ref, "confirm", Number(republished.reviewVersion))
    expect(reconfirmed).toMatchObject({ status: "ok", reviewStatus: "confirmed", readinessStatus: "input_ready" })
    expect(reconfirmed.adoption).toMatchObject({ status: "recorded" })

    const history = await rows<{ review_version: number; status: string; holiday: string | null }>(
      `select review_version, status, answers -> 'hours' ->> 'holidayNotes' as holiday
       from admin_private.commercial_setup_preference_reviews
       where subscription_id = $1
       order by review_version`,
      [subscription],
    )
    expect(history.some(row => row.status === "superseded" && row.holiday === "Weekdays 9am–5pm")).toBe(true)
    expect(history.some(row => row.status === "confirmed" && row.holiday === "Closed on bank holidays.")).toBe(true)

    const adopted = await rows<{ exceptional: string; windows: unknown; callback: string; version: number }>(
      `select exceptional_hours as exceptional, callback_windows as windows, callback_instructions as callback, version
       from admin_private.commercial_location_preferences
       where subscription_id = $1
       order by version desc`,
      [subscription],
    )
    expect(adopted[0].version).toBeGreaterThan(1)
    expect(adopted[0].exceptional).toContain("Open 10:00–14:00 on 24 December.")
    expect(adopted[0].exceptional).toContain("Closed on bank holidays.")
    expect(adopted[0].windows).toEqual([
      { day: "monday", starts: "09:00", ends: "17:00" },
      { day: "friday", starts: "09:00", ends: "12:00" },
    ])
    expect(adopted[0].callback).toContain("Monday 09:00–17:00")
    expect(JSON.stringify(adopted[0])).not.toContain("Weekdays 9am–5pm")

    const consultation = await rows<{ status: string; reviewed: number }>(
      `select status, reviewed_questionnaire_version as reviewed
       from admin_private.commercial_setup_consultations where subscription_id = $1`,
      [subscription],
    )
    expect(consultation[0].status).toBe("completed")
    expect(consultation[0].reviewed).toBe(Number(submitted.recordVersion))

    await noSideEffects(subscription)
  })
})
