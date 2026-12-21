/**
 * PGlite rehearsal of issued-offer Admin reads and Managed Business Number-aware
 * replacement offers. Applies 20261221120000 in this disposable database only.
 * Does not apply SQL to DEV or Production. Does not enable feature flags.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { installTelloyaCatalogueFixture, telloyaCataloguePlans } from "./telloya-catalogue.fixture"

const db = new PGlite()
const admin = "c21c1200-0000-4000-8000-00000000a101"
const token = "c1".repeat(32)
const reason = "Approve the saved quotation after the offline demonstration."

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
  expect(pendingMigrations().at(-1)?.filename).toBe("20261221120000_telloya_issued_offer_revision_v1.sql")
  expect(pendingMigrations().at(-1)?.appliedToDev).toBe(false)
  expect(pendingMigrations().at(-1)?.containsDataChange).toBe(false)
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
})
