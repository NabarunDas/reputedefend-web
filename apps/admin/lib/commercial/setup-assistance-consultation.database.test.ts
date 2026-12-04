import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { emptyQuestionnaireAnswers } from "./setup-questionnaire-types"

const db = new PGlite()
const alex = "a033a200-0000-4000-8000-0000000000a1"
const alexAuth = "a033a200-0000-4000-8000-0000000000d4"
const blake = "a033a200-0000-4000-8000-0000000000b2"
const blakeAuth = "a033a200-0000-4000-8000-0000000000d5"
const actor = "a033a200-0000-4000-8000-0000000000aa"
const adminUser = "11111111-1111-4111-8111-111111111111"
const bakery = "a033a200-0000-4000-8000-000000000011"
const other = "a033a200-0000-4000-8000-000000000012"
const high = "a033a200-0000-4000-8000-000000000021"
const dock = "a033a200-0000-4000-8000-000000000022"
const yard = "a033a200-0000-4000-8000-000000000023"
const stripeCustomer = "cus_NffrAssist03"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const adminToken = "b".repeat(64)
const sqlPath = new URL("../../../../supabase/migrations/20261203200000_commercial_setup_assistance_consultation_v1.sql", import.meta.url)

type Row = Record<string, unknown>
let session = ""
let planNumber = 800
let refNumber = 0
let serial = 0
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function nextRef() {
  let cursor = refNumber + 110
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
    priceId: `price_Ast${suffix}`,
    sessionId: `cs_test_ast${suffix}`,
    eventId: `evt_ast${suffix}`,
    invoiceId: `in_ast${suffix}`,
    stripeSubscriptionId: `sub_ast${suffix}`,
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
  const terms = `TELLOYA-AST-${ref.slice(-4)}`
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
    ) values ($1, $2, $3, 'alex.ast@example.com', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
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

async function pay() {
  const armed = await prepareCheckout()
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
  answers.hours.timezone = "Europe/London"
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.receptionist.personality = "friendly"
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
  answers.notifications.primaryRecipientName = "Alex Baker"
  answers.notifications.primaryRecipientEmail = "alex.ast@example.com"
  return answers
}

function assistancePayload(notes = "Please call after 10am.") {
  return {
    contactMethod: "telephone",
    preferredDays: ["tue", "wed", "thu"],
    preferredTimeWindow: "09:00-12:00",
    timezone: "Europe/London",
    notes,
    questionnaireStep: "hours",
    contactName: "Alex Baker",
    contactEmail: "alex.ast@example.com",
    contactPhone: "02079460958",
  }
}

async function customerQuestionnaire(ref: string, expectedVersion: number, answers = sampleAnswers(), extra: unknown[] = []) {
  return rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
    session, randomUUID(), ref, "save", expectedVersion, "business", answers, {}, extra,
  ])
}

async function adminQuestionnaire(subscription: string, expectedVersion: number, answers = sampleAnswers(), overrides: unknown[] = []) {
  return rpc<Row>("admin_commercial_setup_questionnaire_command_v1", [
    adminToken, randomUUID(), subscription, expectedVersion, "hours", answers, { "receptionist.accent": true }, overrides,
  ])
}

async function adminConsult(subscription: string, operation: string, expectedVersion: number, payload: Record<string, unknown>, request = randomUUID()) {
  return rpc<Row>("admin_commercial_setup_consultation_command_v1", [
    adminToken, request, subscription, operation, expectedVersion, payload,
  ])
}

