/**
 * Disposable activation-readiness checks.
 * This builds a local database from the repository chain. It does not connect
 * to hosted DEV or Production, send mail, or place a call.
 */
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"

import { renderTelloyaActivationConfirmation } from "../../../lib/email/telloya-activation"
import { applyChain, preparePlatform } from "../../../apps/admin/lib/recovery/harness"

const db = new PGlite()
const adminUser = "a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0a1"
const adminToken = "a".repeat(64)
const challenge = "c".repeat(64)
const ada = "b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1"
const blake = "b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2"
const adaBusiness = "c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1"
const blakeBusiness = "c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2"
const adaLocation = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"
const blakeLocation = "d2d2d2d2-d2d2-42d2-82d2-d2d2d2d2d2d2"
const adaSubscription = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const blakeSubscription = "e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2"
const adaEntitlement = "f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1"
const blakeEntitlement = "f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2"
const plan = "33333333-3333-4333-8333-333333333331"
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"

type Result = Record<string, unknown>

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function command(
  subscription: string,
  location: string,
  operation: string,
  environment = "dev",
  version = 1,
  request = randomUUID(),
  payload: Record<string, unknown> | null = null,
): Promise<Result> {
  const result = (await rows<{ result: Result }>(
    `select public.admin_telloya_activation_command_v1($1, $2, $3, $4, $5, $6, $7, $8) as result`,
    [adminToken, request, subscription, location, version, environment, operation, payload ? JSON.stringify(payload) : null],
  ))[0]?.result
  if (!result) throw new Error("activation command returned no row")
  return result
}

function admissionRefOf(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("admissionRef" in value)) return undefined
  const ref = (value as { admissionRef?: unknown }).admissionRef
  return typeof ref === "string" ? ref : undefined
}

