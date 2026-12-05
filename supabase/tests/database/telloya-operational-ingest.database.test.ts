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
const BUSINESS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const LOCATION = "22222222-2222-4222-8222-222222222222"
const BUSINESS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2"
const LOCATION_B = "22222222-2222-4222-8222-222222222223"
const PLAN = "33333333-3333-4333-8333-333333333331"
const AGREEMENT = "66666666-6666-4666-8666-666666666661"
const CONDITIONS = "77777777-7777-4777-8777-777777777771"
const SUB_A = "44444444-4444-4444-8444-444444444441"
const NUMBER_A = "+441632960010"
const AGENT = "agent_ops_a"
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

async function ingest(payload: Record<string, unknown>): Promise<Ingest> {
  const result = (await rows<{ result: Ingest }>(
    "select public.telloya_operational_ingest_event_v1($1::jsonb) as result",
    [JSON.stringify(payload)],
  ))[0]?.result
  if (!result) throw new Error("ingest returned no row")
  return result
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into public.customers(id, full_name, email) values
      ('${CUSTOMER}', 'Ada Usage', 'ada.ops@example.com');
    insert into public.businesses(id, display_name) values
      ('${BUSINESS}', 'Harbour Bakery'),
      ('${BUSINESS_B}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${LOCATION}', '${BUSINESS}', 'GB', 'High Street'),
      ('${LOCATION_B}', '${BUSINESS_B}', 'GB', 'Other Street');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${CUSTOMER}', '${BUSINESS}', 'verified', now(), '${CUSTOMER}', 'Local operational fixture membership.');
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
      ('${SUB_A}', 'VC-26-NPSTST', '${CUSTOMER}', '${BUSINESS}', 'VOICE', '${PLAN}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPS');
    insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot) values
      ('${SUB_A}', 'TELLOYA', 1, 1);
    update public.commercial_subscriptions
      set state = 'ACCEPTED', current_period_start = '${PERIOD_START}', current_period_end = '${PERIOD_END}'
      where id = '${SUB_A}';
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
    insert into admin_private.commercial_provider_number_owners (
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values (
      'telloya_voice', '${NUMBER_A}', 'dev', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', '${SUB_A}', '${AGENT}'
    );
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
})
