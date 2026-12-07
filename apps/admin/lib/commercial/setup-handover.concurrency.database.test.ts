/**
 * Real PostgreSQL sessions for confirmed-preference recovery.
 * PGlite has one connection, so it cannot show a second transaction waiting.
 */
import { execFile as execFileCb } from "node:child_process"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { migrationChain } from "../recovery/manifest"
import { migrationSql } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { defaultWeeklyHours, emptyQuestionnaireAnswers, type QuestionnaireAnswers } from "./setup-questionnaire-types"

const execFile = promisify(execFileCb)
const pgBin = ["/usr/lib/postgresql/18/bin", "/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/16/bin"]
  .find(dir => existsSync(join(dir, "initdb")))
const port = "55498"
const alex = "a033a600-0000-4000-8000-0000000000a1"
const alexAuth = "a033a600-0000-4000-8000-0000000000d4"
const blake = "a033a600-0000-4000-8000-0000000000b2"
const actor = "a033a600-0000-4000-8000-0000000000aa"
const adminUser = "11111111-1111-4111-8111-111111111111"
const email = "alex.handover-concurrent@example.com"
const stripeCustomer = "cus_NffrHandover06"
const adminToken = "b".repeat(64)
const challenge = "d".repeat(64)
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const reason = "Begin setup after the verified payment."

const bakery = "a033a600-0000-4000-8000-000000000011"
const wharf = "a033a600-0000-4000-8000-000000000012"
const gate = "a033a600-0000-4000-8000-000000000013"
const mill = "a033a600-0000-4000-8000-000000000014"
const oven = "a033a600-0000-4000-8000-000000000015"
const kiln = "a033a600-0000-4000-8000-000000000016"
const loft = "a033a600-0000-4000-8000-000000000017"
const pier = "a033a600-0000-4000-8000-000000000018"
const race = "a033a600-0000-4000-8000-000000000019"
const high = "a033a600-0000-4000-8000-000000000021"
const dock = "a033a600-0000-4000-8000-000000000022"
const quay = "a033a600-0000-4000-8000-000000000023"
const slip = "a033a600-0000-4000-8000-000000000024"
const gateLoc = "a033a600-0000-4000-8000-000000000025"
const yard = "a033a600-0000-4000-8000-000000000026"
const ovenLoc = "a033a600-0000-4000-8000-000000000027"
const kilnLoc = "a033a600-0000-4000-8000-000000000028"
const loftLoc = "a033a600-0000-4000-8000-000000000029"
const pierLoc = "a033a600-0000-4000-8000-00000000002a"
const raceLoc = "a033a600-0000-4000-8000-00000000002b"

const sites = [
  { business: bakery, name: "Harbour Bakery", locations: [{ id: high, name: "High Street" }, { id: dock, name: "Dock" }] },
  { business: wharf, name: "Wharf Bakery", locations: [{ id: quay, name: "Quay" }, { id: slip, name: "Slip" }] },
  { business: gate, name: "Gate Bakery", locations: [{ id: gateLoc, name: "Gate" }] },
  { business: mill, name: "Mill Bakery", locations: [{ id: yard, name: "Yard" }] },
  { business: oven, name: "Oven Bakery", locations: [{ id: ovenLoc, name: "Oven" }] },
  { business: kiln, name: "Kiln Bakery", locations: [{ id: kilnLoc, name: "Kiln" }] },
  { business: loft, name: "Loft Bakery", locations: [{ id: loftLoc, name: "Loft" }] },
  { business: pier, name: "Pier Bakery", locations: [{ id: pierLoc, name: "Pier" }] },
  { business: race, name: "Race Bakery", locations: [{ id: raceLoc, name: "Race" }] },
]

let root = ""
let dataDir = ""
let socketDir = ""
let session = ""
let serial = 0
let planVersion = 210
let refNumber = 0
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

type Armed = {
  subscription: string
  business: string
  request: string
  ref: string
  locations: string[]
}

const pgcryptoStatement = "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;"
const pgcryptoStub = [
  "CREATE FUNCTION extensions.gen_random_uuid() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()';",
  "CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)';",
  "CREATE FUNCTION extensions.digest(data bytea, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT decode(md5(encode(data,''hex'')) || md5(coalesce(algo,''sha256'') || encode(data,''hex'')),''hex'')';",
  "CREATE FUNCTION extensions.digest(data text, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT extensions.digest(convert_to(data,''UTF8''), algo)';",
].join(" ")

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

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

