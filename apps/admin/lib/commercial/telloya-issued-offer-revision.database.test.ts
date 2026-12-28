/**
 * PGlite rehearsal of issued-offer Admin reads and Managed Business Number-aware
 * replacement offers. Applies 20261221120000 in this disposable database only.
 * Does not apply SQL to DEV or Production. Does not enable feature flags.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { migrationHead, pendingMigrations } from "../recovery/manifest"
import { prepareCustomerInvitationLink } from "../communications/link"
import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementTitle,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../lib/commercial/telloya-hosted-approved-agreement"
import { telloyaProposedAgreementVersionRef } from "../../../../lib/commercial/telloya-proposed-connection-agreement"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { installTelloyaCatalogueFixture, telloyaCataloguePlans } from "./telloya-catalogue.fixture"

const db = new PGlite()
const admin = "c21c1200-0000-4000-8000-00000000a101"
const token = "c1".repeat(32)
const reason = "Approve the saved quotation after the offline demonstration."
const origin = "https://localhost"
const linkEnv = {
  COMMUNICATIONS_LINK_SECRET: "issued-offer-revision-mail-secret-32ch",
  COMMUNICATIONS_LINK_KEY_VERSION: "1",
}
const hostedConfirmations = JSON.stringify(telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })))

type Result = Record<string, unknown>

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(randomBytes(32).toString("hex"))
  const started = await rpc<Result>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(`login did not start: ${JSON.stringify(started)}`)
  const confirmed = await rpc<Result>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${JSON.stringify(confirmed)}`)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<Result>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function readyEnquiry(email: string) {
  const payload = {
    fullName: "Alex Owner",
    email,
    phone: "07123456789",
    businessName: "Willowbrook salon",
    websiteUrl: "",
    country: "United Kingdom",
    service: "telloya",
    subject: "Telloya receptionist",
    details: "Please set up Telloya.",
    source: "telloya",
    planTier: "growth",
    locations: "Willowbrook salon",
    guardInterested: false,
    guardLocationCount: 0,
  }
  const enquiryId = (await db.query<{ id: string }>(
    `insert into public.enquiries(submission_key, fingerprint, source, payload, internal_status, ack_status)
     values (gen_random_uuid(), md5($1::text), 'telloya', $1::jsonb, 'SKIPPED', 'SKIPPED') returning id`,
    [JSON.stringify(payload)],
  )).rows[0].id
  const publicRef = `TY-26-${enquiryId.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6).padEnd(6, "2")}`
  await db.query("update public.enquiries set public_ref = $2 where id = $1", [enquiryId, publicRef])
  await db.query(
    `insert into admin_private.telloya_admin_demos(enquiry_id, status, completed_at, timezone, note, record_version)
     values ($1, 'COMPLETED', now(), 'Europe/London', 'Finished offline.', 2)`,
    [enquiryId],
  )
  expect((await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "bootstrap", { enquiryId },
  ])).status).toBe("success")
  let current = (await rows<{ id: string; record_version: number; customer_id: string; business_id: string }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1, 'email', $2, $3, $4)`,
    [current.customer_id, email, admin, reason],
  )
  const membershipVersion = (await rows<{ record_version: number }>(
    "select record_version from public.business_memberships where customer_id = $1 and business_id = $2",
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect((await rpc<Result>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion, "verified", reason, randomUUID(),
  ])).status).toBe("success")
  expect((await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: "Willowbrook salon",
      country: "United Kingdom",
    },
  ])).status).toBe("success")
  const guard = (await db.query<{ id: string }>(
    `insert into public.locations(business_id, location_name, country)
     values ($1, 'Guard annex', 'United Kingdom') returning id`,
    [current.business_id],
  )).rows[0].id
  current = (await rows<{ id: string; record_version: number; customer_id: string; business_id: string }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  await db.exec(syntheticPurchasingEstablishmentSql(current.business_id, admin, "GB"))
  return { enquiryId, ...current, guardId: guard, publicRef }
}

async function saveDraft(input: {
  enquiryId: string
  managed: boolean
  guardIds: string[]
  tier?: "basic" | "growth" | "pro"
}) {
  const saved = await rpc<Result>("telloya_offer_draft_command_v1", [
    token, randomUUID(), "save", {
      enquiryId: input.enquiryId,
      expectedVersion: 0,
      planTier: input.tier ?? "growth",
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: "",
      proposedGuardQuantity: input.guardIds.length,
      guardLocationIds: input.guardIds,
      proposedManagedBusinessNumber: input.managed,
      overageOptIn: false,
      overageCapPence: null,
      notes: "Quotation for issued-offer revision coverage.",
    },
  ])
  expect(saved).toMatchObject({ status: "success", version: 1 })
  return saved
}

async function issue(enquiryId: string, amount: number) {
  const prepared = await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
    token, randomUUID(), enquiryId, 1, reason,
  ])
  expect(prepared).toMatchObject({ status: "success", amountMinor: amount })
  const offer = (await rows<{
    id: string
    public_ref: string
    amount_minor: number
    terms_ref: string
    plan_version_id: string
    customer_id: string
    record_version: number
    state: string
  }>(
    `select sub.id, sub.public_ref, sub.amount_minor, sub.terms_ref, sub.plan_version_id,
            sub.customer_id, sub.record_version, sub.state
     from public.onboarding_requests request
     join public.commercial_subscriptions sub on sub.id = request.commercial_subscription_id
     where request.enquiry_id = $1`,
    [enquiryId],
  ))[0]
  expect(offer.state).toBe("OFFERED")
  return { ...prepared, offer }
}

function invitationHashes(requestId: string) {
  return [1, 2, 3].map(generation => prepareCustomerInvitationLink(requestId, generation, linkEnv, 1)!.tokenHash)
}

async function provisionTestRecipient(email: string, customerId: string) {
  const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
  await db.query(
    `insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'issued-revision')`,
    [grantRef, customerId, email],
  )
  const result = await rpc<Result>("telloya_offer_mail_test_recipient_provision_v1", [
    grantRef, randomUUID(), customerId, email, "issued-revision",
  ])
  expect(result).toMatchObject({ status: "success", customerId, enabled: true })
}

async function approveOfferTemplate() {
  const already = (await rows<{ n: number }>(
    `select count(*)::int as n from admin_private.communication_templates
     where template_key = 'TELLOYA_OFFER' and status = 'APPROVED'
       and body_text_template = admin_private.telloya_offer_composer_contract_body_v1()`,
  ))[0].n
  if (already > 0) return
  const draft = (await rows<{ id: string; record_version: number }>(
    `select id, record_version from admin_private.communication_templates
     where template_key = 'TELLOYA_OFFER' and status = 'DRAFT' order by version desc limit 1`,
  ))[0]
  expect(draft).toBeTruthy()
  await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [token])
  expect(await rpc<Result>("admin_settings_command_v1", [
    token, randomUUID(), "approve_template_draft", { id: draft.id }, draft.record_version,
  ])).toMatchObject({ status: "success" })
}

function acceptPayload(offer: Result) {
  const agreement = offer.agreement as { versionRef: string; confirmations: { key: string }[] }
  const conditions = offer.conditions as Record<string, unknown>
  const confirmations: Record<string, boolean> = {}
  for (const item of agreement.confirmations) confirmations[item.key] = true
  return {
    offerVersion: offer.offerVersion,
    priceMinor: offer.priceMinor,
    taxBehaviour: offer.taxBehaviour,
    taxMinor: offer.taxMinor ?? null,
    cadence: offer.cadence,
    agreementRef: agreement.versionRef,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations,
    conditions: {
      ...conditions,
      overageOptIn: false,
      overageCapMinor: null,
    },
  }
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261227160000_intake_preserve_customer_identity_v1.sql", "20261228120000_customer_portal_message_action_status_v1.sql"])
  expect(migrationHead.filename).toBe("20261228120000_customer_portal_message_action_status_v1.sql")
  expect(migrationHead.appliedToDev).toBe(false)
  expect(migrationHead.containsDataChange).toBe(false)
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values ('${admin}', 'admin@profilerelaunch.com', now());
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
  `)
  await installTelloyaCatalogueFixture(db, admin)
}, 180_000)

afterAll(async () => {
  await db.close()
})

describe("Telloya issued offer display and revision", () => {
  it("summarises Willowbrook Growth plus Managed Business Number from the issued offer", async () => {
    const opened = await readyEnquiry("willowbrook.growth.mbn@example.test")
    await saveDraft({ enquiryId: opened.enquiryId, managed: true, guardIds: [] })
    const issued = await issue(opened.enquiryId, 8899)
    const panel = await rpc<Result>("telloya_offer_admin_v1", [token, opened.enquiryId])
    expect(panel).toMatchObject({
      status: "ready",
      subscriptionId: issued.offer.id,
      offerRef: issued.offer.public_ref,
      state: "OFFERED",
      amountMinor: 8899,
      tier: "GROWTH",
      includedMinutes: 300,
      managedBusinessNumberIncluded: true,
      managedBusinessNumberAmountMinor: 999,
      managedRoutingMinutes: 1000,
      connectionMethod: "managed_business_number",
      guardQuantity: 0,
      agreementVersionRef: issued.offer.terms_ref,
    })
    expect(issued.offer.amount_minor).toBe(8899)
    expect((await rows<{ routing_minutes: number }>(
      "select routing_minutes from admin_private.commercial_offer_managed_number where subscription_id = $1",
      [issued.offer.id],
    ))[0].routing_minutes).toBe(1000)
  })

  it("preserves Managed Business Number on replacement, binds the current agreement, and keeps the original in history", async () => {
    const opened = await readyEnquiry("revise.growth.mbn@example.test")
    await saveDraft({ enquiryId: opened.enquiryId, managed: true, guardIds: [] })
    const issued = await issue(opened.enquiryId, 8899)
    const originalTerms = issued.offer.terms_ref
    const authId = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [
      authId, "revise.growth.mbn@example.test",
    ])
    const session = await portalSession("revise.growth.mbn@example.test", authId)
    const requested = await rpc<Result>("telloya_offer_amendment_v1", [
      session, randomUUID(), issued.offer.public_ref, "Please add Relaunch Guard and keep Managed Business Number.",
    ])
    expect(requested).toMatchObject({ status: "recorded" })
    const unchanged = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), requested.amendmentId, 1, "REVISED", telloyaCataloguePlans.growthCap1, [], null,
    ])
    expect(unchanged).toMatchObject({
      status: "unchanged",
      subscriptionId: issued.offer.id,
      amountMinor: 8899,
    })
    expect((await rows<{ state: string }>("select state from public.commercial_subscriptions where id = $1", [issued.offer.id]))[0].state).toBe("OFFERED")

    const revised = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), requested.amendmentId, 1, "REVISED", telloyaCataloguePlans.growthCap1, [opened.guardId], null,
    ])
    expect(revised).toMatchObject({
      status: "recorded",
      decision: "REVISED",
      amountMinor: 9898,
      guardLocationCount: 1,
      managedBusinessNumber: true,
    })
    expect(revised.subscriptionId).not.toBe(issued.offer.id)
    expect(revised.agreementVersionRef).toBe(originalTerms)
    const chain = await rows<{ id: string; state: string; amount_minor: number; terms_ref: string }>(
      "select id, state, amount_minor, terms_ref from public.commercial_subscriptions where id = any($1::uuid[]) order by state",
      [[issued.offer.id, revised.subscriptionId]],
    )
    expect(chain).toEqual([
      { id: issued.offer.id, state: "CANCELED", amount_minor: 8899, terms_ref: originalTerms },
      { id: revised.subscriptionId, state: "OFFERED", amount_minor: 9898, terms_ref: originalTerms },
    ])
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_offer_managed_number where subscription_id = $1",
      [issued.offer.id],
    ))[0].n).toBe(1)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_offer_managed_number where subscription_id = $1",
      [revised.subscriptionId],
    ))[0].n).toBe(1)
    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [session, issued.offer.public_ref])).toMatchObject({
      status: "unavailable",
    })
    const discovered = await rpc<Result>("customer_portal_commercial_offer_v1", [session, String(revised.offerRef)])
    expect(discovered).toMatchObject({
      status: "ready",
      priceMinor: 9898,
    })
    const conditions = discovered.conditions as Record<string, unknown>
    expect(conditions.managedBusinessNumberIncluded).toBe(true)
    expect((discovered.agreement as { versionRef: string }).versionRef).toBe(originalTerms)
    const accepted = await rpc<Result>("customer_portal_commercial_offer_command_v1", [
      session, randomUUID(), String(revised.offerRef), JSON.stringify(acceptPayload(discovered)),
    ])
    expect(accepted).toMatchObject({ status: "success" })
  })

  it("covers existing-number, explicit Managed Business Number removal, both add-ons, and failed replacements", async () => {
    const existing = await readyEnquiry("revise.existing@example.test")
    await saveDraft({ enquiryId: existing.enquiryId, managed: false, guardIds: [] })
    const existingIssued = await issue(existing.enquiryId, 7900)
    const existingAuth = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [
      existingAuth, "revise.existing@example.test",
    ])
    const existingSession = await portalSession("revise.existing@example.test", existingAuth)
    const existingRequest = await rpc<Result>("telloya_offer_amendment_v1", [
      existingSession, randomUUID(), existingIssued.offer.public_ref, "Please add Guard only.",
    ])
    const existingRevised = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), existingRequest.amendmentId, 1, "REVISED", telloyaCataloguePlans.growthCap1, [existing.guardId], false,
    ])
    expect(existingRevised).toMatchObject({ status: "recorded", amountMinor: 8899, managedBusinessNumber: false })
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_offer_managed_number where subscription_id = $1",
      [existingRevised.subscriptionId],
    ))[0].n).toBe(0)

    const remove = await readyEnquiry("revise.remove.mbn@example.test")
    await saveDraft({ enquiryId: remove.enquiryId, managed: true, guardIds: [] })
    const removeIssued = await issue(remove.enquiryId, 8899)
    const removeAuth = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [
      removeAuth, "revise.remove.mbn@example.test",
    ])
    const removeSession = await portalSession("revise.remove.mbn@example.test", removeAuth)
    const removeRequest = await rpc<Result>("telloya_offer_amendment_v1", [
      removeSession, randomUUID(), removeIssued.offer.public_ref, "Please keep Growth without Managed Business Number.",
    ])
    const removed = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), removeRequest.amendmentId, 1, "REVISED", telloyaCataloguePlans.growthCap1, [], false,
    ])
    expect(removed).toMatchObject({ status: "recorded", amountMinor: 7900, managedBusinessNumber: false })
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_offer_managed_number where subscription_id = $1",
      [removed.subscriptionId],
    ))[0].n).toBe(0)
    expect((await rows<{ state: string; amount_minor: number }>(
      "select state, amount_minor from public.commercial_subscriptions where id = $1",
      [removeIssued.offer.id],
    ))[0]).toEqual({ state: "CANCELED", amount_minor: 8899 })

    const both = await readyEnquiry("revise.both@example.test")
    await saveDraft({ enquiryId: both.enquiryId, managed: true, guardIds: [both.guardId] })
    const bothIssued = await issue(both.enquiryId, 9898)
    const bothAuth = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [
      bothAuth, "revise.both@example.test",
    ])
    const bothSession = await portalSession("revise.both@example.test", bothAuth)
    const bothRequest = await rpc<Result>("telloya_offer_amendment_v1", [
      bothSession, randomUUID(), bothIssued.offer.public_ref, "Please move this to Pro and keep both add-ons.",
    ])
    const bothRevised = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), bothRequest.amendmentId, 1, "REVISED", telloyaCataloguePlans.proCap1, [both.guardId], true,
    ])
    expect(bothRevised).toMatchObject({
      status: "recorded",
      amountMinor: 13998,
      guardLocationCount: 1,
      managedBusinessNumber: true,
    })
    const bothDiscovered = await rpc<Result>("customer_portal_commercial_offer_v1", [bothSession, String(bothRevised.offerRef)])
    expect(bothDiscovered).toMatchObject({ status: "ready", priceMinor: 13998 })
    expect((bothDiscovered.conditions as Record<string, unknown>).managedBusinessNumberIncluded).toBe(true)
    const composed = await rpc<Result>("telloya_offer_compose_context_v1", [
      token, bothRevised.subscriptionId, "https://localhost",
    ])
    expect(composed).toMatchObject({ status: "ready", totalPrice: "£139.98", draftEstimate: false })
    expect(String(composed.managedNumberText)).toContain("1,000 mobile routing minutes")

    const failed = await readyEnquiry("revise.failed@example.test")
    await saveDraft({ enquiryId: failed.enquiryId, managed: true, guardIds: [] })
    const failedIssued = await issue(failed.enquiryId, 8899)
    const failedAuth = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [
      failedAuth, "revise.failed@example.test",
    ])
    const failedSession = await portalSession("revise.failed@example.test", failedAuth)
    const failedRequest = await rpc<Result>("telloya_offer_amendment_v1", [
      failedSession, randomUUID(), failedIssued.offer.public_ref, "Please change this to an unapproved plan.",
    ])
    const rejected = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), failedRequest.amendmentId, 1, "REVISED", telloyaCataloguePlans.growthCap2, [], true,
    ])
    expect(rejected).toMatchObject({ status: "terms_unconfigured" })
    expect((await rows<{ state: string; amount_minor: number }>(
      "select state, amount_minor from public.commercial_subscriptions where id = $1",
      [failedIssued.offer.id],
    ))[0]).toEqual({ state: "OFFERED", amount_minor: 8899 })
    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [failedSession, failedIssued.offer.public_ref])).toMatchObject({
      status: "ready",
      priceMinor: 8899,
    })
  })

  it("reproduces hosted B→C catalogue cutover: current Growth default, Guard preview, replacement mail, history", async () => {
    const email = "hosted.bc.revision@example.test"
    const opened = await readyEnquiry(email)
    await db.query(
      `insert into public.commercial_agreement_versions(
        product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      )
      select 'TELLOYA', $1, $2, $3, $4,
        admin_private.commercial_agreement_hash_v1('TELLOYA', $1, $2, $3, $4, $5::jsonb),
        $5::jsonb, 'APPROVED', $6, now()
      where not exists (
        select 1 from public.commercial_agreement_versions
        where product_code = 'TELLOYA' and version_ref = $1
      )`,
      [
        telloyaHostedApprovedAgreementVersionRef,
        telloyaHostedApprovedAgreementTitle,
        telloyaHostedApprovedAgreementBody,
        telloyaHostedApprovedAgreementCancellation,
        hostedConfirmations,
        admin,
      ],
    )
    const growthB = "c21c1200-0000-4000-8000-00000000b201"
    const growthBConditions = "c21c1200-0000-4000-8000-00000000b202"
    const closedAt = (await rows<{ closed_at: string }>(
      `update public.plan_versions
       set effective_to = clock_timestamp()
       where id = $1 and (effective_to is null or effective_to > now())
       returning effective_to as closed_at`,
      [telloyaCataloguePlans.growthCap1],
    ))[0].closed_at
    const nextVersion = (await rows<{ n: number }>(
      "select coalesce(max(version_number), 0) + 1 as n from public.plan_versions where product_code = 'TELLOYA'",
    ))[0].n
    await db.query(
      `insert into public.plan_versions(
        id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
        amount_minor, tax_behaviour, terms_ref
      ) values ($1, 'TELLOYA', $2, 'GROWTH', 'DRAFT', $3::timestamptz, 'MONTH', 'GBP', 7900, 'NOT_APPLICABLE', $4)`,
      [growthB, nextVersion, closedAt, telloyaHostedApprovedAgreementVersionRef],
    )
    await db.query(
      `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
       select $1, component_code, quantity_limit, scope
       from public.plan_components where plan_version_id = $2`,
      [growthB, telloyaCataloguePlans.growthCap1],
    )
    await db.query(
      `insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      )
      select $1, $2, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        'APPROVED', $3, now()
      from public.commercial_plan_conditions where plan_version_id = $4`,
      [growthBConditions, growthB, admin, telloyaCataloguePlans.growthCap1],
    )
    await db.query(
      "update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1",
      [growthB, admin],
    )
    await saveDraft({ enquiryId: opened.enquiryId, managed: true, guardIds: [] })
    const issued = await issue(opened.enquiryId, 8899)
    expect(issued.offer.terms_ref).toBe(telloyaHostedApprovedAgreementVersionRef)
    expect(issued.offer.plan_version_id).toBe(growthB)
    expect(issued.offer.amount_minor).toBe(8899)

    const adopted = (await db.query<{ value: Result }>(
      "select admin_private.telloya_adopt_connection_agreement_v1() as value",
    )).rows[0].value
    expect(adopted).toMatchObject({ status: "ok", versionRef: telloyaProposedAgreementVersionRef })
    expect(Number(adopted.clonedPlans)).toBeGreaterThanOrEqual(1)

    const originalPlan = (await rows<{ status: string; effective_to: string | null; terms_ref: string }>(
      "select status, effective_to, terms_ref from public.plan_versions where id = $1",
      [growthB],
    ))[0]
    expect(originalPlan.terms_ref).toBe(telloyaHostedApprovedAgreementVersionRef)
    expect(originalPlan.effective_to).toBeTruthy()
    expect(issued.offer.plan_version_id).toBe(growthB)
    const currentGrowth = (await rows<{ id: string; amount_minor: number }>(
      `select id, amount_minor from public.plan_versions
       where product_code = 'TELLOYA' and tier_code = 'GROWTH' and status = 'APPROVED'
         and terms_ref = $1
         and (effective_to is null or effective_to > now())
       order by version_number desc`,
      [telloyaProposedAgreementVersionRef],
    ))[0]
    expect(currentGrowth.id).not.toBe(growthB)
    expect(currentGrowth.amount_minor).toBe(7900)

    const panel = await rpc<Result>("telloya_offer_admin_v1", [token, opened.enquiryId])
    const plans = panel.plans as { id: string; tier: string; label: string; amountMinor: number; includedMinutes: number | null; locationCap: number }[]
    expect(plans.map(plan => plan.id)).not.toContain(growthB)
    expect(plans.some(plan => plan.id === currentGrowth.id && plan.tier === "GROWTH")).toBe(true)
    expect(panel.planVersionId).toBe(growthB)
    const liveGrowth = plans.filter(plan => plan.tier === "GROWTH")
    expect(liveGrowth).toHaveLength(1)
    expect(liveGrowth[0].id).toBe(currentGrowth.id)
    expect(liveGrowth[0].id).not.toBe(telloyaCataloguePlans.basicCap1)
    expect(liveGrowth[0].amountMinor + 999).toBe(8899)
    expect(liveGrowth[0].amountMinor + 999 + 999).toBe(9898)

    const authId = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [authId, email])
    const session = await portalSession(email, authId)
    const requested = await rpc<Result>("telloya_offer_amendment_v1", [
      session, randomUUID(), issued.offer.public_ref, "Please keep Managed Business Number and add Guard for the annex.",
    ])
    expect(requested).toMatchObject({ status: "recorded" })
    expect(await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), requested.amendmentId, 1, "REVISED", growthB, [opened.guardId], true,
    ])).toMatchObject({ status: "terms_unconfigured" })
    expect((await rows<{ state: string; terms_ref: string }>(
      "select state, terms_ref from public.commercial_subscriptions where id = $1",
      [issued.offer.id],
    ))[0]).toEqual({ state: "OFFERED", terms_ref: telloyaHostedApprovedAgreementVersionRef })

    const revised = await rpc<Result>("telloya_offer_revision_v1", [
      token, randomUUID(), requested.amendmentId, 1, "REVISED", currentGrowth.id, [opened.guardId], true,
    ])
    expect(revised).toMatchObject({
      status: "recorded",
      decision: "REVISED",
      amountMinor: 9898,
      guardLocationCount: 1,
      managedBusinessNumber: true,
      agreementVersionRef: telloyaProposedAgreementVersionRef,
      previousSubscriptionId: issued.offer.id,
    })
    expect(revised.subscriptionId).not.toBe(issued.offer.id)

    const chain = await rows<{ id: string; state: string; amount_minor: number; terms_ref: string; plan_version_id: string }>(
      "select id, state, amount_minor, terms_ref, plan_version_id from public.commercial_subscriptions where id = any($1::uuid[]) order by state",
      [[issued.offer.id, revised.subscriptionId]],
    )
    expect(chain).toEqual([
      {
        id: issued.offer.id,
        state: "CANCELED",
        amount_minor: 8899,
        terms_ref: telloyaHostedApprovedAgreementVersionRef,
        plan_version_id: growthB,
      },
      {
        id: revised.subscriptionId,
        state: "OFFERED",
        amount_minor: 9898,
        terms_ref: telloyaProposedAgreementVersionRef,
        plan_version_id: currentGrowth.id,
      },
    ])
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.commercial_subscriptions where business_id = $1",
      [opened.business_id],
    ))[0].n).toBe(2)

    expect(await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])).toMatchObject({ status: "denied", reason: "offer_mismatch" })
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.commercial_subscriptions where business_id = $1",
      [opened.business_id],
    ))[0].n).toBe(2)

    const composed = await rpc<Result>("telloya_offer_compose_context_v1", [
      token, revised.subscriptionId, origin,
    ])
    expect(composed).toMatchObject({
      status: "ready",
      planLabel: "Growth",
      totalPrice: "£98.98",
      draftEstimate: false,
    })
    expect(String(composed.managedNumberText)).toContain("1,000 mobile routing minutes")
    expect(String(composed.guardText)).toMatch(/1 location/)

    await db.query(
      "insert into admin_private.telloya_offer_mail_control(singleton, mail_enabled) values (true, true) on conflict (singleton) do update set mail_enabled = true",
    )
    await approveOfferTemplate()
    await provisionTestRecipient(email, issued.offer.customer_id)
    const requestId = (await rows<{ id: string }>(
      `select id from public.onboarding_requests
       where enquiry_id = $1 and state not in ('DECLINED','CLOSED')`,
      [opened.enquiryId],
    ))[0].id
    const hashes = invitationHashes(requestId)
    const newOffer = (await rows<{ record_version: number }>(
      "select record_version from public.commercial_subscriptions where id = $1",
      [revised.subscriptionId],
    ))[0]
    const queued = await rpc<Result>("telloya_offer_mail_v1", [
      token, randomUUID(), revised.subscriptionId, newOffer.record_version, origin, hashes,
    ])
    expect(queued).toMatchObject({ status: "queued", deliveryStatus: "NONE" })
    const replay = await rpc<Result>("telloya_offer_mail_v1", [
      token, randomUUID(), revised.subscriptionId, newOffer.record_version, origin, hashes,
    ])
    expect(replay).toMatchObject({ status: "replay", communicationId: queued.communicationId })
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
    ))[0].n).toBe(1)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where commercial_subscription_id = $1 and template_key = 'TELLOYA_OFFER'",
      [revised.subscriptionId],
    ))[0].n).toBe(1)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where commercial_subscription_id = $1 and template_key = 'TELLOYA_OFFER'",
      [issued.offer.id],
    ))[0].n).toBe(0)
    const stored = (await rows<{ body_text: string; body_html: string }>(
      "select body_text, body_html from public.communications where id = $1",
      [queued.communicationId],
    ))[0]
    expect(stored.body_text).toContain("£98.98")
    expect(stored.body_html).toContain("£98.98")
    expect(stored.body_text).toContain("Managed Business Number")
    expect(stored.body_html).not.toContain("£88.99")

    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [session, issued.offer.public_ref])).toMatchObject({
      status: "unavailable",
    })
    const discovered = await rpc<Result>("customer_portal_commercial_offer_v1", [session, String(revised.offerRef)])
    expect(discovered).toMatchObject({
      status: "ready",
      priceMinor: 9898,
    })
    expect((discovered.agreement as { versionRef: string }).versionRef).toBe(telloyaProposedAgreementVersionRef)
    expect((discovered.conditions as Record<string, unknown>).managedBusinessNumberIncluded).toBe(true)
  })
})
