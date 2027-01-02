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
     values ($1,$2,'verified',now(),$3,$4) on conflict (customer_id, business_id) do update set status = 'verified'`,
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

async function issueAndOpen(kind: "issue_guided_payment_action" | "issue_managed_setup_action", orderId: string) {
  const secretHash = hash(token())
  const issued = await rpc<Json>("admin_payment_command_v1", [adminToken, key(), kind, {
    serviceOrderId: orderId, expiresAt: actionExpiry(), secretHash,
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
  const start = await rpc<Json>("customer_portal_payment_command_v1", [
    alexSession, key(), refreshReference, refreshSelector, "start_checkout", { idempotencyKey: key() },
  ])
  expect(start.status).toBe("success")
  refreshRequest = key()
  refreshFirst = await rpc<Json>("customer_portal_checkout_refresh_v1", [
    alexSession, refreshRequest, refreshReference, refreshSelector, start.providerOperationId, false,
  ])
  expect(refreshFirst.status).toBe("success")

  preOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
  const upgraded = await applyUpgrade(db, "20270102120000")
  expect(upgraded.applied.map(item => item.entry.filename)).toEqual([overlay])
  postOverlayReceipts = (await rows("select request_id, actor_id, fingerprint, response from admin_private.customer_action_command_receipts order by created_at, request_id")).map(row => row)
}, 180000)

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
    const paid = await rpc<Json>("customer_portal_payment_command_v1", [
      alexSession, checkoutRequest, checkoutReference, checkoutSelector, "start_checkout", checkoutData,
    ])
    expect(paid).toEqual({ status: "confirming" })
    leak(paid)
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
})