function requirement(result: Result, id: string): Result | undefined {
  const requirements = result.requirements
  if (!Array.isArray(requirements)) return undefined
  return requirements.find(item => item && typeof item === "object" && (item as Result).id === id) as Result | undefined
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${adminUser}', 'admin@profilerelaunch.com', now()),
      ('${ada}', 'ada.activation@example.com', now()),
      ('${blake}', 'blake.activation@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${adminUser}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.customers(id, full_name, email) values
      ('${ada}', 'Ada Activation', 'ada.activation@example.com'),
      ('${blake}', 'Blake Activation', 'blake.activation@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${ada}', 'email', 'ada.activation@example.com', '${adminUser}', 'Verified with the customer before this preview.');
    insert into public.businesses(id, display_name) values
      ('${adaBusiness}', 'Harbour Bakery'),
      ('${blakeBusiness}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${adaLocation}', '${adaBusiness}', 'GB', 'High Street'),
      ('${blakeLocation}', '${blakeBusiness}', 'GB', 'Other Street');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${ada}', '${adaBusiness}', 'verified', now(), '${adminUser}', 'Membership verified for Harbour Bakery.'),
      ('${blake}', '${blakeBusiness}', 'verified', now(), '${adminUser}', 'Membership verified for Other Bakery.');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
      on conflict (code) do nothing;
    insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values (
      '${plan}', 'TELLOYA', 1, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
      4900, 'NOT_APPLICABLE', 'TELLOYA-ACTIVATION-READINESS'
    );
    insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', 1, 'LOCATION');
    update public.plan_versions
      set status = 'APPROVED', approved_by = '${adminUser}', approved_at = now()
      where id = '${plan}';
    insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values
      ('${adaSubscription}', 'VC-26-ACTADA', '${ada}', '${adaBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-READINESS'),
      ('${blakeSubscription}', 'VC-26-ACTBLK', '${blake}', '${blakeBusiness}', 'VOICE', '${plan}', 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-ACTIVATION-READINESS');
    set session_replication_role = replica;
    update public.commercial_subscriptions
      set state = 'ACTIVE', current_period_start = '${periodStart}', current_period_end = '${periodEnd}'
      where id in ('${adaSubscription}', '${blakeSubscription}');
    insert into public.product_entitlements(
      id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state,
      eligible_from, eligible_to
    ) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${adaSubscription}', 'ELIGIBLE', '${periodStart}', '${periodEnd}'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${blakeSubscription}', 'ELIGIBLE', '${periodStart}', '${periodEnd}');
    insert into public.service_provisions(entitlement_id, business_id, location_id, state) values
      ('${adaEntitlement}', '${adaBusiness}', '${adaLocation}', 'TEST_REQUIRED'),
      ('${blakeEntitlement}', '${blakeBusiness}', '${blakeLocation}', 'TEST_REQUIRED');
    insert into public.commercial_payment_evidence(
      subscription_id, period_start, period_end, amount_minor, currency, provider_event_id
    ) values (
      '${adaSubscription}', '${periodStart}', '${periodEnd}', 4900, 'GBP', 'evt_activation_readiness_ada'
    );
    set session_replication_role = origin;
    insert into admin_private.commercial_provider_number_owners(
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) values (
      'telloya_voice', '+441632960001', 'dev', '${ada}', '${adaBusiness}', '${adaLocation}', '${adaSubscription}', 'agent_ada_01'
    );
    insert into admin_private.commercial_telephone_provider_configurations(
      environment, e164, agent_ref, agent_version, no_default_inbound_agent,
      backup_routing_disabled, inbound_webhook_configured, outbound_agent_absent,
      telephony, trunk_name, diversion_is_trunk_did, webhook_url, provider_read,
      source, status, approved_by, request_id
    ) values (
      'dev', '+441632960001', 'agent_ada_01', 4, true, true, true, true,
      'custom', 'dev-trunk', true, 'https://example.invalid/api/webhooks/retell', '{}'::jsonb,
      'provider_api_read', 'current', '${adminUser}', '${randomUUID()}'
    );
  `)
  const began = (await rows<{ id: string | null }>(`select public.admin_begin_otp_v1($1) as id`, [challenge]))[0]?.id
  if (began !== adminUser) throw new Error(`admin otp did not start: ${began}`)
  const attempted = (await rows<{ id: string | null }>(`select public.admin_attempt_otp_v1($1) as id`, [challenge]))[0]?.id
  if (attempted !== adminUser) throw new Error("admin otp was not attempted")
  const finished = (await rows<{ ok: boolean }>(`select public.admin_finish_otp_v1($1, $2, $3) as ok`, [challenge, adminToken, adminUser]))[0]?.ok
  if (finished !== true) throw new Error("admin otp did not finish")
}, 180000)

afterAll(async () => { await db.close() })

describe("closed Telloya activation readiness", () => {
  it("keeps the live constraint and evaluates one subscription without opening a release", async () => {
    const liveClosed = await rows<{ definition: string | null }>(
      "select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'service_provisions_live_closed'",
    )
    expect(liveClosed[0]?.definition).toContain("LIVE")
    expect(liveClosed[0]?.definition).toContain("service_provision_live_permitted_v1")
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from pg_trigger where tgname = 'service_provisions_guard'",
    )).toEqual([{ n: 1 }])
    const evaluated = await command(adaSubscription, adaLocation, "evaluate")
    expect(evaluated).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
      queued: false,
      delivered: false,
    })
    expect(requirement(evaluated, "payment")?.status).toBe("outstanding")
    expect(requirement(evaluated, "preferences")?.status).toBe("outstanding")
    expect(requirement(evaluated, "configuration")?.status).toBe("outstanding")
    expect(requirement(evaluated, "internal_qa")?.status).toBe("outstanding")
    expect(requirement(evaluated, "acceptance")?.status).toBe("outstanding")
    expect(requirement(evaluated, "forwarding_verified")?.status).toBe("outstanding")
    expect(requirement(evaluated, "routing")?.status).toBe("outstanding")
    expect(requirement(evaluated, "call_summary")?.status).toBe("outstanding")
    expect(requirement(evaluated, "usage")?.status).toBe("outstanding")
    expect(requirement(evaluated, "notification")?.status).toBe("outstanding")
    expect(requirement(evaluated, "safe_instruction")?.status).toBe("outstanding")
    expect(requirement(evaluated, "controls")).toMatchObject({ status: "outstanding" })
    expect(String(requirement(evaluated, "controls")?.explanation)).toMatch(/not evidence that privacy/)
    expect(requirement(evaluated, "location_release")?.status).toBe("outstanding")
    expect(requirement(evaluated, "environment_release")?.status).toBe("outstanding")
    expect(requirement(evaluated, "forwarded_test_admission")?.status).toBe("outstanding")
    expect(requirement(evaluated, "provider_configuration")?.status).toBe("met")
    expect(evaluated).not.toHaveProperty("checks")
    const other = await command(blakeSubscription, blakeLocation, "evaluate")
    expect(requirement(other, "payment")?.status).toBe("outstanding")
    expect(requirement(other, "provider_configuration")?.status).toBe("outstanding")
    expect(requirement(other, "location_release")?.status).toBe("outstanding")
    const production = await command(adaSubscription, adaLocation, "evaluate", "production")
    expect(requirement(production, "provider_configuration")).toMatchObject({ status: "outstanding" })
    expect(String(requirement(production, "provider_configuration")?.explanation)).toMatch(/unverified/)
    expect(requirement(production, "forwarding_verified")?.status).toBe("outstanding")
    expect(requirement(production, "environment_release")?.status).toBe("outstanding")
    expect(await command(adaSubscription, blakeLocation, "evaluate")).toMatchObject({
      status: "denied",
      reason: "cross_tenant",
      live: false,
      activationPermitted: false,
    })
    expect(await command(adaSubscription, adaLocation, "evaluate", "dev", 2)).toMatchObject({
      status: "conflict",
      reason: "version",
      live: false,
      activationPermitted: false,
    })
    expect(await rows<{ n: number }>("select count(*)::int as n from admin_private.commercial_operational_releases")).toEqual([{ n: 0 }])
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
    expect(await rows<{ n: number }>("select count(*)::int as n from public.service_provisions where state = 'LIVE'")).toEqual([{ n: 0 }])
  })

  it("replays one request, then requires a fresh admin sign-in", async () => {
    const request = randomUUID()
    const first = await command(adaSubscription, adaLocation, "evaluate", "dev", 1, request)
    const second = await command(adaSubscription, adaLocation, "evaluate", "dev", 1, request)
    expect(second).toEqual(first)
    await db.query(`update public.admin_sessions set created_at = now() - interval '31 minutes' where token_hash = $1`, [adminToken])
    expect(await command(adaSubscription, adaLocation, "evaluate")).toMatchObject({
      status: "reauth_required",
      live: false,
      activationPermitted: false,
    })
    await db.query(`update public.admin_sessions set created_at = now() where token_hash = $1`, [adminToken])
  })

  it("suspends and recovers one location without a release or a live provision", async () => {
    const suspended = await command(adaSubscription, adaLocation, "suspend")
    expect(suspended).toMatchObject({ status: "suspended", live: false, activationPermitted: false })
    const adaStatus = await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [ada],
    )
    expect(adaStatus).toEqual([{ service_status: "suspended" }])
    const blakeStatus = await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [blake],
    )
    expect(blakeStatus[0]?.service_status).not.toBe("suspended")
    expect(await rows<{ next_action: string }>(
      `select admin_private.customer_portal_telloya_next_action_v1('suspended', 'High Street') as next_action`,
    )).toEqual([{
      next_action: "This Telloya service is suspended. Contact ProfileRelaunch if you need help.",
    }])
    const recovered = await command(adaSubscription, adaLocation, "recover")
    expect(recovered).toMatchObject({
      status: "closed",
      live: false,
      activationPermitted: false,
    })
    expect(requirement(recovered, "forwarding_verified")?.status).toBe("outstanding")
    expect(requirement(recovered, "location_release")?.status).toBe("outstanding")
    expect(await command(adaSubscription, adaLocation, "release")).toMatchObject({
      status: "denied",
      reason: "live_constraint_present",
      live: false,
      activationPermitted: false,
    })
    expect((await rows<{ service_status: string }>(
      `select service_status from admin_private.customer_portal_telloya_resolve_location_v1($1, null)`,
      [ada],
    ))[0]?.service_status).not.toBe("suspended")
    expect(await rows<{ n: number }>("select count(*)::int as n from admin_private.commercial_operational_releases")).toEqual([{ n: 0 }])
    expect(await rows<{ state: string }>(
      "select state from public.service_provisions where entitlement_id = $1",
      [adaEntitlement],
    )).toEqual([{ state: "TEST_REQUIRED" }])
  })

  it("previews the draft activation welcome and does not send it", async () => {
    const beforeMail = (await rows<{ n: number }>("select count(*)::int as n from public.communications"))[0]?.n
    const preview = await command(adaSubscription, adaLocation, "welcome")
    expect(preview).toMatchObject({
      status: "draft",
      live: false,
      activationPermitted: false,
      queued: false,
      delivered: false,
      recipientVerified: true,
      recipient: "ada.activation@example.com",
      templateKey: "TELLOYA_ACTIVATION_CONFIRMATION",
      templateStatus: "DRAFT",
    })
    expect(String(preview.templateBody)).toContain("Your Telloya receptionist is now answering calls for this location.")
    expect(String(preview.businessName)).toBe("Harbour Bakery")
    expect(String(preview.locationName)).toBe("High Street")
    const request = randomUUID()
    expect(await command(adaSubscription, adaLocation, "welcome", "dev", 1, request)).toMatchObject({ status: "draft", queued: false, delivered: false })
    expect(await command(adaSubscription, adaLocation, "welcome", "dev", 1, request)).toMatchObject({ status: "draft", queued: false, delivered: false })
    expect(await command(blakeSubscription, blakeLocation, "welcome")).toMatchObject({
      status: "denied",
      reason: "recipient_unverified",
      queued: false,
      delivered: false,
      recipientVerified: false,
      live: false,
    })
    expect(await rows<{ n: number }>("select count(*)::int as n from public.communications")).toEqual([{ n: beforeMail }])
    expect(await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.communication_templates
       where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' and status = 'DRAFT'`,
    )).toEqual([{ n: 2 }])
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where status = 'SENT' or delivery_status = 'DELIVERED'",
    )).toEqual([{ n: 0 }])
    expect(await command(adaSubscription, adaLocation, "welcome_queue")).toMatchObject({
      status: "skipped_draft_template",
      queued: false,
      delivered: false,
      templateStatus: "DRAFT",
    })
    expect(await rows<{ n: number }>("select count(*)::int as n from public.communications")).toEqual([{ n: beforeMail }])

    const pending = readFileSync("supabase/migrations/20261212150000_telloya_activation_readiness_v1.sql", "utf8")
    const appliedTemplate = readFileSync("supabase/migrations/20261209160000_telloya_voice_operations_v1.sql", "utf8")
    expect(pending).not.toMatch(/update\s+admin_private\.communication_templates/i)
    expect(appliedTemplate).toContain("'TELLOYA_ACTIVATION_CONFIRMATION', 1, 'Activation confirmation'")
    expect(appliedTemplate).toContain("'DRAFT', 'Source-only draft. Live activation stays closed, and this migration does not send mail.'")
    await db.exec(`
      update admin_private.communication_templates
      set status = 'APPROVED',
          approval_source = 'ADMIN',
          approved_by = '${adminUser}',
          approved_at = now(),
          record_version = record_version + 1
      where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' and status = 'DRAFT';
    `)
    const approved = await command(adaSubscription, adaLocation, "welcome")
    expect(approved).toMatchObject({
      templateStatus: "APPROVED",
      recipient: "ada.activation@example.com",
      queued: false,
      delivered: false,
    })
    const rendered = renderTelloyaActivationConfirmation({
      customerName: String(approved.customerName),
      businessName: String(approved.businessName),
      locationName: String(approved.locationName),
      recipient: String(approved.recipient),
      templateSubject: String(approved.templateSubject),
      templateBody: String(approved.templateBody),
      templateVersion: Number(approved.templateVersion),
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.html).toContain("TELLOYA_ACTIVATION_CONFIRMATION")
    expect(rendered?.text).toContain(String(approved.templateBody))
    const queued = await command(adaSubscription, adaLocation, "welcome_queue", "dev", 1, randomUUID(), {
      renderedText: rendered?.text,
      renderedHtml: rendered?.html,
    })
    expect(queued).toMatchObject({
      status: "queued",
      deliveryStatus: "NONE",
      queued: true,
      delivered: false,
      live: false,
      activationPermitted: false,
    })
    const again = await command(adaSubscription, adaLocation, "welcome_queue", "dev", 1, randomUUID(), {
      renderedText: rendered?.text,
      renderedHtml: rendered?.html,
    })
    expect(again).toMatchObject({ status: "replay", delivered: false, deliveryStatus: "NONE" })
    const held = (await rows<{ result: Result }>(
      "select public.admin_telloya_activation_welcome_claim_v1($1::uuid) as result",
      [queued.communicationId],
    ))[0]?.result
    expect(held).toMatchObject({ status: "held", reason: "activation_send_closed", delivered: false, deliveryStatus: "NONE" })
    const leased = (await rows<{ result: Result }>(
      "select admin_private.dev_mail_lease_queued_send_v1($1::uuid, $2, false) as result",
      [queued.communicationId, "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"],
    ))[0]?.result
    expect(leased).toMatchObject({ status: "denied" })
    expect(leased?.reason).not.toBeUndefined()
    expect(await rows<{ delivery_status: string; n: number }>(
      `select delivery_status, count(*)::int as n
       from public.communications
       where template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'
       group by delivery_status`,
    )).toEqual([{ delivery_status: "NONE", n: 1 }])
    expect(appliedTemplate).toContain("'DRAFT', 'Source-only draft. Live activation stays closed, and this migration does not send mail.'")
  })

  it("denies a new call while suspended and still settles the call that was already admitted", async () => {
    await db.exec(`
      alter table public.service_provisions drop constraint service_provisions_live_closed;
      set session_replication_role = replica;
      update public.service_provisions
      set state = 'LIVE', live_at = now()
      where entitlement_id = '${adaEntitlement}';
      set session_replication_role = origin;
      insert into admin_private.commercial_operational_releases(environment, purpose, note)
      values ('dev', 'customer_phone', 'Disposable environment release. The location gate is still closed.');
    `)
    const unscoped = await rows<Result>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        toNumber: "+441632960001",
        fromNumber: "+447700900123",
        callScope: "customer_phone",
        providerCallRef: "call_activation_unscoped",
        agentId: "agent_ada_01",
        now: "2026-12-12T15:00:00.000Z",
        bodySha256: "a".repeat(64),
      })],
    )
    expect(unscoped[0]?.result).toMatchObject({ status: "denied", reason: "location_release_closed", billable: false })
    await db.exec(`
      insert into admin_private.telloya_location_operational_releases(
        environment, subscription_id, location_id, business_id, note
      ) values (
        'dev', '${adaSubscription}', '${adaLocation}', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1',
        'Disposable location release for the admission gate.'
      );
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '66666666-6666-4666-8666-6666666666a1', 'TELLOYA', 'TELLOYA-ACTIVATION-READINESS', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        admin_private.commercial_agreement_hash_v1(
          'TELLOYA', 'TELLOYA-ACTIVATION-READINESS', 'Telloya service agreement',
          'This agreement covers the named Telloya service for the selected locations only.',
          'Cancel in writing before the next billing date.',
          '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
        ),
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
        'APPROVED', '${adminUser}', now()
      );
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '77777777-7777-4777-8777-7777777777a1', '${plan}', 'BASIC', 'Basic', 120, false, 4900, null, 25,
        admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, null, 25),
        'APPROVED', '${adminUser}', now()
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
        '${adaEntitlement}'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
        agreement.id, agreement.version_ref, agreement.content_hash, agreement.title,
        agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
        sub.cadence_snapshot, sub.record_version, now(),
        'Basic', 120, false, 4900,
        false, 0, true, 25, false,
        null, null, conditions.id, conditions.record_version,
        '{"business_authority":true}'::jsonb, 'ada.activation@example.com', sub.customer_id, '${ada}'
      from public.commercial_subscriptions sub
      join public.commercial_agreement_versions agreement on agreement.id = '66666666-6666-4666-8666-6666666666a1'
      join public.commercial_plan_conditions conditions on conditions.id = '77777777-7777-4777-8777-7777777777a1'
      where sub.id = '${adaSubscription}';
    `)
    const admitted = (await rows<Result>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        toNumber: "+441632960001",
        fromNumber: "+447700900123",
        callScope: "customer_phone",
        providerCallRef: "call_activation_admitted",
        agentId: "agent_ada_01",
        now: "2026-12-12T15:00:00.000Z",
        bodySha256: "b".repeat(64),
      })],
    ))[0]?.result
    const admissionRef = admissionRefOf(admitted)
    expect(admitted).toMatchObject({ status: "admitted", billable: true, controlledTest: false })
    expect(await command(adaSubscription, adaLocation, "suspend")).toMatchObject({ status: "suspended", live: false })
    const held = (await rows<Result>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        toNumber: "+441632960001",
        fromNumber: "+447700900123",
        callScope: "customer_phone",
        providerCallRef: "call_activation_suspended",
        agentId: "agent_ada_01",
        now: "2026-12-12T15:00:00.000Z",
        bodySha256: "c".repeat(64),
      })],
    ))[0]?.result
    expect(held).toMatchObject({ status: "denied", reason: "location_suspended", billable: false })
    const bound = (await rows<Result>(
      `select admin_private.commercial_usage_bind_inbound_admission_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        providerCallRef: "call_activation_admitted",
        toNumber: "+441632960001",
        admissionRef,
        agentVersion: 4,
        now: "2026-12-12T15:00:00.000Z",
      })],
    ))[0]?.result
    expect(bound).toMatchObject({ status: "bound", admissionRef })
    expect(await command(adaSubscription, adaLocation, "recover")).toMatchObject({ status: "closed", live: false })
    const afterRecover = (await rows<Result>(
      `select public.commercial_operational_reserve_inbound_v1($1::jsonb) as result`,
      [JSON.stringify({
        environment: "dev",
        toNumber: "+441632960001",
        fromNumber: "+447700900123",
        callScope: "customer_phone",
        providerCallRef: "call_activation_recovered",
        agentId: "agent_ada_01",
        now: "2026-12-12T15:00:00.000Z",
        bodySha256: "d".repeat(64),
      })],
    ))[0]?.result
    expect(afterRecover).toMatchObject({ status: "denied", reason: "location_release_closed", billable: false })
    expect(await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_location_operational_releases where revoked_at is null",
    )).toEqual([{ n: 0 }])
    expect(await rows<{ n: number }>("select count(*)::int as n from public.service_provisions where state = 'LIVE'")).toEqual([{ n: 1 }])
  })
})