async function psql(sql: string): Promise<string> {
  const result = await execFile(join(pgBin!, "psql"), [
    "-h", socketDir, "-p", port, "-U", "postgres", "-d", "handoverprefs",
    "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql,
  ], { env: { ...process.env, PGOPTIONS: "-c statement_timeout=60000" }, maxBuffer: 8 * 1024 * 1024 })
  return result.stdout.trim()
}

async function call<T>(sql: string): Promise<T> {
  const text = await psql(sql)
  if (!text) throw new Error(`empty result for ${sql.slice(0, 160)}`)
  return JSON.parse(text) as T
}

function must<T extends { status?: string }>(value: T, status = "ok"): T {
  if (value.status !== status) throw new Error(JSON.stringify(value))
  return value
}

function stripeIds() {
  serial += 1
  const suffix = serial.toString(36).toUpperCase().padStart(4, "A").replace(/0/g, "A").replace(/1/g, "B")
  return {
    priceId: `price_Hand${suffix}`,
    sessionId: `cs_test_hand${suffix}`,
    eventId: `evt_hand${suffix}`,
    invoiceId: `in_hand${suffix}`,
    stripeSubscriptionId: `sub_hand${suffix}`,
  }
}

function sampleAnswers(tradingName = "Harbour Bakery", greeting = "Thank you for calling Harbour Bakery. How can I help you today?"): QuestionnaireAnswers {
  const answers = emptyQuestionnaireAnswers()
  answers.business.tradingName = tradingName
  answers.business.description = "Local bakery for the neighbourhood."
  answers.hours.timezone = "Europe/London"
  answers.hours.openingHours = defaultWeeklyHours()
  answers.receptionist.greeting = greeting
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.receptionist.personality = "friendly"
  answers.calls.callbackRequests = "offer_callback"
  answers.calls.urgentEnquiries = "escalate_urgently"
  answers.calls.escalation = "share_approved_contact"
  answers.calls.newEnquiries = "capture_details_and_message"
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
  answers.notifications.primaryRecipientName = "Alex Baker"
  answers.notifications.primaryRecipientEmail = email
  return answers
}

function json(value: unknown) {
  return `$json$${JSON.stringify(value)}$json$::jsonb`
}

