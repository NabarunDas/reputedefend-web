/**
 * Local TELLOYA_ENQUIRY_CAPTURED queue and mocked-provider dispatch.
 * PGlite only. No hosted SQL, Resend, Retell, Twilio, or Stripe.
 */
import { createHash, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { composeTelloyaEnquiryEmail } from "../../../../lib/email/telloya-enquiry"
import { settleDevSendEmailClaim, type DevSendClaim } from "../communications/dev-send"
import { createIdempotentMailProvider } from "../communications/mail"
import { applyChain, preparePlatform } from "../recovery/harness"

const db = new PGlite()
const admin = "c05e0000-0000-4000-8000-000000000005"
const token = "ae".repeat(32)
const reason = "Local enquiry dispatch coverage for TELLOYA-SETUP-05."
const developOrigin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const CUSTOMER = "11111111-1111-4111-8111-111111111115"
const BUSINESS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5"
const LOCATION = "22222222-2222-4222-8222-222222222225"
const PLAN = "33333333-3333-4333-8333-333333333335"
const AGREEMENT = "66666666-6666-4666-8666-666666666665"
const CONDITIONS = "77777777-7777-4777-8777-777777777775"
const SUB = "44444444-4444-4444-8444-444444444445"
const ONBOARDING = "55555555-5555-4555-8555-555555555555"
const NUMBER = "+441632960015"
const AGENT = "agent_ops_mail"
const PERIOD_START = "2026-11-01T00:00:00.000Z"
const PERIOD_END = "2027-01-01T00:00:00.000Z"
const ENDED_AT = "2026-12-05T12:01:30.000Z"
const EMAIL = "ada.enquiry.dispatch@example.test"

type Json = Record<string, unknown> & {
  status?: string
  reason?: string
  outcome?: string
  notificationStatus?: string | null
  communicationId?: string | null
  leadId?: string
  deliveryStatus?: string
  jobType?: string
  leaseToken?: string
}

const signatures: Record<string, string[]> = {
  job_complete_v1: ["p_job", "p_lease"],
  job_fail_v1: ["p_job", "p_lease", "p_error", "p_retryable"],
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
}

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const order = signatures[name] ?? Object.keys(args)
      return rpc<T>(name, order.map(item => args[item] ?? null))
    },
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function event(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    environment: "dev",
    event: "call_analyzed",
    callId: "call_ops_mail_010",
    bodySha256: digest("call_ops_mail_010-analyzed"),
    toNumber: NUMBER,
    agentId: AGENT,
    callScope: "customer_phone",
    durationSeconds: 90,
    disconnectionReason: "user_hangup",
    providerError: false,
    callerName: "Ada Baker",
    callbackNumber: "+447700900123",
    serviceRequested: "Birthday cake",
    jobLocation: "SW1A 1AA",
    callbackWindow: "Tomorrow morning",
    summary: "Caller asked about a birthday cake.",
    incomplete: false,
    callStatus: "completed",
    finalised: true,
    finalisedBy: "analysis",
    createdAt: ENDED_AT,
    endedAt: ENDED_AT,
    enquiryKind: "actionable_enquiry",
    followUpRequested: true,
    captureComplete: true,
    capturedAnswers: { dietary_requirement: "Nut allergy" },
    analysisPending: false,
    ...overrides,
  }
}

