/**
 * ADMIN-TY-R9-07 disposable dry-run:
 * synthetic agreement → Basic/Growth/Pro catalogue params → OFFERED → accept → Checkout prepare.
 * PGlite only. Labels fixtures synthetic. No hosted seed, Stripe network, or email.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { telloyaCatalogueProposal, telloyaProposedMonthlyMinor } from "./telloya-catalogue-proposal"

const db = new PGlite()
const alex = "e907a000-0000-4000-8000-0000000000a1"
const alexAuth = "e907a000-0000-4000-8000-0000000000d4"
const actor = "e907a000-0000-4000-8000-0000000000aa"
const bakery = "e907a000-0000-4000-8000-000000000011"
const high = "e907a000-0000-4000-8000-000000000021"
const dock = "e907a000-0000-4000-8000-000000000022"

type Row = Record<string, unknown>
let session = ""
let planNumber = 70

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(randomBytes(32).toString("hex"))
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(`login did not start: ${started.status}`)
  await rpc("customer_portal_confirm_otp_sent_v1", [pending])
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function stageSyntheticOffer(options: {
  ref: string
  tier: "BASIC" | "GROWTH" | "PRO"
  guardLocations: number
  businessId?: string
  locationIds?: string[]
}) {
  const prices = telloyaCatalogueProposal.prices
  const included = options.tier === "BASIC" ? prices.basicMinutes : options.tier === "GROWTH" ? prices.growthMinutes : prices.proMinutes
  const amount = telloyaProposedMonthlyMinor(options.tier, options.guardLocations)
  const base = options.tier === "BASIC" ? prices.basicMinor : options.tier === "GROWTH" ? prices.growthMinor : prices.proMinor
  const terms = `TELLOYA-R907-${options.ref.slice(-4)}`
  const id = randomUUID()
  const version = ++planNumber
  const businessId = options.businessId ?? bakery
  const locationPool = options.locationIds ?? [high, dock]
  const locations = options.guardLocations > 0 ? locationPool.slice(0, options.guardLocations) : [locationPool[0]]
  // Standard Basic/Growth/Pro catalogues include exactly one Telloya operating location.
  const telloyaLimit = 1

  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', $2, $3, 'DRAFT', now() - interval '30 days' + make_interval(mins => $2), 'MONTH', 'GBP', $4, 'NOT_APPLICABLE', $5)`,
    [id, version, options.tier, base, terms],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', $2, 'LOCATION')`,
    [id, telloyaLimit],
  )
  await db.query(
    `update public.plan_versions
     set status = 'RETIRED',
         effective_to = now() - interval '30 days' + make_interval(mins => $1)
     where product_code = 'TELLOYA'
       and tier_code = $2
       and status = 'APPROVED'
       and (effective_to is null or effective_to > now() - interval '30 days' + make_interval(mins => $1))`,
    [version, options.tier],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])

  const title = "Telloya synthetic dry-run agreement"
  const body = "Synthetic disposable agreement body for ADMIN-TY-R9-07 dry-run only. Not a customer contract."
  const cancellation = "Cancel before the next billing date in this synthetic fixture."
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, 'TELLOYA', $2, $3, $4, $5,
      admin_private.commercial_agreement_hash_v1('TELLOYA', $2, $3, $4, $5, $6::jsonb),
      $6::jsonb, 'APPROVED', $7, now()
    )`,
    [randomUUID(), terms, title, body, cancellation, confirmations, actor],
  )

  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, $3, $4, $5, false, $6, $7, 25,
      admin_private.commercial_plan_conditions_hash_v1($3, $5, false, $6, $7, 25),
      'APPROVED', $8, now()
    )`,
    [
      randomUUID(),
      id,
      options.tier,
      options.tier === "BASIC" ? "Basic" : options.tier === "GROWTH" ? "Growth" : "Pro",
      included,
      base,
      options.guardLocations > 0 ? prices.guardLocationMinor : null,
      actor,
    ],
  )

  const subscription = randomUUID()
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', 'NOT_APPLICABLE', null, 'MONTH', $7)`,
    [subscription, options.ref, alex, businessId, id, amount, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, $2)`,
    [subscription, telloyaLimit],
  )
  if (options.guardLocations > 0) {
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'GUARD', $2, $3)`,
      [subscription, options.guardLocations, telloyaLimit],
    )
    for (const location of locations) {
      await db.query(
        `insert into admin_private.commercial_offer_guard_locations(subscription_id, location_id) values ($1, $2)`,
        [subscription, location],
      )
    }
  }
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const request = randomUUID()
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.r907@example.test', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [request, alex, businessId, subscription],
  )
  for (const location of locationPool.slice(0, Math.max(1, options.guardLocations || 1))) {
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [request, location],
    )
  }
  const versionRow = await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  )
  return {
    subscription,
    terms,
    version: versionRow[0].record_version,
    ref: options.ref,
    amount,
    included,
    base,
    guardLocations: options.guardLocations,
    conditions: {
      tier: options.tier === "BASIC" ? "Basic" : options.tier === "GROWTH" ? "Growth" : "Pro",
      includedMinutes: included,
      minutesRollover: false,
      baseAmountMinor: base,
      guardIncluded: options.guardLocations > 0,
      guardUnitMinor: options.guardLocations > 0 ? prices.guardLocationMinor : null,
      guardQuantity: options.guardLocations,
      overagePermitted: true,
      overageRateMinor: 25,
    },
  }
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.r907@example.test', now()),
      ('${actor}', 'actor.r907@example.test', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex DryRun', 'alex.r907@example.test');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.r907@example.test', '${actor}', 'Synthetic R9-07 dry-run mailbox.');
    insert into public.businesses(id, display_name) values ('${bakery}', 'Synthetic Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Synthetic membership for R9-07 dry-run');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
     on conflict (code) do nothing;
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  session = await portalSession("alex.r907@example.test", alexAuth)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("ADMIN-TY-R9-07 disposable catalogue → offer → accept → Checkout dry-run", () => {
  it("stages Growth + one Guard using locked catalogue minors and completes UK Checkout prepare", async () => {
    expect(telloyaProposedMonthlyMinor("GROWTH", 1)).toBe(8899)
    const prepared = await stageSyntheticOffer({ ref: "VC-26-R97AGX", tier: "GROWTH", guardLocations: 1 })
    expect(prepared.amount).toBe(8899)
    expect(prepared.included).toBe(300)
    expect(prepared.base).toBe(7900)

    const accepted = await rpc<Row | null>("customer_portal_commercial_offer_command_v1", [
      session,
      randomUUID(),
      prepared.ref,
      JSON.stringify({
        offerVersion: prepared.version,
        priceMinor: prepared.amount,
        taxBehaviour: "NOT_APPLICABLE",
        taxMinor: null,
        cadence: "MONTH",
        agreementRef: prepared.terms,
        agreementAccepted: true,
        recurringConsent: true,
        confirmations: { business_authority: true },
        conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
      }),
    ])
    expect(accepted?.status).toBe("success")

    const started = await rpc<Row | null>("customer_portal_commercial_payment_prepare_v1", [
      session,
      randomUUID(),
      prepared.ref,
    ])
    expect(started).toMatchObject({ status: "success", amountMinor: 8899 })
  })

  it("stages Basic and Pro catalogue minors for the same UK seller path", async () => {
    const fixtures = [
      {
        tier: "BASIC" as const,
        ref: "VC-26-R97ABS",
        amount: 4900,
        minutes: 120,
        businessId: "e907a000-0000-4000-8000-000000000012",
        locationId: "e907a000-0000-4000-8000-000000000023",
        name: "Synthetic Basic Cafe",
      },
      {
        tier: "PRO" as const,
        ref: "VC-26-R97APR",
        amount: 12000,
        minutes: 500,
        businessId: "e907a000-0000-4000-8000-000000000013",
        locationId: "e907a000-0000-4000-8000-000000000024",
        name: "Synthetic Pro Kitchen",
      },
    ]
    for (const fixture of fixtures) {
      await db.exec(`
        insert into public.businesses(id, display_name) values ('${fixture.businessId}', '${fixture.name}');
        insert into public.locations(id, business_id, country, location_name) values
          ('${fixture.locationId}', '${fixture.businessId}', 'GB', 'Main');
        insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
          ('${alex}', '${fixture.businessId}', 'verified', now(), '${actor}', 'Synthetic membership for R9-07 dry-run');
      `)
      await db.exec(syntheticPurchasingEstablishmentSql(fixture.businessId, actor, "GB"))
      const prepared = await stageSyntheticOffer({
        ref: fixture.ref,
        tier: fixture.tier,
        guardLocations: 0,
        businessId: fixture.businessId,
        locationIds: [fixture.locationId],
      })
      expect(prepared.amount).toBe(fixture.amount)
      expect(prepared.included).toBe(fixture.minutes)
      const accepted = await rpc<Row | null>("customer_portal_commercial_offer_command_v1", [
        session,
        randomUUID(),
        prepared.ref,
        JSON.stringify({
          offerVersion: prepared.version,
          priceMinor: prepared.amount,
          taxBehaviour: "NOT_APPLICABLE",
          taxMinor: null,
          cadence: "MONTH",
          agreementRef: prepared.terms,
          agreementAccepted: true,
          recurringConsent: true,
          confirmations: { business_authority: true },
          conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
        }),
      ])
      expect(accepted?.status).toBe("success")
      const started = await rpc<Row | null>("customer_portal_commercial_payment_prepare_v1", [
        session,
        randomUUID(),
        prepared.ref,
      ])
      expect(started).toMatchObject({ status: "success", amountMinor: fixture.amount })
    }
  })
})