async function offer(spec: { business: string; locations: string[]; amount: number }) {
  const plan = randomUUID()
  const subscription = randomUUID()
  const request = randomUUID()
  const version = planVersion
  planVersion += 1
  const ref = nextRef()
  const terms = `TELLOYA-HAND-${version}`
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  const title = "Telloya service agreement"
  const body = "This agreement covers the named Telloya service for the selected locations only."
  const cancellation = "Cancel in writing before the next billing date."
  await psql(`
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values (
      '${plan}', 'TELLOYA', ${version}, 'DRAFT',
      now() - interval '30 days' + make_interval(mins => ${version}),
      'MONTH', 'GBP', ${spec.amount}, 'NOT_APPLICABLE', '${terms}'
    );
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', ${spec.locations.length}, 'LOCATION');
    update public.plan_versions
      set effective_to = now() - interval '30 days' + make_interval(mins => ${version})
      where product_code = 'TELLOYA' and status = 'APPROVED' and effective_to is null;
    update public.plan_versions set status = 'APPROVED', approved_by = '${actor}', approved_at = now() where id = '${plan}';
    insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      '${randomUUID()}', 'TELLOYA', '${terms}', '${title}', '${body}', '${cancellation}',
      admin_private.commercial_agreement_hash_v1('TELLOYA', '${terms}', '${title}', '${body}', '${cancellation}', '${confirmations.replace(/'/g, "''")}'::jsonb),
      '${confirmations.replace(/'/g, "''")}'::jsonb, 'APPROVED', '${actor}', now()
    );
    insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values (
      '${subscription}', '${ref}', '${alex}', '${spec.business}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT',
      ${spec.amount}, 'GBP', 'NOT_APPLICABLE', 'MONTH', '${terms}'
    );
    insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
      values ('${subscription}', 'TELLOYA', ${spec.locations.length}, ${spec.locations.length});
    update public.commercial_subscriptions set state = 'OFFERED' where id = '${subscription}';
    insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ('${request}', '${alex}', '${spec.business}', '${email}', 'TELLOYA', 'VOICE', 'OFFERED', '${subscription}');
    insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values
      ${spec.locations.map(location => `('${request}', '${location}')`).join(", ")};
    insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      '${randomUUID()}', '${plan}', 'GROWTH', 'Growth', 300, false, ${spec.amount}, null, 25,
      admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, ${spec.amount}, null, 25),
      'APPROVED', '${actor}', now()
    );
  `)
  const recordVersion = Number(await psql(`select record_version::text from public.commercial_subscriptions where id = '${subscription}'`))
  const consent = {
    offerVersion: recordVersion,
    priceMinor: spec.amount,
    taxBehaviour: "NOT_APPLICABLE",
    taxMinor: null,
    cadence: "MONTH",
    agreementRef: terms,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations: { business_authority: true },
    conditions: {
      tier: "Growth",
      includedMinutes: 300,
      minutesRollover: false,
      baseAmountMinor: spec.amount,
      guardIncluded: false,
      guardUnitMinor: null,
      guardQuantity: 0,
      overagePermitted: true,
      overageRateMinor: 25,
      overageOptIn: false,
      overageCapMinor: null,
    },
  }
  must(await call<{ status: string }>(
    `select public.customer_portal_commercial_offer_command_v1('${session}', '${randomUUID()}', '${ref}', ${json(consent)})`,
  ), "success")
  const started = must(await call<{ status: string; priceOperationId: string; providerOperationId: string; acceptanceId: string }>(
    `select public.customer_portal_commercial_payment_prepare_v1('${session}', '${randomUUID()}', '${ref}')`,
  ), "success")
  const ids = stripeIds()
  must(await call<{ status: string }>(
    `select public.commercial_payment_record_price_v1('${started.priceOperationId}', '${ids.priceId}', 'prod_${ids.priceId.slice(6, 18)}')`,
  ), "success")
  must(await call<{ status: string }>(
    `select public.commercial_payment_record_checkout_v1('${started.providerOperationId}', '${ids.sessionId}')`,
  ), "success")
  await psql(`select public.payment_receive_stripe_event_v1('${ids.eventId}', 'invoice.paid', '${ids.invoiceId}', false)`)
  const leased = await call<{ jobId: string; leaseToken: string }>(
    `select public.commercial_payment_invoice_claim_v1('${ids.eventId}', '${ids.priceId}', '${stripeCustomer}')`,
  )
  const facts = {
    eventId: ids.eventId,
    invoiceId: ids.invoiceId,
    checkoutSessionId: ids.sessionId,
    stripeCustomerId: stripeCustomer,
    stripeSubscriptionId: ids.stripeSubscriptionId,
    checkoutSubscriptionId: ids.stripeSubscriptionId,
    stripePriceId: ids.priceId,
    currency: "gbp",
    invoiceStatus: "paid",
    amountDueMinor: spec.amount,
    amountPaidMinor: spec.amount,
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
    subscriptionPriceId: ids.priceId,
    subscriptionQuantity: 1,
    subscriptionPeriodStart: periodStart,
    subscriptionPeriodEnd: periodEnd,
    commercialCustomerId: alex,
    commercialSubscriptionId: subscription,
    acceptanceId: started.acceptanceId,
    checkoutOperationId: started.providerOperationId,
    checkoutMode: "subscription",
    checkoutStatus: "complete",
    checkoutPaymentStatus: "paid",
    checkoutLivemode: false,
    checkoutCustomerId: stripeCustomer,
    conflictingMetadata: false,
    checkoutMetadataCustomerId: alex,
    checkoutMetadataSubscriptionId: subscription,
    checkoutMetadataAcceptanceId: started.acceptanceId,
    checkoutMetadataOperationId: started.providerOperationId,
    subscriptionMetadataCustomerId: alex,
    subscriptionMetadataSubscriptionId: subscription,
    subscriptionMetadataAcceptanceId: started.acceptanceId,
    subscriptionMetadataOperationId: started.providerOperationId,
  }
  must(await call<{ status: string }>(
    `select public.commercial_payment_settle_initial_invoice_v1('${leased.jobId}', '${leased.leaseToken}', ${json(facts)})`,
  ), "settled")
  return { subscription, business: spec.business, request, ref, locations: spec.locations } satisfies Armed
}

