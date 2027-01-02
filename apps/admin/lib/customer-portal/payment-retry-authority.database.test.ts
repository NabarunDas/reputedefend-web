import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"
import { applyChain, applyUpgrade, preparePlatform } from "../recovery/harness"
import { paidQuoteCommand } from "../commercial/paid-quote-acceptance"
import { SYNTHETIC_APPROVAL_EVIDENCE, SYNTHETIC_APPROVAL_REQUEST } from "../commercial/paid-service-approval.fixture"

const overlay = "20270102140000_customer_payment_retry_authority_current_v1.sql"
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

type Json = Record<string, unknown> & { status?: string; id?: string; version?: number }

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
  expect(serialised.replaceAll("Card payment through Stripe", "")).not.toMatch(/cus_|pi_|cs_|pm_|in_|sk_|stripe|hostedInvoice|provider_receipt|storage/i)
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

async function priceId(code: string) {
  return (await rows<{ id: string }>("select id from public.price_versions where service_code = $1 and seed_key is not null", [code]))[0].id
}

async function verify(id = alex, email = "alex@example.com") {
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1,'email',$2,$3,$4) on conflict (customer_id, channel) do update set verified_value = excluded.verified_value`,
    [id, email, admin, "Verified from a live call with the customer."],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1,$2,'verified',now(),$3,$4)
     on conflict (customer_id, business_id) do update
       set status = 'verified',
           verified_at = excluded.verified_at,
           verified_by = excluded.verified_by,
           evidence = excluded.evidence`,
    [id, business, admin, "Companies House match discussed on a live call."],
  )
}

async function insertCase(reference: string, track = "GUIDED") {
  const id = randomUUID()
  await db.query(
    `insert into public.cases(
      id, public_ref, case_type, customer_id, business_id, location_id, issue_description,
      information_accurate_at, privacy_accepted_at, service_track
    ) values ($1,$2,'PROFILE_RECOVERY',$3,$4,$5,'Profile suspended', now(), now(), $6)`,
    [id, reference, alex, business, location, track],
  )
  return id
}

async function acceptQuote(caseId: string, serviceCode = "GUIDED_RELAUNCH") {
  await verify()
  const draft = await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "create_draft", {
    customerId: alex, businessId: business, caseId, locationId: location,
    scope: "Prepare the agreed recovery pack for this location only.",
    exclusions: "Google decisions and later payment collection are excluded.",
    validUntil: later(), applyDiscount: false, priceVersionId: await priceId(serviceCode),
    serviceCode,
  }, null])
  await rpc("admin_quote_command_v1", [adminToken, key(), "set_draft_tax", { quoteId: draft.id, taxBehaviour: "NOT_APPLICABLE" }, draft.version])
  const offered = await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "offer", { quoteId: draft.id }, (draft.version as number) + 1])
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_quote_command_v1", [adminToken, key(), "create_quote_acceptance_action", {
    quoteId: draft.id, expiresAt: actionExpiry(), secretHash,
  }, null])
  const pending = hash(token())
  const session = hash(token())
  await rpc("customer_action_exchange_v1", [issued.id, secretHash, pending])
  await rpc("customer_action_begin_otp_v1", [pending])
  await rpc("customer_action_confirm_otp_sent_v1", [pending])
  await rpc("customer_action_finish_otp_v1", [pending, session, alexAuth, "alex@example.com"])
  const accepted = await rpc<Json>("customer_action_command_v1", [session, key(), "accept", paidQuoteCommand({
    quoteVersionId: String(offered.quoteVersionId),
    serviceCode,
    locationId: location,
    amountMinor: serviceCode === "RELAUNCH_GUARD" ? 999 : undefined,
  })])
  return { accepted, session }
}

async function caseVersion(caseId: string) {
  return (await rows<{ workflow_version: number }>("select workflow_version from public.cases where id = $1", [caseId]))[0].workflow_version
}

