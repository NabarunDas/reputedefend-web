/**
 * COMM-QUOTE-01 on a disposable database.
 * The migration is applied only inside this test. It is not applied to DEV
 * or Production, and no provider is contacted.
 */
import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { proposedServiceAgreements } from "../../../../lib/commercial/service-agreements"
import { standardScopeExclusions } from "../../../../lib/commercial/scope-templates"
import { publishedCustomerPriceLabels, renderQuotationOffer } from "../../../../lib/email/quotation-offer"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"
import { settleDevSendEmailClaim, type DevSendClaim } from "./dev-send"
import { sendEmailHandler } from "./handler"
import {
  deriveQuoteAcceptanceActionId,
  deriveQuoteAcceptanceToken,
  prepareQuoteAcceptanceLink,
} from "./link"
import { createIdempotentMailProvider } from "./mail"
import { deliveryLabel } from "./model"

const db = new PGlite()
const admin = "c2760000-0000-4000-8000-0000000000a1"
const customer = "c2760000-0000-4000-8000-0000000000c1"
const customerAuth = "c2760000-0000-4000-8000-0000000000d1"
const business = "c2760000-0000-4000-8000-000000000022"
const location = "c2760000-0000-4000-8000-000000000023"
const adminToken = "d".repeat(64)
const linkSecret = "quotation-link-secret-for-tests-32b"
const origin = "https://customer.example"
const ownerEvidence = "Business owner approved this exact wording in the project conversation on 22 October 2026."
const guided = proposedServiceAgreements.find(item => item.serviceCode === "GUIDED_RELAUNCH")!

type Json = Record<string, unknown> & {
  status?: string
  id?: string
  version?: number
  quoteVersionId?: string
  publicRef?: string
  reason?: string
  lifecycle?: string
  deliveryStatus?: string
  actionId?: string
}

const key = () => randomUUID()
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")
const later = (hours = 72) => new Date(Date.now() + hours * 3600 * 1000).toISOString()
const monitoredReply = "support@profilerelaunch.com"
const concisePayment = "Payment: The £99 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card."
const conciseAmount = "Amount: £99.00 GBP — inclusive of any applicable taxes."
const replyCase = "If you have any questions about this quotation, simply reply to this email and keep your case reference in the subject."
const replyLegacy = "If you have a question about this quotation, reply to this email."

async function rpc<T = Json>(name: string, args: unknown[] = []) {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

async function count(sql: string, params: unknown[] = []) {
  return Number((await db.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0)
}

const signatures: Record<string, string[]> = {
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
  communication_apply_provider_event_v1: ["p_provider", "p_provider_event_id", "p_event_type", "p_provider_message_id", "p_occurred_at", "p_bounce_class"],
  job_complete_v1: ["p_job", "p_lease"],
  job_fail_v1: ["p_job", "p_lease", "p_error", "p_retryable"],
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const order = signatures[name] ?? Object.keys(args)
      const values = order.map(item => args[item] ?? null)
      return (await db.query<{ value: T }>(`select public.${name}(${values.map((_, index) => `$${index + 1}`).join(",")}) as value`, values)).rows[0].value
    },
  }
}

async function priceId(serviceCode: string) {
  return (await db.query<{ id: string }>(
    "select id from public.price_versions where service_code = $1 and status = 'APPROVED' order by effective_from desc limit 1",
    [serviceCode],
  )).rows[0].id
}

async function createCase(caseType: "PROFILE_RECOVERY" | "REVIEW_PROTECTION" = "PROFILE_RECOVERY") {
  const id = randomUUID()
  await db.query(
    `insert into public.cases(
      id, case_type, customer_id, business_id, location_id, issue_description, created_at,
      information_accurate_at, privacy_accepted_at, service_track
    ) values ($1, $2, $3, $4, $5, 'Synthetic issue kept inside this database.', '2026-01-01', now(), now(), 'UNDECIDED')`,
    [id, caseType, customer, business, location],
  )
  return id
}

async function offerService(serviceCode: string, options: { caseId?: string | null; validUntil?: string; standard?: boolean } = {}) {
  const template = options.standard ? standardScopeExclusions(serviceCode) : null
  const caseId = options.caseId === undefined
    ? serviceCode === "RELAUNCH_GUARD" ? null : await createCase(serviceCode.endsWith("REVIEW") ? "REVIEW_PROTECTION" : "PROFILE_RECOVERY")
    : options.caseId
  const payload: Record<string, unknown> = {
    customerId: customer,
    businessId: business,
    locationId: location,
    scope: template?.scope ?? "Recover the suspended profile for this location.",
    exclusions: template?.exclusions ?? "Google decisions stay outside this quotation.",
    validUntil: options.validUntil ?? later(),
    applyDiscount: false,
    priceVersionId: await priceId(serviceCode),
    serviceCode,
  }
  if (caseId) payload.caseId = caseId
  const draft = await rpc("admin_quote_command_v1", [adminToken, key(), "create_draft", payload, null])
  expect(draft?.status, JSON.stringify(draft)).toBe("success")
  const taxed = await rpc("admin_quote_command_v1", [adminToken, key(), "set_draft_tax", {
    quoteId: draft!.id, taxBehaviour: "NOT_APPLICABLE",
  }, draft!.version])
  expect(taxed?.status, JSON.stringify(taxed)).toBe("success")
  const offered = await rpc("admin_quote_command_v1", [adminToken, key(), "offer", { quoteId: draft!.id }, taxed!.version])
  expect(offered?.status, JSON.stringify(offered)).toBe("success")
  return { id: draft!.id!, publicRef: draft!.publicRef!, versionId: offered!.quoteVersionId!, version: offered!.version!, caseId }
}

async function detail(quoteId: string) {
  return rpc<Json & {
    publicRef: string
    caseReference: string | null
    currentVersion: {
      serviceName: string
      totalAmountMinor: number
      currency: string
      paymentModel: string
      scope: string
      exclusions: string
      validUntil: string
      status: string
      taxBehaviour: string
    }
  }>("admin_quote_detail_v1", [adminToken, quoteId])
}

function renderStoredOffer(
  row: Awaited<ReturnType<typeof detail>>,
  actionUrl: string,
  replyTo: string | null = monitoredReply,
) {
  if (!row.currentVersion) return null
  return renderQuotationOffer({
    publicRef: row.publicRef,
    caseRef: row.caseReference,
    serviceName: row.currentVersion.serviceName,
    amountMinor: row.currentVersion.totalAmountMinor,
    currency: row.currentVersion.currency,
    paymentModel: row.currentVersion.paymentModel,
    taxBehaviour: row.currentVersion.taxBehaviour,
    scope: row.currentVersion.scope,
    exclusions: row.currentVersion.exclusions,
    validUntil: row.currentVersion.validUntil,
    actionUrl,
    replyTo,
  })
}

async function queue(quoteId: string, overrides: Record<string, unknown> = {}, request = key()) {
  const row = await detail(quoteId)
  const actionId = deriveQuoteAcceptanceActionId(request)
  const prepared = prepareQuoteAcceptanceLink(actionId, { COMMUNICATIONS_LINK_SECRET: linkSecret })!
  const replyTo = "replyTo" in overrides ? overrides.replyTo as string | null : monitoredReply
  const rendered = renderStoredOffer(row, `${origin}/action/${actionId}`, replyTo)
  const payload = {
    quoteId,
    actionId,
    secretHash: prepared.tokenHash,
    linkKeyVersion: prepared.version,
    customerOrigin: origin,
    subject: rendered?.subject ?? "Your ProfileRelaunch quotation",
    bodyText: rendered?.text ?? "not a quotation",
    bodyHtml: rendered?.html ?? "<p>not a quotation</p>",
    fromAddress: "ops@example.com",
    replyTo,
    sendEnabled: true,
    devLane: false,
    ...overrides,
  }
  const result = await rpc("admin_queue_quote_offer_email_v1", [adminToken, request, payload])
  return { result, rendered, prepared, actionId, request, payload, row }
}

