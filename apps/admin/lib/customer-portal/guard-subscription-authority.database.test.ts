import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"
import { applyChain, applyUpgrade, preparePlatform } from "../recovery/harness"
import { paidQuoteCommand } from "../commercial/paid-quote-acceptance"
import { SYNTHETIC_APPROVAL_EVIDENCE, SYNTHETIC_APPROVAL_REQUEST } from "../commercial/paid-service-approval.fixture"

const overlay = "20270102160000_customer_guard_subscription_authority_current_v1.sql"
const db = new PGlite()

const admin = "11111111-1111-4111-8111-111111111111"
const alex = "22222222-2222-4222-8222-222222222222"
const sam = "77777777-7777-4777-8777-777777777777"
const alexAuth = "66666666-6666-4666-8666-666666666666"
const samAuth = "88888888-8888-4888-8888-888888888888"
const business = "33333333-3333-4333-8333-333333333333"
const location = "44444444-4444-4444-8444-444444444444"
const adminToken = "a".repeat(64)

const token = () => randomBytes(32).toString("hex")
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const key = () => randomUUID()
const later = () => new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString()
const actionExpiry = () => new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString()
const periodEnd = () => new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString()

type Json = Record<string, unknown> & { status?: string; id?: string; version?: number; subscriptionId?: string }

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function leak(value: unknown) {
  const serialised = JSON.stringify(value)
  expect(serialised).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  expect(serialised.replaceAll("Card payment through Stripe", "")).not.toMatch(/cus_|pi_|cs_|sub_|price_|si_|sk_|stripe/i)
  return serialised
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(token())
  await rpc("customer_portal_begin_login_v1", [email, pending])
  await rpc("customer_portal_confirm_otp_sent_v1", [pending])
  const sessionHash = hash(token())
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(finished.status)
  return sessionHash
}

async function verify(id = alex, email = "alex@example.com", businessId = business) {
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1,'email',$2,$3,$4) on conflict (customer_id, channel) do update set verified_value = excluded.verified_value`,
    [id, email, admin, "Verified from a live call with the customer."],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1,$2,'verified',now(),$3,$4)
     on conflict (customer_id, business_id) do update
       set status = 'verified', verified_at = now(), verified_by = excluded.verified_by, evidence = excluded.evidence`,
    [id, businessId, admin, "Companies House match discussed on a live call."],
  )
}

async function completeOtp(actionId: string, secretHash: string, authUser = alexAuth, email = "alex@example.com") {
  const pending = hash(token())
  const session = hash(token())
  expect(await rpc("customer_action_exchange_v1", [actionId, secretHash, pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_begin_otp_v1", [pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_confirm_otp_sent_v1", [pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_finish_otp_v1", [pending, session, authUser, email])).toMatchObject({ status: "ok" })
  return session
}

async function priceId(code = "RELAUNCH_GUARD") {
  return (await rows<{ id: string }>("select id from public.price_versions where service_code = $1 and seed_key is not null", [code]))[0].id
}

async function acceptGuardOrder(locationId = location, businessId = business) {
  const draft = await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "create_draft", {
    serviceCode: "RELAUNCH_GUARD", customerId: alex, businessId, caseId: null, locationId,
    priceVersionId: await priceId(),
    scope: "Monitor this exact location after access and permission are confirmed.",
    exclusions: "Payment collection, Google decisions, and automatic activation are excluded.",
    validUntil: later(), applyDiscount: false,
  }, null])
  expect(draft.status).toBe("success")
  expect((await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "set_draft_tax", { quoteId: draft.id, taxBehaviour: "NOT_APPLICABLE" }, draft.version])).status).toBe("success")
  expect((await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "offer", { quoteId: draft.id, quoteVersionId: draft.quoteVersionId }, (draft.version || 1) + 1])).status).toBe("success")
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "create_quote_acceptance_action", { quoteId: draft.id, expiresAt: actionExpiry(), secretHash }, null])
  const session = await completeOtp(String(issued.id), secretHash)
  const accepted = await rpc<Json>("customer_action_command_v1", [session, key(), "accept", paidQuoteCommand({
    quoteVersionId: String(draft.quoteVersionId),
    serviceCode: "RELAUNCH_GUARD",
    locationId,
    amountMinor: 999,
  })])
  expect(accepted.status).toBe("success")
  return String(accepted.orderId)
}

