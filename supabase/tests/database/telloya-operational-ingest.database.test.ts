/**
 * Local operational ingest. Disposable PGlite only. No hosted SQL, Retell,
 * Twilio, Stripe, or email dispatch.
 */
import { createHash } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { applyChain, preparePlatform } from "../../../apps/admin/lib/recovery/harness"

const db = new PGlite()
const CUSTOMER = "11111111-1111-4111-8111-111111111111"
const CUSTOMER_B = "11111111-1111-4111-8111-111111111112"
const BUSINESS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const LOCATION = "22222222-2222-4222-8222-222222222222"
const BUSINESS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2"
const LOCATION_B = "22222222-2222-4222-8222-222222222223"
const PLAN = "33333333-3333-4333-8333-333333333331"
const AGREEMENT = "66666666-6666-4666-8666-666666666661"
const CONDITIONS = "77777777-7777-4777-8777-777777777771"
const SUB_A = "44444444-4444-4444-8444-444444444441"
const SUB_B = "44444444-4444-4444-8444-444444444442"
const NUMBER_A = "+441632960010"
const NUMBER_B = "+441632960011"
const AGENT = "agent_ops_a"
const AGENT_B = "agent_ops_b"
const PERIOD_START = "2026-11-01T00:00:00.000Z"
const PERIOD_END = "2027-01-01T00:00:00.000Z"
const ENDED_AT = "2026-12-05T12:01:30.000Z"
const TRANSCRIPT = "TRANSCRIPT_SENTINEL_not_a_real_call"

