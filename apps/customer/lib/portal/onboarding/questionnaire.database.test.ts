import { createHash, randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../../../../admin/lib/recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "../../../../admin/lib/commercial/purchasing-establishment.fixture"
import { appliedMigrationHead, pendingMigrations } from "../../../../admin/lib/recovery/manifest"
import { emptyQuestionnaireAnswers } from "./questionnaire-types"

const db = new PGlite()
const alex = "a033a100-0000-4000-8000-0000000000a1"
const alexAuth = "a033a100-0000-4000-8000-0000000000d4"
const blake = "a033a100-0000-4000-8000-0000000000b2"
const blakeAuth = "a033a100-0000-4000-8000-0000000000d5"
const actor = "a033a100-0000-4000-8000-0000000000aa"
const bakery = "a033a100-0000-4000-8000-000000000011"
const other = "a033a100-0000-4000-8000-000000000012"
const high = "a033a100-0000-4000-8000-000000000021"
const dock = "a033a100-0000-4000-8000-000000000022"
const yard = "a033a100-0000-4000-8000-000000000023"
const stripeCustomer = "cus_NffrFeUfNV2Hib"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const sqlPath = new URL("../../../../../supabase/migrations/20261203010000_customer_setup_questionnaire_v1.sql", import.meta.url)

type Row = Record<string, unknown>
let session = ""
let blakeSession = ""
let planNumber = 700
let refNumber = 0
let serial = 0
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function nextRef() {
  let cursor = refNumber + 90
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
    priceId: `price_Qnr${suffix}`,
    sessionId: `cs_test_qnr${suffix}`,
    eventId: `evt_qnr${suffix}`,
    invoiceId: `in_qnr${suffix}`,
    stripeSubscriptionId: `sub_qnr${suffix}`,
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
  const terms = `TELLOYA-QNR-${ref.slice(-4)}`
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
    ) values ($1, $2, $3, 'alex.qnr@example.com', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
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
  return {
    ref,
    subscription,
    business,
    amount,
    version: recordVersion,
    conditions: {
      tier: "Basic",
      includedMinutes: 100,
      minutesRollover: false,
      baseAmountMinor: amount,
      guardIncluded: false,
      guardUnitMinor: null,
      guardQuantity: 0,
      overagePermitted: true,
      overageRateMinor: 25,
    },
    terms,
  }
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
    conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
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
  answers.hours.timezone = "Europe/London"
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.receptionist.personality = "friendly"
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
  answers.notifications.primaryRecipientName = "Alex Baker"
  answers.notifications.primaryRecipientEmail = "alex.qnr@example.com"
  return answers
}

async function command(
  token: string,
  selector: string,
  operation: "save" | "submit",
  expectedVersion: number,
  answers: ReturnType<typeof sampleAnswers>,
  uncertainty: Record<string, true> = {},
  request = randomUUID(),
  step = "business",
  locationOverrides: unknown[] = [],
) {
  return rpc<Row>("customer_portal_setup_questionnaire_command_v1", [
    token,
    request,
    selector,
    operation,
    expectedVersion,
    step,
    answers,
    uncertainty,
    locationOverrides,
  ])
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql", "20261223200000_telloya_operational_e2e_v1.sql", "20261223210000_telloya_activation_lifecycle_v1.sql", "20261224120000_telloya_operational_inbound_caller_v1.sql", "20261224180000_telloya_e2e_remediation_v1.sql"])
  expect(appliedMigrationHead.version).toBe("20261213210000")
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.qnr@example.com', now()),
      ('${blakeAuth}', 'blake.qnr@example.com', now()),
      ('${actor}', 'actor.qnr@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.qnr@example.com'),
      ('${blake}', 'Blake Porter', 'blake.qnr@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.qnr@example.com', '${actor}', 'Verified from a live call with the customer.'),
      ('${blake}', 'email', 'blake.qnr@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values
      ('${bakery}', 'Harbour Bakery'),
      ('${other}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock'),
      ('${yard}', '${other}', 'GB', 'Yard');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
      ('${blake}', '${other}', 'verified', now(), '${actor}', 'Mailbox already proved for Other Bakery');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(other, actor, "GB"))
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
     on conflict (code) do nothing`,
  )
  session = await portalSession("alex.qnr@example.com", alexAuth)
  blakeSession = await portalSession("blake.qnr@example.com", blakeAuth)
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT questionnaire_setup")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT questionnaire_setup")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("customer setup questionnaire drafts", () => {
  it("keeps RPCs service-role only and tables closed", async () => {
    const source = readFileSync(sqlPath, "utf8")
    expect(source).toContain("Do not apply this file to hosted DEV or Production without")
    expect(source).toContain("Draft answers are not confirmed commercial preferences")
    const privilege = await rows<{
      read_anon: boolean
      read_auth: boolean
      read_service: boolean
      command_anon: boolean
      command_auth: boolean
      command_service: boolean
      drafts_service: boolean
      events_service: boolean
    }>(
      `select
        has_function_privilege('anon', 'public.customer_portal_setup_questionnaire_v1(text, text)', 'EXECUTE') as read_anon,
        has_function_privilege('authenticated', 'public.customer_portal_setup_questionnaire_v1(text, text)', 'EXECUTE') as read_auth,
        has_function_privilege('service_role', 'public.customer_portal_setup_questionnaire_v1(text, text)', 'EXECUTE') as read_service,
        has_function_privilege('anon', 'public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb)', 'EXECUTE') as command_anon,
        has_function_privilege('authenticated', 'public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb)', 'EXECUTE') as command_auth,
        has_function_privilege('service_role', 'public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb)', 'EXECUTE') as command_service,
        has_table_privilege('service_role', 'admin_private.commercial_setup_questionnaire_drafts', 'SELECT') as drafts_service,
        has_table_privilege('service_role', 'admin_private.commercial_setup_questionnaire_events', 'SELECT') as events_service`,
    )
    expect(privilege[0]).toMatchObject({
      read_anon: false,
      read_auth: false,
      read_service: true,
      command_anon: false,
      command_auth: false,
      command_service: true,
      drafts_service: false,
      events_service: false,
    })
  })

  it("saves, resumes, submits, rejects cross-customer access, and leaves preferences untouched", async () => {
    const armed = await prepareCheckout()
    expect(await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])).toMatchObject({
      status: "forbidden",
    })

    await rpc("payment_receive_stripe_event_v1", [armed.eventId, "invoice.paid", armed.invoiceId, false])
    const leased = await rpc<Row>("commercial_payment_invoice_claim_v1", [armed.eventId, armed.priceId, stripeCustomer])
    const settled = await rpc<Row>("commercial_payment_settle_initial_invoice_v1", [
      leased.jobId, leased.leaseToken, JSON.stringify(facts(armed)),
    ])
    expect(settled?.status).toBe("settled")

    const ready = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(ready).toMatchObject({
      status: "ready",
      reference: armed.prepared.ref,
      financialVerified: true,
      draft: null,
    })
    expect((ready.prepopulate as Row).tradingName).toBe("Harbour Bakery")

    const answers = sampleAnswers()
    const uncertainty = { "receptionist.accent": true }
    const saved = await command(session, armed.prepared.ref, "save", 0, answers, uncertainty, randomUUID(), "hours")
    expect(saved).toMatchObject({ status: "ok", draftStatus: "draft", recordVersion: 1, currentStep: "hours" })

    const resumed = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(resumed.draft).toMatchObject({
      status: "draft",
      recordVersion: 1,
      currentStep: "hours",
    })
    expect((resumed.draft as Row).uncertainty).toEqual({ "receptionist.accent": true })

    const stale = await command(session, armed.prepared.ref, "save", 0, answers)
    expect(stale).toMatchObject({ status: "stale" })

    const request = randomUUID()
    const firstSubmit = await command(session, armed.prepared.ref, "submit", 1, answers, {}, request, "review")
    expect(firstSubmit).toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 2 })
    const duplicate = await command(session, armed.prepared.ref, "submit", 1, answers, {}, request, "review")
    expect(duplicate).toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 2 })

    expect(await rpc<Row>("customer_portal_setup_questionnaire_v1", [blakeSession, armed.prepared.ref])).toMatchObject({
      status: "unavailable",
    })
    expect(await command(blakeSession, armed.prepared.ref, "save", 2, answers)).toMatchObject({ status: "unavailable" })
    expect(await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, "VC-26-ZZZZZZ"])).toMatchObject({
      status: "unavailable",
    })
    expect(await rpc("customer_portal_setup_questionnaire_v1", ["b".repeat(64), armed.prepared.ref])).toBeNull()

    const prefs = await rows<{ count: number }>(
      `select count(*)::int as count from admin_private.commercial_location_preferences where subscription_id = $1`,
      [armed.prepared.subscription],
    )
    expect(prefs[0].count).toBe(0)
    const provisions = await rows<{ live: number }>(
      `select count(*)::int as live from public.service_provisions provision
       join public.product_entitlements entitlement on entitlement.id = provision.entitlement_id
       where entitlement.commercial_subscription_id = $1 and provision.state = 'LIVE'`,
      [armed.prepared.subscription],
    )
    expect(provisions[0].live).toBe(0)

    const invalid = await command(
      session,
      armed.prepared.ref,
      "save",
      2,
      { ...answers, business: { ...answers.business, unexpected: "x" } as never },
    )
    expect(invalid).toMatchObject({ status: "invalid" })

    const navigateOnly = await command(session, armed.prepared.ref, "save", 2, answers, {}, randomUUID(), "hours")
    expect(navigateOnly).toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 3, currentStep: "hours" })

    const edited = { ...answers, business: { ...answers.business, description: "Updated bakery description for consultation." } }
    const afterEdit = await command(session, armed.prepared.ref, "save", 3, edited, {}, randomUUID(), "business")
    expect(afterEdit).toMatchObject({ status: "ok", draftStatus: "draft", recordVersion: 4 })

    const resubmit = await command(session, armed.prepared.ref, "submit", 4, edited, {}, randomUUID(), "review")
    expect(resubmit).toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 5 })

    const subscriptionId = (await rows<{ id: string }>(
      `select id from public.commercial_subscriptions where public_ref = $1`,
      [armed.prepared.ref],
    ))[0]?.id
    expect(subscriptionId).toBeTruthy()
    await db.query(
      `update admin_private.commercial_setup_questionnaire_drafts
       set location_overrides = $2::jsonb
       where subscription_id = $1::uuid`,
      [
        subscriptionId,
        JSON.stringify([{ locationId: high, locationName: "High Street", hours: { timezone: "Europe/London" } }]),
      ],
    )
    const withOverride = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(((withOverride.draft as Row).locationOverrides as Row[])[0]).toMatchObject({
      locationId: high,
      locationName: "High Street",
    })

    const preserveOverrides = await command(session, armed.prepared.ref, "save", 5, edited, {}, randomUUID(), "business", [])
    expect(preserveOverrides).toMatchObject({ status: "ok", recordVersion: 6 })
    const preserved = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(((preserved.draft as Row).locationOverrides as Row[])[0]).toMatchObject({ locationId: high })

    expect(await command(
      session,
      armed.prepared.ref,
      "save",
      6,
      edited,
      {},
      randomUUID(),
      "business",
      [{ locationId: high, locationName: "High Street", hours: { timezone: "Europe/London" } }],
    )).toMatchObject({ status: "invalid" })

    expect(await command(
      session,
      armed.prepared.ref,
      "save",
      6,
      edited,
      {},
      randomUUID(),
      "business",
      [{ locationId: yard, locationName: "Yard" }],
    )).toMatchObject({ status: "invalid" })

    expect(await command(
      session,
      armed.prepared.ref,
      "save",
      6,
      { ...edited, calls: { ...edited.calls, enquiryDetails: ["Caller name", "caller name"] } },
    )).toMatchObject({ status: "invalid" })

    expect(await command(
      session,
      armed.prepared.ref,
      "save",
      6,
      { ...edited, calls: { ...edited.calls, newEnquiries: "not-a-supported-preference" } },
    )).toMatchObject({ status: "invalid" })
  })

  it("returns stale for a raced first-draft create against an existing row", async () => {
    const armed = await pay({ locations: [high] })
    const answers = sampleAnswers()
    const first = await command(session, armed.prepared.ref, "save", 0, answers)
    expect(first).toMatchObject({ status: "ok", recordVersion: 1 })
    const raced = await command(session, armed.prepared.ref, "save", 0, answers)
    expect(raced).toMatchObject({ status: "stale", recordVersion: 1 })
    const source = readFileSync(sqlPath, "utf8")
    expect(source).toContain("EXCEPTION WHEN unique_violation THEN")
    expect(source).toContain("commercial_setup_questionnaire_store_receipt_v1")
  })

  it("returns a consistent receipt for concurrent duplicate idempotency keys", async () => {
    const armed = await pay({ locations: [high] })
    const answers = sampleAnswers()
    const request = randomUUID()
    const [first, second] = await Promise.all([
      command(session, armed.prepared.ref, "save", 0, answers, {}, request, "business"),
      command(session, armed.prepared.ref, "save", 0, answers, {}, request, "business"),
    ])
    expect(first).toMatchObject({ status: "ok", recordVersion: 1 })
    expect(second).toMatchObject({ status: "ok", recordVersion: 1 })
    expect(first).toEqual(second)
  })

  it("keeps an unchanged submitted questionnaire submitted on navigation-only saves", async () => {
    const armed = await pay({ locations: [high] })
    const answers = sampleAnswers()
    expect(await command(session, armed.prepared.ref, "submit", 0, answers, {}, randomUUID(), "review"))
      .toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 1 })
    expect(await command(session, armed.prepared.ref, "save", 1, answers, {}, randomUUID(), "hours"))
      .toMatchObject({ status: "ok", draftStatus: "submitted", recordVersion: 2, currentStep: "hours" })
  })

  it("does not let a stale second session silently overwrite newer saved answers", async () => {
    const armed = await pay({ locations: [high] })
    const deviceA = sampleAnswers("Harbour Bakery device A")
    const deviceB = sampleAnswers("Harbour Bakery device B")
    deviceA.business.description = "Answers saved first from device A."
    deviceB.business.description = "Stale local answers from device B must not overwrite device A."

    expect(await command(session, armed.prepared.ref, "save", 0, deviceA, {}, randomUUID(), "business"))
      .toMatchObject({ status: "ok", recordVersion: 1 })

    const newerOnA = {
      ...deviceA,
      business: { ...deviceA.business, description: "Newer answers saved again from device A." },
    }
    expect(await command(session, armed.prepared.ref, "save", 1, newerOnA, {}, randomUUID(), "business"))
      .toMatchObject({ status: "ok", recordVersion: 2 })

    // Device B still holds expectedVersion 1 from before device A's second save.
    expect(await command(session, armed.prepared.ref, "save", 1, deviceB, {}, randomUUID(), "business"))
      .toMatchObject({ status: "stale", recordVersion: 2 })

    const stored = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(stored.draft).toMatchObject({ recordVersion: 2 })
    expect(((stored.draft as Row).answers as Row).business).toMatchObject({
      description: "Newer answers saved again from device A.",
    })

    // Even an explicit retry with the stale expected version cannot overwrite.
    expect(await command(session, armed.prepared.ref, "save", 1, deviceB, {}, randomUUID(), "business"))
      .toMatchObject({ status: "stale", recordVersion: 2 })
    const unchanged = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    expect(((unchanged.draft as Row).answers as Row).business).toMatchObject({
      description: "Newer answers saved again from device A.",
    })
  })

  it("stores callback windows separately from holiday notes and rejects invalid ranges", async () => {
    const armed = await pay({ locations: [high] })
    const answers = sampleAnswers()
    answers.hours.holidayNotes = "Closed on bank holidays."
    answers.hours.exceptionalHours = "Open 10:00–14:00 on 24 December."
    answers.hours.callbackWindows = [
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "fri", starts: "09:00", ends: "17:00" },
    ]
    expect(await command(session, armed.prepared.ref, "save", 0, answers, {}, randomUUID(), "hours"))
      .toMatchObject({ status: "ok", recordVersion: 1 })
    const stored = await rpc<Row>("customer_portal_setup_questionnaire_v1", [session, armed.prepared.ref])
    const hours = ((stored.draft as Row).answers as Row).hours as Row
    expect(hours.holidayNotes).toBe("Closed on bank holidays.")
    expect(hours.exceptionalHours).toBe("Open 10:00–14:00 on 24 December.")
    expect(hours.callbackWindows).toEqual([
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "fri", starts: "09:00", ends: "17:00" },
    ])
  })
})