async function createCoverage() {
  const businessId = randomUUID()
  const locationId = randomUUID()
  await db.query(
    `insert into public.businesses(id, display_name) values ($1,$2)`,
    [businessId, `Harbour ${businessId.slice(0, 8)}`],
  )
  await db.query(
    `insert into public.locations(id, business_id, country, location_name) values ($1,$2,'UK',$3)`,
    [locationId, businessId, `Harbour ${locationId.slice(0, 8)}`],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1,$2,'verified',now(),$3,$4)`,
    [alex, businessId, admin, "Companies House match discussed on a live call."],
  )
  await db.exec(syntheticPurchasingEstablishmentSql(businessId, admin))
  const requestId = randomUUID()
  await db.query(
    `insert into public.monitoring_requests(id, submission_key, customer_id, business_id, location_id, status, number_of_locations, source, intake_snapshot, terms_accepted_at)
     values ($1,$2,$3,$4,$5,'REQUESTED',1,'START_MONITORING','{}',now())`,
    [requestId, randomUUID(), alex, businessId, locationId],
  )
  const orderId = await acceptGuardOrder(locationId, businessId)
  const mapping = (await rows<{ id: string; record_version: number }>("select id, record_version from public.guard_onboarding_locations where monitoring_request_id = $1 and location_id = $2", [requestId, locationId]))[0]
  expect(await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "mark_mapping_ready", { mappingId: mapping.id }, mapping.record_version])).toMatchObject({ status: "success" })
  const created = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "create_direct_coverage", { mappingId: mapping.id, serviceOrderId: orderId }, null])
  expect(created.status).toBe("success")
  return String(created.id)
}

async function mapGuardPrice() {
  const price = await priceId()
  const mapped = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "map_provider_price", { priceVersionId: price }, null])
  expect(mapped.status).toBe("success")
  const recorded = await rpc<Json>("guard_record_provider_price_map_v1", [mapped.providerOperationId, price, "prod_testguard1", "price_testguard1", admin])
  expect(recorded.status).toBe("success")
}

async function seedCoverageReady(coverageId: string) {
  const coverageRow = (await rows<{ location_id: string; business_id: string }>("select location_id, business_id from public.guard_coverages where id = $1", [coverageId]))[0]
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_permission_action", {
    coverageId, expiresAt: actionExpiry(), secretHash,
  }, null])
  expect(issued.status).toBe("success")
  const session = await completeOtp(String(issued.id), secretHash)
  expect(await rpc<Json>("customer_action_command_v1", [session, key(), "accept", {
    accepted: true, permissionVersion: "GUARD_PERMISSION_V1",
  }])).toMatchObject({ status: "success" })
  await db.query(
    `insert into public.location_manager_access(business_id, location_id, status, access_level, verified_at, verified_by, evidence)
     values ($1,$2,'VERIFIED','MANAGER',now(),$3,$4)
     on conflict (location_id) do update set status='VERIFIED', access_level='MANAGER', verified_at=now(), revoked_at=null`,
    [coverageRow.business_id, coverageRow.location_id, admin, "Manager access confirmed on a live screenshare."],
  )
  await db.query(
    `insert into public.guard_baselines(
      coverage_id, location_id, version_number, status, profile_url, profile_availability,
      displayed_business_name, review_count, rating, capture_method, captured_by, notes
    ) values ($1,$2,1,'VERIFIED','https://maps.google.com/?cid=1','AVAILABLE','Harbour Bakery',4,4.2,'MANUAL_ADMIN',$3,'baseline')`,
    [coverageId, coverageRow.location_id, admin],
  )
  await db.query(
    `insert into public.guard_rota_assignments(coverage_id, assignee_auth_user_id, created_by)
     values ($1,$2,$2)`,
    [coverageId, admin],
  )
}

async function issueStart(coverageId: string) {
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_subscription_start_action", {
    coverageId, expiresAt: actionExpiry(), secretHash,
  }, null])
  expect(issued.status).toBe("success")
  return { actionId: String(issued.id), subscriptionId: String(issued.subscriptionId), secretHash }
}

async function acceptConsent(actionId: string, secretHash: string) {
  const session = await completeOtp(actionId, secretHash)
  const accepted = await rpc<Json>("customer_action_command_v1", [session, key(), "accept", {
    accepted: true, consentVersion: "GUARD_RECURRING_CONSENT_V1",
  }])
  expect(accepted.status).toBe("success")
  return session
}

async function guardSelector(coverageId: string) {
  return (await rows<{ value: string }>("select admin_private.customer_portal_guard_selector_v1($1) as value", [coverageId]))[0].value
}

async function actionSelector(actionId: string) {
  return (await rows<{ value: string }>("select admin_private.customer_portal_action_selector_v1($1) as value", [actionId]))[0].value
}

async function subVersion(subscriptionId: string) {
  return (await rows<{ record_version: number }>("select record_version from public.guard_subscriptions where id = $1", [subscriptionId]))[0].record_version
}

let alexSession = ""
let samSession = ""
let preOverlayReceipts: unknown[] = []
let postOverlayReceipts: unknown[] = []

let checkoutCoverage = ""
let checkoutSelector = ""
let checkoutAction = ""
let checkoutRequest = ""
let checkoutData: { idempotencyKey: string }
let checkoutFirst: Json
let checkoutOtpSession = ""
let checkoutOtpRequest = ""
let checkoutOtpData: { idempotencyKey: string }
let checkoutOtpFirst: Json

let cancelCoverage = ""
let cancelSelector = ""
let cancelAction = ""
let cancelRequest = ""
let cancelData: { idempotencyKey: string }
let cancelFirst: Json
let undoRequest = ""
let undoData: { idempotencyKey: string }
let undoFirst: Json

let reverseCoverage = ""
let reverseSelector = ""
let reverseAction = ""
let reverseUndoRequest = ""
let reverseUndoData: { idempotencyKey: string }
let reverseUndoFirst: Json
let reverseCancelRequest = ""
let reverseCancelData: { idempotencyKey: string }
let reverseCancelFirst: Json

let priceCoverage = ""
let priceSelector = ""
let priceActionA = ""
let priceActionB = ""
let priceRequestA = ""
let priceFirstA: Json
let priceRequestB = ""
let priceFirstB: Json
let priceOtpSession = ""
let priceOtpRequest = ""
let priceOtpFirst: Json

let succeededCoverage = ""
let succeededSelector = ""
let succeededAction = ""
let succeededRequest = ""
let succeededData: { idempotencyKey: string }
let succeededFirst: Json

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db, { through: "20270102140000" })
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ('${alexAuth}', 'alex@example.com', now()),
      ('${samAuth}', 'sam@example.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${adminToken}', '${admin}', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex', 'alex@example.com'),
      ('${sam}', 'Sam', 'sam@example.com');
    insert into public.businesses(id, display_name) values ('${business}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values ('${location}', '${business}', 'UK', 'High Street');
  `)
  await verify()
  await verify(sam, "sam@example.com")
  await db.exec(syntheticPurchasingEstablishmentSql(business, admin))
  const approved = await rpc<{ status: string }>("admin_confirm_paid_service_agreement_v1", [adminToken, SYNTHETIC_APPROVAL_REQUEST, SYNTHETIC_APPROVAL_EVIDENCE])
  if (approved.status !== "confirmed") throw new Error(approved.status ?? "approval missing")
  alexSession = await portalSession("alex@example.com", alexAuth)
  samSession = await portalSession("sam@example.com", samAuth)
  await db.exec(`
    alter table public.price_versions disable trigger price_versions_protect;
    update public.price_versions
      set tax_behaviour = 'NOT_APPLICABLE'
      where service_code = 'RELAUNCH_GUARD' and seed_key is not null;
    alter table public.price_versions enable trigger price_versions_protect;
  `)
  await mapGuardPrice()
  await db.query(
    `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1,'cus_testguard1')
     on conflict (customer_id) do nothing`,
    [alex],
  )

  checkoutCoverage = await createCoverage()
  await seedCoverageReady(checkoutCoverage)
  const checkoutStart = await issueStart(checkoutCoverage)
  checkoutOtpSession = await acceptConsent(checkoutStart.actionId, checkoutStart.secretHash)
  checkoutSelector = await guardSelector(checkoutCoverage)
  checkoutAction = await actionSelector(checkoutStart.actionId)
  checkoutRequest = key()
  checkoutData = { idempotencyKey: checkoutRequest }
  checkoutFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
  ])
  expect(checkoutFirst).toMatchObject({ status: "success" })
  expect(checkoutFirst.providerOperationId).toBeTruthy()
  checkoutOtpRequest = key()
  checkoutOtpData = { idempotencyKey: checkoutOtpRequest }
  checkoutOtpFirst = await rpc<Json>("customer_guard_subscription_command_v1", [
    checkoutOtpSession, checkoutOtpRequest, "start_checkout", checkoutOtpData,
  ])
  expect(checkoutOtpFirst.status).toBe("success")

  cancelCoverage = await createCoverage()
  await seedCoverageReady(cancelCoverage)
  const cancelStart = await issueStart(cancelCoverage)
  await acceptConsent(cancelStart.actionId, cancelStart.secretHash)
  await db.query(
    `update public.guard_subscriptions
        set lifecycle_state = 'ACTIVE', stripe_subscription_id = 'sub_cancel', stripe_customer_id = 'cus_testguard1'
      where id = $1`,
    [cancelStart.subscriptionId],
  )
  cancelSelector = await guardSelector(cancelCoverage)
  cancelAction = await actionSelector(cancelStart.actionId)
  cancelRequest = key()
  cancelData = { idempotencyKey: cancelRequest }
  cancelFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, cancelRequest, cancelSelector, cancelAction, "request_period_end_cancellation", cancelData,
  ])
  expect(cancelFirst.status).toBe("success")
  undoRequest = key()
  undoData = { idempotencyKey: undoRequest }
  undoFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, undoRequest, cancelSelector, cancelAction, "undo_period_end_cancellation", undoData,
  ])
  expect(undoFirst.status).toBe("success")
  expect(undoFirst.providerOperationId).not.toBe(cancelFirst.providerOperationId)

  reverseCoverage = await createCoverage()
  await seedCoverageReady(reverseCoverage)
  const reverseStart = await issueStart(reverseCoverage)
  await acceptConsent(reverseStart.actionId, reverseStart.secretHash)
  await db.query(
    `update public.guard_subscriptions
        set lifecycle_state = 'ACTIVE', stripe_subscription_id = 'sub_reverse', stripe_customer_id = 'cus_testguard1',
            cancel_at_period_end = true, requested_cancel_at_period_end = true, cancellation_intent = 'CANCEL_AT_PERIOD_END'
      where id = $1`,
    [reverseStart.subscriptionId],
  )
  reverseSelector = await guardSelector(reverseCoverage)
  reverseAction = await actionSelector(reverseStart.actionId)
  reverseUndoRequest = key()
  reverseUndoData = { idempotencyKey: reverseUndoRequest }
  reverseUndoFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, reverseUndoRequest, reverseSelector, reverseAction, "undo_period_end_cancellation", reverseUndoData,
  ])
  expect(reverseUndoFirst.status).toBe("success")
  await db.query("update public.provider_operations set status = 'SUCCEEDED' where id = $1", [reverseUndoFirst.providerOperationId])
  await db.query(
    `update public.guard_subscriptions
        set cancel_at_period_end = false, requested_cancel_at_period_end = false, cancellation_intent = null
      where id = $1`,
    [reverseStart.subscriptionId],
  )
  reverseCancelRequest = key()
  reverseCancelData = { idempotencyKey: reverseCancelRequest }
  reverseCancelFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, reverseCancelRequest, reverseSelector, reverseAction, "request_period_end_cancellation", reverseCancelData,
  ])
  expect(reverseCancelFirst.status).toBe("success")

  priceCoverage = await createCoverage()
  await seedCoverageReady(priceCoverage)
  const priceStart = await issueStart(priceCoverage)
  await acceptConsent(priceStart.actionId, priceStart.secretHash)
  await db.query(
    `update public.guard_subscriptions
        set lifecycle_state = 'ACTIVE', stripe_subscription_id = 'sub_price', stripe_subscription_item_id = 'si_price',
            stripe_price_id = 'price_testguard1', stripe_customer_id = 'cus_testguard1', current_period_end = $2
      where id = $1`,
    [priceStart.subscriptionId, periodEnd()],
  )
  await db.exec("alter table public.price_versions disable trigger price_versions_protect; alter table public.price_versions disable trigger price_versions_overlap;")
  const newPriceA = randomUUID()
  const newPriceB = randomUUID()
  await db.query(
    "insert into public.price_versions(id,service_code,display_name,amount_minor,currency,payment_model,billing_cadence,billing_unit,effective_from,status,tax_behaviour,created_by,approved_by,approved_at,seed_key) values($1,'RELAUNCH_GUARD','Relaunch Guard',1299,'GBP','RECURRING_MONTHLY','MONTHLY','LOCATION_MONTH',now() + interval '40 days','APPROVED','NOT_APPLICABLE',$2,$2,now(),'TEST_GUARD_PRICE_A')",
    [newPriceA, admin],
  )
  await db.query(
    "insert into public.price_versions(id,service_code,display_name,amount_minor,currency,payment_model,billing_cadence,billing_unit,effective_from,status,tax_behaviour,created_by,approved_by,approved_at,seed_key) values($1,'RELAUNCH_GUARD','Relaunch Guard',1499,'GBP','RECURRING_MONTHLY','MONTHLY','LOCATION_MONTH',now() + interval '50 days','APPROVED','NOT_APPLICABLE',$2,$2,now(),'TEST_GUARD_PRICE_B')",
    [newPriceB, admin],
  )
  await db.exec("alter table public.price_versions enable trigger price_versions_protect; alter table public.price_versions enable trigger price_versions_overlap;")
  const mapA = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "map_provider_price", { priceVersionId: newPriceA }, null])
  expect(mapA.status).toBe("success")
  expect(await rpc<Json>("guard_record_provider_price_map_v1", [mapA.providerOperationId, newPriceA, "prod_testguard1", "price_testguardA", admin])).toMatchObject({ status: "success" })
  const mapB = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "map_provider_price", { priceVersionId: newPriceB }, null])
  expect(mapB.status).toBe("success")
  expect(await rpc<Json>("guard_record_provider_price_map_v1", [mapB.providerOperationId, newPriceB, "prod_testguard1", "price_testguardB", admin])).toMatchObject({ status: "success" })
  const hashA = hash(token())
  const offerA = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_price_change_action", {
    subscriptionId: priceStart.subscriptionId, priceVersionId: newPriceA, expiresAt: actionExpiry(), secretHash: hashA,
  }, await subVersion(priceStart.subscriptionId)])
  expect(offerA.status).toBe("success")
  priceActionA = String(offerA.id)
  const sessionA = await completeOtp(priceActionA, hashA)
  priceRequestA = key()
  priceFirstA = await rpc<Json>("customer_action_command_v1", [sessionA, priceRequestA, "accept", { accepted: true }])
  expect(priceFirstA.status).toBe("success")
  expect(priceFirstA.providerOperationId).toBeTruthy()
  await db.query("update public.guard_price_change_offers set status = 'APPLIED' where provider_operation_id = $1", [priceFirstA.providerOperationId])
  const hashB = hash(token())
  const offerB = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_price_change_action", {
    subscriptionId: priceStart.subscriptionId, priceVersionId: newPriceB, expiresAt: actionExpiry(), secretHash: hashB,
  }, await subVersion(priceStart.subscriptionId)])
  expect(offerB.status).toBe("success")
  priceActionB = String(offerB.id)
  priceOtpSession = await completeOtp(priceActionB, hashB)
  priceSelector = await guardSelector(priceCoverage)
  priceRequestB = key()
  priceFirstB = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, priceRequestB, priceSelector, await actionSelector(priceActionB), "accept_price", { accepted: true },
  ])
  expect(priceFirstB.status).toBe("success")
  expect(priceFirstB.providerOperationId).toBeTruthy()
  expect(priceFirstB.providerOperationId).not.toBe(priceFirstA.providerOperationId)
  priceOtpRequest = key()
  priceOtpFirst = await rpc<Json>("customer_action_command_v1", [priceOtpSession, priceOtpRequest, "accept", { accepted: true }])
  expect(priceOtpFirst.status).toBe("success")
  expect(priceOtpFirst.providerOperationId).toBeTruthy()

  succeededCoverage = await createCoverage()
  await seedCoverageReady(succeededCoverage)
  const succeededStart = await issueStart(succeededCoverage)
  await acceptConsent(succeededStart.actionId, succeededStart.secretHash)
  succeededSelector = await guardSelector(succeededCoverage)
  succeededAction = await actionSelector(succeededStart.actionId)
  succeededRequest = key()
  succeededData = { idempotencyKey: succeededRequest }
  succeededFirst = await rpc<Json>("customer_portal_guard_command_v1", [
    alexSession, succeededRequest, succeededSelector, succeededAction, "start_checkout", succeededData,
  ])
  expect(succeededFirst.status).toBe("success")
  await db.query("update public.provider_operations set status = 'SUCCEEDED' where id = $1", [succeededFirst.providerOperationId])

  preOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
  const upgraded = await applyUpgrade(db, "20270102140000")
  expect(upgraded.applied.map(item => item.entry.filename)).toEqual([overlay])
  postOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
}, 240000)