async function containsToken(token: string) {
  const like = `%${token}%`
  return count(`
    select count(*)::int as n from (
      select body_text as blob from public.communications
      union all select coalesce(body_html, '') from public.communications
      union all select coalesce(subject, '') from public.communications
      union all select payload::text from admin_private.job_outbox
      union all select details::text from public.quote_events
      union all select details::text from public.customer_action_events
      union all select details::text from public.admin_audit_events
      union all select response::text from admin_private.communication_command_receipts
      union all select coalesce(fingerprint, '') from admin_private.communication_command_receipts
    ) rows where blob like $1
  `, [like])
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ('${customerAuth}', 'alex@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${admin}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${adminToken}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${customer}', 'Alex', 'alex@example.com');
    insert into public.businesses(id, display_name) values ('${business}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${location}', '${business}', 'UK', 'High Street');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${customer}', 'email', 'alex@example.com', '${admin}', 'Verified from a live call with the customer.');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${customer}', '${business}', 'verified', now(), '${admin}', 'Companies House match discussed on a live call.');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(business, admin, "GB"))
}, 180000)

afterAll(async () => { await db.close() })

describe("quotation email queue", () => {
  it("does not email a quotation that is still bound to the omnibus agreement", async () => {
    const offered = await offerService("GUIDED_RELAUNCH")
    const bound = await db.query<{ commercial_agreement_version: string | null }>(
      "select commercial_agreement_version from public.quote_versions where id = $1",
      [offered.versionId],
    )
    expect(bound.rows[0].commercial_agreement_version).not.toBe(guided.version)
    const queued = await queue(offered.id)
    expect(queued.result).toMatchObject({ status: "denied", reason: "agreement_not_operative" })
    expect(await count("select count(*)::int as n from public.communications")).toBe(0)
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(0)
  })

  it("queues one idempotent email and materialises the bearer only for the provider", async () => {
    expect((await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), guided.version, ownerEvidence])).status).toBe("confirmed")
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true })
    const first = await queue(offered.id)
    expect(first.rendered?.text).toContain(conciseAmount)
    expect(first.rendered?.text).toContain(concisePayment)
    expect(first.rendered?.text).toContain(replyCase)
    expect(first.rendered?.html).toContain(conciseAmount)
    expect(first.rendered?.html).toContain(concisePayment)
    expect(first.rendered?.text).not.toContain("We prepare it. You submit it.")
    expect(first.rendered?.text).not.toContain("Payment: Upfront")
    expect(first.result).toMatchObject({ status: "success", lifecycle: "QUEUED", deliveryStatus: "NONE" })
    expect(first.result).not.toHaveProperty("actionUrl")
    const replay = await queue(offered.id, {}, first.request)
    expect(replay.result).toEqual(first.result)
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)
    expect(await count("select count(*)::int as n from admin_private.job_outbox where aggregate_id = $1", [first.result.id])).toBe(1)
    const second = await queue(offered.id)
    expect(second.result).toMatchObject({
      status: "denied",
      reason: "open_action",
      actionId: first.actionId,
      communicationId: first.result.id,
    })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)

    const stored = await db.query<{
      body_text: string
      body_html: string
      link_key_version: number
      secret_hash: string
      action_link_version: number | null
    }>(`
      select c.body_text, c.body_html, c.link_key_version, a.secret_hash, a.link_key_version as action_link_version
      from public.communications c
      join public.customer_actions a on a.id = c.customer_action_id
      where c.id = $1
    `, [first.result.id])
    const token = deriveQuoteAcceptanceToken(first.actionId, linkSecret)
    expect(stored.rows[0].secret_hash).toBe(sha256(token))
    expect(stored.rows[0].secret_hash).not.toBe(token)
    expect(stored.rows[0].action_link_version).toBeNull()
    expect(stored.rows[0].link_key_version).toBe(1)
    expect(stored.rows[0].body_text).toBe(first.rendered?.text)
    expect(stored.rows[0].body_html).toBe(first.rendered?.html)
    expect(stored.rows[0].body_text).toContain(concisePayment)
    expect(stored.rows[0].body_html).toContain(concisePayment)
    expect(stored.rows[0].body_text).not.toContain("#t=")
    expect(stored.rows[0].body_text).not.toContain(token)
    expect(stored.rows[0].body_html).not.toContain("#t=")
    const job = await db.query<{ payload: Record<string, unknown> }>(
      "select payload from admin_private.job_outbox where aggregate_id = $1",
      [first.result.id],
    )
    expect(Object.keys(job.rows[0].payload).sort()).toEqual(["communicationId", "contentVersion"])
    expect(await containsToken(token)).toBe(0)
    expect(await containsToken(stored.rows[0].secret_hash)).toBe(0)

    const provider = createIdempotentMailProvider()
    const idempotencyKey = `send-email:${first.result.id}:v1`
    const execute = () => sendEmailHandler({ COMMUNICATIONS_LINK_SECRET: linkSecret }, provider).execute({
      idempotencyKey,
      payload: { communicationId: first.result.id, contentVersion: 1 },
      rpc: namedRpc(),
    })
    expect((await execute()).ok).toBe(true)
    expect((await execute()).ok).toBe(true)
    expect(provider.effects).toBe(1)
    expect(provider.payloads[0].text).toContain(`#t=${token}`)
    expect(provider.payloads[0].html).toContain(`#t=${token}`)
    const stillStored = await db.query<{ body_text: string }>("select body_text from public.communications where id = $1", [first.result.id])
    expect(stillStored.rows[0].body_text).not.toContain("#t=")
    await rpc("communication_mark_provider_accepted_v1", [first.result.id, "resend", "msg_quote_1", idempotencyKey])
    expect((await execute()).ok).toBe(true)
    expect(provider.effects).toBe(1)
    const accepted = await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id = $1", [first.result.id])
    expect(accepted.rows[0].delivery_status).toBe("PROVIDER_ACCEPTED")
    expect(deliveryLabel({ deliveryStatus: "PROVIDER_ACCEPTED", legacyStatus: null })).toBe("Accepted by email provider")
    const deliveredAt = "2026-10-22T15:00:00.000Z"
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_quote_delivered", "email.delivered", "msg_quote_1", deliveredAt])).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_quote_delivered", "email.delivered", "msg_quote_1", deliveredAt])).toMatchObject({ duplicate: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id = $1", [first.result.id])).rows[0].delivery_status).toBe("DELIVERED")
  })

  it("sends Managed and Review wording with that service's price only", async () => {
    for (const code of ["GUIDED_REVIEW", "MANAGED_RELAUNCH", "MANAGED_REVIEW"] as const) {
      const proposed = proposedServiceAgreements.find(item => item.serviceCode === code)!
      expect((await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), proposed.version, ownerEvidence])).status).toBe("confirmed")
      const offered = await offerService(code, { standard: true })
      const queued = await queue(offered.id)
      expect(queued.result.status, JSON.stringify(queued.result)).toBe("success")
      const own = queued.rendered!.text.match(/Amount: (£[0-9]+\.[0-9]{2}) GBP/)?.[1]
        ?? queued.rendered!.text.match(/Conditional success fee: (£[0-9]+\.[0-9]{2}) GBP/)?.[1]
      expect(own).toBeTruthy()
      for (const label of publishedCustomerPriceLabels) {
        if (label !== own) expect(queued.rendered!.text).not.toContain(label)
      }
      expect(queued.rendered!.text).toContain(queued.row.currentVersion.serviceName)
      if (queued.row.currentVersion.paymentModel === "SUCCESS_FEE") {
        expect(queued.rendered!.text).toContain("Payable today: £0.00")
        expect(queued.rendered!.text).toContain(`Conditional success fee: ${own} GBP`)
        expect(queued.rendered!.html).toContain("Payable today")
        expect(queued.rendered!.html).toContain("Review your quotation")
        expect(queued.rendered!.text).toContain("Evidence assessment.")
        expect(queued.rendered!.text).not.toContain("You authorise us. We manage the case.")
        expect(queued.rendered!.text).not.toContain("Review and accept quotation")
      } else {
        expect(queued.rendered!.text).toContain("Payment: The £59 fee is payable upfront")
        expect(queued.rendered!.html).toContain("Payment: The £59 fee is payable upfront")
        expect(queued.rendered!.text).not.toContain("We prepare it. You submit it.")
        expect(queued.rendered!.text).not.toContain("Payment: Upfront")
      }
      expect(queued.rendered!.text).not.toContain("The £99 fee is payable upfront through a separate payment step")
      expect(queued.rendered!.text).not.toContain("Standard wording version ")
      expect(queued.rendered!.text).not.toContain("SHA-256")
      expect(queued.rendered!.text).not.toContain("PS-")
    }
  })

  it("rejects a Managed quotation when HTML and plain text disagree on the contracted fee", async () => {
    const proposed = proposedServiceAgreements.find(item => item.serviceCode === "MANAGED_REVIEW")!
    expect(["confirmed", "replay", "already_confirmed"]).toContain(
      (await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), proposed.version, ownerEvidence])).status,
    )
    const offered = await offerService("MANAGED_REVIEW", { standard: true })
    const row = await detail(offered.id)
    const action = randomUUID()
    const body = renderStoredOffer(row, `${origin}/action/${action}`)!
    const snapshot = (text: string, html: string) => db.query<{ value: string | null }>(
      `select admin_private.quote_offer_snapshot_reason_v1(
        $1,$2,$3,$4,$5::uuid,$6,$7,$8::integer,$9,$10,$11,$12,$13::timestamptz,$14,$15,$16
      ) as value`,
      [
        body.subject, text, html, origin, action, row.publicRef,
        row.currentVersion.serviceName, row.currentVersion.totalAmountMinor, row.currentVersion.currency,
        row.currentVersion.paymentModel, row.currentVersion.scope, row.currentVersion.exclusions,
        row.currentVersion.validUntil, null, monitoredReply, row.currentVersion.taxBehaviour,
      ],
    )
    expect((await snapshot(body.text, body.html)).rows[0].value).toBeNull()
    expect((await snapshot(body.text, body.html.replaceAll("Payable today", "Due later"))).rows[0].value).toBe("snapshot_mismatch")
    expect((await snapshot(body.text.replace("£149.00", "£0.00"), body.html)).rows[0].value).toBe("snapshot_mismatch")

    const customised = await offerService("MANAGED_REVIEW")
    const customRow = await detail(customised.id)
    const customAction = randomUUID()
    const customBody = renderStoredOffer(customRow, `${origin}/action/${customAction}`)!
    const extra = "Recover the suspended profile for this location."
    expect(customBody.text).toContain(extra)
    const customSnapshot = (text: string, html: string) => db.query<{ value: string | null }>(
      `select admin_private.quote_offer_snapshot_reason_v1(
        $1,$2,$3,$4,$5::uuid,$6,$7,$8::integer,$9,$10,$11,$12,$13::timestamptz,$14,$15,$16
      ) as value`,
      [
        customBody.subject, text, html, origin, customAction, customRow.publicRef,
        customRow.currentVersion.serviceName, customRow.currentVersion.totalAmountMinor, customRow.currentVersion.currency,
        customRow.currentVersion.paymentModel, customRow.currentVersion.scope, customRow.currentVersion.exclusions,
        customRow.currentVersion.validUntil, null, monitoredReply, customRow.currentVersion.taxBehaviour,
      ],
    )
    expect((await customSnapshot(customBody.text, customBody.html)).rows[0].value).toBeNull()
    expect((await customSnapshot(customBody.text.replace(extra, "Omitted custom condition."), customBody.html)).rows[0].value)
      .toBe("snapshot_mismatch")
  })

  it("rejects swapped payment-card values, the wrong currency, the wrong success fee and the wrong upfront amount", async () => {
    const proposed = proposedServiceAgreements.find(item => item.serviceCode === "MANAGED_REVIEW")!
    expect(["confirmed", "replay", "already_confirmed"]).toContain(
      (await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), proposed.version, ownerEvidence])).status,
    )
    const offered = await offerService("MANAGED_REVIEW", { standard: true })
    const row = await detail(offered.id)
    const action = randomUUID()
    const body = renderStoredOffer(row, `${origin}/action/${action}`)!
    const snapshot = (text: string, html: string) => db.query<{ value: string | null }>(
      `select admin_private.quote_offer_snapshot_reason_v1(
        $1,$2,$3,$4,$5::uuid,$6,$7,$8::integer,$9,$10,$11,$12,$13::timestamptz,$14,$15,$16
      ) as value`,
      [
        body.subject, text, html, origin, action, row.publicRef,
        row.currentVersion.serviceName, row.currentVersion.totalAmountMinor, row.currentVersion.currency,
        row.currentVersion.paymentModel, row.currentVersion.scope, row.currentVersion.exclusions,
        row.currentVersion.validUntil, null, monitoredReply, row.currentVersion.taxBehaviour,
      ],
    )
    const labelledHtmlAmount = (html: string, label: string, from: string, to: string) => {
      const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const next = html.replace(
        new RegExp(`(${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}<\\/p>\\s*<p[^>]*>)${escaped}(<\\/p>)`),
        `$1${to}$2`,
      )
      expect(next, `HTML ${label} ${from} -> ${to}`).not.toBe(html)
      return next
    }
    expect((await snapshot(body.text, body.html)).rows[0].value).toBeNull()
    const swapped = labelledHtmlAmount(
      labelledHtmlAmount(body.html, "Payable today", "£0.00", "£149.00 GBP"),
      "Conditional success fee",
      "£149.00 GBP",
      "£0.00",
    )
    expect(swapped).toContain("Payable today")
    expect(swapped).toContain("£0.00")
    expect(swapped).toContain("£149.00 GBP")
    expect((await snapshot(body.text, swapped)).rows[0].value).toBe("snapshot_mismatch")
    expect((await snapshot(body.text, labelledHtmlAmount(body.html, "Conditional success fee", "£149.00 GBP", "£149.00 USD"))).rows[0].value)
      .toBe("snapshot_mismatch")
    expect((await snapshot(body.text, labelledHtmlAmount(body.html, "Conditional success fee", "£149.00 GBP", "£199.00 GBP"))).rows[0].value)
      .toBe("snapshot_mismatch")
    expect((await snapshot(body.text, labelledHtmlAmount(body.html, "Payable today", "£0.00", "£10.00"))).rows[0].value)
      .toBe("snapshot_mismatch")

    const guided = await offerService("GUIDED_RELAUNCH", { standard: true })
    const guidedRow = await detail(guided.id)
    const guidedAction = randomUUID()
    const guidedBody = renderStoredOffer(guidedRow, `${origin}/action/${guidedAction}`)!
    const guidedSnapshot = (html: string) => db.query<{ value: string | null }>(
      `select admin_private.quote_offer_snapshot_reason_v1(
        $1,$2,$3,$4,$5::uuid,$6,$7,$8::integer,$9,$10,$11,$12,$13::timestamptz,$14,$15,$16
      ) as value`,
      [
        guidedBody.subject, guidedBody.text, html, origin, guidedAction, guidedRow.publicRef,
        guidedRow.currentVersion.serviceName, guidedRow.currentVersion.totalAmountMinor, guidedRow.currentVersion.currency,
        guidedRow.currentVersion.paymentModel, guidedRow.currentVersion.scope, guidedRow.currentVersion.exclusions,
        guidedRow.currentVersion.validUntil, null, monitoredReply, guidedRow.currentVersion.taxBehaviour,
      ],
    )
    expect((await guidedSnapshot(guidedBody.html)).rows[0].value).toBeNull()
    const wrongUpfront = guidedBody.html.replace(
      /(Amount<\/td>\s*<td[^>]*>)£99\.00 GBP/,
      "$1£10.00 GBP",
    )
    expect(wrongUpfront).not.toBe(guidedBody.html)
    expect(wrongUpfront).toContain("Amount: £99.00 GBP — inclusive of any applicable taxes.")
    expect((await guidedSnapshot(wrongUpfront)).rows[0].value).toBe("snapshot_mismatch")
  })

  it("refuses an unverified contact, a changed recipient, a short validity and a stale snapshot", async () => {
    const offered = await offerService("GUIDED_RELAUNCH")
    await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
    expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "contact_unverified" })
    await db.query(
      "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','alex@example.com',$2,'Verified from a live call with the customer.')",
      [customer, admin],
    )
    expect((await queue(offered.id, { recipient: "other@example.com" })).result).toMatchObject({ status: "denied", reason: "recipient_mismatch" })
    await db.query("update public.business_memberships set status = 'pending', verified_at = null, verified_by = null where customer_id = $1", [customer])
    expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "authority_unverified" })
    await db.query(
      "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Companies House match discussed on a live call.' where customer_id = $1",
      [customer, admin],
    )
    const mismatched = await queue(offered.id)
    const broken = await queue(offered.id, { bodyText: mismatched.payload.bodyText.replace("Amount: £99.00 GBP", "Amount: withheld") })
    expect(broken.result).toMatchObject({ status: "denied", reason: "snapshot_mismatch" })
    expect((await queue(offered.id, { secretHash: "g".repeat(64) })).result.status).toBe("invalid")
    const short = await offerService("GUIDED_RELAUNCH", { validUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString() })
    expect((await queue(short.id)).result).toMatchObject({ status: "denied", reason: "link_window" })
    const expired = await offerService("GUIDED_RELAUNCH")
    await db.exec("alter table public.quote_versions disable trigger user")
    await db.query("update public.quote_versions set valid_until = now() - interval '1 minute' where id = $1", [expired.versionId])
    await db.exec("alter table public.quote_versions enable trigger user")
    expect((await queue(expired.id)).result).toMatchObject({ status: "denied", reason: "quote_expired" })
  })

  it("queues DEV quotations for each real verified customer address without a test mailbox gate", async () => {
    const first = await offerService("GUIDED_RELAUNCH")
    const devFirst = await queue(first.id, { devLane: true })
    expect(devFirst.result.status, JSON.stringify(devFirst.result)).toBe("success")

    // An attempt to override the recipient must never reach the customer.
    const rejectedOverride = await offerService("GUIDED_RELAUNCH")
    expect((await queue(rejectedOverride.id, { devLane: true, recipient: "attacker@example.com" })).result)
      .toMatchObject({ status: "denied", reason: "recipient_mismatch" })

    // Same DEV database, a second legitimate address: no allowlist or provider gate.
    await db.query("update public.customers set email = 'synthetic.customer@example.net' where id = $1", [customer])
    await db.query(
      "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','synthetic.customer@example.net',$2,'Verified the replacement address on a live call.')",
      [customer, admin],
    )
    await db.query(
      "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Rechecked after the synthetic address change.' where customer_id = $1",
      [customer, admin],
    )
    const second = await offerService("GUIDED_RELAUNCH")
    expect((await queue(second.id, { devLane: true })).result.status).toBe("success")
    const sentTo = (await db.query<{recipient: string}>(
      "select recipient from public.communications where template_key = 'QUOTE_OFFER' and customer_action_id in (select id from public.customer_actions where quote_version_id in ($1, $2)) order by created_at",
      [first.versionId, second.versionId],
    )).rows.map(row => row.recipient)
    expect(sentTo).toEqual(expect.arrayContaining(["alex@example.com", "synthetic.customer@example.net"]))

    // Production uses the same verified-customer recipient rule.
    const third = await offerService("GUIDED_RELAUNCH")
    expect((await queue(third.id, { devLane: false })).result.status).toBe("success")

    // Restore the synthetic fixture for later tests.
    await db.query("update public.customers set email = 'alex@example.com' where id = $1", [customer])
    await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
    await db.query(
      "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','alex@example.com',$2,'Verified from a live call with the customer.')",
      [customer, admin],
    )
    await db.query(
      "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Companies House match discussed on a live call.' where customer_id = $1",
      [customer, admin],
    )
  })

  it("cancels an unsent queued email when the link is revoked and preserves the queued event", async () => {
    const offered = await offerService("GUIDED_RELAUNCH")
    const queued = await queue(offered.id)
    expect(queued.result.status).toBe("success")
    const revoked = await rpc("admin_quote_command_v1", [adminToken, key(), "revoke_action", {
      quoteId: offered.id, actionId: queued.actionId, reason: "Customer asked for the link to be withdrawn.",
    }, null])
    expect(revoked?.status).toBe("success")
    const row = await db.query<{ lifecycle: string; delivery_status: string }>(
      "select lifecycle, delivery_status from public.communications where id = $1",
      [queued.result.id],
    )
    expect(row.rows[0]).toEqual({ lifecycle: "CANCELLED", delivery_status: "NONE" })
    expect(await count(
      "select count(*)::int as n from admin_private.communication_delivery_events where communication_id = $1 and event_type = 'QUEUED'",
      [queued.result.id],
    )).toBe(1)
    const replacement = await queue(offered.id)
    expect(replacement.result.status).toBe("success")
    expect(replacement.result.id).not.toBe(queued.result.id)
  })

  it("refuses accepted, cancelled and superseded quotations and a quote with no communications parent", async () => {
    const acceptedOffer = await offerService("GUIDED_RELAUNCH")
    const session = sha256(randomUUID())
    await db.query(
      `insert into public.customer_actions(
        id, customer_id, business_id, location_id, case_id, kind, quote_version_id, secret_hash,
        expected_email_snapshot, expires_at, created_by
      ) values ($1,$2,$3,$4,$5,'QUOTE_ACCEPTANCE',$6,$7,'alex@example.com', now() + interval '2 days', $8)`,
      [randomUUID(), customer, business, location, acceptedOffer.caseId, acceptedOffer.versionId, sha256(randomUUID()), admin],
    )
    await db.query(
      "insert into admin_private.customer_action_sessions(token_hash, action_id, auth_user_id, expires_at) select $1, id, $2, now() + interval '1 day' from public.customer_actions where quote_version_id = $3 and status = 'OPEN'",
      [session, customerAuth, acceptedOffer.versionId],
    )
    const beforeMail = await count("select count(*)::int as n from public.communications")
    const accepted = await rpc("accept_paid_service_terms_v1", [session, key(), {
      quoteVersionId: acceptedOffer.versionId,
      businessPurpose: { accepted: true },
      terms: { accepted: true, version: guided.version, hash: guided.contentHash },
      feeBasis: null,
    }])
    expect(accepted.status).toBe("success")
    expect(await count("select count(*)::int as n from public.communications")).toBe(beforeMail)
    expect((await queue(acceptedOffer.id)).result).toMatchObject({ status: "denied", reason: "quote_not_offered" })

    const cancelled = await offerService("GUIDED_RELAUNCH")
    expect((await rpc("admin_quote_command_v1", [adminToken, key(), "cancel", { quoteId: cancelled.id }, cancelled.version]))?.status).toBe("success")
    expect((await queue(cancelled.id)).result).toMatchObject({ status: "denied", reason: "quote_not_offered" })
    const superseded = await offerService("GUIDED_RELAUNCH")
    expect((await rpc("admin_quote_command_v1", [adminToken, key(), "supersede", { quoteId: superseded.id }, superseded.version]))?.status).toBe("success")
    expect((await queue(superseded.id)).result).toMatchObject({ status: "denied", reason: "quote_not_offered" })

    expect((await rpc("admin_record_owner_paid_service_agreement_approval_v1", [
      adminToken, key(), proposedServiceAgreements.find(item => item.serviceCode === "RELAUNCH_GUARD")!.version, ownerEvidence,
    ])).status).toBe("confirmed")
    const guard = await offerService("RELAUNCH_GUARD", { caseId: null, standard: true })
    const parent = await db.query<{ case_id: string | null; monitoring_request_id: string | null }>(
      "select case_id, monitoring_request_id from public.quotes where id = $1",
      [guard.id],
    )
    expect(parent.rows[0].case_id).toBeNull()
    expect(parent.rows[0].monitoring_request_id).toBeNull()
    expect((await queue(guard.id)).result).toMatchObject({ status: "denied", reason: "case_required" })
  })

  it("does not special-case a quotation reference and does not email an accepted one", async () => {
    const definition = await db.query<{ def: string }>("select pg_get_functiondef('public.admin_queue_quote_offer_email_v1(text,uuid,jsonb)'::regprocedure) as def")
    expect(definition.rows[0].def).not.toContain("QT-26-TBGP5Q")
    expect(definition.rows[0].def).toContain("qv.tax_behaviour")
    const offered = await offerService("GUIDED_RELAUNCH")
    const before = await count("select count(*)::int as n from public.communications")
    await db.exec("alter table public.quotes disable trigger user")
    await db.exec("alter table public.quote_versions disable trigger user")
    await db.query("update public.quotes set public_ref = 'QT-26-TBGP5Q', status = 'ACCEPTED' where id = $1", [offered.id])
    await db.query("update public.quote_versions set status = 'ACCEPTED' where quote_id = $1", [offered.id])
    await db.exec("alter table public.quote_versions enable trigger user")
    await db.exec("alter table public.quotes enable trigger user")
    const preserved = await queue(offered.id)
    const after = await db.query<{ public_ref: string; status: string }>("select public_ref, status from public.quotes where id = $1", [offered.id])
    expect(preserved.result).toMatchObject({ status: "denied", reason: "quote_not_offered" })
    expect(after.rows[0]).toEqual({ public_ref: "QT-26-TBGP5Q", status: "ACCEPTED" })
    expect(await count("select count(*)::int as n from public.communications")).toBe(before)

    const burned = await offerService("GUIDED_RELAUNCH")
    const request = key()
    const actionId = deriveQuoteAcceptanceActionId(request)
    await db.query(
      `insert into public.customer_actions(
        id, customer_id, business_id, location_id, case_id, kind, quote_version_id, secret_hash,
        expected_email_snapshot, expires_at, created_by, status, revoked_at
      ) values ($1,$2,$3,$4,$5,'QUOTE_ACCEPTANCE',$6,$7,'alex@example.com', now() + interval '2 days', $8, 'REVOKED', now())`,
      [actionId, customer, business, location, burned.caseId, burned.versionId, sha256(randomUUID()), admin],
    )
    expect((await queue(burned.id, {}, request)).result.status).toBe("conflict")
  })

  it("claims the development send once and records delivered only from the webhook", async () => {
    const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const offered = await offerService("GUIDED_RELAUNCH")
    const request = key()
    const actionId = deriveQuoteAcceptanceActionId(request)
    const prepared = prepareQuoteAcceptanceLink(actionId, { COMMUNICATIONS_LINK_SECRET: linkSecret })!
    const row = await detail(offered.id)
    const rendered = renderStoredOffer(row, `${portal}/action/${actionId}`)
    expect(rendered).not.toBeNull()
    const queued = await queue(offered.id, {
      devLane: true,
      customerOrigin: portal,
      subject: rendered!.subject,
      bodyText: rendered!.text,
      bodyHtml: rendered!.html,
      actionId,
      secretHash: prepared.tokenHash,
      linkKeyVersion: prepared.version,
    }, request)
    expect(queued.result.status).toBe("success")
    await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [adminToken])
    const claimRequest = key()
    const claimed = await rpc<DevSendClaim>("admin_dev_send_email_claim_v1", [adminToken, claimRequest, queued.result.id, true, portal])
    expect(claimed.status).toBe("success")
    const provider = createIdempotentMailProvider()
    const settled = await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed,
      provider,
      env: {
        VERCEL_ENV: "preview",
        VERCEL_GIT_COMMIT_REF: "develop",
        VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app",
        SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
        COMMUNICATIONS_LINK_SECRET: linkSecret,
      },
    })
    expect(settled).toBe("succeeded")
    expect(provider.effects).toBe(1)
    expect(provider.payloads[0]?.to).toBe("alex@example.com")
    expect(provider.payloads[0]?.text).toContain("#t=")
    expect(await containsToken(prepared.token)).toBe(0)
    const accepted = await db.query<{ delivery_status: string; provider_message_id: string }>(
      "select delivery_status, provider_message_id from public.communications where id = $1",
      [queued.result.id],
    )
    expect(accepted.rows[0].delivery_status).toBe("PROVIDER_ACCEPTED")
    const deliveredAt = "2026-10-22T16:00:00.000Z"
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_quote_dev_delivered", "email.delivered", accepted.rows[0].provider_message_id, deliveredAt,
    ])).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_quote_dev_delivered", "email.delivered", accepted.rows[0].provider_message_id, deliveredAt,
    ])).toMatchObject({ duplicate: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id = $1", [queued.result.id])).rows[0].delivery_status).toBe("DELIVERED")
    const replay = await rpc<DevSendClaim>("admin_dev_send_email_claim_v1", [adminToken, claimRequest, queued.result.id, true, portal])
    expect(replay.replay).toBe(true)
    expect(provider.effects).toBe(1)
  })

  it("records provider rejection without storing the bearer", async () => {
    const offered = await offerService("GUIDED_RELAUNCH")
    const queued = await queue(offered.id)
    expect(queued.result.status).toBe("success")
    const calls: string[] = []
    const rejected = await sendEmailHandler({ COMMUNICATIONS_LINK_SECRET: linkSecret }, {
      async send() { return { ok: false, retryable: false, error: "rejected" } },
    }).execute({
      idempotencyKey: `send-email:${queued.result.id}:v1`,
      payload: { communicationId: queued.result.id, contentVersion: 1 },
      rpc: {
        async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
          calls.push(name)
          const order = signatures[name] ?? Object.keys(args)
          const values = order.map(item => args[item] ?? null)
          return (await db.query<{ value: T }>(`select public.${name}(${values.map((_, index) => `$${index + 1}`).join(",")}) as value`, values)).rows[0].value
        },
      },
    })
    expect(rejected).toMatchObject({ ok: false, retryable: false })
    expect(calls).toContain("communication_mark_provider_rejected_v1")
    expect(await containsToken(queued.prepared.token)).toBe(0)
    const status = await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id = $1", [queued.result.id])
    expect(status.rows[0].delivery_status).not.toBe("DELIVERED")
    expect(status.rows[0].delivery_status).not.toBe("PROVIDER_ACCEPTED")
  })

  it("permits a development quotation claim 29 minutes after sign-in and refuses it at 31", async () => {
    const definition = (await db.query<{ def: string }>(
      "select pg_get_functiondef('public.admin_dev_send_email_claim_v1(text,uuid,uuid,boolean,text)'::regprocedure) as def",
    )).rows[0].def
    expect(definition).toContain("interval '30 minutes'")
    expect(definition).not.toContain("interval '5 minutes'")
    const source = readFileSync(new URL("../commerce/quote-offer-email.ts", import.meta.url), "utf8")
    expect(source).toContain("The quotation email wording was not accepted, so it was not queued. The quotation itself was not changed.")
    expect(source).not.toContain("The quotation changed before the email was queued.")
    expect(source).toContain("admin_dev_send_email_claim_v1")
    expect(source).not.toContain("Process queued email")
    expect(source).not.toContain("DEV_MAIL_ALLOWED_RECIPIENTS")

    const approved = await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), guided.version, ownerEvidence])
    expect(["confirmed", "replay", "already_confirmed"]).toContain(approved?.status)
    const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const queueOnPortal = async (quoteId: string) => {
      const request = key()
      const actionId = deriveQuoteAcceptanceActionId(request)
      const prepared = prepareQuoteAcceptanceLink(actionId, { COMMUNICATIONS_LINK_SECRET: linkSecret })!
      const row = await detail(quoteId)
      const rendered = renderStoredOffer(row, `${portal}/action/${actionId}`)
      return queue(quoteId, {
        devLane: true,
        customerOrigin: portal,
        subject: rendered!.subject,
        bodyText: rendered!.text,
        bodyHtml: rendered!.html,
        actionId,
        secretHash: prepared.tokenHash,
        linkKeyVersion: prepared.version,
      }, request)
    }
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true })
    const queued = await queueOnPortal(offered.id)
    expect(queued.result.status, JSON.stringify(queued.result)).toBe("success")

    await db.query("update public.admin_sessions set created_at = now() - interval '29 minutes' where token_hash = $1", [adminToken])
    const claimed = await rpc<DevSendClaim>("admin_dev_send_email_claim_v1", [adminToken, key(), queued.result.id, true, portal])
    expect(claimed.status).toBe("success")
    expect(claimed.jobType).toBe("SEND_EMAIL")
    const idempotencyKey = `send-email:${queued.result.id}:v1`
    expect(await rpc("communication_begin_provider_attempt_v1", [queued.result.id, 1, idempotencyKey])).toMatchObject({ status: "success" })
    expect(await rpc("communication_mark_acceptance_unknown_v1", [queued.result.id, idempotencyKey])).toMatchObject({ status: "success" })
    await db.query("update admin_private.jobs set lease_expires_at = now() - interval '1 second' where id = $1", [claimed.jobId])
    await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [adminToken])
    const again = await rpc<DevSendClaim>("admin_dev_send_email_claim_v1", [adminToken, key(), queued.result.id, true, portal])
    expect(again).toMatchObject({ status: "denied", reason: "acceptance_unknown" })

    const late = await offerService("GUIDED_RELAUNCH", { standard: true })
    const lateQueued = await queueOnPortal(late.id)
    expect(lateQueued.result.status, JSON.stringify(lateQueued.result)).toBe("success")
    const jobsBefore = await count("select count(*)::int as n from admin_private.jobs")
    await db.query("update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1", [adminToken])
    expect(await rpc("admin_dev_send_email_claim_v1", [adminToken, key(), lateQueued.result.id, true, portal])).toEqual({ status: "reauth_required" })
    expect(await count("select count(*)::int as n from admin_private.jobs")).toBe(jobsBefore)
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id = $1", [lateQueued.result.id])).rows[0].lifecycle).toBe("QUEUED")

    await db.query("update public.admin_sessions set revoked_at = now() where token_hash = $1", [adminToken])
    expect(await rpc("admin_dev_send_email_claim_v1", [adminToken, key(), lateQueued.result.id, true, portal])).toEqual({ status: "unauthorized" })
    await db.query("update public.admin_sessions set revoked_at = null, created_at = now() where token_hash = $1", [adminToken])
  })

  it("refuses an offer for a stale version and an expired quotation", async () => {
    const caseId = await createCase()
    const draft = await rpc("admin_quote_command_v1", [adminToken, key(), "create_draft", {
      customerId: customer,
      businessId: business,
      locationId: location,
      caseId,
      scope: "Recover the suspended profile for this location.",
      exclusions: "Google decisions stay outside this quotation.",
      validUntil: later(),
      applyDiscount: false,
      priceVersionId: await priceId("GUIDED_RELAUNCH"),
      serviceCode: "GUIDED_RELAUNCH",
    }, null])
    expect(draft?.status).toBe("success")
    const taxed = await rpc("admin_quote_command_v1", [adminToken, key(), "set_draft_tax", {
      quoteId: draft!.id, taxBehaviour: "NOT_APPLICABLE",
    }, draft!.version])
    expect(taxed?.status).toBe("success")
    expect((await db.query<{ total: number }>(
      "select total_amount_minor as total from public.quote_versions where quote_id = $1",
      [draft!.id],
    )).rows[0].total).toBe(9900)
    const stale = await rpc("admin_quote_command_v1", [adminToken, key(), "offer", { quoteId: draft!.id }, (taxed!.version ?? 0) + 9])
    expect(stale?.status).toBe("conflict")
    expect((await db.query<{ status: string }>("select status from public.quotes where id = $1", [draft!.id])).rows[0].status).toBe("DRAFT")
    await db.exec("alter table public.quote_versions disable trigger user")
    await db.query("update public.quote_versions set valid_until = now() - interval '1 minute' where quote_id = $1", [draft!.id])
    await db.exec("alter table public.quote_versions enable trigger user")
    const expired = await rpc("admin_quote_command_v1", [adminToken, key(), "offer", { quoteId: draft!.id }, taxed!.version])
    expect(expired?.status).toBe("denied")
    expect((await db.query<{ status: string }>("select status from public.quotes where id = $1", [draft!.id])).rows[0].status).toBe("DRAFT")
  })

  it("keeps one queued quotation when recent login fails and processes that same email after sign-in", async () => {
    const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true })
    const request = key()
    const actionId = deriveQuoteAcceptanceActionId(request)
    const prepared = prepareQuoteAcceptanceLink(actionId, { COMMUNICATIONS_LINK_SECRET: linkSecret })!
    const row = await detail(offered.id)
    const rendered = renderStoredOffer(row, `${portal}/action/${actionId}`)!
    const queued = await queue(offered.id, {
      devLane: true,
      customerOrigin: portal,
      subject: rendered.subject,
      bodyText: rendered.text,
      bodyHtml: rendered.html,
      actionId,
      secretHash: prepared.tokenHash,
      linkKeyVersion: prepared.version,
    }, request)
    expect(queued.result.status, JSON.stringify(queued.result)).toBe("success")
    const openBefore = await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1 and status = 'OPEN'", [offered.versionId])
    expect(openBefore).toBe(1)
    await db.query("update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1", [adminToken])
    expect(await rpc("admin_dev_send_email_claim_v1", [adminToken, key(), queued.result.id, true, portal])).toEqual({ status: "reauth_required" })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)
    expect(await count("select count(*)::int as n from public.communications where customer_action_id = $1", [actionId])).toBe(1)
    await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [adminToken])
    const again = await queue(offered.id)
    expect(again.result).toMatchObject({
      status: "denied",
      reason: "open_action",
      communicationId: queued.result.id,
      lifecycle: "QUEUED",
      deliveryStatus: "NONE",
    })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)
    expect(await count("select count(*)::int as n from public.communications where customer_action_id = $1", [actionId])).toBe(1)
    const claimed = await rpc<DevSendClaim>("admin_dev_send_email_claim_v1", [adminToken, key(), queued.result.id, true, portal])
    expect(claimed.status).toBe("success")
    expect(claimed.jobType).toBe("SEND_EMAIL")
    expect(claimed.payload).toMatchObject({ communicationId: queued.result.id })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1 and status = 'OPEN'", [offered.versionId])).toBe(1)
    expect(await count("select count(*)::int as n from public.communications where id = $1 and lifecycle = 'QUEUED'", [queued.result.id])).toBe(1)
  })

  it("replaces an expired acceptance link once and refuses a second open link", async () => {
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true })
    const issue = (secretHash: string) => rpc("admin_quote_command_v1", [adminToken, key(), "create_quote_acceptance_action", {
      quoteId: offered.id,
      expiresAt: later(48),
      secretHash,
    }, offered.version])
    const issued = await issue("ab".repeat(32))
    expect(issued?.status, JSON.stringify(issued)).toBe("success")
    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query("update public.customer_actions set expires_at = now() - interval '1 minute' where id = $1", [issued!.id])
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    const replacement = await issue("cd".repeat(32))
    expect(replacement?.status, JSON.stringify(replacement)).toBe("success")
    expect(replacement?.id).not.toBe(issued?.id)
    expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [issued!.id])).rows[0].status).toBe("REVOKED")
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1 and status = 'OPEN'", [offered.versionId])).toBe(1)
    const duplicate = await issue("ef".repeat(32))
    expect(duplicate?.status).toBe("denied")
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1 and status = 'OPEN'", [offered.versionId])).toBe(1)
  })

  it("queues one replacement quotation email for an expired acceptance link and leaves a live link unchanged", async () => {
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true, validUntil: later(72) })
    const openActions = () => count(
      "select count(*)::int as n from public.customer_actions where quote_version_id = $1 and status = 'OPEN'",
      [offered.versionId],
    )
    const queuedFor = (actionId: string) => count(
      "select count(*)::int as n from public.communications where customer_action_id = $1 and template_key = 'QUOTE_OFFER' and lifecycle = 'QUEUED'",
      [actionId],
    )
    const restoreTrust = async () => {
      await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
      await db.query(
        "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','alex@example.com',$2,'Verified from a live call with the customer.')",
        [customer, admin],
      )
      await db.query(
        "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Companies House match discussed on a live call.' where customer_id = $1 and business_id = $3",
        [customer, admin, business],
      )
    }
    let actionsLocked = false
    let versionsLocked = false
    try {
      const first = await queue(offered.id)
      expect(first.result.status, JSON.stringify(first.result)).toBe("success")
      const unchanged = await queue(offered.id)
      expect(unchanged.result).toMatchObject({
        status: "denied",
        reason: "open_action",
        actionId: first.actionId,
        communicationId: first.result.id,
        lifecycle: "QUEUED",
        deliveryStatus: "NONE",
      })
      expect(await openActions()).toBe(1)
      expect(await queuedFor(first.actionId)).toBe(1)

      await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
      actionsLocked = true
      await db.query("update public.customer_actions set expires_at = now() - interval '1 minute' where id = $1", [first.actionId])
      await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
      actionsLocked = false

      await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
      expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "contact_unverified" })
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [first.actionId])).rows[0].status).toBe("OPEN")
      await restoreTrust()

      await db.exec("alter table public.quote_versions disable trigger user")
      versionsLocked = true
      await db.query("update public.quote_versions set valid_until = now() + interval '10 minutes' where id = $1", [offered.versionId])
      expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "link_window" })
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [first.actionId])).rows[0].status).toBe("OPEN")
      await db.query("update public.quote_versions set valid_until = now() - interval '1 minute' where id = $1", [offered.versionId])
      expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "quote_expired" })
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [first.actionId])).rows[0].status).toBe("OPEN")
      await db.query("update public.quote_versions set valid_until = now() + interval '3 days' where id = $1", [offered.versionId])
      await db.exec("alter table public.quote_versions enable trigger user")
      versionsLocked = false

      const replacement = await queue(offered.id)
      expect(replacement.result, JSON.stringify(replacement.result)).toMatchObject({
        status: "success",
        lifecycle: "QUEUED",
        deliveryStatus: "NONE",
      })
      expect(replacement.actionId).not.toBe(first.actionId)
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [first.actionId])).rows[0].status).toBe("REVOKED")
      expect(await openActions()).toBe(1)
      expect((await db.query<{ id: string }>(
        "select id from public.customer_actions where quote_version_id = $1 and status = 'OPEN'",
        [offered.versionId],
      )).rows[0].id).toBe(replacement.actionId)
      expect(await queuedFor(replacement.actionId)).toBe(1)
      expect(await count(
        "select count(*)::int as n from public.communications where customer_action_id = $1 and template_key = 'QUOTE_OFFER'",
        [replacement.actionId],
      )).toBe(1)

      const replay = await rpc("admin_queue_quote_offer_email_v1", [adminToken, replacement.request, replacement.payload])
      expect(replay).toMatchObject({ status: "success", id: replacement.result.id, lifecycle: "QUEUED", deliveryStatus: "NONE" })
      const second = await queue(offered.id)
      expect(second.result).toMatchObject({
        status: "denied",
        reason: "open_action",
        actionId: replacement.actionId,
        communicationId: replacement.result.id,
      })
      expect(await openActions()).toBe(1)
      expect(await queuedFor(replacement.actionId)).toBe(1)
      expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(2)

      const provider = createIdempotentMailProvider()
      const execute = () => sendEmailHandler({ COMMUNICATIONS_LINK_SECRET: linkSecret }, provider).execute({
        idempotencyKey: `send-email:${replacement.result.id}:v1`,
        payload: { communicationId: replacement.result.id, contentVersion: 1 },
        rpc: namedRpc(),
      })
      expect((await execute()).ok).toBe(true)
      expect((await execute()).ok).toBe(true)
      expect(provider.effects).toBe(1)

      const session = sha256(randomUUID())
      await db.query(
        "insert into admin_private.customer_action_sessions(token_hash, action_id, auth_user_id, expires_at) values ($1,$2,$3, now() + interval '1 day')",
        [session, first.actionId, customerAuth],
      )
      expect(await rpc("customer_action_command_v1", [session, key(), "accept", { accepted: true }])).toMatchObject({ status: "unavailable" })
      expect(await count("select count(*)::int as n from public.quote_acceptances where quote_version_id = $1", [offered.versionId])).toBe(0)
      expect(await count("select count(*)::int as n from public.service_orders where quote_version_id = $1", [offered.versionId])).toBe(0)
      expect((await db.query<{ status: string }>("select status from public.quotes where id = $1", [offered.id])).rows[0].status).toBe("OFFERED")
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [replacement.actionId])).rows[0].status).toBe("OPEN")

      const blocked = await offerService("GUIDED_RELAUNCH", { standard: true, validUntil: later(72) })
      await db.query(
        "update public.business_memberships set status = 'pending', verified_at = null, verified_by = null where customer_id = $1 and business_id = $2",
        [customer, business],
      )
      expect((await queue(blocked.id)).result).toMatchObject({ status: "denied", reason: "authority_unverified" })
      expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [blocked.versionId])).toBe(0)
      expect(await count(
        "select count(*)::int as n from public.communications where template_key = 'QUOTE_OFFER' and customer_action_id in (select id from public.customer_actions where quote_version_id = $1)",
        [blocked.versionId],
      )).toBe(0)
      expect((await queue(offered.id)).result).toMatchObject({ status: "denied", reason: "authority_unverified" })
      expect(await queuedFor(replacement.actionId)).toBe(1)
      expect(await openActions()).toBe(0)
      expect((await db.query<{ status: string }>("select status from public.customer_actions where id = $1", [replacement.actionId])).rows[0].status).toBe("REVOKED")
    } finally {
      if (actionsLocked) await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
      if (versionsLocked) await db.exec("alter table public.quote_versions enable trigger user")
      await restoreTrust()
    }
  })

  it("accepts the approved concise Guided email and keeps every other safeguard", async () => {
    const migration = readFileSync(new URL("../../../../supabase/migrations/20261024190832_quote_offer_email_snapshot_v1.sql", import.meta.url), "utf8")
    const dollar = (tag: string) => {
      const marker = `$${tag}$`
      const start = migration.indexOf(marker)
      const end = migration.indexOf(marker, start + marker.length)
      return migration.slice(start + marker.length, end)
    }
    const canonical = standardScopeExclusions("GUIDED_RELAUNCH")!
    expect(dollar("scope")).toBe(canonical.scope)
    expect(dollar("exclusions")).toBe(canonical.exclusions)
    expect(migration).toContain("p_tax text")
    expect(migration).toContain("qv.tax_behaviour")

    await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
    await db.query(
      "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','alex@example.com',$2,'Verified from a live call with the customer.')",
      [customer, admin],
    )
    await db.query(
      "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Companies House match discussed on a live call.' where customer_id = $1",
      [customer, admin],
    )
    await db.query("delete from admin_private.email_suppressions where address_normalized = 'alex@example.com'")

    const approved = await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), guided.version, ownerEvidence])
    expect(["confirmed", "replay", "already_confirmed"]).toContain(approved?.status)
    const offered = await offerService("GUIDED_RELAUNCH", { standard: true })
    const before = await count("select count(*)::int as n from public.communications where template_key = 'QUOTE_OFFER'")
    const first = await queue(offered.id)
    expect(first.result, JSON.stringify(first.result)).toMatchObject({ status: "success", lifecycle: "QUEUED", deliveryStatus: "NONE" })
    const stored = await db.query<{ body_text: string; body_html: string; status: string; total: number; scope_text: string; exclusions_text: string }>(`
      select c.body_text, c.body_html, q.status, v.total_amount_minor as total, v.scope_text, v.exclusions_text
      from public.communications c
      join public.customer_actions a on a.id = c.customer_action_id
      join public.quote_versions v on v.id = a.quote_version_id
      join public.quotes q on q.id = v.quote_id
      where c.id = $1
    `, [first.result.id])
    expect(stored.rows[0].body_text).toBe(first.rendered?.text)
    expect(stored.rows[0].body_html).toBe(first.rendered?.html)
    for (const content of [stored.rows[0].body_text, stored.rows[0].body_html]) {
      expect(content).toContain(conciseAmount)
      expect(content).toContain("No additional taxes or mandatory fees charged by ProfileRelaunch.")
      expect(content).toContain(concisePayment)
      expect(content).toContain("We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.")
      expect(content).toContain("You review and submit the prepared materials to Google yourself.")
      expect(content).toContain("Submitting the prepared work to Google or managing the case with Google on your behalf.")
      expect(content).toContain("Ongoing profile and review monitoring.")
      expect(content).toContain("A guaranteed result or processing time; Google makes the final decision.")
      expect(content).toContain(replyCase)
      expect(content).not.toContain("We prepare it. You submit it.")
      expect(content).not.toContain("Managed success fees are payable")
      expect(content).not.toContain("Payment: Upfront")
    }
    expect(stored.rows[0].status).toBe("OFFERED")
    expect(stored.rows[0].total).toBe(9900)
    expect(stored.rows[0].scope_text).toBe(canonical.scope)
    expect(stored.rows[0].exclusions_text).toBe(canonical.exclusions)
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)
    expect(await count("select count(*)::int as n from public.communications where template_key = 'QUOTE_OFFER'")).toBe(before + 1)
    const replay = await queue(offered.id, {}, first.request)
    expect(replay.result).toEqual(first.result)
    const duplicate = await queue(offered.id)
    expect(duplicate.result).toMatchObject({ status: "denied", reason: "open_action", communicationId: first.result.id })
    expect(await count("select count(*)::int as n from public.communications where template_key = 'QUOTE_OFFER'")).toBe(before + 1)

    const refuse = async (mutate: (text: string, html: string) => { text: string; html: string }) => {
      const request = key()
      const actionId = deriveQuoteAcceptanceActionId(request)
      const rendered = renderStoredOffer(await detail(offered.id), `${origin}/action/${actionId}`)!
      const next = mutate(rendered.text, rendered.html)
      const denied = await queue(offered.id, { subject: rendered.subject, bodyText: next.text, bodyHtml: next.html }, request)
      expect(denied.result, JSON.stringify(denied.result)).toMatchObject({ status: "denied", reason: "snapshot_mismatch" })
    }
    await refuse((text, html) => ({
      text: text.replace(conciseAmount, "Amount: £59.00 GBP — inclusive of any applicable taxes."),
      html: html.replace(conciseAmount, "Amount: £59.00 GBP — inclusive of any applicable taxes."),
    }))
    await refuse((text, html) => ({
      text: text.replace("We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.", "A different scope."),
      html: html.replace("We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.", "A different scope."),
    }))
    await refuse((text, html) => ({
      text: text.replace(replyCase, ""),
      html: html.replace(replyCase, ""),
    }))
    await refuse((text, html) => ({
      text,
      html: html.replace(replyCase, ""),
    }))
    await refuse((text, html) => ({
      text: text.replace("— inclusive of any applicable taxes.", " The total shown is the amount recorded on this quote."),
      html: html.replace("— inclusive of any applicable taxes.", " The total shown is the amount recorded on this quote."),
    }))
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [offered.versionId])).toBe(1)
    expect((await db.query<{ status: string; total: number }>(
      "select q.status, v.total_amount_minor as total from public.quotes q join public.quote_versions v on v.id = q.current_version_id where q.id = $1",
      [offered.id],
    )).rows[0]).toEqual({ status: "OFFERED", total: 9900 })

    const verboseQuote = await offerService("GUIDED_RELAUNCH", { standard: true })
    const verboseRequest = key()
    const verboseAction = deriveQuoteAcceptanceActionId(verboseRequest)
    const verboseRow = await detail(verboseQuote.id)
    const verbose = renderQuotationOffer({
      publicRef: verboseRow.publicRef,
      caseRef: verboseRow.caseReference,
      serviceName: verboseRow.currentVersion.serviceName,
      amountMinor: verboseRow.currentVersion.totalAmountMinor,
      currency: verboseRow.currentVersion.currency,
      paymentModel: verboseRow.currentVersion.paymentModel,
      scope: verboseRow.currentVersion.scope,
      exclusions: verboseRow.currentVersion.exclusions,
      validUntil: verboseRow.currentVersion.validUntil,
      actionUrl: `${origin}/action/${verboseAction}`,
      replyTo: monitoredReply,
    })!
    expect(verbose.text).toContain("We prepare it. You submit it.")
    expect(verbose.text).toContain("Payment: Upfront")
    expect((await queue(verboseQuote.id, {
      subject: verbose.subject, bodyText: verbose.text, bodyHtml: verbose.html,
    }, verboseRequest)).result).toMatchObject({ status: "denied", reason: "snapshot_mismatch" })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [verboseQuote.versionId])).toBe(0)

    const custom = await offerService("GUIDED_RELAUNCH")
    const customQueued = await queue(custom.id)
    expect(customQueued.result.status, JSON.stringify(customQueued.result)).toBe("success")
    expect(customQueued.rendered?.text).toContain("Payment: Upfront")
    expect(customQueued.rendered?.text).toContain("Recover the suspended profile for this location.")
    expect(customQueued.rendered?.text).not.toContain(concisePayment)
    const legacyRequest = key()
    const legacyAction = deriveQuoteAcceptanceActionId(legacyRequest)
    const legacyRendered = renderStoredOffer(await detail(custom.id), `${origin}/action/${legacyAction}`)!
    const legacy = await queue(custom.id, {
      subject: legacyRendered.subject,
      bodyText: legacyRendered.text.replace(replyCase, replyLegacy),
      bodyHtml: legacyRendered.html.replace(replyCase, replyLegacy),
    }, legacyRequest)
    expect(legacy.result, JSON.stringify(legacy.result)).toMatchObject({ status: "denied", reason: "open_action" })
    const legacyQuote = await offerService("GUIDED_RELAUNCH")
    const legacyOnly = key()
    const legacyOnlyAction = deriveQuoteAcceptanceActionId(legacyOnly)
    const legacyBody = renderStoredOffer(await detail(legacyQuote.id), `${origin}/action/${legacyOnlyAction}`)!
    expect((await queue(legacyQuote.id, {
      subject: legacyBody.subject,
      bodyText: legacyBody.text.replace(replyCase, replyLegacy),
      bodyHtml: legacyBody.html.replace(replyCase, replyLegacy),
    }, legacyOnly)).result).toMatchObject({ status: "success", lifecycle: "QUEUED" })

    const reviewAgreement = proposedServiceAgreements.find(item => item.serviceCode === "GUIDED_REVIEW")!
    expect(["confirmed", "replay", "already_confirmed"]).toContain(
      (await rpc("admin_record_owner_paid_service_agreement_approval_v1", [adminToken, key(), reviewAgreement.version, ownerEvidence])).status,
    )
    const review = await offerService("GUIDED_REVIEW", { standard: true })
    const reviewQueued = await queue(review.id)
    expect(reviewQueued.result.status, JSON.stringify(reviewQueued.result)).toBe("success")
    expect(reviewQueued.rendered?.text).toContain("Amount: £59.00 GBP — inclusive of any applicable taxes.")
    expect(reviewQueued.rendered?.text).toContain("Payment: The £59 fee is payable upfront")
    expect(reviewQueued.rendered?.text).not.toContain("We prepare it. You submit it.")
    expect(reviewQueued.rendered?.text).not.toContain(concisePayment)
    expect(reviewQueued.rendered?.html).not.toContain(concisePayment)

    const inclusiveRow = await detail(offered.id)
    const action = randomUUID()
    const inclusiveBody = renderQuotationOffer({
      publicRef: inclusiveRow.publicRef,
      caseRef: inclusiveRow.caseReference,
      serviceName: inclusiveRow.currentVersion.serviceName,
      amountMinor: inclusiveRow.currentVersion.totalAmountMinor,
      currency: inclusiveRow.currentVersion.currency,
      paymentModel: inclusiveRow.currentVersion.paymentModel,
      taxBehaviour: "INCLUSIVE",
      scope: inclusiveRow.currentVersion.scope,
      exclusions: inclusiveRow.currentVersion.exclusions,
      validUntil: inclusiveRow.currentVersion.validUntil,
      actionUrl: `${origin}/action/${action}`,
      replyTo: monitoredReply,
    })!
    const snapshot = (tax: string) => db.query<{ value: string | null }>(
      `select admin_private.quote_offer_snapshot_reason_v1(
        $1,$2,$3,$4,$5::uuid,$6,$7,$8::integer,$9,$10,$11,$12,$13::timestamptz,$14,$15,$16
      ) as value`,
      [
        inclusiveBody.subject, inclusiveBody.text, inclusiveBody.html, origin, action, inclusiveRow.publicRef,
        inclusiveRow.currentVersion.serviceName, inclusiveRow.currentVersion.totalAmountMinor, inclusiveRow.currentVersion.currency,
        inclusiveRow.currentVersion.paymentModel, inclusiveRow.currentVersion.scope, inclusiveRow.currentVersion.exclusions,
        inclusiveRow.currentVersion.validUntil, null, monitoredReply, tax,
      ],
    )
    expect((await snapshot("INCLUSIVE")).rows[0].value).toBeNull()
    expect((await snapshot("NOT_APPLICABLE")).rows[0].value).toBeNull()
    expect((await snapshot("EXCLUSIVE")).rows[0].value).toBe("snapshot_mismatch")

    const unverified = await offerService("GUIDED_RELAUNCH", { standard: true })
    await db.query("delete from public.customer_contact_verifications where customer_id = $1", [customer])
    expect((await queue(unverified.id)).result).toMatchObject({ status: "denied", reason: "contact_unverified" })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [unverified.versionId])).toBe(0)
    await db.query(
      "insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ($1,'email','alex@example.com',$2,'Verified from a live call with the customer.')",
      [customer, admin],
    )

    const revoked = await offerService("GUIDED_RELAUNCH", { standard: true })
    await db.query(
      "update public.business_memberships set status = 'revoked', verified_at = null, verified_by = null where customer_id = $1",
      [customer],
    )
    expect((await queue(revoked.id)).result).toMatchObject({ status: "denied", reason: "authority_unverified" })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [revoked.versionId])).toBe(0)
    await db.query(
      "update public.business_memberships set status = 'verified', verified_at = now(), verified_by = $2, evidence = 'Companies House match discussed on a live call.' where customer_id = $1",
      [customer, admin],
    )

    const expired = await offerService("GUIDED_RELAUNCH", { standard: true })
    await db.exec("alter table public.quote_versions disable trigger user")
    await db.query("update public.quote_versions set valid_until = now() - interval '1 minute' where id = $1", [expired.versionId])
    await db.exec("alter table public.quote_versions enable trigger user")
    expect((await queue(expired.id)).result).toMatchObject({ status: "denied", reason: "quote_expired" })
    expect((await db.query<{ status: string }>("select status from public.quotes where id = $1", [expired.id])).rows[0].status).toBe("OFFERED")
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [expired.versionId])).toBe(0)

    const suppressed = await offerService("GUIDED_RELAUNCH", { standard: true })
    await db.query("insert into admin_private.email_suppressions(address_normalized, reason) values ('alex@example.com', 'SUPPRESSED')")
    expect((await queue(suppressed.id)).result).toMatchObject({ status: "denied", reason: "suppressed" })
    expect(await count("select count(*)::int as n from public.customer_actions where quote_version_id = $1", [suppressed.versionId])).toBe(0)
    await db.query("delete from admin_private.email_suppressions where address_normalized = 'alex@example.com'")
  })
})