async function noActivation(subscription: string) {
  const found = await rows<{ prefs: number; live: number }>(
    `select
      (select count(*)::int from admin_private.commercial_location_preferences where subscription_id = $1) as prefs,
      (select count(*)::int from public.service_provisions provision
        join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
        where entitlement.commercial_subscription_id = $1 and provision.state = 'LIVE') as live`,
    [subscription],
  )
  expect(found[0]).toEqual({ prefs: 0, live: 0 })
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.ast@example.com', now()),
      ('${blakeAuth}', 'blake.ast@example.com', now()),
      ('${actor}', 'actor.ast@example.com', now()),
      ('${adminUser}', 'admin@profilerelaunch.com', now());
    update public.admin_identity set auth_user_id = '${adminUser}', enabled = true where singleton;
    insert into public.customers(id, full_name, email, phone) values
      ('${alex}', 'Alex Baker', 'alex.ast@example.com', '02079460958'),
      ('${blake}', 'Blake Porter', 'blake.ast@example.com', null);
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.ast@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${blake}', 'email', 'blake.ast@example.com', '${actor}', 'Verified from a live call with the customer.');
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
  session = await portalSession("alex.ast@example.com", alexAuth)
  await db.query(
    `insert into public.admin_sessions(token_hash, auth_user_id, created_at, last_seen_at, expires_at)
     values ($1, $2, now(), now(), now() + interval '12 hours')`,
    [adminToken, adminUser],
  )
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT setup_assist")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT setup_assist")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("commercial setup assistance and consultation", () => {
  it("keeps new RPCs service-role only and private tables closed", async () => {
    const source = readFileSync(sqlPath, "utf8")
    expect(source).toContain("Do not apply this file to hosted DEV or Production without")
    expect(source).toContain("admin_private.commercial_setup_admin_context_v1")
    expect(source).toContain("arranged_at = v_arranged_at")
    expect(source).toContain("meeting_details = v_meeting_details")
    expect(source).toContain("internal_notes = v_internal_notes")
    expect(source).not.toMatch(/arranged_at = arranged_at/)
    const privilege = await rows<{
      assist_anon: boolean
      assist_auth: boolean
      assist_service: boolean
      consult_service: boolean
      qnr_service: boolean
      tables_service: boolean
    }>(
      `select
        has_function_privilege('anon', 'public.admin_commercial_setup_assistance_v1(text, uuid)', 'EXECUTE') as assist_anon,
        has_function_privilege('authenticated', 'public.admin_commercial_setup_assistance_v1(text, uuid)', 'EXECUTE') as assist_auth,
        has_function_privilege('service_role', 'public.admin_commercial_setup_assistance_v1(text, uuid)', 'EXECUTE') as assist_service,
        has_function_privilege('service_role', 'public.admin_commercial_setup_consultation_command_v1(text, uuid, uuid, text, integer, jsonb)', 'EXECUTE') as consult_service,
        has_function_privilege('service_role', 'public.admin_commercial_setup_questionnaire_command_v1(text, uuid, uuid, integer, text, jsonb, jsonb, jsonb)', 'EXECUTE') as qnr_service,
        has_table_privilege('service_role', 'admin_private.commercial_setup_assistance_requests', 'SELECT') as tables_service`,
    )
    expect(privilege[0]).toMatchObject({
      assist_anon: false,
      assist_auth: false,
      assist_service: true,
      consult_service: true,
      qnr_service: true,
      tables_service: false,
    })
  })

  it("covers assistance, Admin questionnaire editing, consultation lifecycle, versions, and eligibility", async () => {
    const unpaid = await prepareCheckout({ business: other, locations: [yard] })
    const unpaidDenied = await rpc<Row>("admin_commercial_setup_assistance_v1", [adminToken, unpaid.prepared.subscription])
    expect(unpaidDenied).toMatchObject({ status: "denied" })
    expect(["inactive", "payment"]).toContain(unpaidDenied.reason)

    const armed = await pay()
    const subscription = armed.prepared.subscription
    const ref = armed.prepared.ref

    const requested = await rpc<Row>("customer_portal_setup_assistance_command_v1", [
      session, randomUUID(), ref, "request", 0, assistancePayload(),
    ])
    expect(requested).toMatchObject({ status: "ok", recordVersion: 1, assistanceStatus: "open" })

    const duplicate = await rpc<Row>("customer_portal_setup_assistance_command_v1", [
      session, randomUUID(), ref, "request", 0, assistancePayload("Second concurrent request"),
    ])
    expect(duplicate).toMatchObject({ status: "ok", alreadyOpen: true, recordVersion: 1 })

    const updated = await rpc<Row>("customer_portal_setup_assistance_command_v1", [
      session, randomUUID(), ref, "update", 1, assistancePayload("Updated after the morning bake."),
    ])
    expect(updated).toMatchObject({ status: "ok", recordVersion: 2 })

    const adminAssistance = await rpc<Row>("admin_commercial_setup_assistance_v1", [adminToken, subscription])
    expect(adminAssistance).toMatchObject({
      status: "open",
      recordVersion: 2,
      contactMethod: "telephone",
      preferredTimeWindow: "09:00-12:00",
      timezone: "Europe/London",
      notes: "Updated after the morning bake.",
      contactName: "Alex Baker",
      contactEmail: "alex.ast@example.com",
      contactPhone: "02079460958",
    })
    expect(adminAssistance.preferredDays).toEqual(["tue", "wed", "thu"])
    expect(adminAssistance.createdAt).toBeTruthy()

    const customerSave = await customerQuestionnaire(ref, 0, sampleAnswers())
    expect(customerSave).toMatchObject({ status: "ok", recordVersion: 1 })

    const adminSaveKey = randomUUID()
    const adminSave = await rpc<Row>("admin_commercial_setup_questionnaire_command_v1", [
      adminToken, adminSaveKey, subscription, 1, "hours",
      { ...sampleAnswers(), business: { ...sampleAnswers().business, description: "Admin captured hours on the call." } },
      { "receptionist.accent": true },
      [],
    ])
    expect(adminSave).toMatchObject({ status: "ok", recordVersion: 2, operation: "admin_save" })
    expect(await rpc<Row>("admin_commercial_setup_questionnaire_command_v1", [
      adminToken, adminSaveKey, subscription, 1, "hours",
      { ...sampleAnswers(), business: { ...sampleAnswers().business, description: "Admin captured hours on the call." } },
      { "receptionist.accent": true },
      [],
    ])).toEqual(adminSave)

    const staleCustomer = await customerQuestionnaire(ref, 1, sampleAnswers("Would overwrite"))
    expect(staleCustomer).toMatchObject({ status: "stale", recordVersion: 2 })

    const owned = await adminQuestionnaire(subscription, 2, sampleAnswers(), [
      { locationId: high, locationName: "High Street", hours: { timezone: "Europe/London" } },
    ])
    expect(owned).toMatchObject({ status: "ok", recordVersion: 3 })
    const stolen = await adminQuestionnaire(subscription, 3, sampleAnswers(), [
      { locationId: yard, locationName: "Yard", hours: { timezone: "Europe/London" } },
    ])
    expect(stolen).toMatchObject({ status: "invalid", reason: "location" })

    const queue = await rpc<{ items: Row[] }>("admin_commercial_setup_queue_v1", [adminToken])
    const queued = queue.items.find(item => item.reference === ref)
    expect(queued).toMatchObject({
      assistanceRecordVersion: 2,
      questionnaireRecordVersion: 3,
    })
    expect(queued?.consultationRecordVersion).toBe(1)
    expect(queued?.consultationStatus).toBe("requested")

    const beforeConsult = await rpc<Row>("admin_commercial_setup_consultation_v1", [adminToken, subscription])
    expect(beforeConsult).toMatchObject({ status: "requested", recordVersion: 1 })
    expect(beforeConsult.arrangedAt).toBeNull()

    const arranged = await adminConsult(subscription, "arrange", 1, {
      arrangedAt: "2026-12-10T15:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Call the bakery landline.",
      customerNotes: "Prefer afternoon.",
    })
    expect(arranged).toMatchObject({ status: "ok", consultationStatus: "arranged", recordVersion: 2 })
    const storedArrange = await rows<{ arranged_at: string; arranged_timezone: string; customer_notes: string; internal_notes: string | null }>(
      `select arranged_at::text, arranged_timezone, customer_notes, internal_notes
       from admin_private.commercial_setup_consultations where subscription_id = $1`,
      [subscription],
    )
    expect(storedArrange[0].arranged_timezone).toBe("Europe/London")
    expect(storedArrange[0].customer_notes).toBe("Prefer afternoon.")
    expect(storedArrange[0].internal_notes).toBeNull()
    expect(new Date(storedArrange[0].arranged_at).toISOString()).toBe("2026-12-10T15:00:00.000Z")

    const invalidZone = await adminConsult(subscription, "reschedule", 2, {
      arrangedAt: "2026-12-11T15:00:00.000Z",
      arrangedTimezone: "Not/AZone",
      contactMethod: "telephone",
      meetingDetails: null,
      customerNotes: null,
    })
    expect(invalidZone).toMatchObject({ status: "invalid" })

    const rescheduled = await adminConsult(subscription, "reschedule", 2, {
      arrangedAt: "2026-07-10T14:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "video",
      meetingDetails: "Zoom later",
      customerNotes: "Summer time",
    })
    expect(rescheduled).toMatchObject({ status: "ok", recordVersion: 3, consultationStatus: "arranged" })

    const cancelled = await adminConsult(subscription, "cancel", 3, { cancelReason: "Customer unwell" })
    expect(cancelled).toMatchObject({ status: "ok", recordVersion: 4, consultationStatus: "cancelled" })

    const rearranged = await adminConsult(subscription, "arrange", 4, {
      arrangedAt: "2026-12-12T10:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Rearranged after cancellation.",
      customerNotes: "New slot",
    })
    expect(rearranged).toMatchObject({ status: "ok", recordVersion: 5, consultationStatus: "arranged" })

    const loaded = await rpc<Row>("admin_commercial_setup_consultation_v1", [adminToken, subscription])
    expect(loaded).toMatchObject({
      status: "arranged",
      recordVersion: 5,
      customerNotes: "New slot",
      cancelReason: null,
    })
    expect(Array.isArray(loaded.events)).toBe(true)
    expect((loaded.events as Row[]).some(event => event.operation === "cancel")).toBe(true)
    expect((loaded.events as Row[]).some(event => event.operation === "arrange")).toBe(true)

    const missingVersion = await adminConsult(subscription, "complete", 5, {
      reviewedQuestionnaireVersion: 99,
      outstandingInformation: null,
      agreedNextActions: "None",
      internalNotes: "Do not show this",
    })
    expect(missingVersion).toMatchObject({ status: "invalid", reason: "questionnaire_version" })

    const staleReviewed = await adminConsult(subscription, "complete", 5, {
      reviewedQuestionnaireVersion: 1,
      outstandingInformation: null,
      agreedNextActions: "None",
      internalNotes: "Do not show this",
    })
    expect(staleReviewed).toMatchObject({ status: "invalid", reason: "questionnaire_version" })

    const completed = await adminConsult(subscription, "complete", 5, {
      reviewedQuestionnaireVersion: 3,
      outstandingInformation: "Need holiday hours",
      agreedNextActions: "Customer will send photos",
      internalNotes: "Do not show this",
    })
    expect(completed).toMatchObject({ status: "ok", recordVersion: 6, consultationStatus: "completed" })

    const customerView = await rpc<Row>("customer_portal_setup_assistance_v1", [session, ref])
    const consultation = customerView.consultation as Row | null
    expect(consultation).toBeTruthy()
    expect(JSON.stringify(consultation)).not.toMatch(/Do not show this|internalNotes|internal_notes/)
    expect(consultation?.customerNotes).toBe("New slot")

    const laterEdit = await adminQuestionnaire(subscription, 3, {
      ...sampleAnswers(),
      business: { ...sampleAnswers().business, description: "Edited after completion." },
    })
    expect(laterEdit).toMatchObject({ status: "ok", recordVersion: 4 })
    const storedComplete = await rows<{ reviewed_questionnaire_version: number }>(
      `select reviewed_questionnaire_version from admin_private.commercial_setup_consultations where subscription_id = $1`,
      [subscription],
    )
    expect(storedComplete[0].reviewed_questionnaire_version).toBe(3)
    expect(storedComplete[0].reviewed_questionnaire_version).not.toBe(4)

    const replayKey = randomUUID()
    const firstReplay = await adminConsult(subscription, "mark_reschedule_required", 6, {}, replayKey)
    expect(firstReplay.status).toBe("invalid")
    const secondReplay = await adminConsult(subscription, "mark_reschedule_required", 6, {}, replayKey)
    expect(secondReplay).toEqual(firstReplay)

    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await adminQuestionnaire(subscription, 4, sampleAnswers())).toMatchObject({ status: "reauth_required" })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])

    await db.query(`update public.commercial_subscriptions set state = 'CANCELED', canceled_at = now() where id = $1`, [subscription])
    expect(await adminQuestionnaire(subscription, 4, sampleAnswers())).toMatchObject({ status: "denied", reason: "inactive" })

    await noActivation(subscription)
  })
})
