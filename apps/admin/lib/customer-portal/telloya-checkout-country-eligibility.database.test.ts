/**
 * ADMIN-TY-R9-05: Telloya commercial Checkout purchaser-country eligibility.
 * PGlite only. No hosted apply, Stripe call, or customer email.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"
import { applyChain, preparePlatform } from "../recovery/harness"

const db = new PGlite()
const alex = "e905a000-0000-4000-8000-0000000000a1"
const alexAuth = "e905a000-0000-4000-8000-0000000000d4"
const actor = "e905a000-0000-4000-8000-0000000000aa"
const bakery = "e905a000-0000-4000-8000-000000000011"
const foreignShop = "e905a000-0000-4000-8000-000000000012"
const bareShop = "e905a000-0000-4000-8000-000000000013"
const completeShop = "e905a000-0000-4000-8000-000000000014"
const high = "e905a000-0000-4000-8000-000000000021"
const dock = "e905a000-0000-4000-8000-000000000022"
const foreignLoc = "e905a000-0000-4000-8000-000000000023"
const bareLoc = "e905a000-0000-4000-8000-000000000024"
const completeLoc = "e905a000-0000-4000-8000-000000000025"
const completePass = "e905a000-0000-4000-8000-000000000026"

type Row = Record<string, unknown>
let session = ""
let planNumber = 90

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
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${confirmed.status}`)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

async function agreement(product: "TELLOYA" | "COMPLETE", versionRef: string) {
  const title = `${product === "TELLOYA" ? "Telloya" : "Complete"} service agreement`
  const body = `This agreement covers the named ${product === "TELLOYA" ? "Telloya" : "Complete"} service for the selected locations only.`
  const cancellation = "Cancel in writing before the next billing date."
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await db.query(
    `insert into public.commercial_agreement_versions(
      id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      $1, $2, $3, $4, $5, $6,
      admin_private.commercial_agreement_hash_v1($2, $3, $4, $5, $6, $7::jsonb),
      $7::jsonb, 'APPROVED', $8, now()
    )`,
    [randomUUID(), product, versionRef, title, body, cancellation, confirmations, actor],
  )
}

async function offer(options: {
  ref: string
  business?: string
  product?: "TELLOYA" | "COMPLETE"
  locations?: string[]
  amount?: number
  tax?: "NOT_APPLICABLE" | "INCLUSIVE" | "EXCLUSIVE"
  guardQuantity?: number
  guardUnit?: number
}) {
  const product = options.product ?? "TELLOYA"
  const terms = `${product}-ELIG-${options.ref.slice(-4)}`
  const guardQuantity = options.guardQuantity ?? (product === "COMPLETE" ? 1 : 0)
  const locations = options.locations ?? (product === "COMPLETE" ? [completeLoc, completePass] : [high, dock])
  const quantity = Math.max(locations.length, 1)
  const id = randomUUID()
  const version = ++planNumber
  const limit = Math.max(quantity, guardQuantity, 1)
  const amount = options.amount ?? (product === "COMPLETE" ? 19900 : 7900)
  const tax = options.tax ?? "NOT_APPLICABLE"
  const guardUnit = guardQuantity > 0 ? (options.guardUnit ?? 999) : null
  // Telloya plan amount is the receptionist base; Guard is added via confirmed locations.
  const planAmount = product === "TELLOYA" && guardQuantity > 0
    ? amount - guardUnit! * guardQuantity
    : amount
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, $2, $3, 'DRAFT', now() - interval '30 days' + make_interval(mins => $3), 'MONTH', 'GBP', $4, $5, $6)`,
    [id, product, version, planAmount, tax, terms],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', $2, 'LOCATION')`,
    [id, limit],
  )
  if (product === "COMPLETE") {
    await db.query(
      `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
       values ($1, 'GUARD', $2, 'LOCATION')`,
      [id, limit],
    )
  }
  await db.query(
    `update public.plan_versions
     set effective_to = now() - interval '30 days' + make_interval(mins => $2)
     where product_code = $1 and status = 'APPROVED' and effective_to is null`,
    [product, version],
  )
  await db.query(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [id, actor])
  await agreement(product, terms)
  const subscription = randomUUID()
  const business = options.business ?? bakery
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref
    ) values ($1, $2, $3, $4, 'VOICE', $5, 'BILLABLE', 'DRAFT', $6, 'GBP', $7, null, 'MONTH', $8)`,
    [subscription, options.ref, alex, business, id, amount, tax, terms],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, $2)`,
    [subscription, limit],
  )
  if (guardQuantity > 0) {
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'GUARD', $2, $3)`,
      [subscription, guardQuantity, limit],
    )
  }
  const conditionsBase = amount - (guardUnit ?? 0) * guardQuantity
  const commercial = {
    tier: "Growth",
    includedMinutes: 300,
    minutesRollover: false,
    baseAmountMinor: conditionsBase,
    guardIncluded: guardQuantity > 0,
    guardUnitMinor: guardUnit,
    guardQuantity,
    overagePermitted: true,
    overageRateMinor: 25,
  }
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'GROWTH', 'Growth', 300, false, $3, $4, 25,
      admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, $3, $4, 25),
      'APPROVED', $5, now()
    )`,
    [randomUUID(), id, conditionsBase, guardUnit, actor],
  )
  if (product === "TELLOYA" && guardQuantity > 0) {
    for (const location of locations.slice(0, guardQuantity)) {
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
    ) values ($1, $2, $3, 'alex.elig@example.com', $4, 'VOICE', 'OFFERED', $5)`,
    [request, alex, business, product, subscription],
  )
  for (const location of locations) {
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
    conditions: commercial,
    amount,
    taxBehaviour: tax,
    taxMinor: null as number | null,
    cadence: "MONTH",
  }
}

function consent(prepared: Awaited<ReturnType<typeof offer>>) {
  return {
    offerVersion: prepared.version,
    priceMinor: prepared.amount,
    taxBehaviour: prepared.taxBehaviour,
    taxMinor: prepared.taxMinor,
    cadence: prepared.cadence,
    agreementRef: prepared.terms,
    agreementAccepted: true,
    recurringConsent: true,
    confirmations: { business_authority: true },
    conditions: { ...prepared.conditions, overageOptIn: false, overageCapMinor: null },
  }
}

async function accept(prepared: Awaited<ReturnType<typeof offer>>) {
  const result = await rpc<Row | null>("customer_portal_commercial_offer_command_v1", [
    session, randomUUID(), prepared.ref, JSON.stringify(consent(prepared)),
  ])
  if (result?.status !== "success") throw new Error(`acceptance failed: ${JSON.stringify(result)}`)
  return result
}

function prepare(selector: string, request = randomUUID()) {
  return rpc<Row | null>("customer_portal_commercial_payment_prepare_v1", [session, request, selector])
}

async function operationCounts() {
  return (await rows<{ preparations: number; prices: number; checkouts: number }>(
    `select
      (select count(*)::int from public.commercial_checkout_preparations) as preparations,
      (select count(*)::int from public.provider_operations where purpose = 'COMMERCIAL_PRICE') as prices,
      (select count(*)::int from public.provider_operations where purpose = 'COMMERCIAL_CHECKOUT') as checkouts`,
  ))[0]
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.elig@example.com', now()),
      ('${actor}', 'actor.elig@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Baker', 'alex.elig@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.elig@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values
      ('${bakery}', 'Harbour Bakery'),
      ('${foreignShop}', 'Dublin Counter'),
      ('${bareShop}', 'Bare Shelf'),
      ('${completeShop}', 'Complete Kitchen');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock'),
      ('${foreignLoc}', '${foreignShop}', 'IE', 'Docklands'),
      ('${bareLoc}', '${bareShop}', 'GB', 'Shelf'),
      ('${completeLoc}', '${completeShop}', 'GB', 'Oven'),
      ('${completePass}', '${completeShop}', 'GB', 'Pass');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Bakery'),
      ('${alex}', '${foreignShop}', 'verified', now(), '${actor}', 'Mailbox already proved for Dublin'),
      ('${alex}', '${bareShop}', 'verified', now(), '${actor}', 'Mailbox already proved for Bare'),
      ('${alex}', '${completeShop}', 'verified', now(), '${actor}', 'Mailbox already proved for Complete');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await db.exec(syntheticPurchasingEstablishmentSql(foreignShop, actor, "IE"))
  // bareShop intentionally has no verified purchasing establishment.
  // completeShop has none either — Complete must remain open without the Telloya fence.
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT'),
      ('COMPLETE', 'Complete', 'BUNDLE', 'DRAFT')
     on conflict (code) do nothing`,
  )
  session = await portalSession("alex.elig@example.com", alexAuth)
}, 300000)

beforeEach(async () => {
  await db.exec("SAVEPOINT telloya_elig")
})

afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT telloya_elig")
})

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

describe("Telloya commercial Checkout country eligibility (R9-05)", () => {
  it("allows verified UK purchaser with not-VAT-registered seller and NOT_APPLICABLE tax", async () => {
    const prepared = await offer({ ref: "VC-26-ELG2UK", business: bakery, locations: [high, dock], amount: 7900 })
    await accept(prepared)
    const before = await operationCounts()
    const started = await prepare(prepared.ref)
    expect(started).toMatchObject({ status: "success", amountMinor: 7900 })
    const after = await operationCounts()
    expect(after.preparations).toBe(before.preparations + 1)
    expect(after.prices).toBe(before.prices + 1)
    expect(after.checkouts).toBe(before.checkouts + 1)
  })

  it("allows Growth plus Guard calculation for a verified UK purchaser", async () => {
    const prepared = await offer({
      ref: "VC-26-ELG2GD",
      business: bakery,
      locations: [high],
      amount: 8899,
      guardQuantity: 1,
      guardUnit: 999,
    })
    await accept(prepared)
    expect(await prepare(prepared.ref)).toMatchObject({ status: "success", amountMinor: 8899 })
  })

  it("refuses foreign-country verified establishment until a durable per-country decision exists", async () => {
    const prepared = await offer({
      ref: "VC-26-ELG2FR",
      business: foreignShop,
      locations: [foreignLoc],
      amount: 7900,
    })
    await accept(prepared)
    const before = await operationCounts()
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "country_not_eligible",
      taxBehaviour: "NOT_APPLICABLE",
    })
    expect(await operationCounts()).toEqual(before)
  })

  it("refuses missing purchasing establishment even when membership and location look UK", async () => {
    const prepared = await offer({
      ref: "VC-26-ELG2BR",
      business: bareShop,
      locations: [bareLoc],
      amount: 7900,
    })
    await accept(prepared)
    const before = await operationCounts()
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "unresolved_establishment",
    })
    expect(await operationCounts()).toEqual(before)
  })

  it("refuses superseded or expired purchasing establishment evidence", async () => {
    const prepared = await offer({ ref: "VC-26-ELG2ST", business: bakery, locations: [high], amount: 7900 })
    await accept(prepared)
    await db.query("select set_config('app.establishment_supersede', 'on', true)")
    await db.query(
      `update public.business_establishments
       set superseded_at = now()
       where business_id = $1 and superseded_at is null`,
      [bakery],
    )
    const before = await operationCounts()
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "unresolved_establishment",
    })
    expect(await operationCounts()).toEqual(before)
  })

  it("refuses when seller VAT registration changes after the offer", async () => {
    const prepared = await offer({ ref: "VC-26-ELG2VT", business: bakery, locations: [high], amount: 7900 })
    await accept(prepared)
    await db.query(
      `insert into public.seller_vat_position(status, effective_from, evidence_reference)
       values (
         'REGISTERED',
         now() - interval '1 minute',
         'Synthetic VAT registration recorded for disposable eligibility rehearsal only.'
       )`,
    )
    const before = await operationCounts()
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "seller_vat_not_eligible",
    })
    expect(await operationCounts()).toEqual(before)
  })

  it("does not treat tax_behaviour alone as country clearance", async () => {
    const prepared = await offer({
      ref: "VC-26-ELG2TX",
      business: foreignShop,
      locations: [foreignLoc],
      amount: 7900,
      tax: "NOT_APPLICABLE",
    })
    await accept(prepared)
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "country_not_eligible",
      taxBehaviour: "NOT_APPLICABLE",
    })
  })

  it("re-checks eligibility on prepare retries before reusing an existing preparation", async () => {
    const prepared = await offer({ ref: "VC-26-ELG2RT", business: bakery, locations: [high], amount: 7900 })
    await accept(prepared)
    expect(await prepare(prepared.ref)).toMatchObject({ status: "success", amountMinor: 7900 })
    const mid = await operationCounts()
    expect(await prepare(prepared.ref)).toMatchObject({ status: "success", amountMinor: 7900 })
    expect(await operationCounts()).toEqual(mid)
    await db.query("select set_config('app.establishment_supersede', 'on', true)")
    await db.query(
      `update public.business_establishments
       set superseded_at = now()
       where business_id = $1 and superseded_at is null`,
      [bakery],
    )
    expect(await prepare(prepared.ref)).toMatchObject({
      status: "unsupported",
      reason: "unresolved_establishment",
    })
    expect(await operationCounts()).toEqual(mid)
  })

  it("leaves Complete Checkout open without the Telloya country fence", async () => {
    const prepared = await offer({
      ref: "VC-26-ELG2CP",
      product: "COMPLETE",
      business: completeShop,
      locations: [completeLoc, completePass],
      amount: 8900,
      guardQuantity: 2,
      guardUnit: 999,
    })
    await accept(prepared)
    expect(await prepare(prepared.ref)).toMatchObject({ status: "success", amountMinor: 8900 })
  })

  it("exposes the private eligibility helper without public grants", async () => {
    const privilege = await rows<{ anon_ok: boolean; auth_ok: boolean; service_ok: boolean }>(
      `select
        has_function_privilege('anon', 'admin_private.telloya_commercial_checkout_eligibility_v1(uuid, text)', 'EXECUTE') as anon_ok,
        has_function_privilege('authenticated', 'admin_private.telloya_commercial_checkout_eligibility_v1(uuid, text)', 'EXECUTE') as auth_ok,
        has_function_privilege('service_role', 'admin_private.telloya_commercial_checkout_eligibility_v1(uuid, text)', 'EXECUTE') as service_ok`,
    )
    expect(privilege[0]).toEqual({ anon_ok: false, auth_ok: false, service_ok: false })
    const uk = await rows<{ value: Row }>(
      `select admin_private.telloya_commercial_checkout_eligibility_v1($1::uuid, 'NOT_APPLICABLE') as value`,
      [bakery],
    )
    expect(uk[0].value).toMatchObject({
      ok: true,
      reason: "uk_not_vat_registered",
      countryCode: "GB",
      sellerVatStatus: "NOT_VAT_REGISTERED",
    })
    const foreign = await rows<{ value: Row }>(
      `select admin_private.telloya_commercial_checkout_eligibility_v1($1::uuid, 'NOT_APPLICABLE') as value`,
      [foreignShop],
    )
    expect(foreign[0].value).toMatchObject({
      ok: false,
      reason: "country_not_eligible",
      countryCode: "IE",
    })
  })
})