async function attachAdmittedCall(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof payload.admissionRef === "string" && payload.admissionRef.length > 0) return payload
  const environment = payload.environment
  const toNumber = payload.toNumber
  const agentId = payload.agentId
  const callId = payload.callId
  if (typeof environment !== "string" || typeof toNumber !== "string" || typeof agentId !== "string" || typeof callId !== "string") {
    return payload
  }
  const existing = await rows<{ admission_ref: string; agent_version: number | null }>(
    `select admission_ref, agent_version from admin_private.commercial_usage_admissions
     where environment = $1 and provider_call_ref = $2`,
    [environment, callId],
  )
  if (existing[0]?.admission_ref) {
    if (typeof existing[0].agent_version === "number" && payload.agentVersion == null) {
      return { ...payload, admissionRef: existing[0].admission_ref, agentVersion: existing[0].agent_version }
    }
    return { ...payload, admissionRef: existing[0].admission_ref }
  }
  const owner = await rows<{
    subscription_id: string
    business_id: string
    location_id: string
    customer_id: string
    period_start: string | null
    period_end: string | null
  }>(
    `select owner.subscription_id::text, owner.business_id::text, owner.location_id::text, owner.customer_id::text,
            sub.current_period_start::text as period_start, sub.current_period_end::text as period_end
     from admin_private.commercial_provider_number_owners owner
     join public.commercial_subscriptions sub on sub.id = owner.subscription_id
     where owner.provider = 'telloya_voice'
       and owner.environment = $1
       and owner.e164 = $2
       and owner.agent_ref = $3`,
    [environment, toNumber, agentId],
  )
  if (owner.length !== 1 || !owner[0].period_start || !owner[0].period_end) return payload
  const admissionRef = `adm_${digest(`admit:${environment}:${callId}`).slice(0, 32)}`
  const pinnedVersion = typeof payload.agentVersion === "number" ? payload.agentVersion : 7
  await db.query(
    `insert into admin_private.commercial_usage_admissions(
      admission_ref, environment, call_scope, provider_call_ref, body_sha256, to_number, agent_ref,
      subscription_id, business_id, location_id, customer_id, period_start, period_end,
      decision, state, reason, included_minutes_snapshot, minutes_rollover_snapshot,
      overage_opt_in_snapshot, agent_version, expires_at
    ) values (
      $1, $2, 'customer_phone', $3, $4, $5, $6,
      $7::uuid, $8::uuid, $9::uuid, $10::uuid, $11::timestamptz, $12::timestamptz,
      'admitted', 'reserved', 'allow_included', 120, false,
      false, $13, now() + interval '30 minutes'
    )`,
    [
      admissionRef, environment, callId, digest(`body:${environment}:${callId}`), toNumber, agentId,
      owner[0].subscription_id, owner[0].business_id, owner[0].location_id, owner[0].customer_id,
      owner[0].period_start, owner[0].period_end, pinnedVersion,
    ],
  )
  return { ...payload, admissionRef, agentVersion: pinnedVersion }
}

async function ingest(payload: Record<string, unknown>): Promise<Json> {
  const admitted = await attachAdmittedCall(payload)
  return rpc<Json>("telloya_operational_ingest_event_v1", [JSON.stringify(admitted)])
}

async function approveEnquiryTemplate() {
  const already = (await rows<{ n: number }>(
    `select count(*)::int as n from admin_private.communication_templates
     where template_key = 'TELLOYA_ENQUIRY_CAPTURED' and status = 'APPROVED'`,
  ))[0].n
  if (already > 0) return
  const draft = (await rows<{ id: string; record_version: number }>(
    `select id, record_version from admin_private.communication_templates
     where template_key = 'TELLOYA_ENQUIRY_CAPTURED' and status = 'DRAFT' order by version desc limit 1`,
  ))[0]
  expect(draft).toBeTruthy()
  await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [token])
  expect(await rpc<Json>("admin_settings_command_v1", [
    token, randomUUID(), "approve_template_draft", { id: draft.id }, draft.record_version,
  ])).toMatchObject({ status: "success" })
}