async function guidedToPaymentRequired(caseId: string) {
  for (const [operation, data] of [
    ["plan", { track: "GUIDED", priority: "NORMAL", assigned: true, nextAction: "Review the request", due: null, firstResponseDue: null }],
    ["transition", { target: "ASSESSMENT_READY", nextAction: "Follow up with customer", due: "2026-12-01T12:00:00Z" }],
    ["transition", { target: "SERVICE_SELECTION", nextAction: "Follow up with customer", due: "2026-12-01T12:00:00Z" }],
    ["transition", { target: "PAYMENT_REQUIRED", nextAction: "Follow up with customer", due: "2026-12-01T12:00:00Z" }],
  ] as const) {
    await rpc("admin_case_command_v1", [adminToken, key(), caseId, await caseVersion(caseId), operation, {
      note: "Reviewed the caller’s request and confirmed the details.", ...data,
    }])
  }
}

async function issueAndOpen(
  kind: "issue_guided_payment_action" | "issue_managed_setup_action" | "issue_recovery_action",
  orderId: string,
  extra: Record<string, unknown> = {},
) {
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_payment_command_v1", [adminToken, key(), kind, {
    serviceOrderId: orderId, expiresAt: actionExpiry(), secretHash, ...extra,
  }, 1])
  const pending = hash(token())
  const session = hash(token())
  await rpc("customer_action_exchange_v1", [issued.id, secretHash, pending])
  await rpc("customer_action_begin_otp_v1", [pending])
  await rpc("customer_action_confirm_otp_sent_v1", [pending])
  await rpc("customer_action_finish_otp_v1", [pending, session, alexAuth, "alex@example.com"])
  return { issued, session, actionId: issued.id as string }
}

async function selector(actionId: string) {
  return (await rows<{ value: string }>("select admin_private.customer_portal_action_selector_v1($1) as value", [actionId]))[0].value
}