async function begin(armed: Armed) {
  const current = JSON.parse(await psql(`
    select json_build_object(
      'subscriptionVersion', subscription.record_version,
      'requestId', request.id,
      'requestVersion', request.record_version
    )::text
    from public.commercial_subscriptions subscription
    join public.onboarding_requests request on request.commercial_subscription_id = subscription.id
    where subscription.id = '${armed.subscription}' and request.state not in ('CLOSED', 'DECLINED')
  `)) as { subscriptionVersion: number; requestId: string; requestVersion: number }
  must(await call<{ status: string }>(
    `select public.admin_commercial_begin_setup_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}', ${current.subscriptionVersion}, ${json({
      customerId: alex,
      businessId: armed.business,
      onboardingRequestId: current.requestId,
      onboardingVersion: current.requestVersion,
      reason,
    })})`,
  ), "success")
}

async function arm(business: string, locations: string[], amount = 4900) {
  const armed = await offer({ business, locations, amount })
  await begin(armed)
  return armed
}

async function insertReview(armed: Armed, answers: QuestionnaireAnswers, overrides: unknown[] = [], customer = alex, version = 1) {
  await psql(`
    insert into admin_private.commercial_setup_preference_reviews(
      subscription_id, customer_id, business_id, onboarding_request_id,
      review_version, record_version, status,
      questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
      answers, uncertainty, location_overrides, completeness,
      confirmed_at, confirmed_by_customer_id
    ) values (
      '${armed.subscription}', '${customer}', '${armed.business}', '${armed.request}',
      ${version}, 1, 'confirmed',
      1, 1, 1,
      ${json(answers)}, '{}'::jsonb, ${json(overrides)}, '{}'::jsonb,
      now(), '${customer}'
    )
  `)
}

async function recover(armed: Armed) {
  return call<{
    status: string
    reason?: string
    recorded?: { locationName?: string; result?: string }[]
    missing?: { locationName?: string; label?: string }[]
    outstanding?: { locationName?: string; label?: string }[]
    conflicts?: { locationName?: string }[]
  }>(`select public.admin_commercial_record_confirmed_preferences_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}')`)
}

async function preferenceCount(subscription: string) {
  return psql(`select count(*)::text from admin_private.commercial_location_preferences where subscription_id = '${subscription}'`)
}

async function publish(armed: Armed) {
  const answers = sampleAnswers()
  const saved = must(await call<{ status: string; recordVersion: number }>(
    `select public.customer_portal_setup_questionnaire_command_v1('${session}', '${randomUUID()}', '${armed.ref}', 'save', 0, 'review', ${json(answers)}, '{}'::jsonb, '[]'::jsonb)`,
  ))
  const submitted = must(await call<{ status: string; recordVersion: number }>(
    `select public.customer_portal_setup_questionnaire_command_v1('${session}', '${randomUUID()}', '${armed.ref}', 'submit', ${saved.recordVersion}, 'review', ${json(answers)}, '{}'::jsonb, '[]'::jsonb)`,
  ))
  const arranged = must(await call<{ status: string; recordVersion: number }>(
    `select public.admin_commercial_setup_consultation_command_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}', 'arrange', 1, ${json({
      arrangedAt: "2026-12-10T15:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Call the bakery landline.",
      customerNotes: "Prefer afternoon.",
    })})`,
  ))
  must(await call<{ status: string }>(
    `select public.admin_commercial_setup_consultation_command_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}', 'complete', ${arranged.recordVersion}, ${json({
      reviewedQuestionnaireVersion: submitted.recordVersion,
      outstandingInformation: "Need holiday hours",
      agreedNextActions: "Publish after hours",
      internalNotes: "Do not show this",
    })})`,
  ))
  const prepared = must(await call<{ status: string; recordVersion: number; reviewVersion: number }>(
    `select public.admin_commercial_setup_preference_review_command_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}', 'prepare', 0, '{}'::jsonb)`,
  ))
  const published = must(await call<{ status: string; reviewVersion: number }>(
    `select public.admin_commercial_setup_preference_review_command_v1('${adminToken}', '${randomUUID()}', '${armed.subscription}', 'publish', ${prepared.recordVersion}, '{}'::jsonb)`,
  ))
  return published.reviewVersion
}

function confirmSql(armed: Armed, reviewVersion: number, request = randomUUID()) {
  return `select public.customer_portal_setup_preference_review_command_v1('${session}', '${request}', '${armed.ref}', 'confirm', ${reviewVersion}, '{}'::jsonb)`
}