type Ingest = {
  outcome: string
  notificationStatus?: string | null
  usageStatus?: string | null
  leadId?: string
  callScope?: string
  communicationId?: string | null
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function event(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    environment: "dev",
    event: "call_analyzed",
    callId: "call_ops_010",
    bodySha256: digest("call_ops_010-analyzed"),
    toNumber: NUMBER_A,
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
    capturedAnswers: { preferred_time: "Tomorrow morning" },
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
  const openWindow = await rows<{ n: number }>(
    `select count(*)::int as n from admin_private.commercial_telephone_test_sessions
     where environment = $1 and allocated_e164 = $2 and status = 'open' and expires_at > now()`,
    [environment, toNumber],
  )
  if ((openWindow[0]?.n ?? 0) > 0) return payload
  const agentTest = await rows<{ n: number }>(
    "select count(*)::int as n from admin_private.commercial_agent_test_bindings where provider_call_id = $1",
    [callId],
  )
  if ((agentTest[0]?.n ?? 0) > 0) return payload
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

async function ingest(payload: Record<string, unknown>): Promise<Ingest> {
  const admitted = await attachAdmittedCall(payload)
  const result = (await rows<{ result: Ingest }>(
    "select public.telloya_operational_ingest_event_v1($1::jsonb) as result",
    [JSON.stringify(admitted)],
  ))[0]?.result
  if (!result) throw new Error("ingest returned no row")
  return result
}

async function billedCustomerPhone(callId: string): Promise<number> {
  return (await rows<{ n: number }>(
    "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = $1 and call_scope = 'customer_phone'",
    [callId],
  ))[0]?.n ?? 0
}

async function insertTelephoneTest(options: {
  callId?: string
  sessionRef: string
  window: "open" | "past"
  bind: boolean
  customer?: string
  business?: string
  location?: string
  subscription?: string
  agent?: string
}): Promise<{ intentId: string }> {
  const starts = options.window === "open" ? "now() - interval '5 minutes'" : "now() - interval '2 hours'"
  const ends = options.window === "open" ? "now() + interval '1 hour'" : "now() - interval '1 hour'"
  const created = options.window === "open" ? "now() - interval '1 minute'" : "now() - interval '90 minutes'"
  const bound = options.window === "open" ? "now() - interval '30 seconds'" : "now() - interval '90 minutes'"
  const intent = (await rows<{ id: string }>(
    `insert into admin_private.commercial_agent_test_intents(
      subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id,
      configuration_id, configuration_version, agent_ref, provider_revision, environment,
      window_starts_at, window_ends_at, test_session_ref, created_at
    ) values (
      $1, $2, $3, gen_random_uuid(), $4, $2, gen_random_uuid(), 1, $5, 'rev-ops',
      'dev', ${starts}, ${ends}, $6, ${created}
    ) returning id`,
    [
      options.subscription ?? SUB_A,
      options.customer ?? CUSTOMER,
      options.business ?? BUSINESS,
      options.location ?? LOCATION,
      options.agent ?? AGENT,
      options.sessionRef,
    ],
  ))[0]
  if (options.bind && options.callId) {
    await db.query(
      `insert into admin_private.commercial_agent_test_bindings(intent_id, provider_call_id, bound_at)
       values ($1, $2, ${bound})`,
      [intent.id, options.callId],
    )
  }
  return { intentId: intent.id }
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into public.customers(id, full_name, email) values
      ('${CUSTOMER}', 'Ada Usage', 'ada.ops@example.com'),
      ('${CUSTOMER_B}', 'Bea Usage', 'bea.ops@example.com');
    insert into public.businesses(id, display_name) values
      ('${BUSINESS}', 'Harbour Bakery'),
      ('${BUSINESS_B}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${LOCATION}', '${BUSINESS}', 'GB', 'High Street'),
      ('${LOCATION_B}', '${BUSINESS_B}', 'GB', 'Other Street');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${CUSTOMER}', '${BUSINESS}', 'verified', now(), '${CUSTOMER}', 'Local operational fixture membership.'),
      ('${CUSTOMER_B}', '${BUSINESS_B}', 'verified', now(), '${CUSTOMER_B}', 'Local operational fixture membership B.');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT');
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values (
      '${PLAN}', 'TELLOYA', 1, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-OPS'
    );
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${PLAN}', 'TELLOYA', 1, 'LOCATION');
    update public.plan_versions
      set status = 'APPROVED', approved_by = '${CUSTOMER}', approved_at = now()
      where id = '${PLAN}';
    insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values
      ('${SUB_A}', 'VC-26-NPSTST', '${CUSTOMER}', '${BUSINESS}', 'VOICE', '${PLAN}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPS'),
      ('${SUB_B}', 'VC-26-NPSB22', '${CUSTOMER_B}', '${BUSINESS_B}', 'VOICE', '${PLAN}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPS');
    insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot) values
      ('${SUB_A}', 'TELLOYA', 1, 1),
      ('${SUB_B}', 'TELLOYA', 1, 1);
    update public.commercial_subscriptions
      set state = 'ACCEPTED', current_period_start = '${PERIOD_START}', current_period_end = '${PERIOD_END}'
      where id in ('${SUB_A}', '${SUB_B}');
    insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      '${AGREEMENT}', 'TELLOYA', 'TELLOYA-OPS', 'Telloya service agreement',
      'This agreement covers the named Telloya service for the selected locations only.',
      'Cancel in writing before the next billing date.',
      admin_private.commercial_agreement_hash_v1(
        'TELLOYA', 'TELLOYA-OPS', 'Telloya service agreement',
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
      '88888888-8888-4888-8888-888888888881'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
      '${AGREEMENT}', agreement.version_ref, agreement.content_hash, agreement.title,
      agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
      sub.cadence_snapshot, sub.record_version, now(),
      'Basic', 120, false, 4900,
      false, 0, true, 25, false,
      null, null, '${CONDITIONS}', conditions.record_version,
      '{"business_authority":true}'::jsonb, 'ada.ops@example.com', sub.customer_id, '${CUSTOMER}'
    from public.commercial_subscriptions sub
    join public.commercial_agreement_versions agreement on agreement.id = '${AGREEMENT}'
    join public.commercial_plan_conditions conditions on conditions.id = '${CONDITIONS}'
    where sub.id = '${SUB_A}';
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
      '88888888-8888-4888-8888-888888888882'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
      '${AGREEMENT}', agreement.version_ref, agreement.content_hash, agreement.title,
      agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
      sub.cadence_snapshot, sub.record_version, now(),
      'Basic', 120, false, 4900,
      false, 0, true, 25, false,
      null, null, '${CONDITIONS}', conditions.record_version,
      '{"business_authority":true}'::jsonb, 'bea.ops@example.com', sub.customer_id, '${CUSTOMER_B}'
    from public.commercial_subscriptions sub
    join public.commercial_agreement_versions agreement on agreement.id = '${AGREEMENT}'
    join public.commercial_plan_conditions conditions on conditions.id = '${CONDITIONS}'
    where sub.id = '${SUB_B}';
    insert into admin_private.commercial_provider_number_owners (
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values
      ('telloya_voice', '${NUMBER_A}', 'dev', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', '${SUB_A}', '${AGENT}'),
      ('telloya_voice', '${NUMBER_B}', 'dev', '${CUSTOMER_B}', '${BUSINESS_B}', '${LOCATION_B}', '${SUB_B}', '${AGENT_B}');
  `)
}, 180000)

afterAll(async () => { await db.close() })

describe("Telloya operational ingest", () => {
  it("persists an ended then analysed customer call, records usage, and queues a draft-template skip", async () => {
    const started = await ingest(event({
      event: "call_started",
      callId: "call_ops_010",
      bodySha256: digest("call_ops_010-started"),
      durationSeconds: null,
      endedAt: null,
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      followUpRequested: null,
      captureComplete: null,
      capturedAnswers: {},
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Call in progress.",
    }))
    expect(started.outcome).toBe("accepted")

    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_010",
      bodySha256: digest("call_ops_010-ended"),
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Awaiting analysis.",
      capturedAnswers: {},
    }))
    expect(ended.outcome).toBe("accepted")
    expect(ended.usageStatus).toBe("accepted")

    const analysed = await ingest(event())
    expect(analysed).toMatchObject({
      outcome: "accepted",
      notificationStatus: "skipped_draft_template",
      callScope: "customer_phone",
    })
    expect(await ingest(event())).toMatchObject({ outcome: "duplicate", notificationStatus: "skipped_draft_template" })

    const lead = (await rows<{
      caller_name: string
      callback_number: string
      enquiry_kind: string
      follow_up_requested: boolean
      call_scope: string
      summary: string
    }>("select caller_name, callback_number, enquiry_kind, follow_up_requested, call_scope, summary from public.telloya_voice_leads where provider_call_ref = 'call_ops_010'"))[0]
    expect(lead).toMatchObject({
      caller_name: "Ada Baker",
      callback_number: "+447700900123",
      enquiry_kind: "actionable_enquiry",
      follow_up_requested: true,
      call_scope: "customer_phone",
    })
    expect(lead.summary).not.toContain(TRANSCRIPT)

    const usage = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_010' and call_scope = 'customer_phone' and subscription_id = $1",
      [SUB_A],
    )
    expect(usage).toEqual([{ n: 1 }])

    const intent = (await rows<{ status: string }>(
      "select status from admin_private.telloya_enquiry_notification_intents where lead_id = $1",
      [analysed.leadId],
    ))[0]
    expect(intent.status).toBe("skipped_draft_template")

    const stored = JSON.stringify(await rows("select * from public.telloya_voice_leads where provider_call_ref = 'call_ops_010'"))
    expect(stored).not.toMatch(/TRANSCRIPT_SENTINEL|recording_url/)
  })

  it("keeps a missing-analysis ended call and does not invent an enquiry", async () => {
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_011",
      bodySha256: digest("call_ops_011-ended"),
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Awaiting analysis.",
      capturedAnswers: {},
      callerName: null,
      callbackNumber: null,
      serviceRequested: null,
    }))
    expect(ended.outcome).toBe("accepted")
    const lead = (await rows<{ enquiry_kind: string | null; analysis_pending: boolean; summary: string }>(
      "select enquiry_kind, analysis_pending, summary from public.telloya_voice_leads where provider_call_ref = 'call_ops_011'",
    ))[0]
    expect(lead.analysis_pending).toBe(true)
    expect(lead.enquiry_kind).toBeNull()
    expect(lead.summary).toBe("Awaiting analysis.")
  })

  it("ignores an unknown number instead of trusting payload tenant ids", async () => {
    const result = await ingest(event({
      callId: "call_ops_012",
      bodySha256: digest("call_ops_012-unknown"),
      toNumber: "+441632960099",
    }))
    expect(result.outcome).toBe("unknown_binding")
    expect(await rows<{ n: number }>("select count(*)::int as n from public.telloya_voice_leads where provider_call_ref = 'call_ops_012'")).toEqual([{ n: 0 }])
  })

  it("separates a production-lane event from the DEV binding", async () => {
    const result = await ingest(event({
      environment: "production",
      callId: "call_ops_013",
      bodySha256: digest("call_ops_013-prod"),
    }))
    expect(result.outcome).toBe("unknown_binding")
  })

  it("excludes an admin web QA call from customer usage seconds", async () => {
    const result = await ingest(event({
      event: "call_ended",
      callId: "call_ops_web",
      bodySha256: digest("call_ops_web-ended"),
      toNumber: null,
      callScope: "admin_web_qa",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
    }))
    expect(result.outcome).toBe("accepted")
    expect(result.callScope).toBe("admin_web_qa")
    const billed = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_web' and call_scope = 'customer_phone'",
    )
    expect(billed).toEqual([{ n: 0 }])
  })

  it("does not classify an information call as an actionable enquiry notification", async () => {
    const result = await ingest(event({
      callId: "call_ops_info",
      bodySha256: digest("call_ops_info-analyzed"),
      enquiryKind: "information",
      callbackNumber: null,
      serviceRequested: null,
      incomplete: true,
      callStatus: "completed",
      followUpRequested: false,
      capturedAnswers: {},
    }))
    expect(result.outcome).toBe("accepted")
    expect(result.notificationStatus).toBe("skipped_not_actionable")
  })

  it("does not notify an information-only call merely because a callback number exists", async () => {
    const result = await ingest(event({
      callId: "call_ops_info_callback",
      bodySha256: digest("call_ops_info_callback-analyzed"),
      enquiryKind: "information",
      callbackNumber: "+447700900999",
      serviceRequested: null,
      followUpRequested: false,
      capturedAnswers: {},
    }))
    expect(result.outcome).toBe("accepted")
    expect(result.notificationStatus).toBe("skipped_not_actionable")
    expect(result.communicationId ?? null).toBeNull()
  })

  it("discards unapproved extra extraction fields and persists none when none are configured", async () => {
    const result = await ingest(event({
      callId: "call_ops_unapproved_fields",
      bodySha256: digest("call_ops_unapproved_fields-analyzed"),
      capturedAnswers: {
        national_insurance: "QQ123456C",
        preferred_time: "Tomorrow morning",
        credit_card: "4111111111111111",
      },
    }))
    expect(result.outcome).toBe("accepted")
    const stored = (await rows<{ captured_answers: Record<string, string> }>(
      "select captured_answers from public.telloya_voice_leads where provider_call_ref = 'call_ops_unapproved_fields'",
    ))[0]
    expect(stored.captured_answers).toEqual({})
  })

  it("persists only approved additional extraction fields with the configured labels", async () => {
    await db.query(
      `insert into admin_private.telloya_approved_extraction_fields(
        location_id, subscription_id, field_key, field_label
      ) values ($1, $2, 'dietary_requirement', 'Dietary requirement')`,
      [LOCATION, SUB_A],
    )
    const result = await ingest(event({
      callId: "call_ops_approved_fields",
      bodySha256: digest("call_ops_approved_fields-analyzed"),
      capturedAnswers: {
        dietary_requirement: "Nut allergy",
        national_insurance: "QQ123456C",
      },
    }))
    expect(result.outcome).toBe("accepted")
    const stored = (await rows<{ captured_answers: Record<string, string> }>(
      "select captured_answers from public.telloya_voice_leads where provider_call_ref = 'call_ops_approved_fields'",
    ))[0]
    expect(stored.captured_answers).toEqual({ dietary_requirement: "Nut allergy" })
  })

  it("ignores caller-supplied callScope on a telephone call", async () => {
    const result = await ingest(event({
      event: "call_ended",
      callId: "call_ops_scope_spoof",
      bodySha256: digest("call_ops_scope_spoof-ended"),
      callScope: "admin_web_qa",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(result).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    const billed = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_scope_spoof' and call_scope = 'customer_phone'",
    )
    expect(billed).toEqual([{ n: 1 }])
  })

  it("classifies a controlled telephone test from server-side intent, not payload metadata", async () => {
    await insertTelephoneTest({
      callId: "call_ops_phone_test",
      sessionRef: "TS-26-0A1B2C3D",
      window: "past",
      bind: true,
    })
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_phone_test",
      bodySha256: digest("call_ops_phone_test-ended"),
      callScope: "customer_phone",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(ended).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    expect(await billedCustomerPhone("call_ops_phone_test")).toBe(0)
    const analysed = await ingest(event({
      callId: "call_ops_phone_test",
      bodySha256: digest("call_ops_phone_test-analyzed"),
      callScope: "customer_phone",
    }))
    expect(analysed).toMatchObject({
      outcome: "accepted",
      callScope: "controlled_telephone_test",
      notificationStatus: "skipped_draft_template",
    })
    expect(analysed.communicationId ?? null).toBeNull()
  })

  it("keeps a bound telephone test classified after the intent window expires, including delayed analysis", async () => {
    await insertTelephoneTest({
      callId: "call_ops_test_expiry",
      sessionRef: "TS-26-0A1B2C3E",
      window: "past",
      bind: true,
    })
    const started = await ingest(event({
      event: "call_started",
      callId: "call_ops_test_expiry",
      bodySha256: digest("call_ops_test_expiry-started"),
      durationSeconds: null,
      endedAt: null,
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      followUpRequested: null,
      captureComplete: null,
      capturedAnswers: {},
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Call in progress.",
    }))
    expect(started).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_test_expiry",
      bodySha256: digest("call_ops_test_expiry-ended"),
      callScope: "customer_phone",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(ended).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    expect(await billedCustomerPhone("call_ops_test_expiry")).toBe(0)
    await db.query(
      "update public.telloya_voice_leads set updated_at = pg_catalog.now() - interval '20 minutes' where provider_call_ref = 'call_ops_test_expiry'",
    )
    const delayed = await ingest(event({
      callId: "call_ops_test_expiry",
      bodySha256: digest("call_ops_test_expiry-analyzed"),
      callScope: "customer_phone",
    }))
    expect(delayed).toMatchObject({
      outcome: "accepted",
      callScope: "controlled_telephone_test",
      notificationStatus: "skipped_draft_template",
    })
    expect(delayed.communicationId ?? null).toBeNull()
    expect(await billedCustomerPhone("call_ops_test_expiry")).toBe(0)
    const lead = (await rows<{ call_scope: string }>(
      "select call_scope from public.telloya_voice_leads where provider_call_ref = 'call_ops_test_expiry'",
    ))[0]
    expect(lead.call_scope).toBe("controlled_telephone_test")
  })

  it("does not classify an unbound call as a test merely because a test window is open", async () => {
    await insertTelephoneTest({
      sessionRef: "TS-26-0A1B2C3F",
      window: "open",
      bind: false,
    })
    const started = await ingest(event({
      event: "call_started",
      callId: "call_ops_open_window",
      bodySha256: digest("call_ops_open_window-started"),
      durationSeconds: null,
      endedAt: null,
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      capturedAnswers: {},
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Call in progress.",
    }))
    expect(started).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_open_window",
      bodySha256: digest("call_ops_open_window-ended"),
      callScope: "controlled_telephone_test",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(ended).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    expect(await billedCustomerPhone("call_ops_open_window")).toBe(1)
  })

  it("keeps a concurrent genuine customer call billed while a bound test call is not", async () => {
    await insertTelephoneTest({
      callId: "call_ops_concurrent_test",
      sessionRef: "TS-26-0A1B2C40",
      window: "open",
      bind: true,
    })
    const testEnded = await ingest(event({
      event: "call_ended",
      callId: "call_ops_concurrent_test",
      bodySha256: digest("call_ops_concurrent_test-ended"),
      callScope: "customer_phone",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(testEnded).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    const liveEnded = await ingest(event({
      event: "call_ended",
      callId: "call_ops_concurrent_live",
      bodySha256: digest("call_ops_concurrent_live-ended"),
      callScope: "controlled_telephone_test",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(liveEnded).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    expect(await billedCustomerPhone("call_ops_concurrent_test")).toBe(0)
    expect(await billedCustomerPhone("call_ops_concurrent_live")).toBe(1)
    const testAnalysed = await ingest(event({
      callId: "call_ops_concurrent_test",
      bodySha256: digest("call_ops_concurrent_test-analyzed"),
    }))
    expect(testAnalysed).toMatchObject({
      outcome: "accepted",
      callScope: "controlled_telephone_test",
      notificationStatus: "skipped_draft_template",
    })
    const liveAnalysed = await ingest(event({
      callId: "call_ops_concurrent_live",
      bodySha256: digest("call_ops_concurrent_live-analyzed"),
    }))
    expect(liveAnalysed).toMatchObject({
      outcome: "accepted",
      callScope: "customer_phone",
      notificationStatus: "skipped_draft_template",
    })
  })

  it("populates only the owning customer and rejects mixed agent and number pairs", async () => {
    const ownersBefore = await rows<{ e164: string; customer_id: string; agent_ref: string }>(
      "select e164, customer_id::text, agent_ref from admin_private.commercial_provider_number_owners order by e164",
    )
    const customerA = await ingest(event({
      event: "call_ended",
      callId: "call_ops_owner_a",
      bodySha256: digest("call_ops_owner_a-ended"),
      toNumber: NUMBER_A,
      agentId: AGENT,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(customerA).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    expect(await ingest(event({
      callId: "call_ops_owner_a",
      bodySha256: digest("call_ops_owner_a-analyzed"),
      toNumber: NUMBER_A,
      agentId: AGENT,
    }))).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    const customerB = await ingest(event({
      event: "call_ended",
      callId: "call_ops_owner_b",
      bodySha256: digest("call_ops_owner_b-ended"),
      toNumber: NUMBER_B,
      agentId: AGENT_B,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(customerB).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    expect(await ingest(event({
      callId: "call_ops_owner_b",
      bodySha256: digest("call_ops_owner_b-analyzed"),
      toNumber: NUMBER_B,
      agentId: AGENT_B,
    }))).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    const mixed = await ingest(event({
      callId: "call_ops_owner_mixed",
      bodySha256: digest("call_ops_owner_mixed-analyzed"),
      toNumber: NUMBER_B,
      agentId: AGENT,
    }))
    expect(mixed.outcome).toBe("unknown_binding")
    const leads = await rows<{ provider_call_ref: string; business_id: string; location_id: string }>(
      `select provider_call_ref, business_id::text as business_id, location_id::text as location_id
       from public.telloya_voice_leads
       where provider_call_ref in ('call_ops_owner_a', 'call_ops_owner_b', 'call_ops_owner_mixed')
       order by provider_call_ref`,
    )
    expect(leads).toEqual([
      { provider_call_ref: "call_ops_owner_a", business_id: BUSINESS, location_id: LOCATION },
      { provider_call_ref: "call_ops_owner_b", business_id: BUSINESS_B, location_id: LOCATION_B },
    ])
    expect(await billedCustomerPhone("call_ops_owner_a")).toBe(1)
    expect(await billedCustomerPhone("call_ops_owner_b")).toBe(1)
    const usageA = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_owner_a' and subscription_id = $1",
      [SUB_A],
    )
    const usageB = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_owner_b' and subscription_id = $1",
      [SUB_B],
    )
    expect(usageA).toEqual([{ n: 1 }])
    expect(usageB).toEqual([{ n: 1 }])
    const delayedA = await ingest(event({
      event: "call_ended",
      callId: "call_ops_owner_delay",
      bodySha256: digest("call_ops_owner_delay-ended"),
      toNumber: NUMBER_A,
      agentId: AGENT,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(delayedA).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    const delayedCross = await ingest(event({
      callId: "call_ops_owner_delay",
      bodySha256: digest("call_ops_owner_delay-analyzed"),
      toNumber: NUMBER_B,
      agentId: AGENT_B,
    }))
    expect(delayedCross.outcome).toBe("unknown_binding")
    const delayedKept = (await rows<{ business_id: string; location_id: string }>(
      "select business_id::text as business_id, location_id::text as location_id from public.telloya_voice_leads where provider_call_ref = 'call_ops_owner_delay'",
    ))[0]
    expect(delayedKept).toEqual({ business_id: BUSINESS, location_id: LOCATION })
    const stillA = (await rows<{ business_id: string; location_id: string }>(
      "select business_id::text as business_id, location_id::text as location_id from public.telloya_voice_leads where provider_call_ref = 'call_ops_owner_a'",
    ))[0]
    expect(stillA).toEqual({ business_id: BUSINESS, location_id: LOCATION })
    const ownersAfter = await rows<{ e164: string; customer_id: string; agent_ref: string }>(
      "select e164, customer_id::text, agent_ref from admin_private.commercial_provider_number_owners order by e164",
    )
    expect(ownersAfter).toEqual(ownersBefore)
    await expect(db.query(
      `insert into admin_private.commercial_provider_number_owners (
        provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
      ) values (
        'telloya_voice', '${NUMBER_A}', 'dev', '${CUSTOMER_B}', '${BUSINESS_B}', '${LOCATION_B}', '${SUB_B}', '${AGENT_B}'
      )`,
    )).rejects.toThrow()
  })

  it("marks missing analysis without requiring a subsequent call", async () => {
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_last_of_day",
      bodySha256: digest("call_ops_last_of_day-ended"),
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Awaiting analysis.",
      capturedAnswers: {},
      callerName: null,
      callbackNumber: null,
      serviceRequested: null,
    }))
    expect(ended.outcome).toBe("accepted")
    const aged = await db.query(
      "update public.telloya_voice_leads set updated_at = pg_catalog.now() - interval '20 minutes' where provider_call_ref = 'call_ops_last_of_day' returning analysis_pending, finalised, summary, call_scope, updated_at < pg_catalog.now() - interval '15 minutes' as stale",
    )
    expect(aged.rows[0]).toMatchObject({
      analysis_pending: true,
      finalised: false,
      summary: "Awaiting analysis.",
      call_scope: "customer_phone",
      stale: true,
    })
    const marked = (await rows<{ result: { status: string; marked: number } }>(
      "select public.telloya_operational_reconcile_missing_analysis_v1() as result",
    ))[0]?.result
    expect(marked?.status).toBe("ready")
    expect(Number(marked?.marked)).toBeGreaterThanOrEqual(1)
    const diagnostic = await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_operational_event_diagnostics
       where provider_call_ref = 'call_ops_last_of_day' and reason = 'missing_analysis'`,
    )
    expect(diagnostic).toEqual([{ n: 1 }])
    const lead = (await rows<{ enquiry_kind: string | null; caller_name: string | null; analysis_pending: boolean }>(
      "select enquiry_kind, caller_name, analysis_pending from public.telloya_voice_leads where provider_call_ref = 'call_ops_last_of_day'",
    ))[0]
    expect(lead.enquiry_kind).toBeNull()
    expect(lead.caller_name).toBeNull()
    expect(lead.analysis_pending).toBe(true)
  })

  it("reconciles a late analysis without duplicate usage or a second notification intent", async () => {
    await db.query(
      "update public.telloya_voice_leads set updated_at = now() - interval '20 minutes' where provider_call_ref = 'call_ops_last_of_day'",
    )
    const late = await ingest(event({
      callId: "call_ops_last_of_day",
      bodySha256: digest("call_ops_last_of_day-analyzed"),
      summary: "Caller asked about a birthday cake.",
    }))
    expect(late).toMatchObject({
      outcome: "accepted",
      notificationStatus: "skipped_draft_template",
    })
    const usage = await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_last_of_day'",
    )
    expect(usage).toEqual([{ n: 1 }])
    const intents = await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.telloya_enquiry_notification_intents intent
       join public.telloya_voice_leads lead on lead.id = intent.lead_id
       where lead.provider_call_ref = 'call_ops_last_of_day'`,
    )
    expect(intents).toEqual([{ n: 1 }])
    expect(late.communicationId ?? null).toBeNull()
  })

  it("redacts additional answers and refuses late webhook resurrection", async () => {
    await db.query(
      `insert into admin_private.telloya_approved_extraction_fields(
        location_id, subscription_id, field_key, field_label
      ) values ($1, $2, 'preferred_time', 'Preferred time')
      on conflict (location_id, field_key) do nothing`,
      [LOCATION, SUB_A],
    )
    const ended = await ingest(event({
      event: "call_ended",
      callId: "call_ops_redact",
      bodySha256: digest("call_ops_redact-ended"),
      finalised: false,
      finalisedBy: null,
      enquiryKind: null,
      analysisPending: true,
      incomplete: true,
      callStatus: "incomplete",
      summary: "Awaiting analysis.",
      capturedAnswers: { preferred_time: "Tomorrow morning" },
    }))
    expect(ended.outcome).toBe("accepted")
    await db.query(
      `update public.telloya_voice_leads
         set created_at = now() - interval '91 days',
             captured_answers = '{"preferred_time":"Tomorrow morning"}'::jsonb
       where provider_call_ref = 'call_ops_redact'`,
    )
    await db.exec("SET ROLE service_role")
    try {
      const redacted = (await rows<{ n: number }>(
        "select public.telloya_voice_redact_expired_leads_v1(now()) as n",
      ))[0]?.n
      expect(Number(redacted)).toBeGreaterThanOrEqual(1)
    } finally {
      await db.exec("RESET ROLE")
    }
    const after = (await rows<{
      caller_name: string | null
      callback_number: string | null
      captured_answers: Record<string, string>
      summary: string
    }>(
      "select caller_name, callback_number, captured_answers, summary from public.telloya_voice_leads where provider_call_ref = 'call_ops_redact'",
    ))[0]
    expect(after).toMatchObject({
      caller_name: null,
      callback_number: null,
      captured_answers: {},
      summary: "redacted",
    })
    const resurrect = await ingest(event({
      callId: "call_ops_redact",
      bodySha256: digest("call_ops_redact-analyzed"),
      callerName: "Resurrected Name",
      callbackNumber: "+447700900777",
      capturedAnswers: { preferred_time: "Tonight", national_insurance: "QQ123456C" },
      summary: "Should not restore personal information.",
    }))
    expect(resurrect.outcome).toBe("accepted")
    const locked = (await rows<{
      caller_name: string | null
      callback_number: string | null
      captured_answers: Record<string, string>
      summary: string
    }>(
      "select caller_name, callback_number, captured_answers, summary from public.telloya_voice_leads where provider_call_ref = 'call_ops_redact'",
    ))[0]
    expect(locked).toMatchObject({
      caller_name: null,
      callback_number: null,
      captured_answers: {},
      summary: "redacted",
    })
  })

  it("does not classify a loose test window as this call and leaves an exact other number as customer usage", async () => {
    const release = (await rows<{ id: string }>(
      `insert into admin_private.commercial_connection_test_releases(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
      ) values (
        $1, $2, $3, $4, 1, gen_random_uuid(), 1, gen_random_uuid(), 1, $5, $2, gen_random_uuid()
      ) returning id`,
      [SUB_A, CUSTOMER, BUSINESS, LOCATION, NUMBER_A],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_connection_verifications(
        subscription_id, customer_id, business_id, location_id, configuration_version, status, forwarding_confirmed_at
      ) values ($1, $2, $3, $4, 1, 'forwarding_confirmed', now())`,
      [SUB_A, CUSTOMER, BUSINESS, LOCATION],
    )
    await db.query(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
        approved_caller_e164, environment, status, expires_at, created_at, request_id
      ) values (
        $1, $2, $3, $4, $7,
        1, 1, '+441242555010', $5, $6,
        '+447700900111', 'dev', 'open', now() + interval '30 minutes', now() - interval '5 minutes', gen_random_uuid()
      )`,
      [SUB_A, CUSTOMER, BUSINESS, LOCATION, NUMBER_A, AGENT, release.id],
    )
    const startedAt = new Date(Date.now() - 60_000).toISOString()
    const correlated = await ingest(event({
      event: "call_ended",
      callId: "call_ops_window",
      bodySha256: digest("call_ops_window-ended"),
      fromNumber: "+447700900111",
      forwardedFrom: "+441242555010",
      forwardingSource: "provider_call_field",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(correlated).toMatchObject({ outcome: "unknown_binding" })
    expect(await billedCustomerPhone("call_ops_window")).toBe(0)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.telloya_voice_leads where provider_call_ref = 'call_ops_window'",
    )).toEqual([{ n: 0 }])
    const wrongCaller = await ingest(event({
      event: "call_ended",
      callId: "call_ops_wrong_caller",
      bodySha256: digest("call_ops_wrong_caller-ended"),
      fromNumber: "+447700900222",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(wrongCaller.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_ops_wrong_caller")).toBe(0)
    const otherNumber = await ingest(event({
      event: "call_ended",
      callId: "call_ops_other_number",
      bodySha256: digest("call_ops_other_number-ended"),
      toNumber: NUMBER_B,
      agentId: AGENT_B,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(otherNumber).toMatchObject({ outcome: "accepted", callScope: "customer_phone" })
    expect(await billedCustomerPhone("call_ops_other_number")).toBe(1)
    const wrongAgent = await ingest(event({
      event: "call_ended",
      callId: "call_ops_wrong_agent",
      bodySha256: digest("call_ops_wrong_agent-ended"),
      agentId: AGENT_B,
      fromNumber: "+447700900111",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(wrongAgent.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_ops_wrong_agent")).toBe(0)
    const webQa = await ingest(event({
      event: "call_ended",
      callId: "call_ops_window_web",
      bodySha256: digest("call_ops_window_web-ended"),
      toNumber: null,
      callScope: "admin_web_qa",
      fromNumber: "+447700900111",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(webQa).toMatchObject({ outcome: "accepted", callScope: "admin_web_qa" })
    expect(await billedCustomerPhone("call_ops_window_web")).toBe(0)
    const late = await ingest(event({
      event: "call_ended",
      callId: "call_ops_late_start",
      bodySha256: digest("call_ops_late_start-ended"),
      fromNumber: "+447700900111",
      startedAt: "2020-01-01T00:00:00.000Z",
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(late.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_ops_late_start")).toBe(0)
    const claimedWeb = await ingest(event({
      event: "call_ended",
      callId: "call_ops_claimed_web",
      bodySha256: digest("call_ops_claimed_web-ended"),
      callScope: "admin_web_qa",
      fromNumber: "+447700900111",
      forwardedFrom: "+441242555010",
      forwardingSource: "provider_call_field",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(claimedWeb).toMatchObject({ outcome: "unknown_binding" })
    expect(await billedCustomerPhone("call_ops_claimed_web")).toBe(0)
    const conflict = await ingest(event({
      callId: "call_ops_window",
      bodySha256: digest("call_ops_window-conflict"),
      fromNumber: "+447700900111",
      forwardedFrom: "+441632960099",
      forwardingSource: "provider_call_field",
      startedAt,
    }))
    expect(conflict.outcome).toBe("unknown_binding")
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_telephone_test_call_refs where provider_call_id = 'call_ops_window'",
    )).toEqual([{ n: 0 }])
    const rejected = await ingest(event({
      callId: "call_ops_rejected_shape",
      bodySha256: "not-a-hash",
      fromNumber: "+447700900111",
      startedAt,
    }))
    expect(rejected.outcome).toBe("unknown_binding")
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_telephone_test_call_refs where provider_call_id in ('call_ops_window', 'call_ops_claimed_web', 'call_ops_wrong_caller', 'call_ops_wrong_agent', 'call_ops_window_web', 'call_ops_late_start', 'call_ops_rejected_shape')",
    )).toEqual([{ n: 0 }])
    await db.query(
      "update admin_private.commercial_telephone_test_sessions set status = 'expired', expires_at = now() - interval '1 minute' where allocated_e164 = $1 and status = 'open'",
      [NUMBER_A],
    )
    const delayed = (await rows<{ result: Ingest }>(
      "select public.telloya_operational_ingest_event_v1($1::jsonb) as result",
      [JSON.stringify(event({
        callId: "call_ops_window",
        bodySha256: digest("call_ops_window-analyzed"),
        fromNumber: "+447700900111",
        forwardedFrom: "+441242555010",
        forwardingSource: "provider_call_field",
        startedAt,
      }))],
    ))[0]?.result
    expect(delayed?.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_ops_window")).toBe(0)
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.telloya_voice_leads where provider_call_ref = 'call_ops_window'",
    )).toEqual([{ n: 0 }])
    const summaries = await rows<{ label: string; summary: string }>(
      "select label, summary from admin_private.commercial_telephone_test_summaries",
    )
    expect(summaries).toEqual([])
  })

  it("classifies one admitted direct call as non-billable and quarantines every other call on that DEV number", async () => {
    await db.query(
      `insert into admin_private.commercial_telephone_provider_configurations(
        environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
        inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
        webhook_url, provider_read, source, status, approved_by, request_id
      ) values (
        'dev', $1, $2, 0, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
        'https://dev-hooks.profilerelaunch.com/api/webhooks/retell', '{}'::jsonb, 'provider_api_read', 'current', $3, gen_random_uuid()
      )`,
      [NUMBER_A, AGENT, CUSTOMER],
    )
    const session = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, created_at, request_id
      ) values (
        $1, $2, $3, $4, 1, $5, $6, 0, '+447700900111', 'DIRECT_REACHABILITY', 'dev',
        'open', now() + interval '30 minutes', now() - interval '5 minutes', gen_random_uuid()
      ) returning id`,
      [SUB_A, CUSTOMER, BUSINESS, LOCATION, NUMBER_A, AGENT],
    ))[0]
    await db.query(
      `insert into admin_private.commercial_telephone_admissions(
        admission_ref, session_id, environment, provider_call_id, inbound_event_ms, inbound_fingerprint,
        from_number, to_number, agent_ref, agent_version, bound_at
      ) values (
        'adm_' || md5($1::text), $2, 'dev', 'call_direct_window', 1780012672105, md5('already-bound'),
        '+447700900111', $3, $4, 0, now()
      )`,
      [session.id, session.id, NUMBER_A, AGENT],
    )
    const startedAt = new Date(Date.now() - 60_000).toISOString()
    const admitted = await ingest(event({
      event: "call_ended",
      callId: "call_direct_window",
      bodySha256: digest("call_direct_window-ended"),
      fromNumber: "+447700900111",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(admitted).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    expect(await billedCustomerPhone("call_direct_window")).toBe(0)
    const stranger = await ingest(event({
      event: "call_ended",
      callId: "call_direct_stranger",
      bodySha256: digest("call_direct_stranger-ended"),
      fromNumber: "+447700900333",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(stranger.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_direct_stranger")).toBe(0)
  })

  it("admits a documented inbound attempt with no call id and binds only the first echoed call", async () => {
    await db.query(
      `update admin_private.commercial_telephone_test_sessions
       set status = 'revoked' where subscription_id = $1 and status = 'open'`,
      [SUB_A],
    )
    await db.query(
      `insert into admin_private.commercial_telephone_provider_configurations(
        environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
        inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
        webhook_url, provider_read, source, status, approved_by, request_id
      ) values (
        'dev', $1, $2, 0, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
        'https://dev-hooks.profilerelaunch.com/api/webhooks/retell', '{}'::jsonb, 'provider_api_read', 'current', $3, gen_random_uuid()
      ) on conflict do nothing`,
      [NUMBER_A, AGENT, CUSTOMER],
    )
    const opened = (await rows<{ id: string }>(
      `insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, created_at, request_id
      ) values (
        $1, $2, $3, $4, 1, $5, $6, 0, '+447700900111', 'DIRECT_REACHABILITY', 'dev',
        'open', now() + interval '30 minutes', now() - interval '5 minutes', gen_random_uuid()
      ) returning id`,
      [SUB_A, CUSTOMER, BUSINESS, LOCATION, NUMBER_A, AGENT],
    ))[0]
    const attempt = {
      environment: "dev",
      toNumber: NUMBER_A,
      approvedCallerE164: "+447700900111",
      eventTimestamp: 1780012672105,
      providerCallRef: "call_not_supplied",
    }
    const reserved = (await rows<{ result: Record<string, unknown> }>(
      "select public.commercial_telephone_reserve_inbound_v1($1::jsonb) as result",
      [JSON.stringify(attempt)],
    ))[0].result
    expect(reserved).toMatchObject({ status: "admitted", billable: false, controlledTest: true, agentRef: AGENT, agentVersion: 0 })
    const admissionRef = String(reserved.admissionRef)
    expect(admissionRef).toMatch(/^adm_[0-9a-f]{32}$/)
    expect((await rows<{ result: Record<string, unknown> }>(
      "select public.commercial_telephone_reserve_inbound_v1($1::jsonb) as result",
      [JSON.stringify({ ...attempt, providerCallRef: "call_retry_ignored" })],
    ))[0].result).toMatchObject({ status: "replay", admissionRef, billable: false })
    expect((await rows<{ result: Record<string, unknown> }>(
      "select public.commercial_telephone_reserve_inbound_v1($1::jsonb) as result",
      [JSON.stringify({ ...attempt, eventTimestamp: 1780012673105 })],
    ))[0].result).toMatchObject({ status: "denied", reason: "window_already_bound", billable: false })
    expect(await rows<{ provider_call_id: string | null }>(
      "select provider_call_id from admin_private.commercial_telephone_admissions where session_id = $1",
      [opened.id],
    )).toEqual([{ provider_call_id: null }])
    const startedAt = new Date(Date.now() - 60_000).toISOString()
    const reservationsBefore = (await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_reservations",
    ))[0].n
    const late = await ingest(event({
      event: "call_ended",
      callId: "call_direct_late",
      bodySha256: digest("call_direct_late-ended"),
      fromNumber: "+447700900111",
      startedAt: "2020-01-01T00:00:00.000Z",
      admissionRef,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(late.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_direct_late")).toBe(0)
    expect(await rows<{ provider_call_id: string | null }>(
      "select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = $1",
      [admissionRef],
    )).toEqual([{ provider_call_id: null }])
    const bound = await ingest(event({
      event: "call_ended",
      callId: "call_direct_bound",
      bodySha256: digest("call_direct_bound-ended"),
      fromNumber: "+447700900111",
      startedAt,
      admissionRef,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(bound).toMatchObject({ outcome: "accepted", callScope: "controlled_telephone_test" })
    expect(await billedCustomerPhone("call_direct_bound")).toBe(0)
    expect(await rows<{ provider_call_id: string }>(
      "select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = $1",
      [admissionRef],
    )).toEqual([{ provider_call_id: "call_direct_bound" }])
    const second = await ingest(event({
      event: "call_ended",
      callId: "call_direct_other",
      bodySha256: digest("call_direct_other-ended"),
      fromNumber: "+447700900111",
      startedAt,
      admissionRef,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(second.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_direct_other")).toBe(0)
    expect(await rows<{ provider_call_id: string }>(
      "select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = $1",
      [admissionRef],
    )).toEqual([{ provider_call_id: "call_direct_bound" }])
    const wrongToken = await ingest(event({
      event: "call_ended",
      callId: "call_direct_wrong_token",
      bodySha256: digest("call_direct_wrong_token-ended"),
      fromNumber: "+447700900111",
      startedAt,
      admissionRef: "adm_" + "b".repeat(32),
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(wrongToken.outcome).toBe("unknown_binding")
    const missingToken = await ingest(event({
      event: "call_ended",
      callId: "call_direct_missing_token",
      bodySha256: digest("call_direct_missing_token-ended"),
      fromNumber: "+447700900111",
      startedAt,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(missingToken.outcome).toBe("unknown_binding")
    const wrongCaller = await ingest(event({
      event: "call_ended",
      callId: "call_direct_wrong_caller",
      bodySha256: digest("call_direct_wrong_caller-ended"),
      fromNumber: "+447700900222",
      startedAt,
      admissionRef: "adm_" + "c".repeat(32),
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(wrongCaller.outcome).toBe("unknown_binding")
    const wrongAgent = await ingest(event({
      event: "call_ended",
      callId: "call_direct_wrong_agent",
      bodySha256: digest("call_direct_wrong_agent-ended"),
      agentId: AGENT_B,
      fromNumber: "+447700900111",
      startedAt,
      admissionRef,
      finalised: false,
      finalisedBy: null,
      analysisPending: true,
      capturedAnswers: {},
      summary: "Awaiting analysis.",
    }))
    expect(wrongAgent.outcome).toBe("unknown_binding")
    expect(await billedCustomerPhone("call_direct_bound")).toBe(0)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_usage_reservations",
    ))[0].n).toBe(reservationsBefore)
    await db.query("update admin_private.commercial_telephone_test_sessions set status = 'revoked' where id = $1", [opened.id])
  })

  it("exposes the webhook argument names PostgREST matches", async () => {
    expect(await rows<{ args: string }>(
      `select pg_get_function_identity_arguments(p.oid) as args
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'telloya_operational_ingest_event_v1'`,
    )).toEqual([{ args: "p_event jsonb" }])
    expect(await rows<{ args: string }>(
      `select pg_get_function_identity_arguments(p.oid) as args
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'telloya_operational_diagnostic_v1'`,
    )).toEqual([{ args: "p_environment text, p_event_type text, p_call_ref text, p_hash text, p_reason text" }])
    const recorded = await rows<{ result: { outcome: string; reason: string } }>(
      `select public.telloya_operational_diagnostic_v1('dev', 'unsupported', 'invalid', $1, 'unsupported_event') as result`,
      ["a".repeat(64)],
    )
    expect(recorded[0]?.result).toMatchObject({ outcome: "recorded", reason: "unsupported_event" })
    expect(await rows<{ event_type: string; reason: string }>(
      `select event_type, reason from admin_private.telloya_operational_event_diagnostics
       where event_type = 'unsupported' and reason = 'unsupported_event'`,
    )).toEqual([{ event_type: "unsupported", reason: "unsupported_event" }])
  })
})