let alexSession = ""
let samSession = ""
let preOverlayReceipts: unknown[] = []
let postOverlayReceipts: unknown[] = []
let checkoutRequest = ""
let checkoutData: { idempotencyKey: string }
const checkoutReference = "PR-26-PAYRTY"
let checkoutSelector = ""
let checkoutCase = ""
let checkoutFirst: Json
let consentRequest = ""
const consentReference = "PR-26-PAYCNS"
let consentSelector = ""
let consentFirst: Json
let refreshRequest = ""
const refreshReference = "PR-26-PAYREF"
let refreshSelector = ""
let refreshFirst: Json
let refreshStartRequest = ""
let refreshStartData: { idempotencyKey: string }
let refreshStartFirst: Json
let refreshOriginalOp = ""
let otpRequest = ""
let otpData: { idempotencyKey: string }
let otpSession = ""
let otpFirst: Json
const otpReference = "PR-26-PAYTP6"
let paidRequest = ""
let paidData: { idempotencyKey: string }
let paidSelector = ""
const paidReference = "PR-26-PAYSET"
let paidCase = ""
let paidFirst: Json
let gateRequest = ""
let gateData: { idempotencyKey: string }
let gateSelector = ""
const gateReference = "PR-26-PAYGAT"
let gateCase = ""
let gateActionId = ""
let gateFirst: Json
let cancelRequest = ""
let cancelData: { idempotencyKey: string }
let cancelSelector = ""
const cancelReference = "PR-26-PAYCAN"
let cancelFirst: Json

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db, { through: "20270102120000" })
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

  checkoutCase = await insertCase(checkoutReference)
  await acceptQuote(checkoutCase)
  await guidedToPaymentRequired(checkoutCase)
  const order = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [checkoutCase]))[0]
  const opened = await issueAndOpen("issue_guided_payment_action", order.id)
  checkoutSelector = await selector(opened.actionId)
  checkoutRequest = key()
  checkoutData = { idempotencyKey: checkoutRequest }
  checkoutFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
  ])
  expect(checkoutFirst.status).toBe("success")
  expect(checkoutFirst.providerOperationId).toBeTruthy()

  const consentCase = await insertCase(consentReference, "MANAGED")
  await acceptQuote(consentCase, "MANAGED_RELAUNCH")
  const consentOrder = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [consentCase]))[0]
  const consentOpened = await issueAndOpen("issue_managed_setup_action", consentOrder.id)
  consentSelector = await selector(consentOpened.actionId)
  consentRequest = key()
  consentFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, consentRequest, consentReference, consentSelector, "confirm_consent", { accepted: true },
  ])
  expect(consentFirst.status).toBe("success")
  expect(consentFirst.consentId).toBeTruthy()

  const refreshCase = await insertCase(refreshReference)
  await acceptQuote(refreshCase)
  await guidedToPaymentRequired(refreshCase)
  const refreshOrder = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [refreshCase]))[0]
  const refreshOpened = await issueAndOpen("issue_guided_payment_action", refreshOrder.id)
  refreshSelector = await selector(refreshOpened.actionId)
  refreshStartRequest = key()
  refreshStartData = { idempotencyKey: refreshStartRequest }
  refreshStartFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, refreshStartRequest, refreshReference, refreshSelector, "start_checkout", refreshStartData,
  ])
  expect(refreshStartFirst.status).toBe("success")
  refreshOriginalOp = String(refreshStartFirst.providerOperationId)
  expect(await rpc<Json>("payment_record_provider_refs_v1", [
    refreshStartFirst.providerOperationId, "cs_payref_old", "checkout.session",
  ])).toMatchObject({ status: "success" })
  refreshRequest = key()
  refreshFirst = await rpc<Json>("customer_portal_checkout_refresh_v1", [
    alexSession, refreshRequest, refreshReference, refreshSelector, refreshStartFirst.providerOperationId, false,
  ])
  expect(refreshFirst.status).toBe("success")
  expect(refreshFirst.providerOperationId).toBeTruthy()
  expect(refreshFirst.providerOperationId).not.toBe(refreshOriginalOp)

  const otpCase = await insertCase(otpReference)
  await acceptQuote(otpCase)
  await guidedToPaymentRequired(otpCase)
  const otpOrder = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [otpCase]))[0]
  const otpOpened = await issueAndOpen("issue_guided_payment_action", otpOrder.id)
  otpSession = otpOpened.session
  otpRequest = key()
  otpData = { idempotencyKey: otpRequest }
  otpFirst = await rpc<Json>("customer_payment_command_v1", [otpSession, otpRequest, "start_checkout", otpData])
  expect(otpFirst.status).toBe("success")

  paidCase = await insertCase(paidReference)
  await acceptQuote(paidCase)
  await guidedToPaymentRequired(paidCase)
  const paidOrder = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [paidCase]))[0]
  const paidOpened = await issueAndOpen("issue_guided_payment_action", paidOrder.id)
  paidSelector = await selector(paidOpened.actionId)
  paidRequest = key()
  paidData = { idempotencyKey: paidRequest }
  paidFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, paidRequest, paidReference, paidSelector, "start_checkout", paidData,
  ])
  expect(paidFirst.status).toBe("success")

  gateCase = await insertCase(gateReference)
  await acceptQuote(gateCase)
  await guidedToPaymentRequired(gateCase)
  const gateOrder = (await rows<{ id: string }>("select id from public.service_orders where case_id = $1", [gateCase]))[0]
  const gateOpened = await issueAndOpen("issue_guided_payment_action", gateOrder.id)
  gateActionId = gateOpened.actionId
  gateSelector = await selector(gateOpened.actionId)
  gateRequest = key()
  gateData = { idempotencyKey: gateRequest }
  gateFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, gateRequest, gateReference, gateSelector, "start_checkout", gateData,
  ])
  expect(gateFirst.status).toBe("success")

  const cancelCase = await insertCase(cancelReference)
  await acceptQuote(cancelCase)
  await guidedToPaymentRequired(cancelCase)
  const cancelOrder = (await rows<{ id: string; }>("select id from public.service_orders where case_id = $1", [cancelCase]))[0]
  const cancelGuided = await issueAndOpen("issue_guided_payment_action", cancelOrder.id)
  const cancelStart = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, key(), cancelReference, await selector(cancelGuided.actionId), "start_checkout", { idempotencyKey: key() },
  ])
  expect(cancelStart.status).toBe("success")
  await db.query(
    `update public.payment_attempts
        set stripe_payment_intent_id = 'pi_paycan_seed', status = 'REQUIRES_ACTION', attempted_at = now()
      where provider_operation_id = $1`,
    [cancelStart.providerOperationId],
  )
  const cancelObligation = (await rows<{ id: string }>(
    "select id from public.payment_obligations where service_order_id = $1",
    [cancelOrder.id],
  ))[0]
  await db.query("update public.payment_obligations set state = 'AUTHENTICATION_REQUIRED' where id = $1", [cancelObligation.id])
  const cancelOpened = await issueAndOpen("issue_recovery_action", cancelOrder.id, { obligationId: cancelObligation.id })
  cancelSelector = await selector(cancelOpened.actionId)
  cancelRequest = key()
  cancelData = { idempotencyKey: cancelRequest }
  cancelFirst = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, cancelRequest, cancelReference, cancelSelector, "start_checkout", cancelData,
  ])
  expect(cancelFirst.status).toBe("needs_cancel")
  expect(cancelFirst.paymentIntentId).toBe("pi_paycan_seed")

  preOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
  const upgraded = await applyUpgrade(db, "20270102120000", { stopBefore: "20270102160000" })
  expect(upgraded.applied.map(item => item.entry.filename)).toEqual([overlay])
  postOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
}, 240000)