describe.skipIf(!pgBin)("confirmed preference recovery on PostgreSQL", () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "handoverprefs-pg-"))
    dataDir = join(root, "data")
    socketDir = join(root, "socket")
    await mkdir(socketDir)
    await execFile(join(pgBin!, "initdb"), ["-D", dataDir, "--username=postgres", "--auth=trust", "--no-sync", "--locale=C"])
    await execFile(join(pgBin!, "pg_ctl"), [
      "-D", dataDir, "-l", join(root, "server.log"), "-w", "start",
      "-o", `-p ${port} -k ${socketDir} -c listen_addresses= -c deadlock_timeout=1s`,
    ])
    await execFile(join(pgBin!, "createdb"), ["-h", socketDir, "-p", port, "-U", "postgres", "handoverprefs"])
    await psql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);`)
    let index = 0
    for (const entry of migrationChain) {
      const file = join(root, `${index}.sql`)
      index += 1
      await writeFile(file, migrationSql(entry.filename).replace(pgcryptoStatement, pgcryptoStub))
      await execFile(join(pgBin!, "psql"), [
        "-h", socketDir, "-p", port, "-U", "postgres", "-d", "handoverprefs",
        "-v", "ON_ERROR_STOP=1", "-f", file,
      ], { maxBuffer: 8 * 1024 * 1024 })
    }
    const locationRows = sites.flatMap(site => site.locations.map(location =>
      `('${location.id}', '${site.business}', 'GB', '${location.name}')`,
    )).join(", ")
    const businessRows = sites.map(site => `('${site.business}', '${site.name}')`).join(", ")
    const membershipRows = sites.map(site =>
      `('${alex}', '${site.business}', 'verified', now(), '${actor}', 'Mailbox already proved for ${site.name}')`,
    ).join(", ")
    await psql(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('${alexAuth}', '${email}', now()),
        ('${actor}', 'actor.handover-concurrent@example.com', now()),
        ('${adminUser}', 'admin@profilerelaunch.com', now());
      insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
        on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
      insert into public.customers(id, full_name, email, phone) values
        ('${alex}', 'Alex Baker', '${email}', '02079460958'),
        ('${blake}', 'Blake Porter', 'blake.handover-concurrent@example.com', null);
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
        ('${alex}', 'email', '${email}', '${actor}', 'Verified from a live call with the customer.');
      insert into public.businesses(id, display_name) values ${businessRows};
      insert into public.locations(id, business_id, country, location_name) values ${locationRows};
      insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values ${membershipRows};
    `)
    for (const site of sites) {
      await psql(syntheticPurchasingEstablishmentSql(site.business, actor, "GB"))
    }
    await psql(`
      insert into public.product_catalogue(code, name, kind, status) values ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
        on conflict (code) do nothing;
      insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ('${alex}', '${stripeCustomer}');
    `)
    const pending = hash(randomBytes(32).toString("hex"))
    if ((await call<{ status: string }>(`select public.customer_portal_begin_login_v1('${email}', '${pending}')`)).status !== "ok") {
      throw new Error("login did not start")
    }
    if ((await call<{ status: string }>(`select public.customer_portal_confirm_otp_sent_v1('${pending}')`)).status !== "ok") {
      throw new Error("otp was not confirmed")
    }
    session = hash(randomBytes(32).toString("hex"))
    const finished = await call<{ status: string }>(
      `select public.customer_portal_finish_otp_v1('${pending}', '${session}', '${alexAuth}', '${email}')`,
    )
    if (finished.status !== "ok") throw new Error(JSON.stringify(finished))
    if (await psql(`select public.admin_begin_otp_v1('${challenge}')`) !== adminUser) throw new Error("admin otp did not start")
    if (await psql(`select public.admin_attempt_otp_v1('${challenge}')`) !== adminUser) throw new Error("admin otp was not attempted")
    if (await psql(`select public.admin_finish_otp_v1('${challenge}', '${adminToken}', '${adminUser}')`) !== "t") throw new Error("admin otp did not finish")
  }, 300000)

  afterAll(async () => {
    if (dataDir) {
      await execFile(join(pgBin!, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "-w", "stop"]).catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  it("refuses a cancelled subscription and writes no preferences", async () => {
    const armed = await arm(mill, [yard])
    await insertReview(armed, sampleAnswers("Mill Bakery"))
    await psql(`update public.commercial_subscriptions set state = 'CANCELED', canceled_at = now() where id = '${armed.subscription}'`)
    expect(await recover(armed)).toMatchObject({ status: "denied", reason: "inactive" })
    expect(await preferenceCount(armed.subscription)).toBe("0")
  })

  it("refuses an expired subscription and writes no preferences", async () => {
    const armed = await arm(oven, [ovenLoc])
    await insertReview(armed, sampleAnswers("Oven Bakery"))
    await psql(`
      alter table public.commercial_subscriptions disable trigger commercial_subscriptions_guard;
      update public.commercial_subscriptions set current_period_end = now() - interval '1 day' where id = '${armed.subscription}';
      alter table public.commercial_subscriptions enable trigger commercial_subscriptions_guard;
    `)
    expect(await recover(armed)).toMatchObject({ status: "denied", reason: "expired" })
    expect(await preferenceCount(armed.subscription)).toBe("0")
  })

  it("refuses a revoked membership and writes no preferences", async () => {
    const armed = await arm(kiln, [kilnLoc])
    await insertReview(armed, sampleAnswers("Kiln Bakery"))
    await psql(`
      update public.business_memberships
      set status = 'revoked', verified_at = null, verified_by = null
      where customer_id = '${alex}' and business_id = '${kiln}'
    `)
    expect(await recover(armed)).toMatchObject({ status: "denied", reason: "revoked" })
    expect(await preferenceCount(armed.subscription)).toBe("0")
  })

  it("refuses a confirmed snapshot that does not belong to the current subscription context", async () => {
    const armed = await arm(loft, [loftLoc])
    await insertReview(armed, sampleAnswers("Loft Bakery"), [], blake)
    expect(await recover(armed)).toMatchObject({ status: "denied", reason: "ownership" })
    expect(await preferenceCount(armed.subscription)).toBe("0")
  })

  it("does not replace a confirmed preference when the later snapshot differs", async () => {
    const armed = await arm(pier, [pierLoc])
    await insertReview(armed, sampleAnswers("Pier Bakery", "Thank you for calling Pier Bakery. How can I help you today?"))
    const first = await recover(armed)
    expect(first.status).toBe("recorded")
    expect(await preferenceCount(armed.subscription)).toBe("1")
    await psql(`
      update admin_private.commercial_setup_preference_reviews
      set status = 'superseded', superseded_at = now()
      where subscription_id = '${armed.subscription}' and review_version = 1
    `)
    await insertReview(
      armed,
      sampleAnswers("Pier Bakery", "Thank you for calling the pier cafe. How can I help you today?"),
      [],
      alex,
      2,
    )
    const second = await recover(armed)
    expect(second.status).toBe("conflict")
    expect(second.conflicts?.[0]?.locationName).toBe("Pier")
    expect(await preferenceCount(armed.subscription)).toBe("1")
    expect(await psql(`select greeting from admin_private.commercial_location_preferences where subscription_id = '${armed.subscription}'`)).toBe(
      "Thank you for calling Pier Bakery. How can I help you today?",
    )
  })

  it("reports a partial multi-location recovery with the outstanding fields", async () => {
    const armed = await arm(bakery, [high, dock], 7900)
    await insertReview(
      armed,
      sampleAnswers(),
      [{ locationId: dock, hours: { openingHours: [] } }],
    )
    const outcome = await recover(armed)
    expect(outcome.status).toBe("partial")
    expect(outcome.recorded).toEqual([expect.objectContaining({ locationName: "High Street", result: "recorded" })])
    expect(outcome.missing).toEqual(expect.arrayContaining([
      expect.objectContaining({ locationName: "Dock", label: "Opening hours" }),
    ]))
    expect(outcome.outstanding).toEqual(expect.arrayContaining([
      expect.objectContaining({ locationName: "High Street", label: "Approved direct contact" }),
    ]))
    expect(JSON.stringify(outcome)).not.toContain("recorded for the authorised locations")
    expect(await preferenceCount(armed.subscription)).toBe("1")
    const again = await recover(armed)
    expect(again.status).toBe("partial")
    expect(again.recorded).toEqual([expect.objectContaining({ locationName: "High Street", result: "already_recorded" })])
    expect(again.missing).toEqual(expect.arrayContaining([
      expect.objectContaining({ locationName: "Dock", label: "Opening hours" }),
    ]))
    expect(await preferenceCount(armed.subscription)).toBe("1")
    expect(await psql(`select count(*)::text from public.service_provisions where state = 'LIVE'`)).toBe("0")
  })

  it("does not deadlock when confirmation and recovery run together", async () => {
    const armed = await arm(wharf, [quay, slip], 7900)
    const reviewVersion = await publish(armed)
    const [confirmed, recovered] = await Promise.all([
      call<{ status: string; adoption?: { status?: string } }>(confirmSql(armed, reviewVersion)),
      recover(armed),
    ])
    expect(confirmed.status).toBe("ok")
    expect(["recorded", "already_recorded", "partial"]).toContain(confirmed.adoption?.status)
    expect(["recorded", "already_recorded", "partial", "denied"]).toContain(recovered.status)
    if (recovered.status === "denied") expect(recovered.reason).toBe("unconfirmed")
    expect(await preferenceCount(armed.subscription)).toBe("2")
    expect(await psql(`select count(*)::text from public.service_provisions where state = 'LIVE'`)).toBe("0")
  })

  it("waits for the subscription advisory lock instead of deadlocking with confirmation", async () => {
    const armed = await arm(gate, [gateLoc])
    const reviewVersion = await publish(armed)
    const holder = psql(`
      BEGIN;
      SELECT pg_advisory_xact_lock(hashtextextended('${armed.subscription}'::text, 0));
      SELECT pg_sleep(2);
      SELECT id FROM public.commercial_subscriptions WHERE id = '${armed.subscription}' FOR UPDATE;
      COMMIT;
    `)
    const started = Date.now()
    let granted = false
    while (Date.now() - started < 5000) {
      const count = await psql(`select count(*)::text from pg_locks where locktype = 'advisory' and granted`)
      if (count !== "0") {
        granted = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    expect(granted).toBe(true)
    const confirmed = await call<{ status: string; adoption?: { status?: string } }>(confirmSql(armed, reviewVersion))
    await holder
    expect(confirmed).toMatchObject({ status: "ok" })
    expect(confirmed.adoption?.status).toBe("recorded")
    expect(await preferenceCount(armed.subscription)).toBe("1")
  })

  it("does not record a superseded review when recovery races a newer confirmation", async () => {
    const firstGreeting = "Thank you for calling the first confirmed review today."
    const newerGreeting = "Thank you for calling the newer confirmed review today."
    const armed = await arm(race, [raceLoc])
    await insertReview(armed, sampleAnswers("Race Bakery", firstGreeting))
    const newer = sampleAnswers("Race Bakery", newerGreeting)
    const holder = psql(`
      BEGIN;
      SELECT pg_advisory_xact_lock(hashtextextended('${armed.subscription}'::text, 0));
      SELECT id FROM public.commercial_subscriptions WHERE id = '${armed.subscription}' FOR UPDATE;
      SELECT pg_sleep(2);
      UPDATE admin_private.commercial_setup_preference_reviews
      SET status = 'superseded', superseded_at = now()
      WHERE subscription_id = '${armed.subscription}' AND review_version = 1;
      INSERT INTO admin_private.commercial_setup_preference_reviews(
        subscription_id, customer_id, business_id, onboarding_request_id,
        review_version, record_version, status,
        questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
        answers, uncertainty, location_overrides, completeness,
        confirmed_at, confirmed_by_customer_id
      ) VALUES (
        '${armed.subscription}', '${alex}', '${armed.business}', '${armed.request}',
        2, 1, 'confirmed',
        1, 1, 1,
        ${json(newer)}, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb,
        now(), '${alex}'
      );
      COMMIT;
    `)
    const started = Date.now()
    let granted = false
    while (Date.now() - started < 5000) {
      const count = await psql(`select count(*)::text from pg_locks where locktype = 'advisory' and granted`)
      if (count !== "0") {
        granted = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    expect(granted).toBe(true)
    const outcome = await recover(armed)
    await holder
    expect(outcome.status).toBe("recorded")
    expect(await preferenceCount(armed.subscription)).toBe("1")
    expect(await psql(`select greeting from admin_private.commercial_location_preferences where subscription_id = '${armed.subscription}'`)).toBe(newerGreeting)
  })
})