async function provisionOfferAllowlist(email: string, customerId: string) {
  const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
  await db.query(
    `insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'disposable')`,
    [grantRef, customerId, email],
  )
  expect(await rpc<Record<string, unknown>>("telloya_offer_mail_test_recipient_provision_v1", [
    grantRef, randomUUID(), customerId, email, "disposable",
  ])).toMatchObject({ status: "success", enabled: true })
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values ('${admin}', 'admin@profilerelaunch.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${CUSTOMER}', 'Ada Enquiry', '${EMAIL}');
    insert into public.businesses(id, display_name) values ('${BUSINESS}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${LOCATION}', '${BUSINESS}', 'GB', 'High Street');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${CUSTOMER}', '${BUSINESS}', 'verified', now(), '${CUSTOMER}', '${reason}');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
      on conflict (code) do nothing;
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values (
      '${PLAN}', 'TELLOYA', 1, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-OPS-MAIL'
    );
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${PLAN}', 'TELLOYA', 1, 'LOCATION');
    update public.plan_versions
      set status = 'APPROVED', approved_by = '${CUSTOMER}', approved_at = now()
      where id = '${PLAN}';
    insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values (
      '${SUB}', 'VC-26-MA2L32', '${CUSTOMER}', '${BUSINESS}', 'VOICE', '${PLAN}', 'BILLABLE', 'DRAFT',
      4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPS-MAIL'
    );
    insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
      values ('${SUB}', 'TELLOYA', 1, 1);
    update public.commercial_subscriptions
      set state = 'ACCEPTED', current_period_start = '${PERIOD_START}', current_period_end = '${PERIOD_END}'
      where id = '${SUB}';
    insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      '${AGREEMENT}', 'TELLOYA', 'TELLOYA-OPS-MAIL', 'Telloya service agreement',
      'This agreement covers the named Telloya service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'TELLOYA', 'TELLOYA-OPS-MAIL', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
      ),
      '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
      'APPROVED', '${CUSTOMER}', now()
    );
    insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      '${CONDITIONS}', '${PLAN}', 'BASIC', 'Basic', 120, false, 4900, null, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, null, 25),
      'APPROVED', '${CUSTOMER}', now()
    );
    insert into public.commercial_offer_acceptances(
      request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
      agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
      agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
      cadence, subscription_record_version, recurring_consent_at,
      plan_tier, included_minutes, minutes_rollover, base_amount_minor,
      guard_included, guard_quantity, overage_permitted, overage_rate_minor, overage_opt_in,
      overage_cap_minor, overage_consent_at, conditions_id, conditions_record_version,
      confirmations, email_snapshot, actor_customer_id, auth_user_id
    )
    select
      '88888888-8888-4888-8888-888888888885'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
      '${AGREEMENT}', agreement.version_ref, agreement.content_hash, agreement.title,
      agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
      sub.cadence_snapshot, sub.record_version, now(),
      'Basic', 120, false, 4900,
      false, 0, true, 25, false,
      null, null, '${CONDITIONS}', conditions.record_version,
      '{"business_authority":true}'::jsonb, '${EMAIL}', sub.customer_id, '${CUSTOMER}'
    from public.commercial_subscriptions sub
    join public.commercial_agreement_versions agreement on agreement.id = '${AGREEMENT}'
    join public.commercial_plan_conditions conditions on conditions.id = '${CONDITIONS}'
    where sub.id = '${SUB}';
    insert into admin_private.commercial_provider_number_owners (
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values (
      'telloya_voice', '${NUMBER}', 'dev', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', '${SUB}', '${AGENT}'
    );
    insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values (
      '${ONBOARDING}', '${CUSTOMER}', '${BUSINESS}', '${EMAIL}', 'TELLOYA', 'VOICE', 'READY', '${SUB}'
    );
    insert into admin_private.commercial_setup_preference_reviews(
      subscription_id, customer_id, business_id, onboarding_request_id, review_version, record_version,
      status, questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
      answers, completeness, confirmed_at, confirmed_by_customer_id
    ) values (
      '${SUB}', '${CUSTOMER}', '${BUSINESS}', '${ONBOARDING}', 1, 1, 'confirmed', 1, 1, 1,
      jsonb_build_object(
        'notifications', jsonb_build_object(
          'primaryRecipientEmail', '${EMAIL}',
          'deliveryMethods', jsonb_build_array('email')
        )
      ),
      jsonb_build_object('blocking', '[]'::jsonb, 'incomplete', '[]'::jsonb, 'optional', '[]'::jsonb, 'publishable', true),
      now(), '${CUSTOMER}'
    );
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${CUSTOMER}', 'email', '${EMAIL}', '${admin}', '${reason}');
    insert into admin_private.telloya_approved_extraction_fields(
      location_id, subscription_id, field_key, field_label
    ) values ('${LOCATION}', '${SUB}', 'dietary_requirement', 'Dietary requirement');
  `)
}, 180_000)

afterAll(async () => {
  await db.close()
})

describe("Telloya enquiry approved-template dispatch", () => {
  it("queues a communication, dispatches with a mocked provider, and recovers a duplicate webhook", async () => {
    await approveEnquiryTemplate()
    await provisionOfferAllowlist(EMAIL, CUSTOMER)

    const analysed = await ingest(event())
    expect(analysed).toMatchObject({
      outcome: "accepted",
      notificationStatus: "pending",
    })
    expect(analysed.communicationId ?? null).toBeNull()

    const context = await rpc<Json>("telloya_enquiry_mail_context_v1", [analysed.leadId])
    expect(context.status).toBe("ready")
    expect(context.additionalAnswers).toEqual([
      { key: "dietary_requirement", label: "Dietary requirement", value: "Nut allergy" },
    ])
    const enquirySelector = String(context.enquirySelector)
    const composed = composeTelloyaEnquiryEmail({
      businessName: String(context.businessName),
      locationName: typeof context.locationName === "string" ? context.locationName : null,
      callTimeLabel: String(context.callTimeLabel),
      callerName: typeof context.callerName === "string" ? context.callerName : null,
      callbackNumber: typeof context.callbackNumber === "string" ? context.callbackNumber : null,
      serviceRequested: typeof context.serviceRequested === "string" ? context.serviceRequested : null,
      jobLocation: typeof context.jobLocation === "string" ? context.jobLocation : null,
      callbackWindow: typeof context.callbackWindow === "string" ? context.callbackWindow : null,
      summary: String(context.summary),
      followUpRequested: context.followUpRequested === true,
      incomplete: context.incomplete === true,
      enquiryHref: `${developOrigin}/portal/telloya/enquiries/${enquirySelector}`,
      additionalAnswers: [{ label: "Dietary requirement", value: "Nut allergy" }],
    })
    expect(composed).not.toBeNull()
    expect(composed?.html).toContain("Dietary requirement")
    expect(composed?.html).toContain("Nut allergy")

    const queued = await rpc<Json>("telloya_enquiry_queue_mail_v1", [
      analysed.leadId, developOrigin, composed!.subject, composed!.text, composed!.html,
    ])
    expect(queued).toMatchObject({ status: "queued", deliveryStatus: "NONE" })
    const communicationId = String(queued.communicationId)
    const intent = (await rows<{ status: string; communication_id: string }>(
      "select status, communication_id::text from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0]
    expect(intent).toEqual({ status: "queued", communication_id: communicationId })

    const replay = await rpc<Json>("telloya_enquiry_queue_mail_v1", [
      analysed.leadId, developOrigin, composed!.subject, composed!.text, composed!.html,
    ])
    expect(replay).toMatchObject({ status: "replay", communicationId })

    const claimed = await rpc<Json>("dev_mail_dispatch_claim_telloya_enquiry_v1", [communicationId, developOrigin])
    expect(claimed).toMatchObject({ status: "success", jobType: "SEND_EMAIL" })
    const provider = createIdempotentMailProvider()
    expect(await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed as DevSendClaim,
      provider,
    })).toBe("succeeded")
    expect(provider.effects).toBe(1)
    expect(provider.payloads[0]?.to).toBe(EMAIL)
    expect(provider.payloads[0]?.text).toContain(enquirySelector)
    const accepted = (await rows<{ delivery_status: string }>(
      "select delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0]
    expect(accepted.delivery_status).toBe("PROVIDER_ACCEPTED")
    const intentAccepted = (await rows<{ status: string }>(
      "select status from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0]
    expect(intentAccepted.status).toBe("accepted")

    const acceptedRow = (await rows<{ provider_message_id: string }>(
      "select provider_message_id from public.communications where id = $1",
      [communicationId],
    ))[0]
    const deliveredAt = "2026-12-05T12:10:00.000Z"
    expect(await rpc<Json>("communication_apply_provider_event_v1", [
      "resend",
      "evt_enquiry_delivered",
      "email.delivered",
      acceptedRow.provider_message_id,
      deliveredAt,
    ])).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(await rpc<Json>("communication_apply_provider_event_v1", [
      "resend",
      "evt_enquiry_delivered",
      "email.delivered",
      acceptedRow.provider_message_id,
      deliveredAt,
    ])).toMatchObject({ duplicate: true })
    expect((await rows<{ delivery_status: string }>(
      "select delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0].delivery_status).toBe("DELIVERED")
    expect((await rows<{ status: string }>(
      "select status from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0].status).toBe("delivered")

    const duplicate = await ingest(event())
    expect(duplicate).toMatchObject({
      outcome: "duplicate",
      communicationId,
      notificationStatus: "delivered",
    })
  })

  it("keeps the enquiry and retries after a failed provider attempt", async () => {
    await approveEnquiryTemplate()
    const analysed = await ingest(event({
      callId: "call_ops_mail_retry",
      bodySha256: digest("call_ops_mail_retry-analyzed"),
    }))
    expect(analysed.notificationStatus).toBe("pending")
    const context = await rpc<Json>("telloya_enquiry_mail_context_v1", [analysed.leadId])
    const composed = composeTelloyaEnquiryEmail({
      businessName: String(context.businessName),
      locationName: typeof context.locationName === "string" ? context.locationName : null,
      callTimeLabel: String(context.callTimeLabel),
      callerName: null,
      callbackNumber: null,
      serviceRequested: null,
      jobLocation: null,
      callbackWindow: null,
      summary: String(context.summary),
      followUpRequested: null,
      incomplete: true,
      enquiryHref: `${developOrigin}/portal/telloya/enquiries/${String(context.enquirySelector)}`,
    })
    const queued = await rpc<Json>("telloya_enquiry_queue_mail_v1", [
      analysed.leadId, developOrigin, composed!.subject, composed!.text, composed!.html,
    ])
    const communicationId = String(queued.communicationId)
    const claimed = await rpc<Json>("dev_mail_dispatch_claim_telloya_enquiry_v1", [communicationId, developOrigin])
    expect(await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed as DevSendClaim,
      provider: {
        async send() {
          return { ok: false, retryable: true, error: "provider_unavailable" }
        },
      },
    })).toBe("retry")
    const lead = (await rows<{ caller_name: string; enquiry_kind: string }>(
      "select caller_name, enquiry_kind from public.telloya_voice_leads where provider_call_ref = 'call_ops_mail_retry'",
    ))[0]
    expect(lead).toMatchObject({ caller_name: "Ada Baker", enquiry_kind: "actionable_enquiry" })
    expect((await rows<{ status: string }>(
      "select status from admin_private.jobs where id = $1",
      [(claimed as DevSendClaim).jobId],
    ))[0].status).toBe("RETRY")
    expect((await rows<{ status: string }>(
      "select status from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0].status).toBe("queued")
    expect(await rpc<Json>("dev_mail_dispatch_claim_telloya_enquiry_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "acceptance_unknown",
    })
    await db.query(
      "update admin_private.jobs set scheduled_at = now() where id = $1 and status = 'RETRY'",
      [(claimed as DevSendClaim).jobId],
    )
    const retryClaim = await rpc<Json>("dev_mail_dispatch_claim_telloya_enquiry_v1", [communicationId, developOrigin])
    expect(retryClaim.status).toBe("success")
    expect(await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: retryClaim as DevSendClaim,
      provider: createIdempotentMailProvider(),
    })).toBe("succeeded")
    expect((await rows<{ delivery_status: string }>(
      "select delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0].delivery_status).toBe("PROVIDER_ACCEPTED")
    expect((await rows<{ status: string }>(
      "select status from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0].status).toBe("accepted")
  })

  it("recovers a pending enquiry communication from the worker start list without a duplicate webhook", async () => {
    await approveEnquiryTemplate()
    await provisionOfferAllowlist(EMAIL, CUSTOMER)
    const analysed = await ingest(event({
      callId: "call_ops_mail_recover",
      bodySha256: digest("call_ops_mail_recover-analyzed"),
    }))
    expect(analysed).toMatchObject({
      outcome: "accepted",
      notificationStatus: "pending",
    })
    expect(analysed.communicationId ?? null).toBeNull()
    const listed = await rpc<Json>("telloya_enquiry_list_pending_mail_v1", [])
    expect(listed.status).toBe("ready")
    const pendingLeads = listed.leads as Array<{ leadId?: string; environment?: string }>
    expect(pendingLeads.some(entry => entry.leadId === analysed.leadId && entry.environment === "dev")).toBe(true)
    const context = await rpc<Json>("telloya_enquiry_mail_context_v1", [analysed.leadId])
    expect(context.status).toBe("ready")
    const composed = composeTelloyaEnquiryEmail({
      businessName: String(context.businessName),
      locationName: typeof context.locationName === "string" ? context.locationName : null,
      callTimeLabel: String(context.callTimeLabel),
      callerName: typeof context.callerName === "string" ? context.callerName : null,
      callbackNumber: typeof context.callbackNumber === "string" ? context.callbackNumber : null,
      serviceRequested: typeof context.serviceRequested === "string" ? context.serviceRequested : null,
      jobLocation: typeof context.jobLocation === "string" ? context.jobLocation : null,
      callbackWindow: typeof context.callbackWindow === "string" ? context.callbackWindow : null,
      summary: String(context.summary),
      followUpRequested: context.followUpRequested === true,
      incomplete: context.incomplete === true,
      enquiryHref: `${developOrigin}/portal/telloya/enquiries/${String(context.enquirySelector)}`,
      additionalAnswers: [{ label: "Dietary requirement", value: "Nut allergy" }],
    })
    expect(composed).not.toBeNull()
    const queued = await rpc<Json>("telloya_enquiry_queue_mail_v1", [
      analysed.leadId, developOrigin, composed!.subject, composed!.text, composed!.html,
    ])
    expect(queued).toMatchObject({ status: "queued", deliveryStatus: "NONE" })
    expect(typeof queued.communicationId).toBe("string")
    const listedAfter = await rpc<Json>("telloya_enquiry_list_pending_mail_v1", [])
    const remaining = listedAfter.leads as Array<{ leadId?: string }>
    expect(remaining.some(entry => entry.leadId === analysed.leadId)).toBe(false)
  })

  it("skips an unverified recipient without inserting a communication", async () => {
    await approveEnquiryTemplate()
    await db.query("delete from public.customer_contact_verifications where customer_id = $1", [CUSTOMER])
    const analysed = await ingest(event({
      callId: "call_ops_mail_unverified",
      bodySha256: digest("call_ops_mail_unverified-analyzed"),
    }))
    expect(analysed).toMatchObject({
      outcome: "accepted",
      notificationStatus: "skipped_unverified",
    })
    expect(analysed.communicationId ?? null).toBeNull()
    await db.query(
      `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
       values ($1, 'email', $2, $3, $4)`,
      [CUSTOMER, EMAIL, admin, reason],
    )
  })
})