afterAll(async () => { await db.close() })

describe("customer payment retry current authority", () => {
  it("does not rewrite historical payment receipts when the overlay is applied", () => {
    expect(postOverlayReceipts).toEqual(preOverlayReceipts)
    expect(preOverlayReceipts.length).toBeGreaterThan(0)
  })

  it("keeps an honest checkout retry idempotent and refuses closed, paid, foreign and wrong-selector replay", async () => {
    const replay = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
    ])
    expect(replay).toEqual(checkoutFirst)

    const foreign = await rpc<Json>("customer_portal_payment_command_v1", [
      samSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
    ])
    expect(foreign.status).toBe("conflict")
    leak(foreign)
    const wrongSelector = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, key(), checkoutReference, `ca-${"00".repeat(32)}`, "start_checkout", { idempotencyKey: key() },
    ])
    expect(wrongSelector.status).toBe("unavailable")
    leak(wrongSelector)

    await db.query("update public.cases set status = 'CLOSED', closed_at = now() where id = $1", [checkoutCase])
    const closed = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
    ])
    expect(closed).toEqual({ status: "unavailable" })
    leak(closed)
    const closedAttempt = await rpc<Json>("customer_portal_checkout_attempt_v1", [
      alexSession, checkoutReference, checkoutSelector,
    ])
    expect(closedAttempt).toEqual({ status: "unavailable" })
    leak(closedAttempt)

    await db.query("update public.payment_obligations set state = 'PAID' where service_order_id = (select id from public.service_orders where case_id = $1)", [checkoutCase])
    const paidClosed = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
    ])
    expect(paidClosed).toEqual({ status: "unavailable" })
    leak(paidClosed)
  })

  it("preserves consent acknowledgement while authorised and refuses it after the case closes", async () => {
    expect(await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, consentRequest, consentReference, consentSelector, "confirm_consent", { accepted: true },
    ])).toEqual(consentFirst)
    const consentCaseId = (await rows<{ id: string }>("select id from public.cases where public_ref = $1", [consentReference]))[0].id
    await db.query("update public.cases set status = 'CLOSED', closed_at = now() where id = $1", [consentCaseId])
    const closed = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, consentRequest, consentReference, consentSelector, "confirm_consent", { accepted: true },
    ])
    expect(closed).toEqual({ status: "unavailable" })
    leak(closed)
  })

  it("returns the current replacement on honest retry and refuses an unrelated same-key refresh operation", async () => {
    const startReplay = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, refreshStartRequest, refreshReference, refreshSelector, "start_checkout", refreshStartData,
    ])
    expect(startReplay.status).toBe("success")
    expect(startReplay.providerOperationId).toBe(refreshFirst.providerOperationId)
    expect(startReplay.idempotencyKey).toBe(refreshFirst.idempotencyKey)

    const successor = await rpc<Json>("customer_portal_checkout_refresh_v1", [
      alexSession, refreshRequest, refreshReference, refreshSelector, refreshFirst.providerOperationId, false,
    ])
    expect(successor.status).toBe("success")
    expect(successor.providerOperationId).toBe(refreshFirst.providerOperationId)

    const original = await rpc<Json>("customer_portal_checkout_refresh_v1", [
      alexSession, refreshRequest, refreshReference, refreshSelector, refreshOriginalOp, false,
    ])
    expect(original.status).toBe("success")
    expect(original.providerOperationId).toBe(refreshFirst.providerOperationId)

    const unrelated = await rpc<Json>("customer_portal_checkout_refresh_v1", [
      alexSession, refreshRequest, refreshReference, refreshSelector, key(), false,
    ])
    expect(unrelated).toEqual({ status: "unavailable" })
    leak(unrelated)

    const mismatched = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, `ca-${"00".repeat(32)}`, "start_checkout", checkoutData,
    ])
    expect(mismatched.status).toBe("conflict")
    leak(mismatched)

    const changedPayload = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", { idempotencyKey: key() },
    ])
    expect(changedPayload.status).toBe("conflict")
    leak(changedPayload)
  })

  it("refuses a fresh recorded lookup after commercial eligibility is withdrawn", async () => {
    expect(await rpc<Json>("payment_record_provider_refs_v1", [
      refreshFirst.providerOperationId, "cs_payref_cur", "checkout.session",
    ])).toMatchObject({ status: "success" })
    const eligible = await rpc<Json>("customer_portal_checkout_attempt_v1", [
      alexSession, refreshReference, refreshSelector,
    ])
    expect(["recorded", "resume", "success"]).toContain(eligible.status)
    expect(eligible.providerOperationId).toBeTruthy()
    expect(eligible.customerId).toBe(alex)
    expect(eligible.serviceOrderId).toBeTruthy()
    expect(eligible.obligationId).toBeTruthy()

    await db.exec("alter table public.service_orders disable trigger service_orders_protect")
    await db.query(
      `update public.service_orders
          set currency = 'USD'
        where case_id = (select id from public.cases where public_ref = $1)`,
      [refreshReference],
    )
    try {
      const fresh = await rpc<Json>("customer_portal_checkout_attempt_v1", [
        alexSession, refreshReference, refreshSelector,
      ])
      expect(fresh.status).toBe("eligibility_blocked")
      leak(fresh)
      const freshRefresh = await rpc<Json>("customer_portal_checkout_refresh_v1", [
        alexSession, key(), refreshReference, refreshSelector, refreshOriginalOp, false,
      ])
      expect(freshRefresh.status).toBe("eligibility_blocked")
      leak(freshRefresh)
    } finally {
      await db.query(
        `update public.service_orders
            set currency = 'GBP'
          where case_id = (select id from public.cases where public_ref = $1)`,
        [refreshReference],
      )
      await db.exec("alter table public.service_orders enable trigger service_orders_protect")
    }
    const restored = await rpc<Json>("customer_portal_checkout_attempt_v1", [
      alexSession, refreshReference, refreshSelector,
    ])
    expect(["recorded", "resume", "success"]).toContain(restored.status)
    expect(restored.providerOperationId).toBeTruthy()
  })

  it("binds a cached checkout-attempt refresh lookup to the environment lane", async () => {
    const testLane = await rpc<Json>("customer_portal_checkout_attempt_v1", [
      alexSession, refreshReference, refreshSelector, refreshRequest,
    ])
    expect(testLane.status).toBe("success")
    expect(testLane.providerOperationId).toBe(refreshFirst.providerOperationId)

    await db.exec(`
      insert into admin_private.payment_provider_lane(singleton, mode, expected_livemode)
      values (true, 'stripe_live', true)
      on conflict (singleton) do update
        set mode = excluded.mode, expected_livemode = excluded.expected_livemode, updated_at = now()
    `)
    try {
      const liveAttempt = await rpc<Json>("customer_portal_checkout_attempt_v1", [
        alexSession, refreshReference, refreshSelector, refreshRequest,
      ])
      expect(liveAttempt.status).toBe("success")
      expect(liveAttempt.providerOperationId).toBe(refreshFirst.providerOperationId)

      const liveMutate = await rpc<Json>("customer_portal_checkout_refresh_v1", [
        alexSession, refreshRequest, refreshReference, refreshSelector, refreshFirst.providerOperationId, false,
      ])
      expect(liveMutate).toEqual({ status: "denied", reason: "lane_mismatch" })
      leak(liveMutate)

      const liveDeclared = await rpc<Json>("customer_portal_checkout_refresh_v1", [
        alexSession, refreshRequest, refreshReference, refreshSelector, refreshFirst.providerOperationId, true,
      ])
      expect(liveDeclared.status).toBe("success")
      expect(liveDeclared.providerOperationId).toBe(refreshFirst.providerOperationId)
    } finally {
      await db.exec("delete from admin_private.payment_provider_lane")
    }
  })

  it("refuses a cached checkout refresh after the case closes and keeps grants and search_path", async () => {
    const current = await rpc<Json>("customer_portal_checkout_refresh_v1", [
      alexSession, refreshRequest, refreshReference, refreshSelector, refreshFirst.providerOperationId, false,
    ])
    expect(current.status).toBe("success")
    expect(current.providerOperationId).toBeTruthy()
    const refreshCaseId = (await rows<{ id: string }>("select id from public.cases where public_ref = $1", [refreshReference]))[0].id
    await db.query("update public.cases set status = 'CLOSED', closed_at = now() where id = $1", [refreshCaseId])
    const closed = await rpc<Json>("customer_portal_checkout_refresh_v1", [
      alexSession, refreshRequest, refreshReference, refreshSelector, refreshFirst.providerOperationId, false,
    ])
    expect(closed).toEqual({ status: "unavailable" })
    leak(closed)
    const closedAttempt = await rpc<Json>("customer_portal_checkout_attempt_v1", [
      alexSession, refreshReference, refreshSelector, refreshRequest,
    ])
    expect(closedAttempt).toEqual({ status: "unavailable" })
    leak(closedAttempt)

    for (const role of ["anon", "authenticated"]) {
      for (const signature of [
        "public.customer_portal_payment_command_v1(text,uuid,text,text,text,jsonb)",
        "public.customer_portal_checkout_attempt_v1(text,text,text,uuid)",
        "public.customer_portal_checkout_refresh_v1(text,uuid,text,text,uuid,boolean)",
        "admin_private.customer_payment_cached_current_v1(jsonb,uuid,uuid,text,text,text,uuid,jsonb,boolean)",
      ]) {
        const granted = await db.query<{ ok: boolean }>("select has_function_privilege($1,$2,'EXECUTE') as ok", [role, signature])
        expect(granted.rows[0].ok).toBe(false)
      }
    }
    const helperService = await db.query<{ ok: boolean }>(
      "select has_function_privilege('service_role','admin_private.customer_payment_cached_current_v1(jsonb,uuid,uuid,text,text,text,uuid,jsonb,boolean)','EXECUTE') as ok",
    )
    expect(helperService.rows[0].ok).toBe(false)
    const searchPaths = await db.query<{ proname: string; config: string[] | null }>(
      `select p.proname, p.proconfig as config
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where p.proname in (
         'customer_portal_payment_command_v1',
         'customer_portal_checkout_attempt_v1',
         'customer_portal_checkout_refresh_v1',
         'customer_payment_apply_v1',
         'customer_payment_cached_current_v1'
       )`,
    )
    for (const row of searchPaths.rows) expect(row.config).toEqual(['search_path=""'])
  })

  it("returns confirming only for an eligible owner of a settled obligation", async () => {
    await db.query(
      "update public.payment_obligations set state = 'PAID' where service_order_id = (select id from public.service_orders where case_id = $1)",
      [paidCase],
    )
    const paid = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, paidRequest, paidReference, paidSelector, "start_checkout", paidData,
    ])
    expect(paid).toEqual({ status: "confirming" })
    leak(paid)
    await db.query("update public.cases set status = 'CLOSED', closed_at = now() where id = $1", [paidCase])
    const closed = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, paidRequest, paidReference, paidSelector, "start_checkout", paidData,
    ])
    expect(closed).toEqual({ status: "unavailable" })
    leak(closed)
  })

  it("refuses revoked, expired, unverified, unsigned and voided current authority", async () => {
    const replay = () => rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, gateRequest, gateReference, gateSelector, "start_checkout", gateData,
    ])
    const originalExpiry = (await rows<{ expires_at: string }>(
      "select expires_at from public.customer_actions where id = $1",
      [gateActionId],
    ))[0].expires_at
    const restoreIdentity = async () => {
      await db.query("update public.customers set email = 'alex@example.com' where id = $1", [alex])
      await verify()
      await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
      await db.query("update public.customer_actions set expires_at = $2 where id = $1", [gateActionId, originalExpiry]).catch(() => undefined)
    }

    try {
      await db.query(
        "delete from public.business_memberships where customer_id = $1 and business_id = $2",
        [alex, business],
      )
      const membership = await replay()
      expect(membership).toEqual({ status: "unavailable" })
      leak(membership)
      await verify()
      expect(await replay()).toEqual(gateFirst)

      await db.query("delete from public.customer_contact_verifications where customer_id = $1 and channel = 'email'", [alex])
      const unverified = await replay()
      expect(unverified == null || unverified.status === "unavailable").toBe(true)
      if (unverified) leak(unverified)
      await verify()
      expect(await replay()).toEqual(gateFirst)

      await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
      await db.query("update public.customer_actions set expires_at = now() - interval '1 hour' where id = $1", [gateActionId])
      const expired = await replay()
      expect(expired).toEqual({ status: "unavailable" })
      leak(expired)
      await db.query("update public.customer_actions set expires_at = $2 where id = $1", [gateActionId, originalExpiry])
      await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
      expect(await replay()).toEqual(gateFirst)

      await db.query(
        "update public.payment_obligations set state = 'VOID' where service_order_id = (select id from public.service_orders where case_id = $1)",
        [gateCase],
      )
      const voided = await replay()
      expect(voided).toEqual({ status: "unavailable" })
      leak(voided)

      await db.query(
        "update public.customer_actions set status = 'REVOKED', revoked_at = now() where id = $1",
        [gateActionId],
      )
      const revoked = await replay()
      expect(revoked).toEqual({ status: "unavailable" })
      leak(revoked)
    } finally {
      await restoreIdentity()
    }
  })

  it("refuses a cached recovery cancellation after the attempt is no longer cancellable", async () => {
    const live = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, cancelRequest, cancelReference, cancelSelector, "start_checkout", cancelData,
    ])
    expect(live.status).toBe("needs_cancel")
    expect(live.paymentIntentId).toBe("pi_paycan_seed")
    expect(live.providerOperationId).toBe(cancelFirst.providerOperationId)

    await db.query(
      "update public.payment_attempts set status = 'CANCELLED', failed_at = now() where id = $1",
      [cancelFirst.attemptId],
    )
    const cancelled = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, cancelRequest, cancelReference, cancelSelector, "start_checkout", cancelData,
    ])
    expect(cancelled).toEqual({ status: "unavailable" })
    leak(cancelled)
  })

  it("keeps an honest OTP same-key replay and refuses it after the action session expires", async () => {
    expect(await rpc<Json>("customer_payment_command_v1", [otpSession, otpRequest, "start_checkout", otpData])).toEqual(otpFirst)
    const changed = await rpc<Json>("customer_payment_command_v1", [
      otpSession, otpRequest, "start_checkout", { idempotencyKey: key() },
    ])
    expect(changed.status).toBe("conflict")
    leak(changed)
    await db.query("update admin_private.customer_action_sessions set expires_at = now() - interval '1 minute' where token_hash = $1", [otpSession])
    const signedOut = await rpc<Json>("customer_payment_command_v1", [otpSession, otpRequest, "start_checkout", otpData])
    expect(signedOut == null || signedOut.status === "unavailable" || signedOut.status === "unauthenticated").toBe(true)
    if (signedOut) leak(signedOut)
  })

  it("does not replay a portal checkout receipt after the portal session ends", async () => {
    await db.query(
      "update admin_private.customer_portal_sessions set revoked_at = now(), revocation_reason = 'test-session-end' where token_hash = $1",
      [alexSession],
    )
    const signedOut = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, paidRequest, paidReference, paidSelector, "start_checkout", paidData,
    ])
    expect(signedOut).toBeNull()
  })
})