afterAll(async () => { await db.close() })

describe("customer Guard subscription current authority", () => {
  it("does not rewrite historical Guard receipts when the overlay is applied", () => {
    expect(postOverlayReceipts).toEqual(preOverlayReceipts)
    expect(preOverlayReceipts.length).toBeGreaterThan(0)
  })

  it("keeps an honest checkout retry idempotent and refuses closed membership, foreign and wrong-selector replay", async () => {
    const replay = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
    ])
    expect(replay.status).toBe("success")
    expect(replay.providerOperationId).toBe(checkoutFirst.providerOperationId)
    expect(replay.idempotencyKey).toBe(checkoutFirst.idempotencyKey)

    const otpReplay = await rpc<Json>("customer_guard_subscription_command_v1", [
      checkoutOtpSession, checkoutOtpRequest, "start_checkout", checkoutOtpData,
    ])
    expect(otpReplay.status).toBe("success")
    expect(otpReplay.providerOperationId).toBe(checkoutOtpFirst.providerOperationId)

    const foreign = await rpc<Json>("customer_portal_guard_command_v1", [
      samSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
    ])
    expect(foreign.status).toBe("conflict")
    leak(foreign)

    const wrongSelector = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, key(), checkoutSelector, `ca-${"00".repeat(32)}`, "start_checkout", { idempotencyKey: key() },
    ])
    expect(wrongSelector.status).toBe("not_found")
    leak(wrongSelector)

    const changedPayload = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", { idempotencyKey: key() },
    ])
    expect(changedPayload.status).toBe("conflict")
    leak(changedPayload)
  })

  it("returns a SUCCEEDED checkout as acknowledgement and refuses it after membership is lost", async () => {
    const replay = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, succeededRequest, succeededSelector, succeededAction, "start_checkout", succeededData,
    ])
    expect(replay.status).toBe("success")
    expect(replay.providerOperationStatus).toBe("SUCCEEDED")
    expect(replay.providerOperationId).toBe(succeededFirst.providerOperationId)

    const succeededBusiness = (await rows<{ business_id: string }>("select business_id from public.guard_coverages where id = $1", [succeededCoverage]))[0].business_id
    await db.query("delete from public.business_memberships where customer_id = $1 and business_id = $2", [alex, succeededBusiness])
    try {
      const lost = await rpc<Json>("customer_portal_guard_command_v1", [
        alexSession, succeededRequest, succeededSelector, succeededAction, "start_checkout", succeededData,
      ])
      expect(lost).toEqual({ status: "unavailable" })
      leak(lost)
    } finally {
      await verify(alex, "alex@example.com", succeededBusiness)
    }
  })

  it("refuses a historic cancel receipt after a later undo, and the reverse ordering", async () => {
    const staleCancel = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, cancelRequest, cancelSelector, cancelAction, "request_period_end_cancellation", cancelData,
    ])
    expect(staleCancel).toEqual({ status: "unavailable" })
    leak(staleCancel)
    const liveUndo = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, undoRequest, cancelSelector, cancelAction, "undo_period_end_cancellation", undoData,
    ])
    expect(liveUndo.status).toBe("success")
    expect(liveUndo.providerOperationId).toBe(undoFirst.providerOperationId)

    const staleUndo = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, reverseUndoRequest, reverseSelector, reverseAction, "undo_period_end_cancellation", reverseUndoData,
    ])
    expect(staleUndo).toEqual({ status: "unavailable" })
    leak(staleUndo)
    const liveCancel = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, reverseCancelRequest, reverseSelector, reverseAction, "request_period_end_cancellation", reverseCancelData,
    ])
    expect(liveCancel.status).toBe("success")
    expect(liveCancel.providerOperationId).toBe(reverseCancelFirst.providerOperationId)
  })

  it("binds an accepted price replay to that offer's schedule operation, not an earlier offer on the same subscription", async () => {
    const sessionA = (await rows<{ token_hash: string }>("select token_hash from admin_private.customer_action_sessions where action_id = $1 and expires_at > now()", [priceActionA]))[0]
    const priceActionSelectorA = await actionSelector(priceActionA)
    const ackA = (value: Json, label: string) => {
      expect(value, label).toMatchObject({ status: "success", offerStatus: "APPLIED", replay: true })
      expect(value.providerOperationId, label).toBeUndefined()
      expect(value.newStripePriceId, label).toBeUndefined()
      expect(value.stripeSubscriptionId, label).toBeUndefined()
      expect(value.idempotencyKey, label).toBeUndefined()
      expect(value.providerOperationStatus, label).toBeUndefined()
      expect(value.periodEnd, label).toBeUndefined()
      leak(value)
    }
    ackA(await rpc<Json>("customer_action_command_v1", [sessionA.token_hash, priceRequestA, "accept", { accepted: true }]), "otp-old")
    ackA(await rpc<Json>("customer_action_command_v1", [sessionA.token_hash, key(), "accept", { accepted: true }]), "otp-new")
    ackA(await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, key(), priceSelector, priceActionSelectorA, "accept_price", { accepted: true },
    ]), "portal-new")
    ackA(await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, key(), priceSelector, priceActionSelectorA, "accept_price", { accepted: true },
    ]), "portal-new-2")

    const replayB = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, priceRequestB, priceSelector, await actionSelector(priceActionB), "accept_price", { accepted: true },
    ])
    expect(replayB.status).toBe("success")
    expect(replayB.providerOperationId).toBe(priceFirstB.providerOperationId)
    expect(replayB.newStripePriceId).toBe("price_testguardB")

    const otpReplay = await rpc<Json>("customer_action_command_v1", [priceOtpSession, priceOtpRequest, "accept", { accepted: true }])
    expect(otpReplay.providerOperationId).toBe(priceFirstB.providerOperationId)

    const offerA = (await rows<{ id: string; status: string; provider_operation_id: string }>(
      "select id, status, provider_operation_id from public.guard_price_change_offers where provider_operation_id = $1",
      [priceFirstA.providerOperationId],
    ))[0]
    const offerB = (await rows<{ id: string; status: string; provider_operation_id: string }>(
      "select id, status, provider_operation_id from public.guard_price_change_offers where provider_operation_id = $1",
      [priceFirstB.providerOperationId],
    ))[0]
    const opA = (await rows<{ status: string; provider_object_id: string | null }>(
      "select status, provider_object_id from public.provider_operations where id = $1",
      [priceFirstA.providerOperationId],
    ))[0]
    const opB = (await rows<{ status: string; provider_object_id: string | null }>(
      "select status, provider_object_id from public.provider_operations where id = $1",
      [priceFirstB.providerOperationId],
    ))[0]
    const subRow = (await rows<{ id: string; stripe_schedule_id: string | null; stripe_subscription_item_id: string | null }>(
      "select id, stripe_schedule_id, stripe_subscription_item_id from public.guard_subscriptions where id = (select guard_subscription_id from public.customer_actions where id = $1)",
      [priceActionB],
    ))[0]
    const staleRecord = await rpc<Json>("guard_record_price_schedule_v1", [
      priceFirstA.providerOperationId, "sub_sched_staleA", "si_price",
    ])
    expect(staleRecord).toEqual({ status: "unavailable" })
    leak(staleRecord)
    expect((await rows<{ id: string; status: string; provider_operation_id: string }>(
      "select id, status, provider_operation_id from public.guard_price_change_offers where id = $1",
      [offerB.id],
    ))[0]).toEqual(offerB)
    expect((await rows<{ status: string; provider_object_id: string | null }>(
      "select status, provider_object_id from public.provider_operations where id = $1",
      [priceFirstA.providerOperationId],
    ))[0]).toEqual(opA)
    expect((await rows<{ status: string }>("select status from public.guard_price_change_offers where id = $1", [offerA.id]))[0].status).toBe("APPLIED")

    try {
      const recorded = await rpc<Json>("guard_record_price_schedule_v1", [
        priceFirstB.providerOperationId, "sub_sched_exactB", "si_price",
      ])
      expect(recorded).toEqual({ status: "success", scheduleId: "sub_sched_exactB" })
      expect((await rows<{ status: string; provider_operation_id: string }>(
        "select status, provider_operation_id from public.guard_price_change_offers where id = $1",
        [offerB.id],
      ))[0]).toEqual({ status: "SCHEDULED", provider_operation_id: priceFirstB.providerOperationId })
      expect((await rows<{ provider_operation_id: string }>(
        "select provider_operation_id from public.guard_price_change_offers where id = $1",
        [offerA.id],
      ))[0].provider_operation_id).toBe(priceFirstA.providerOperationId)
      const recordedAgain = await rpc<Json>("guard_record_price_schedule_v1", [
        priceFirstB.providerOperationId, "sub_sched_exactB", "si_price",
      ])
      expect(recordedAgain).toEqual({ status: "success", scheduleId: "sub_sched_exactB" })
      expect((await rows<{ status: string; provider_operation_id: string }>(
        "select status, provider_operation_id from public.guard_price_change_offers where id = $1",
        [offerB.id],
      ))[0].provider_operation_id).toBe(priceFirstB.providerOperationId)
    } finally {
      await db.query(
        "update public.provider_operations set status = $2, provider_object_id = $3, provider_object_type = null where id = $1",
        [priceFirstB.providerOperationId, opB.status, opB.provider_object_id],
      )
      await db.query(
        "update public.guard_price_change_offers set status = $2, scheduled_at = null where id = $1",
        [offerB.id, offerB.status],
      )
      await db.query(
        "update public.guard_subscriptions set stripe_schedule_id = $2, stripe_subscription_item_id = $3 where id = $1",
        [subRow.id, subRow.stripe_schedule_id, subRow.stripe_subscription_item_id],
      )
    }
  })

  it("refuses revoked, expired, ended and lane-mismatched Guard provider replay", async () => {
    const replay = () => rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
    ])
    const actionId = (await rows<{ id: string }>(
      "select id from public.customer_actions where admin_private.customer_portal_action_selector_v1(id) = $1",
      [checkoutAction],
    ))[0].id
    const originalExpiry = (await rows<{ expires_at: string }>("select expires_at from public.customer_actions where id = $1", [actionId]))[0].expires_at

    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query("update public.customer_actions set expires_at = now() - interval '1 hour' where id = $1", [actionId])
    const expired = await replay()
    expect(expired).toEqual({ status: "unavailable" })
    leak(expired)
    await db.query("update public.customer_actions set expires_at = $2 where id = $1", [actionId, originalExpiry])
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    expect((await replay()).providerOperationId).toBe(checkoutFirst.providerOperationId)

    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query(
      `update public.customer_actions
          set status = 'REVOKED', revoked_at = now(), completed_at = null
        where id = $1`,
      [actionId],
    )
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    const revoked = await replay()
    expect(revoked).toEqual({ status: "unavailable" })
    leak(revoked)
    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query(
      `update public.customer_actions
          set status = 'COMPLETED', revoked_at = null, completed_at = now()
        where id = $1`,
      [actionId],
    )
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")

    await db.query("update public.provider_operations set status = 'CANCELLED' where id = $1", [checkoutFirst.providerOperationId])
    const settled = await replay()
    expect(settled).toEqual({ status: "unavailable" })
    leak(settled)
    await db.query("update public.provider_operations set status = 'PENDING' where id = $1", [checkoutFirst.providerOperationId])

    await db.exec(`
      insert into admin_private.payment_provider_lane(singleton, mode, expected_livemode)
      values (true, 'stripe_live', true)
      on conflict (singleton) do update
        set mode = excluded.mode, expected_livemode = excluded.expected_livemode, updated_at = now()
    `)
    try {
      const live = await rpc<Json>("customer_portal_guard_command_v1", [
        alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
      ])
      expect(live).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(live)
    } finally {
      await db.exec("delete from admin_private.payment_provider_lane")
    }
  })

  it("rebuilds still-current COMPLETED price acceptance and refuses stale expiry, cancellation, ended, membership, binding and lane", async () => {
    const priceActionSelector = await actionSelector(priceActionB)
    const portalReplay = (requestId = priceRequestB) => rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, requestId, priceSelector, priceActionSelector, "accept_price", { accepted: true },
    ])
    const otpReplay = (requestId = priceOtpRequest) => rpc<Json>("customer_action_command_v1", [
      priceOtpSession, requestId, "accept", { accepted: true },
    ])
    const live = await portalReplay()
    expect(live.status).toBe("success")
    expect(live.providerOperationId).toBe(priceFirstB.providerOperationId)
    expect(live.providerOperationStatus).toBe("PENDING")
    expect(live.newStripePriceId).toBe("price_testguardB")
    const otpLive = await otpReplay()
    expect(otpLive.status).toBe("success")
    expect(otpLive.providerOperationId).toBe(priceFirstB.providerOperationId)
    const stillCurrent = await portalReplay(key())
    expect(stillCurrent.status).toBe("success")
    expect(stillCurrent.providerOperationId).toBe(priceFirstB.providerOperationId)
    expect(stillCurrent.providerOperationStatus).toBe("PENDING")

    const actionRow = (await rows<{ expires_at: string; guard_subscription_id: string }>(
      "select expires_at, guard_subscription_id from public.customer_actions where id = $1",
      [priceActionB],
    ))[0]
    const opsForSub = async () => (await rows<{ n: number }>(
      "select count(*)::int as n from public.provider_operations where guard_subscription_id = $1",
      [actionRow.guard_subscription_id],
    ))[0].n
    const beforeOps = await opsForSub()

    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query("update public.customer_actions set expires_at = now() - interval '1 hour' where id = $1", [priceActionB])
    const expired = await portalReplay()
    expect(expired).toEqual({ status: "unavailable" })
    leak(expired)
    const expiredFresh = await portalReplay(key())
    expect(expiredFresh).toEqual({ status: "unavailable" })
    leak(expiredFresh)
    const expiredOtp = await otpReplay()
    expect(expiredOtp).toEqual({ status: "unavailable" })
    leak(expiredOtp)
    await db.query("update public.customer_actions set expires_at = $2 where id = $1", [priceActionB, actionRow.expires_at])
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    expect((await portalReplay()).providerOperationId).toBe(priceFirstB.providerOperationId)

    const originalLifecycle = (await rows<{ lifecycle_state: string; cancel_at_period_end: boolean; cancellation_intent: string | null; service_order_id: string }>(
      "select lifecycle_state, cancel_at_period_end, cancellation_intent, service_order_id from public.guard_subscriptions where id = $1",
      [actionRow.guard_subscription_id],
    ))[0]
    await db.query(
      `update public.guard_subscriptions
          set cancel_at_period_end = true, cancellation_intent = 'CANCEL_AT_PERIOD_END'
        where id = $1`,
      [actionRow.guard_subscription_id],
    )
    const cancelled = await portalReplay()
    expect(cancelled).toMatchObject({ status: "success", unapplied: true, reason: "cancel_at_period_end" })
    expect(cancelled.providerOperationId).toBeUndefined()
    const cancelledFresh = await portalReplay(key())
    expect(cancelledFresh).toMatchObject({ status: "success", unapplied: true })
    expect(cancelledFresh.providerOperationId).toBeUndefined()
    await db.query(
      `update public.guard_subscriptions
          set cancel_at_period_end = $2, cancellation_intent = $3
        where id = $1`,
      [actionRow.guard_subscription_id, originalLifecycle.cancel_at_period_end, originalLifecycle.cancellation_intent],
    )

    await db.exec("alter table public.guard_subscriptions disable trigger guard_subscriptions_protect")
    await db.query("update public.guard_subscriptions set lifecycle_state = 'ENDED' where id = $1", [actionRow.guard_subscription_id])
    const ended = await portalReplay()
    expect(ended).toEqual({ status: "unavailable" })
    leak(ended)
    const endedFresh = await otpReplay(key())
    expect(endedFresh).toEqual({ status: "unavailable" })
    leak(endedFresh)
    await db.query("update public.guard_subscriptions set lifecycle_state = $2 where id = $1", [actionRow.guard_subscription_id, originalLifecycle.lifecycle_state])
    await db.exec("alter table public.guard_subscriptions enable trigger guard_subscriptions_protect")

    const originalOfferSub = (await rows<{ subscription_id: string }>(
      "select subscription_id from public.guard_price_change_offers where id = (select guard_price_change_offer_id from public.customer_actions where id = $1)",
      [priceActionB],
    ))[0].subscription_id
    const otherSub = (await rows<{ guard_subscription_id: string }>(
      "select guard_subscription_id from public.customer_actions where admin_private.customer_portal_action_selector_v1(id) = $1",
      [checkoutAction],
    ))[0].guard_subscription_id
    await db.query(
      "update public.guard_price_change_offers set subscription_id = $2 where id = (select guard_price_change_offer_id from public.customer_actions where id = $1)",
      [priceActionB, otherSub],
    )
    const wrongSub = await portalReplay()
    expect(wrongSub).toEqual({ status: "unavailable" })
    leak(wrongSub)
    await db.query(
      "update public.guard_price_change_offers set subscription_id = $2 where id = (select guard_price_change_offer_id from public.customer_actions where id = $1)",
      [priceActionB, originalOfferSub],
    )

    const orderReplayId = key()
    const orderReceipt = await portalReplay(orderReplayId)
    expect(orderReceipt.status).toBe("success")
    expect(orderReceipt.providerOperationId).toBe(priceFirstB.providerOperationId)
    const spareBusiness = randomUUID()
    const spareLocation = randomUUID()
    await db.query("insert into public.businesses(id, display_name) values ($1,$2)", [spareBusiness, `Spare ${spareBusiness.slice(0, 8)}`])
    await db.query("insert into public.locations(id, business_id, country, location_name) values ($1,$2,'UK',$3)", [spareLocation, spareBusiness, `Spare ${spareLocation.slice(0, 8)}`])
    await db.query(
      `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
       values ($1,$2,'verified',now(),$3,$4)`,
      [alex, spareBusiness, admin, "Companies House match discussed on a live call."],
    )
    await db.exec(syntheticPurchasingEstablishmentSql(spareBusiness, admin))
    const spareOrder = await acceptGuardOrder(spareLocation, spareBusiness)
    await db.exec("alter table public.guard_subscriptions disable trigger guard_subscriptions_protect")
    await db.query("update public.guard_subscriptions set service_order_id = $2 where id = $1", [actionRow.guard_subscription_id, spareOrder])
    const wrongOrder = await portalReplay(orderReplayId)
    expect(wrongOrder).toEqual({ status: "unavailable" })
    leak(wrongOrder)
    await db.query("update public.guard_subscriptions set service_order_id = $2 where id = $1", [actionRow.guard_subscription_id, originalLifecycle.service_order_id])
    await db.exec("alter table public.guard_subscriptions enable trigger guard_subscriptions_protect")

    const priceBusiness = (await rows<{ business_id: string }>("select business_id from public.guard_coverages where id = $1", [priceCoverage]))[0].business_id
    await db.query("delete from public.business_memberships where customer_id = $1 and business_id = $2", [alex, priceBusiness])
    try {
      const lost = await portalReplay(key())
      expect(lost).toEqual({ status: "unavailable" })
      leak(lost)
      const lostOtp = await otpReplay(key())
      expect(lostOtp).toEqual({ status: "unavailable" })
      leak(lostOtp)
    } finally {
      await verify(alex, "alex@example.com", priceBusiness)
    }
    expect(await opsForSub()).toBe(beforeOps)

    await db.exec(`
      insert into admin_private.payment_provider_lane(singleton, mode, expected_livemode)
      values (true, 'stripe_live', true)
      on conflict (singleton) do update
        set mode = excluded.mode, expected_livemode = excluded.expected_livemode, updated_at = now()
    `)
    try {
      const liveLane = await portalReplay()
      expect(liveLane).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(liveLane)
      const otpLane = await otpReplay()
      expect(otpLane).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(otpLane)
    } finally {
      await db.exec("delete from admin_private.payment_provider_lane")
    }
    expect((await portalReplay()).providerOperationId).toBe(priceFirstB.providerOperationId)
  })

  it("acknowledges genuine no-provider price acceptance without minting a schedule operation", async () => {
    const coverageId = await createCoverage()
    await seedCoverageReady(coverageId)
    const start = await issueStart(coverageId)
    await acceptConsent(start.actionId, start.secretHash)
    await db.query(
      `update public.guard_subscriptions
          set lifecycle_state = 'ACTIVE', stripe_subscription_id = 'sub_noprice', stripe_subscription_item_id = 'si_noprice',
              stripe_price_id = 'price_testguard1', stripe_customer_id = 'cus_testguard1', current_period_end = $2,
              cancel_at_period_end = true, cancellation_intent = 'CANCEL_AT_PERIOD_END'
        where id = $1`,
      [start.subscriptionId, periodEnd()],
    )
    const priceVersion = (await rows<{ id: string }>("select id from public.price_versions where seed_key = 'TEST_GUARD_PRICE_B'"))[0].id
    const secretHash = hash(token())
    const issued = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_price_change_action", {
      subscriptionId: start.subscriptionId, priceVersionId: priceVersion, expiresAt: actionExpiry(), secretHash,
    }, await subVersion(start.subscriptionId)])
    expect(issued.status).toBe("success")
    const selector = await guardSelector(coverageId)
    const actionSel = await actionSelector(String(issued.id))
    const before = (await rows<{ n: number }>(
      "select count(*)::int as n from public.provider_operations where guard_subscription_id = $1",
      [start.subscriptionId],
    ))[0].n
    const otpSession = await completeOtp(String(issued.id), secretHash)
    const requestId = key()
    const first = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, requestId, selector, actionSel, "accept_price", { accepted: true },
    ])
    expect(first).toMatchObject({ status: "success", unapplied: true, reason: "cancel_at_period_end" })
    expect(first.providerOperationId).toBeUndefined()
    const replay = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, requestId, selector, actionSel, "accept_price", { accepted: true },
    ])
    expect(replay).toMatchObject({ status: "success", unapplied: true })
    expect(replay.providerOperationId).toBeUndefined()
    const otpReplay = await rpc<Json>("customer_action_command_v1", [otpSession, key(), "accept", { accepted: true }])
    expect(otpReplay).toMatchObject({ status: "success", unapplied: true })
    expect(otpReplay.providerOperationId).toBeUndefined()
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.provider_operations where guard_subscription_id = $1",
      [start.subscriptionId],
    ))[0].n).toBe(before)
  })

  it("acknowledges a SUCCEEDED price schedule without exposing a retryable pending operation", async () => {
    await db.query("update public.provider_operations set status = 'SUCCEEDED' where id = $1", [priceFirstB.providerOperationId])
    try {
      const replay = await rpc<Json>("customer_portal_guard_command_v1", [
        alexSession, priceRequestB, priceSelector, await actionSelector(priceActionB), "accept_price", { accepted: true },
      ])
      expect(replay.status).toBe("success")
      expect(replay.providerOperationStatus).toBe("SUCCEEDED")
      expect(replay.providerOperationId).toBe(priceFirstB.providerOperationId)
      const otpReplay = await rpc<Json>("customer_action_command_v1", [priceOtpSession, priceOtpRequest, "accept", { accepted: true }])
      expect(otpReplay.status).toBe("success")
      expect(otpReplay.providerOperationStatus).toBe("SUCCEEDED")
      expect(otpReplay.providerOperationId).toBe(priceFirstB.providerOperationId)
    } finally {
      await db.query("update public.provider_operations set status = 'PENDING' where id = $1", [priceFirstB.providerOperationId])
    }
  })

  it("closes the price-authority matrix for terminal revival, exact terms, live lane and OTP email", async () => {
    const priceActionSelector = await actionSelector(priceActionB)
    const portal = (requestId: string, data: Record<string, unknown> = { accepted: true }) => rpc<Json>(
      "customer_portal_guard_command_v1",
      [alexSession, requestId, priceSelector, priceActionSelector, "accept_price", data],
    )
    const otp = (requestId: string, data: Record<string, unknown> = { accepted: true }) => rpc<Json>(
      "customer_action_command_v1",
      [priceOtpSession, requestId, "accept", data],
    )
    const opsFor = async (subscriptionId: string) => (await rows<{ n: number }>(
      "select count(*)::int as n from public.provider_operations where guard_subscription_id = $1",
      [subscriptionId],
    ))[0].n
    const ledgerFor = async (offerId: string) => (await rows<{ n: number }>(
      "select count(*)::int as n from public.payment_ledger where event = 'GUARD_PRICE_CHANGE' and provider_reference = $1",
      [offerId],
    ))[0].n

    const coverageId = await createCoverage()
    await seedCoverageReady(coverageId)
    const start = await issueStart(coverageId)
    await acceptConsent(start.actionId, start.secretHash)
    await db.query(
      `update public.guard_subscriptions
          set lifecycle_state = 'ACTIVE', stripe_subscription_id = $2, stripe_subscription_item_id = $3,
              stripe_price_id = 'price_testguard1', stripe_customer_id = 'cus_testguard1', current_period_end = $4
        where id = $1`,
      [start.subscriptionId, `sub_offered${start.subscriptionId.replaceAll("-", "").slice(0, 8)}`, `si_offered${start.subscriptionId.replaceAll("-", "").slice(0, 8)}`, periodEnd()],
    )
    const offeredHash = hash(token())
    const priceVersion = (await rows<{ id: string }>("select id from public.price_versions where seed_key = 'TEST_GUARD_PRICE_B'"))[0].id
    const offered = await rpc<Json>("admin_guard_command_v1", [adminToken, key(), "issue_price_change_action", {
      subscriptionId: start.subscriptionId, priceVersionId: priceVersion, expiresAt: actionExpiry(), secretHash: offeredHash,
    }, await subVersion(start.subscriptionId)])
    expect(offered.status).toBe("success")
    const offeredAction = String(offered.id)
    const offeredOtp = await completeOtp(offeredAction, offeredHash)
    const offeredSelector = await guardSelector(coverageId)
    const offeredActionSel = await actionSelector(offeredAction)
    const offeredOffer = (await rows<{ id: string; status: string }>(
      "select guard_price_change_offer_id as id, (select status from public.guard_price_change_offers where id = guard_price_change_offer_id) as status from public.customer_actions where id = $1",
      [offeredAction],
    ))[0]
    expect(offeredOffer.status).toBe("OFFERED")
    const offeredBeforeOps = await opsFor(start.subscriptionId)
    const offeredBeforeLedger = await ledgerFor(offeredOffer.id)

    for (const status of ["EXPIRED", "DECLINED", "CANCELLED"] as const) {
      await db.query("update public.guard_price_change_offers set status = $2 where id = $1", [offeredOffer.id, status])
      for (const [name, call] of [
        ["portal", (requestId: string) => rpc<Json>("customer_portal_guard_command_v1", [
          alexSession, requestId, offeredSelector, offeredActionSel, "accept_price", { accepted: true },
        ])],
        ["otp", (requestId: string) => rpc<Json>("customer_action_command_v1", [
          offeredOtp, requestId, "accept", { accepted: true },
        ])],
      ] as const) {
        for (const requestId of [key(), key()]) {
          const refused = await call(requestId)
          expect(refused, `${name} ${status}`).toEqual({ status: "unavailable" })
          leak(refused)
        }
      }
      expect((await rows<{ status: string }>("select status from public.guard_price_change_offers where id = $1", [offeredOffer.id]))[0].status).toBe(status)
      expect((await rows<{ status: string }>("select status from public.customer_actions where id = $1", [offeredAction]))[0].status).toBe("OPEN")
      expect(await opsFor(start.subscriptionId)).toBe(offeredBeforeOps)
      expect(await ledgerFor(offeredOffer.id)).toBe(offeredBeforeLedger)
      await db.query("update public.guard_price_change_offers set status = 'OFFERED' where id = $1", [offeredOffer.id])
    }

    const matching = await portal(priceRequestB)
    expect(matching.status).toBe("success")
    expect(matching.providerOperationId).toBe(priceFirstB.providerOperationId)
    expect(matching.periodEnd).toBeTruthy()

    const offerRow = (await rows<{
      id: string
      status: string
      old_price_version_id: string
      effective_renewal_at: string
      provider_operation_id: string
    }>(
      "select id, status, old_price_version_id, effective_renewal_at::text as effective_renewal_at, provider_operation_id from public.guard_price_change_offers where provider_operation_id = $1",
      [priceFirstB.providerOperationId],
    ))[0]
    const actionRow = (await rows<{ guard_subscription_id: string }>(
      "select guard_subscription_id from public.customer_actions where id = $1",
      [priceActionB],
    ))[0]
    const originalOp = (await rows<{ service_order_id: string; status: string }>(
      "select service_order_id, status from public.provider_operations where id = $1",
      [offerRow.provider_operation_id],
    ))[0]
    const beforeOps = await opsFor(actionRow.guard_subscription_id)
    const beforeLedger = await ledgerFor(offerRow.id)
    const otherOrder = (await rows<{ service_order_id: string }>(
      "select service_order_id from public.guard_subscriptions where id = (select guard_subscription_id from public.customer_actions where admin_private.customer_portal_action_selector_v1(id) = $1)",
      [checkoutAction],
    ))[0].service_order_id
    const otherPrice = (await rows<{ id: string }>("select id from public.price_versions where seed_key = 'TEST_GUARD_PRICE_A'"))[0].id
    const laterRenewal = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString()

    const expectUnchangedRefusal = async (label: string, expectedStatus = offerRow.status) => {
      for (const [name, requestId, call] of [
        ["portal-old", priceRequestB, portal],
        ["portal-new", key(), portal],
        ["otp-old", priceOtpRequest, otp],
        ["otp-new", key(), otp],
      ] as const) {
        const refused = await call(requestId)
        expect(refused, `${label} ${name}`).toEqual({ status: "unavailable" })
        leak(refused)
      }
      expect(await opsFor(actionRow.guard_subscription_id)).toBe(beforeOps)
      expect(await ledgerFor(offerRow.id)).toBe(beforeLedger)
      expect((await rows<{ status: string }>("select status from public.guard_price_change_offers where id = $1", [offerRow.id]))[0].status).toBe(expectedStatus)
    }

    for (const status of ["EXPIRED", "DECLINED", "CANCELLED"] as const) {
      await db.query("update public.guard_price_change_offers set status = $2 where id = $1", [offerRow.id, status])
      await expectUnchangedRefusal(`accepted-${status}`, status)
      await db.query("update public.guard_price_change_offers set status = $2 where id = $1", [offerRow.id, offerRow.status])
    }

    await db.query("update public.guard_price_change_offers set old_price_version_id = $2 where id = $1", [offerRow.id, otherPrice])
    await expectUnchangedRefusal("changed-old-price")
    await db.query("update public.guard_price_change_offers set old_price_version_id = $2 where id = $1", [offerRow.id, offerRow.old_price_version_id])

    await db.query("update public.guard_price_change_offers set effective_renewal_at = $2 where id = $1", [offerRow.id, laterRenewal])
    await expectUnchangedRefusal("changed-renewal")
    await db.query("update public.guard_price_change_offers set effective_renewal_at = $2 where id = $1", [offerRow.id, offerRow.effective_renewal_at])

    await db.query("update public.provider_operations set service_order_id = $2 where id = $1", [offerRow.provider_operation_id, otherOrder])
    await expectUnchangedRefusal("changed-order")
    await db.query("update public.provider_operations set service_order_id = $2 where id = $1", [offerRow.provider_operation_id, originalOp.service_order_id])

    expect((await portal(key())).providerOperationId).toBe(priceFirstB.providerOperationId)
    expect((await otp(key())).providerOperationId).toBe(priceFirstB.providerOperationId)

    await db.query("update public.provider_operations set status = 'SUCCEEDED' where id = $1", [offerRow.provider_operation_id])
    try {
      await db.query("update public.guard_price_change_offers set old_price_version_id = $2, effective_renewal_at = $3 where id = $1", [
        offerRow.id, otherPrice, laterRenewal,
      ])
      for (const call of [
        () => portal(priceRequestB),
        () => portal(key()),
        () => otp(priceOtpRequest),
        () => otp(key()),
      ]) {
        const acknowledged = await call()
        expect(acknowledged.status).toBe("success")
        expect(acknowledged.providerOperationStatus).toBe("SUCCEEDED")
        expect(acknowledged.providerOperationId).toBe(priceFirstB.providerOperationId)
      }
    } finally {
      await db.query("update public.guard_price_change_offers set old_price_version_id = $2, effective_renewal_at = $3 where id = $1", [
        offerRow.id, offerRow.old_price_version_id, offerRow.effective_renewal_at,
      ])
      await db.query("update public.provider_operations set status = $2 where id = $1", [offerRow.provider_operation_id, originalOp.status])
    }

    await db.exec(`
      insert into admin_private.payment_provider_lane(singleton, mode, expected_livemode)
      values (true, 'stripe_live', true)
      on conflict (singleton) do update
        set mode = excluded.mode, expected_livemode = excluded.expected_livemode, updated_at = now()
    `)
    try {
      const absentPortal = await portal(priceRequestB)
      expect(absentPortal).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(absentPortal)
      const absentOtp = await otp(priceOtpRequest)
      expect(absentOtp).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(absentOtp)
      const falsePortal = await portal(key(), { accepted: true, declaredLivemode: "false" })
      expect(falsePortal).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(falsePortal)
      const falseOtp = await otp(key(), { accepted: true, declaredLivemode: "false" })
      expect(falseOtp).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(falseOtp)
      const livePortalOld = await portal(priceRequestB, { accepted: true, declaredLivemode: "true" })
      expect(livePortalOld.status).toBe("success")
      expect(livePortalOld.providerOperationId).toBe(priceFirstB.providerOperationId)
      const livePortalNew = await portal(key(), { accepted: true, declaredLivemode: "true" })
      expect(livePortalNew.status).toBe("success")
      expect(livePortalNew.providerOperationId).toBe(priceFirstB.providerOperationId)
      const liveOtpOld = await otp(priceOtpRequest, { accepted: true, declaredLivemode: "true" })
      expect(liveOtpOld.status).toBe("success")
      expect(liveOtpOld.providerOperationId).toBe(priceFirstB.providerOperationId)
      const liveOtpNew = await otp(key(), { accepted: true, declaredLivemode: "true" })
      expect(liveOtpNew.status).toBe("success")
      expect(liveOtpNew.providerOperationId).toBe(priceFirstB.providerOperationId)
      expect(await opsFor(actionRow.guard_subscription_id)).toBe(beforeOps)
    } finally {
      await db.exec("delete from admin_private.payment_provider_lane")
    }

    const originalSnapshot = (await rows<{ expected_email_snapshot: string }>(
      "select expected_email_snapshot from public.customer_actions where id = $1",
      [priceActionB],
    ))[0].expected_email_snapshot
    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    try {
      await db.query("update public.customer_actions set expected_email_snapshot = 'other@example.com' where id = $1", [priceActionB])
      const mismatched = await otp(key())
      expect(mismatched).toEqual({ status: "unavailable" })
      leak(mismatched)
      expect(await opsFor(actionRow.guard_subscription_id)).toBe(beforeOps)
    } finally {
      await db.query("update public.customer_actions set expected_email_snapshot = $2 where id = $1", [priceActionB, originalSnapshot])
      await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    }
    expect((await otp(key())).providerOperationId).toBe(priceFirstB.providerOperationId)
  })

  it("refuses OTP checkout on the wrong action and an expired price offer", async () => {
    const wrongKind = await rpc<Json>("customer_guard_subscription_command_v1", [
      priceOtpSession, key(), "start_checkout", { idempotencyKey: key() },
    ])
    expect(wrongKind).toEqual({ status: "unavailable" })
    leak(wrongKind)

    const portalRequestA = key()
    const portalAckA = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, portalRequestA, priceSelector, await actionSelector(priceActionA), "accept_price", { accepted: true },
    ])
    expect(portalAckA).toMatchObject({ status: "success", offerStatus: "APPLIED", replay: true })
    expect(portalAckA.providerOperationId).toBeUndefined()
    leak(portalAckA)

    await db.query("update public.guard_price_change_offers set status = 'EXPIRED' where provider_operation_id = $1", [priceFirstA.providerOperationId])
    const sessionA = (await rows<{ token_hash: string }>("select token_hash from admin_private.customer_action_sessions where action_id = $1 and expires_at > now()", [priceActionA]))[0]
    const expiredOffer = await rpc<Json>("customer_action_command_v1", [sessionA.token_hash, priceRequestA, "accept", { accepted: true }])
    expect(expiredOffer).toEqual({ status: "unavailable" })
    leak(expiredOffer)
    const expiredFreshOtp = await rpc<Json>("customer_action_command_v1", [sessionA.token_hash, key(), "accept", { accepted: true }])
    expect(expiredFreshOtp).toEqual({ status: "unavailable" })
    leak(expiredFreshOtp)
    const expiredPortalOld = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, portalRequestA, priceSelector, await actionSelector(priceActionA), "accept_price", { accepted: true },
    ])
    expect(expiredPortalOld).toEqual({ status: "unavailable" })
    leak(expiredPortalOld)
    const expiredPortalNew = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, key(), priceSelector, await actionSelector(priceActionA), "accept_price", { accepted: true },
    ])
    expect(expiredPortalNew).toEqual({ status: "unavailable" })
    leak(expiredPortalNew)
  })

  it("keeps grants, empty search_path and a signed-out portal session fail-closed", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const signature of [
        "public.customer_portal_guard_command_v1(text,uuid,text,text,text,jsonb)",
        "public.customer_guard_subscription_command_v1(text,uuid,text,jsonb)",
        "public.customer_action_command_v1(text,uuid,text,jsonb)",
        "public.guard_record_price_schedule_v1(uuid,text,text)",
        "admin_private.customer_guard_cached_current_v1(jsonb,uuid,uuid,text,text,text,uuid,text,jsonb,boolean)",
      ]) {
        const granted = await db.query<{ ok: boolean }>("select has_function_privilege($1,$2,'EXECUTE') as ok", [role, signature])
        expect(granted.rows[0].ok).toBe(false)
      }
    }
    const helperService = await db.query<{ ok: boolean }>(
      "select has_function_privilege('service_role','admin_private.customer_guard_cached_current_v1(jsonb,uuid,uuid,text,text,text,uuid,text,jsonb,boolean)','EXECUTE') as ok",
    )
    expect(helperService.rows[0].ok).toBe(false)
    const recordService = await db.query<{ ok: boolean }>(
      "select has_function_privilege('service_role','public.guard_record_price_schedule_v1(uuid,text,text)','EXECUTE') as ok",
    )
    expect(recordService.rows[0].ok).toBe(true)
    const searchPaths = await db.query<{ proname: string; config: string[] | null }>(
      `select p.proname, p.proconfig as config
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where p.proname in (
         'customer_portal_guard_command_v1',
         'customer_guard_subscription_command_v1',
         'customer_action_command_v1',
         'customer_guard_cached_current_v1',
         'accept_guard_price_change_v1',
         'customer_guard_subscription_apply_v1',
         'guard_record_price_schedule_v1'
       )`,
    )
    for (const row of searchPaths.rows) expect(row.config).toEqual(['search_path=""'])

    await db.query(
      "update admin_private.customer_portal_sessions set revoked_at = now(), revocation_reason = 'test-session-end' where token_hash = $1",
      [alexSession],
    )
    const signedOut = await rpc<Json>("customer_portal_guard_command_v1", [
      alexSession, checkoutRequest, checkoutSelector, checkoutAction, "start_checkout", checkoutData,
    ])
    expect(signedOut).toBeNull()
  })
})
