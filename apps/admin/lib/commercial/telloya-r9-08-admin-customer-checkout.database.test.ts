/**
 * ADMIN-TY-R9-08 — actual Admin→Customer Checkout integration on disposable PG.
 *
 * Uses real Admin RPCs (demo transition, sales-context, draft save,
 * prepare-from-draft) then Customer offer view/accept and Checkout prepare.
 * Settlement uses injected fake Stripe facts only — no network, no email, no
 * hosted seed. Distinct from the R9-07 synthetic OFFERED insert dry-run.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import {
  assessCommercialSettlement,
  type PreparationFacts,
} from "../../../../lib/payments/commercial-settlement"
import type { CommercialCheckoutPreparation } from "../../../../lib/payments/commercial-checkout-initiation"
import { createFakePaymentProvider } from "../../../../lib/payments/fake"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import {
  installTelloyaCatalogueFixture,
  telloyaCatalogueFixtureMarker,
  telloyaCataloguePlans,
  telloyaPublishedPrices,
} from "./telloya-catalogue.fixture"
import { telloyaProposedMonthlyMinor } from "./telloya-catalogue-proposal"
import {
  initiateTelloyaCommercialCheckout,
  telloyaCommercialCheckoutReturnState,
  type TelloyaCheckoutPlanGate,
} from "./telloya-checkout-initiation"

const db = new PGlite()
const admin = "c9080000-0000-4000-8000-00000000ac08"
const token = "c8".repeat(32)
const reason = "R9-08 disposable Admin-to-Customer Checkout rehearsal."
const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const origin = "https://customer.profilerelaunch.com"

const people = [
  ["c9080000-0000-4000-8000-0000000000a1", "c9080000-0000-4000-8000-0000000000d1", "r908.basic@example.test"],
  ["c9080000-0000-4000-8000-0000000000a2", "c9080000-0000-4000-8000-0000000000d2", "r908.growth1@example.test"],
  ["c9080000-0000-4000-8000-0000000000a3", "c9080000-0000-4000-8000-0000000000d3", "r908.growth2@example.test"],
  ["c9080000-0000-4000-8000-0000000000a4", "c9080000-0000-4000-8000-0000000000d4", "r908.pro@example.test"],
  ["c9080000-0000-4000-8000-0000000000a5", "c9080000-0000-4000-8000-0000000000d5", "r908.foreign@example.test"],
  ["c9080000-0000-4000-8000-0000000000a6", "c9080000-0000-4000-8000-0000000000d6", "r908.vat@example.test"],
  ["c9080000-0000-4000-8000-0000000000a7", "c9080000-0000-4000-8000-0000000000d7", "r908.amend@example.test"],
  ["c9080000-0000-4000-8000-0000000000a8", "c9080000-0000-4000-8000-0000000000d8", "r908.tenant@example.test"],
  ["c9080000-0000-4000-8000-0000000000a9", "c9080000-0000-4000-8000-0000000000d9", "r908.settle@example.test"],
  ["c9080000-0000-4000-8000-0000000000aa", "c9080000-0000-4000-8000-0000000000ea", "r908.terms@example.test"],
  ["c9080000-0000-4000-8000-0000000000ab", "c9080000-0000-4000-8000-0000000000eb", "r908.missing@example.test"],
  ["c9080000-0000-4000-8000-0000000000ac", "c9080000-0000-4000-8000-0000000000ec", "r908.recover@example.test"],
] as const

const sessions = new Map<string, string>()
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
  await rpc("customer_portal_confirm_otp_sent_v1", [pending])
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<Result>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function completeDemo(enquiryId: string) {
  const bookKey = randomUUID()
  const booked = await rpc<Result>("telloya_admin_demo_transition_v1", [
    token, enquiryId, 0, "BOOKED", "2026-11-28T10:00:00.000Z", "Europe/London", "Booked for R9-08 rehearsal.", bookKey,
  ])
  expect(booked).toMatchObject({ status: "recorded", demo_status: "BOOKED", version: 1 })
  expect(await rpc<Result>("telloya_admin_demo_transition_v1", [
    token, enquiryId, 0, "BOOKED", "2026-11-28T10:00:00.000Z", "Europe/London", "Booked for R9-08 rehearsal.", bookKey,
  ])).toMatchObject({ status: "replay", version: 1 })
  const completed = await rpc<Result>("telloya_admin_demo_transition_v1", [
    token, enquiryId, 1, "COMPLETED", "2026-11-28T11:00:00.000Z", "Europe/London", "Demo finished offline.", randomUUID(),
  ])
  expect(completed).toMatchObject({ status: "recorded", demo_status: "COMPLETED", version: 2 })
}

async function openJourney(email: string, planTier: "basic" | "growth" | "pro", opts?: {
  country?: string
  establishmentCountry?: string
  skipEstablishment?: boolean
}) {
  const country = opts?.country ?? "United Kingdom"
  const payload = {
    fullName: "R9-08 Owner",
    email,
    phone: "07123456789",
    businessName: `${email} shop`,
    websiteUrl: "",
    country,
    service: "telloya",
    subject: "Telloya receptionist",
    details: "Please set up Telloya for this shop.",
    source: "telloya",
    planTier,
    locations: "Main floor",
    guardInterested: true,
    guardLocationCount: 2,
  }
  const enquiryId = (await db.query<{ id: string }>(
    `insert into public.enquiries(submission_key, fingerprint, source, payload, internal_status, ack_status)
     values (gen_random_uuid(), md5($1::text), 'telloya', $1::jsonb, 'SKIPPED', 'SKIPPED') returning id`,
    [JSON.stringify(payload)],
  )).rows[0].id
  const publicRef = `TY-26-${enquiryId.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6).padEnd(6, "2")}`
  await db.query(`update public.enquiries set public_ref = $2 where id = $1`, [enquiryId, publicRef])

  await completeDemo(enquiryId)

  const bootstrap = await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "bootstrap", { enquiryId },
  ])
  expect(bootstrap.status).toBe("success")

  let current = (await rows<{ record_version: number; customer_id: string; business_id: string }>(
    `select record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]

  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     select $1, 'email', $2, $3, $4
     where not exists (
       select 1 from public.customer_contact_verifications
       where customer_id = $1 and channel = 'email' and verified_value = $2
     )`,
    [current.customer_id, email, admin, reason],
  )

  const membershipVersion = (await rows<{ record_version: number }>(
    `select record_version from public.business_memberships where customer_id = $1 and business_id = $2`,
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect((await rpc<Result>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion, "verified", reason, randomUUID(),
  ])).status).toBe("success")

  expect((await rpc<Result>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: `${email} main`,
      country,
    },
  ])).status).toBe("success")

  const guardA = (await db.query<{ id: string }>(
    `insert into public.locations(business_id, location_name, country)
     values ($1, 'Guard annex', $2) returning id`,
    [current.business_id, country],
  )).rows[0].id
  const guardB = (await db.query<{ id: string }>(
    `insert into public.locations(business_id, location_name, country)
     values ($1, 'Guard loft', $2) returning id`,
    [current.business_id, country],
  )).rows[0].id

  if (!opts?.skipEstablishment) {
    await db.exec(syntheticPurchasingEstablishmentSql(
      current.business_id,
      admin,
      opts?.establishmentCountry ?? "GB",
    ))
  }

  current = (await rows<{ record_version: number; customer_id: string; business_id: string }>(
    `select record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]

  return { enquiryId, publicRef, ...current, guardIds: [guardA, guardB] }
}

async function saveAndPrepare(opened: {
  enquiryId: string
  guardIds: string[]
}, planTier: "basic" | "growth" | "pro", guardCount: number) {
  const saved = await rpc<Result>("telloya_offer_draft_command_v1", [
    token, randomUUID(), "save", {
      enquiryId: opened.enquiryId,
      expectedVersion: 0,
      planTier,
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: null,
      proposedGuardQuantity: guardCount,
      guardLocationIds: opened.guardIds.slice(0, guardCount),
      overageOptIn: false,
      overageCapPence: null,
      notes: `R9-08 ${planTier} with ${guardCount} Guard.`,
    },
  ])
  expect(saved).toMatchObject({ status: "success", version: 1 })

  const prepareKey = randomUUID()
  const prepared = await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
    token, prepareKey, opened.enquiryId, 1, reason,
  ])
  expect(prepared.status).toBe("success")
  const replay = await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
    token, prepareKey, opened.enquiryId, 1, reason,
  ])
  expect(replay).toEqual(prepared)
  return prepared
}

async function offerRow(enquiryId: string) {
  return (await rows<{
    public_ref: string
    id: string
    amount_minor: number
    customer_id: string
    business_id: string
    record_version: number
    state: string
    terms_ref: string
  }>(
    `select sub.public_ref, sub.id, sub.amount_minor, sub.customer_id, sub.business_id,
            sub.record_version, sub.state, sub.terms_ref
     from public.onboarding_requests request
     join public.commercial_subscriptions sub on sub.id = request.commercial_subscription_id
     where request.enquiry_id = $1 and request.state = 'OFFERED'`,
    [enquiryId],
  ))[0]
}

async function acceptOffer(session: string, selector: string, priceMinor: number) {
  const readyOffer = await rpc<Result>("customer_portal_commercial_offer_v1", [session, selector])
  if (readyOffer.status !== "ready" && readyOffer.status !== "accepted") {
    throw new Error(`offer not ready ${JSON.stringify(readyOffer)}`)
  }
  const agreement = readyOffer.agreement as { versionRef: string }
  const conditions = readyOffer.conditions as Record<string, unknown>
  expect(String(agreement.versionRef)).toContain("TELLOYA-TEST-")
  expect(String(JSON.stringify(readyOffer))).toContain(telloyaCatalogueFixtureMarker)
  const accepted = await rpc<Result>("customer_portal_commercial_offer_command_v1", [
    session,
    randomUUID(),
    selector,
    JSON.stringify({
      offerVersion: readyOffer.offerVersion,
      priceMinor,
      taxBehaviour: readyOffer.taxBehaviour,
      taxMinor: readyOffer.taxMinor,
      cadence: readyOffer.cadence,
      agreementRef: agreement.versionRef,
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: { business_authority: true },
      conditions: { ...conditions, overageOptIn: false, overageCapMinor: null },
    }),
  ])
  return { accepted, readyOffer, agreementRef: agreement.versionRef }
}

async function activation(subscriptionId: string) {
  return (await rows<{ entitlements: number; evidence: number }>(
    `select
      (select count(*)::int from public.product_entitlements where commercial_subscription_id = $1) as entitlements,
      (select count(*)::int from public.commercial_payment_evidence where subscription_id = $1) as evidence`,
    [subscriptionId],
  ))[0]
}

function planGate(overrides: Partial<TelloyaCheckoutPlanGate> = {}): TelloyaCheckoutPlanGate {
  return {
    tier: "GROWTH",
    guardLocations: 1,
    amountMinor: 8899,
    guardChargeMinor: 999,
    agreementStatus: "APPROVED",
    agreementHash: "hash",
    taxApproval: "APPROVED",
    offerStatus: "ACCEPTED",
    pendingAmendment: false,
    businessAuthorityVerified: true,
    customerMatches: true,
    ...overrides,
  }
}

function fakePrep(args: {
  amountMinor: number
  guardQuantity: number
  guardChargeMinor: number
  customerId: string
  subscriptionId: string
  acceptanceId: string
  priceOperationId: string
  providerOperationId: string
}): CommercialCheckoutPreparation {
  return {
    providerOperationId: args.providerOperationId,
    priceOperationId: args.priceOperationId,
    idempotencyKey: args.providerOperationId,
    priceIdempotencyKey: args.priceOperationId,
    customerId: args.customerId,
    commercialSubscriptionId: args.subscriptionId,
    acceptanceId: args.acceptanceId,
    amountMinor: args.amountMinor,
    currency: "GBP",
    cadence: "MONTH",
    productName: "Telloya",
    taxBehaviour: "NOT_APPLICABLE",
    guardQuantity: args.guardQuantity,
    guardChargeMinor: args.guardChargeMinor,
    overageOptIn: false,
    stripeCustomerId: null,
    stripePriceId: null,
    stripeProductId: null,
    checkoutSessionId: null,
    providerOperationStatus: "PENDING",
  }
}

beforeAll(async () => {
    expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql", "20261223200000_telloya_operational_e2e_v1.sql", "20261223210000_telloya_activation_lifecycle_v1.sql", "20261224120000_telloya_operational_inbound_caller_v1.sql", "20261224180000_telloya_e2e_remediation_v1.sql"])
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ${people.map(([, auth, email]) => `('${auth}', '${email}', now())`).join(",\n")};
    update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${token}', '${admin}', now());
    insert into public.customers(id, full_name, email) values
      ${people.map(([id, , email]) => `('${id}', 'Owner', '${email}')`).join(",\n")};
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
    select id, 'email', email, '${admin}', '${reason}' from public.customers where email like 'r908.%@example.test';
  `)
  await installTelloyaCatalogueFixture(db, admin)
  for (const [, auth, email] of people) sessions.set(email, await portalSession(email, auth))
}, 240_000)

afterAll(async () => {
  await db.close()
})

describe("ADMIN-TY-R9-08 Admin draft → Customer accept → Checkout (disposable)", () => {
  it("walks Basic £49 through actual prepare-from-draft, accept, Checkout prepare, and fake Checkout URL", async () => {
    const email = "r908.basic@example.test"
    const opened = await openJourney(email, "basic")
    const prepared = await saveAndPrepare(opened, "basic", 0)
    expect(prepared.amountMinor).toBe(telloyaPublishedPrices.basicMinor)
    expect(prepared.amountMinor).toBe(telloyaProposedMonthlyMinor("BASIC", 0))

    const row = await offerRow(opened.enquiryId)
    expect(row).toMatchObject({ amount_minor: 4900, state: "OFFERED" })
    expect(row.terms_ref).toContain("TELLOYA-TEST-BASIC")

    const session = sessions.get(email) ?? ""
    expect((await acceptOffer(session, row.public_ref, 4900)).accepted.status).toBe("success")

    const checkoutKey = randomUUID()
    const started = await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, checkoutKey, row.public_ref,
    ])
    expect(started).toMatchObject({ status: "success", amountMinor: 4900, existing: false })
    const replayed = await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, checkoutKey, row.public_ref,
    ])
    expect(replayed).toMatchObject({
      status: "success",
      amountMinor: 4900,
      existing: true,
      acceptanceId: started.acceptanceId,
      priceOperationId: started.priceOperationId,
      providerOperationId: started.providerOperationId,
      commercialSubscriptionId: started.commercialSubscriptionId,
    })

    const provider = createFakePaymentProvider()
    const fake = await initiateTelloyaCommercialCheckout({
      preparation: fakePrep({
        amountMinor: 4900,
        guardQuantity: 0,
        guardChargeMinor: 0,
        customerId: row.customer_id,
        subscriptionId: row.id,
        acceptanceId: String(started.acceptanceId),
        priceOperationId: String(started.priceOperationId),
        providerOperationId: String(started.providerOperationId),
      }),
      plan: planGate({ tier: "BASIC", guardLocations: 0, amountMinor: 4900, guardChargeMinor: 0 }),
      deps: {
        provider,
        origin,
        offerRef: row.public_ref,
        telloyaStripeTestCheckoutAuthorized: false,
        ensureStripeCustomer: async () => "cus_R908Basic01",
        recordPrice: async () => true,
        recordCheckout: async () => ({ ok: true, activated: false }),
      },
    })
    expect(fake).toMatchObject({ status: "ready" })
    if (fake.status === "ready") {
      expect(fake.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//)
      expect(fake.billing.state).toBe("verifying")
    }
    expect(telloyaCommercialCheckoutReturnState()).toEqual({
      state: "verifying",
      message: "We're checking your payment. Your payment is not yet confirmed in your account, and your service hasn't started. If you completed Checkout, please don't start another payment while verification is in progress.",
    })
    expect(telloyaCommercialCheckoutReturnState().message).not.toMatch(/Nothing has been paid/)
    expect((await activation(row.id)).entitlements).toBe(0)
  })

  it("walks Growth + 1 Guard (£88.99) and Growth + 2 Guard (£98.98) on the Admin draft path", async () => {
    for (const [email, guards, amount] of [
      ["r908.growth1@example.test", 1, 8899],
      ["r908.growth2@example.test", 2, 9898],
    ] as const) {
      expect(telloyaProposedMonthlyMinor("GROWTH", guards)).toBe(amount)
      const opened = await openJourney(email, "growth")
      const prepared = await saveAndPrepare(opened, "growth", guards)
      expect(prepared.amountMinor).toBe(amount)
      const row = await offerRow(opened.enquiryId)
      expect(row.amount_minor).toBe(amount)
      const session = sessions.get(email) ?? ""
      expect((await acceptOffer(session, row.public_ref, amount)).accepted.status).toBe("success")
      const started = await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
        session, randomUUID(), row.public_ref,
      ])
      expect(started).toMatchObject({ status: "success", amountMinor: amount })
      const guardRows = await rows<{ location_id: string }>(
        `select location_id from admin_private.commercial_offer_guard_locations
         where subscription_id = $1 order by location_id`,
        [row.id],
      )
      expect(guardRows).toHaveLength(guards)
    }
  })

  it("walks Pro £120 through accept and Checkout prepare", async () => {
    const email = "r908.pro@example.test"
    const opened = await openJourney(email, "pro")
    const prepared = await saveAndPrepare(opened, "pro", 0)
    expect(prepared.amountMinor).toBe(12000)
    const row = await offerRow(opened.enquiryId)
    const session = sessions.get(email) ?? ""
    expect((await acceptOffer(session, row.public_ref, 12000)).accepted.status).toBe("success")
    expect(await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, randomUUID(), row.public_ref,
    ])).toMatchObject({ status: "success", amountMinor: 12000 })
  })

  it("settles only from verified invoice.paid facts and refuses checkout.session as payment", async () => {
    const email = "r908.settle@example.test"
    const opened = await openJourney(email, "growth")
    await saveAndPrepare(opened, "growth", 0)
    const row = await offerRow(opened.enquiryId)
    const session = sessions.get(email) ?? ""
    expect((await acceptOffer(session, row.public_ref, 7900)).accepted.status).toBe("success")
    const started = await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, randomUUID(), row.public_ref,
    ])
    expect(started).toMatchObject({ status: "success", amountMinor: 7900 })

    const current = (await rows<{
      subscription_version: number
      request_id: string
      request_version: number
      business_id: string
    }>(
      `select subscription.record_version as subscription_version, request.id as request_id,
              request.record_version as request_version, subscription.business_id
       from public.commercial_subscriptions subscription
       join public.onboarding_requests request on request.commercial_subscription_id = subscription.id
       where subscription.id = $1`,
      [row.id],
    ))[0]
    const early = await rpc<Result>("admin_commercial_begin_setup_v1", [
      token, randomUUID(), row.id, current.subscription_version,
      JSON.stringify({
        customerId: row.customer_id,
        businessId: current.business_id,
        onboardingRequestId: current.request_id,
        onboardingVersion: current.request_version,
        reason,
      }),
    ])
    expect(early).toMatchObject({ status: "denied", reason: "payment" })

    const ids = {
      priceId: "price_R908Settle01",
      sessionId: "cs_test_r908settle01",
      eventId: "evt_r908settle01",
      invoiceId: "in_r908settle01",
      stripeSubscriptionId: "sub_r908settle01",
      stripeCustomer: "cus_r908settle01",
    }
    expect((await rpc<Result>("commercial_payment_record_price_v1", [
      started.priceOperationId, ids.priceId, "prod_R908Settle01",
    ])).status).toBe("success")
    await db.query(
      `insert into public.stripe_customer_maps(customer_id, stripe_customer_id) values ($1, $2)`,
      [row.customer_id, ids.stripeCustomer],
    )
    expect((await rpc<Result>("commercial_payment_record_checkout_v1", [
      started.providerOperationId, ids.sessionId,
    ])).status).toBe("success")

    const preparation: PreparationFacts = {
      productCode: "TELLOYA",
      checkoutSessionId: ids.sessionId,
      stripePriceId: ids.priceId,
      stripeCustomerId: ids.stripeCustomer,
      customerId: row.customer_id,
      commercialSubscriptionId: row.id,
      acceptanceId: String(started.acceptanceId),
      checkoutOperationId: String(started.providerOperationId),
      amountMinor: 7900,
      currency: "GBP",
      cadence: "MONTH",
      taxBehaviour: "NOT_APPLICABLE",
      guardQuantity: 0,
      livemode: false,
      subscriptionState: "PAYMENT_PENDING",
      stripeSubscriptionId: null,
      cancelAtPeriodEnd: false,
      evidence: [],
    }
    const checkoutPending = assessCommercialSettlement({
      enabled: true,
      route: "telloya",
      eventType: "checkout.session.completed",
      receipt: {
        received: true,
        eventId: "evt_r908checkout",
        eventType: "checkout.session.completed",
        objectId: ids.sessionId,
        livemode: false,
      },
      preparation,
      checkout: {
        id: ids.sessionId,
        livemode: false,
        customerId: ids.stripeCustomer,
        status: "complete",
        paymentStatus: "paid",
        mode: "subscription",
        metadata: {
          customerId: row.customer_id,
          commercialSubscriptionId: row.id,
          acceptanceId: String(started.acceptanceId),
          providerOperationId: String(started.providerOperationId),
        },
        subscriptionId: ids.stripeSubscriptionId,
      },
      invoice: null,
      subscription: null,
    })
    expect(checkoutPending).toMatchObject({ status: "pending", reason: "checkout_not_payment" })
    expect((await activation(row.id)).entitlements).toBe(0)
    expect((await activation(row.id)).evidence).toBe(0)
    expect(telloyaCommercialCheckoutReturnState().state).toBe("verifying")

    await rpc("payment_receive_stripe_event_v1", [ids.eventId, "invoice.paid", ids.invoiceId, false])
    const leased = await rpc<Result>("commercial_payment_invoice_claim_v1", [ids.eventId, ids.priceId, ids.stripeCustomer])
    const facts = {
      eventId: ids.eventId,
      invoiceId: ids.invoiceId,
      checkoutSessionId: ids.sessionId,
      stripeCustomerId: ids.stripeCustomer,
      stripeSubscriptionId: ids.stripeSubscriptionId,
      checkoutSubscriptionId: ids.stripeSubscriptionId,
      stripePriceId: ids.priceId,
      currency: "gbp",
      invoiceStatus: "paid",
      amountDueMinor: 7900,
      amountPaidMinor: 7900,
      quantity: 1,
      lineCount: 1,
      discountMinor: 0,
      taxMinor: 0,
      periodStart,
      periodEnd,
      billingReason: "subscription_create",
      livemode: false,
      automaticTax: false,
      trial: false,
      refunded: false,
      disputed: false,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: false,
      schedulePresent: false,
      subscriptionLivemode: false,
      subscriptionCustomerId: ids.stripeCustomer,
      subscriptionPriceId: ids.priceId,
      subscriptionQuantity: 1,
      subscriptionPeriodStart: periodStart,
      subscriptionPeriodEnd: periodEnd,
      commercialCustomerId: row.customer_id,
      commercialSubscriptionId: row.id,
      acceptanceId: String(started.acceptanceId),
      checkoutOperationId: String(started.providerOperationId),
      checkoutMode: "subscription",
      checkoutStatus: "complete",
      checkoutPaymentStatus: "paid",
      checkoutLivemode: false,
      checkoutCustomerId: ids.stripeCustomer,
      conflictingMetadata: false,
      checkoutMetadataCustomerId: row.customer_id,
      checkoutMetadataSubscriptionId: row.id,
      checkoutMetadataAcceptanceId: String(started.acceptanceId),
      checkoutMetadataOperationId: String(started.providerOperationId),
      subscriptionMetadataCustomerId: row.customer_id,
      subscriptionMetadataSubscriptionId: row.id,
      subscriptionMetadataAcceptanceId: String(started.acceptanceId),
      subscriptionMetadataOperationId: String(started.providerOperationId),
    }
    const forged = await rpc<Result>("commercial_payment_settle_initial_invoice_v1", [
      leased.jobId,
      leased.leaseToken,
      JSON.stringify({
        ...facts,
        commercialCustomerId: "00000000-0000-4000-8000-000000000097",
        checkoutMetadataCustomerId: "00000000-0000-4000-8000-000000000097",
      }),
    ])
    expect(["mismatch", "denied", "rejected"]).toContain(String(forged.status))
    expect((await activation(row.id)).evidence).toBe(0)

    // Re-claim after forged attempt if the lease was consumed.
    const eventId2 = "evt_r908settle02"
    await rpc("payment_receive_stripe_event_v1", [eventId2, "invoice.paid", "in_r908settle02", false])
    const leased2 = await rpc<Result>("commercial_payment_invoice_claim_v1", [eventId2, ids.priceId, ids.stripeCustomer])
    const settled = await rpc<Result>("commercial_payment_settle_initial_invoice_v1", [
      leased2.jobId,
      leased2.leaseToken,
      JSON.stringify({ ...facts, eventId: eventId2, invoiceId: "in_r908settle02" }),
    ])
    expect(settled.status).toBe("settled")
    expect((await activation(row.id))).toMatchObject({ entitlements: 0, evidence: 1 })
    const paid = await rpc<{ subscriptions: Result[] }>("customer_portal_setup_handover_v1", [session])
    expect(paid.subscriptions.find(entry => entry.reference === row.public_ref)).toMatchObject({
      financialStatus: "verified",
      operationalStatus: "not_started",
    })
  })

  it("refuses missing UK establishment at offer prepare, and foreign / seller VAT after accept", async () => {
    const missing = await openJourney("r908.missing@example.test", "growth", { skipEstablishment: true })
    const missingSaved = await rpc<Result>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: missing.enquiryId,
        expectedVersion: 0,
        planTier: "growth",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: null,
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "R9-08 missing establishment.",
      },
    ])
    expect(missingSaved).toMatchObject({ status: "success", version: 1 })
    expect(await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), missing.enquiryId, 1, reason,
    ])).toMatchObject({ status: "denied", reason: "unresolved_establishment" })
    expect(await rpc<Result>("admin_business_purchaser_readiness_v1", [
      token, missing.business_id,
    ])).toMatchObject({ status: "missing" })

    const foreign = await openJourney("r908.foreign@example.test", "growth", { establishmentCountry: "FR" })
    const foreignSaved = await rpc<Result>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: foreign.enquiryId,
        expectedVersion: 0,
        planTier: "growth",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: null,
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "R9-08 foreign establishment.",
      },
    ])
    expect(foreignSaved).toMatchObject({ status: "success", version: 1 })
    expect(await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), foreign.enquiryId, 1, reason,
    ])).toMatchObject({ status: "denied", reason: "country_not_eligible" })

    const vat = await openJourney("r908.vat@example.test", "growth")
    await saveAndPrepare(vat, "growth", 0)
    const vatRow = await offerRow(vat.enquiryId)
    const vatSession = sessions.get("r908.vat@example.test") ?? ""
    expect((await acceptOffer(vatSession, vatRow.public_ref, 7900)).accepted.status).toBe("success")
    await db.query(
      `insert into public.seller_vat_position(status, effective_from, evidence_reference)
       values (
         'REGISTERED',
         now() - interval '1 minute',
         'Synthetic VAT registration for R9-08 disposable eligibility rehearsal only.'
       )`,
    )
    expect(await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      vatSession, randomUUID(), vatRow.public_ref,
    ])).toMatchObject({ status: "unsupported", reason: "seller_vat_not_eligible" })
    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [
      vatSession, vatRow.public_ref,
    ])).toMatchObject({ status: "accepted", payment: { state: "unsupported" } })
    await db.query(
      `insert into public.seller_vat_position(status, effective_from, evidence_reference)
       values (
         'NOT_VAT_REGISTERED',
         now(),
         'Restore seller VAT position after R9-08 disposable rehearsal.'
       )`,
    )
  })

  it("recovers payment readiness for an accepted offer once genuine verification is recorded", async () => {
    const opened = await openJourney("r908.recover@example.test", "basic", { skipEstablishment: true })
    const saved = await rpc<Result>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: opened.enquiryId,
        expectedVersion: 0,
        planTier: "basic",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: null,
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "R9-08 recovery without prior establishment.",
      },
    ])
    expect(saved).toMatchObject({ status: "success", version: 1 })
    expect(await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])).toMatchObject({ status: "denied", reason: "unresolved_establishment" })

    // Legacy binding offer created before the Telloya prepare fence (direct commercial prepare).
    const planId = (await rows<{ id: string }>(
      `select plan.id
       from public.plan_versions as plan
       join public.commercial_plan_conditions as conditions
         on conditions.plan_version_id = plan.id and conditions.status = 'APPROVED'
       where plan.product_code = 'TELLOYA' and plan.status = 'APPROVED' and lower(plan.tier_code) = 'basic'
         and plan.tax_behaviour = 'NOT_APPLICABLE'
       order by plan.version_number desc
       limit 1`,
    ))[0].id
    expect((await rpc<Result>("admin_commercial_command_v1", [
      token,
      randomUUID(),
      "prepare_offer",
      {
        enquiryId: opened.enquiryId,
        planVersionId: planId,
        guardLocationIds: [],
        reason,
      },
      opened.record_version,
    ])).status).toBe("success")

    const row = await offerRow(opened.enquiryId)
    const session = sessions.get("r908.recover@example.test") ?? ""
    expect((await acceptOffer(session, row.public_ref, 4900)).accepted.status).toBe("success")
    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [session, row.public_ref])).toMatchObject({
      status: "accepted",
      payment: { state: "unsupported" },
    })
    expect(await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, randomUUID(), row.public_ref,
    ])).toMatchObject({ status: "unsupported", reason: "unresolved_establishment" })

    await db.exec(syntheticPurchasingEstablishmentSql(opened.business_id, admin, "GB"))
    expect(await rpc<Result>("admin_business_purchaser_readiness_v1", [
      token, opened.business_id,
    ])).toMatchObject({ status: "verified", countryCode: "GB", taxPath: "uk_not_charged" })
    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [session, row.public_ref])).toMatchObject({
      status: "accepted",
      payment: { state: "preparing" },
    })
    expect(await rpc<Result>("customer_portal_commercial_payment_prepare_v1", [
      session, randomUUID(), row.public_ref,
    ])).toMatchObject({ status: "success" })
  })

  it("blocks accept while an amendment is pending and hides offers from other tenants", async () => {
    const email = "r908.amend@example.test"
    const opened = await openJourney(email, "growth")
    await saveAndPrepare(opened, "growth", 1)
    const row = await offerRow(opened.enquiryId)
    const session = sessions.get(email) ?? ""
    const stranger = sessions.get("r908.tenant@example.test") ?? ""

    expect(await rpc<Result>("customer_portal_commercial_offer_v1", [stranger, row.public_ref])).toMatchObject({
      status: "unavailable",
    })

    const amended = await rpc<Result>("telloya_offer_amendment_v1", [
      session, randomUUID(), row.public_ref, "Please remove Guard for now.",
    ])
    expect(amended).toMatchObject({ status: "recorded" })
    await expect(acceptOffer(session, row.public_ref, 8899)).rejects.toThrow(/telloya_amendment_pending/)

    // Amount tamper: resolve amendment path is covered elsewhere; here refuse a wrong priceMinor after NOTED.
    await db.query<{ value: Result }>(
      "select public.telloya_offer_revision_v1($1,$2,$3,$4,'NOTED',null,'{}'::uuid[]) as value",
      [token, randomUUID(), amended.amendmentId, amended.version],
    )
    const ready = await rpc<Result>("customer_portal_commercial_offer_v1", [session, row.public_ref])
    expect(ready.status).toBe("ready")
    const tampered = await rpc<Result>("customer_portal_commercial_offer_command_v1", [
      session,
      randomUUID(),
      row.public_ref,
      JSON.stringify({
        offerVersion: ready.offerVersion,
        priceMinor: 7900,
        taxBehaviour: ready.taxBehaviour,
        taxMinor: ready.taxMinor,
        cadence: ready.cadence,
        agreementRef: (ready.agreement as { versionRef: string }).versionRef,
        agreementAccepted: true,
        recurringConsent: true,
        confirmations: { business_authority: true },
        conditions: { ...(ready.conditions as object), overageOptIn: false, overageCapMinor: null },
      }),
    ])
    expect(["conflict", "denied", "invalid"]).toContain(String(tampered.status))
  })

  it("keeps Complete catalogue untouched and refuses Stripe TEST network without D10", async () => {
    const complete = await rows<{ n: number }>(
      `select count(*)::int as n from public.plan_versions where product_code = 'COMPLETE' and status = 'APPROVED'`,
    )
    expect(complete[0].n).toBe(0)
    expect(telloyaCataloguePlans.growthCap1).toMatch(/^c01c0000-/)

    const refused = await initiateTelloyaCommercialCheckout({
      preparation: fakePrep({
        amountMinor: 8899,
        guardQuantity: 1,
        guardChargeMinor: 999,
        customerId: people[0][0],
        subscriptionId: randomUUID(),
        acceptanceId: randomUUID(),
        priceOperationId: randomUUID(),
        providerOperationId: randomUUID(),
      }),
      plan: planGate(),
      deps: {
        provider: { mode: "stripe_test" } as ReturnType<typeof createFakePaymentProvider>,
        origin,
        offerRef: "VC-26-AB2347",
        telloyaStripeTestCheckoutAuthorized: false,
        ensureStripeCustomer: async () => "cus_Blocked01",
        recordPrice: async () => true,
        recordCheckout: async () => ({ ok: true, activated: false }),
      },
    })
    expect(refused).toMatchObject({ status: "refused", reason: "stripe_test_network_unauthorised" })
  })

  it("refuses prepare-from-draft when the approved agreement catalogue is retired", async () => {
    const email = "r908.terms@example.test"
    const opened = await openJourney(email, "basic")
    await db.exec("begin")
    try {
      await db.query(
        `update public.commercial_agreement_versions
         set status = 'RETIRED', retired_by = $1, retired_at = now()
         where product_code = 'TELLOYA' and version_ref like 'TELLOYA-TEST-%' and status = 'APPROVED'`,
        [admin],
      )
      await rpc<Result>("telloya_offer_draft_command_v1", [
        token, randomUUID(), "save", {
          enquiryId: opened.enquiryId,
          expectedVersion: 0,
          planTier: "basic",
          customAmountPence: null,
          customIncludedMinutes: null,
          customRequirements: null,
          proposedGuardQuantity: 0,
          guardLocationIds: [],
          overageOptIn: false,
          overageCapPence: null,
          notes: "Missing terms rehearsal.",
        },
      ])
      const blocked = await rpc<Result>("telloya_prepare_offer_from_draft_v1", [
        token, randomUUID(), opened.enquiryId, 1, reason,
      ])
      expect(blocked).toMatchObject({ status: "terms_unconfigured" })
    } finally {
      await db.exec("rollback")
    }
  })
})
