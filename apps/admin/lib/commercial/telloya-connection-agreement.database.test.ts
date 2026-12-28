/**
 * PGlite rehearsal of the owner-approved Telloya connection agreement.
 * Applies 20261220210000 in this disposable database only. Does not apply
 * SQL to DEV or Production. Does not rewrite historic issued offers.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementTitle,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementBody,
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementVersionRef,
} from "../../../../lib/commercial/telloya-proposed-connection-agreement"
import { applyChain, applyUpgrade, preparePlatform } from "../recovery/harness"
import { migrationHead, pendingMigrations } from "../recovery/manifest"

const db = new PGlite()
const actor = "c12c2020-0000-4000-8000-20261220000a"
const customer = "c12c2020-0000-4000-8000-20261220000b"
const business = "c12c2020-0000-4000-8000-20261220000c"
const location = "c12c2020-0000-4000-8000-20261220000d"
const newBusiness = "c12c2020-0000-4000-8000-202612200014"
const newLocation = "c12c2020-0000-4000-8000-202612200015"
const historicPlan = "c12c2020-0000-4000-8000-20261220000e"
const completePlan = "c12c2020-0000-4000-8000-20261220000f"
const historicSub = "c12c2020-0000-4000-8000-202612200010"
const historicRequest = "c12c2020-0000-4000-8000-202612200011"
const newSub = "c12c2020-0000-4000-8000-202612200012"
const newRequest = "c12c2020-0000-4000-8000-202612200013"
const expiredBusiness = "c12c2020-0000-4000-8000-202612200016"
const expiredLocation = "c12c2020-0000-4000-8000-202612200017"
const expiredPlan = "c12c2020-0000-4000-8000-202612200018"
const expiredSub = "c12c2020-0000-4000-8000-202612200019"
const expiredRequest = "c12c2020-0000-4000-8000-20261220001a"
const hostedConfirmations = JSON.stringify(telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })))
let customerSession = ""

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

function token() {
  return randomBytes(32).toString("hex")
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(token())
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])
  if (started.status !== "ok") throw new Error(`login did not start: ${JSON.stringify(started)}`)
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${JSON.stringify(confirmed)}`)
  const sessionHash = hash(token())
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

function acceptPayload(offer: Record<string, unknown>) {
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
  await applyChain(db, { through: "20261220200000" })
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${actor}', 'actor.connection@example.test', now()),
      ('${customer}', 'alex.connection@example.test', now());
    insert into public.customers(id, full_name, email) values
      ('${customer}', 'Alex Baker', 'alex.connection@example.test');
    insert into public.businesses(id, display_name) values
      ('${business}', 'Harbour Bakery'),
      ('${newBusiness}', 'North Yard'),
      ('${expiredBusiness}', 'Closed Oven');
    insert into public.locations(id, business_id, country, location_name) values
      ('${location}', '${business}', 'GB', 'High Street'),
      ('${newLocation}', '${newBusiness}', 'GB', 'Yard Gate'),
      ('${expiredLocation}', '${expiredBusiness}', 'GB', 'Old Counter');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${customer}', 'email', 'alex.connection@example.test', '${actor}', 'Verified from a live call with the customer.');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${customer}', '${business}', 'verified', now(), '${actor}', 'Mailbox already proved for connection agreement tests.'),
      ('${customer}', '${newBusiness}', 'verified', now(), '${actor}', 'Mailbox already proved for the second connection-agreement business.'),
      ('${customer}', '${expiredBusiness}', 'verified', now(), '${actor}', 'Mailbox already proved for the independently expired -B offer.');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT'),
      ('COMPLETE', 'Complete', 'BUNDLE', 'DRAFT')
    on conflict (code) do nothing;
  `)
  await db.query(
    `insert into public.commercial_agreement_versions(
      product_code, version_ref, title, body_text, cancellation_text, content_hash,
      required_confirmations, status, approved_by, approved_at
    ) values (
      'TELLOYA', $1, $2, $3, $4,
      admin_private.commercial_agreement_hash_v1('TELLOYA', $1, $2, $3, $4, $5::jsonb),
      $5::jsonb, 'APPROVED', $6, now()
    )`,
    [
      telloyaHostedApprovedAgreementVersionRef,
      telloyaHostedApprovedAgreementTitle,
      telloyaHostedApprovedAgreementBody,
      telloyaHostedApprovedAgreementCancellation,
      hostedConfirmations,
      actor,
    ],
  )
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', 1, 'BASIC', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 4900, 'NOT_APPLICABLE', $2)`,
    [historicPlan, telloyaHostedApprovedAgreementVersionRef],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', 1, 'LOCATION')`,
    [historicPlan],
  )
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'BASIC', 'Basic', 120, false, 4900, 999, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25),
      'APPROVED', $3, now()
    )`,
    [randomUUID(), historicPlan, actor],
  )
  await db.query(
    `update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`,
    [historicPlan, actor],
  )
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'COMPLETE', 1, 'GROWTH', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 8899, 'NOT_APPLICABLE', 'COMPLETE-TEST-1')`,
    [completePlan],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values
      ($1, 'TELLOYA', 1, 'LOCATION'),
      ($1, 'GUARD', 1, 'LOCATION')`,
    [completePlan],
  )
  await db.query(
    `update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`,
    [completePlan, actor],
  )
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values ($1, 'VC-26-W6WUPJ', $2, $3, 'VOICE', $4, 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', $5)`,
    [historicSub, customer, business, historicPlan, telloyaHostedApprovedAgreementVersionRef],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 1)`,
    [historicSub],
  )
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [historicSub])
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.connection@example.test', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [historicRequest, customer, business, historicSub],
  )
  await db.query(
    `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
    [historicRequest, location],
  )
  await db.query(
    `insert into public.plan_versions(
      id, product_code, version_number, tier_code, status, effective_from, effective_to, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', 8, 'BASIC', 'DRAFT', now() - interval '10 days', now() - interval '2 days', 'MONTH', 'GBP', 4900, 'NOT_APPLICABLE', $2)`,
    [expiredPlan, telloyaHostedApprovedAgreementVersionRef],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', 1, 'LOCATION')`,
    [expiredPlan],
  )
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'BASIC', 'Basic', 120, false, 4900, 999, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25),
      'APPROVED', $3, now()
    )`,
    [randomUUID(), expiredPlan, actor],
  )
  await db.query(
    `update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`,
    [expiredPlan, actor],
  )
  await db.query(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
    ) values ($1, 'VC-26-ELDB49', $2, $3, 'VOICE', $4, 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', $5)`,
    [expiredSub, customer, expiredBusiness, expiredPlan, telloyaHostedApprovedAgreementVersionRef],
  )
  await db.query(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 1)`,
    [expiredSub],
  )
  await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [expiredSub])
  await db.query(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.connection@example.test', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [expiredRequest, customer, expiredBusiness, expiredSub],
  )
  await db.query(
    `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
    [expiredRequest, expiredLocation],
  )
  const upgrade = await applyUpgrade(db, "20261220200000", { stopBefore: "20261221120000" })
  expect(upgrade.head).toBe("20261220210000")
  customerSession = await portalSession("alex.connection@example.test", customer)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("Telloya connection agreement adoption", () => {
  it("inserts -C, clones live Telloya plans, and leaves historic offers and Complete untouched", async () => {
    const agreements = await rows<{ version_ref: string; status: string; body_text: string }>(
      `select version_ref, status, body_text
       from public.commercial_agreement_versions
       where product_code = 'TELLOYA' and version_ref in ($1, $2)
       order by version_ref`,
      [telloyaHostedApprovedAgreementVersionRef, telloyaProposedAgreementVersionRef],
    )
    expect(agreements).toHaveLength(2)
    expect(agreements[0]).toMatchObject({
      version_ref: telloyaHostedApprovedAgreementVersionRef,
      status: "APPROVED",
    })
    expect(agreements[0].body_text).toBe(telloyaHostedApprovedAgreementBody)
    expect(agreements[1]).toMatchObject({
      version_ref: telloyaProposedAgreementVersionRef,
      status: "APPROVED",
    })
    expect(agreements[1].body_text).toBe(telloyaProposedAgreementBody)

    const confirmations = await rows<{ required_confirmations: unknown }>(
      `select required_confirmations from public.commercial_agreement_versions
       where version_ref = $1`,
      [telloyaProposedAgreementVersionRef],
    )
    expect(confirmations[0].required_confirmations).toEqual(
      telloyaProposedAgreementConfirmations.map(item => ({ ...item })),
    )

    const historic = await rows<{ terms_ref: string; plan_version_id: string; state: string }>(
      `select terms_ref, plan_version_id::text, state from public.commercial_subscriptions where id = $1`,
      [historicSub],
    )
    expect(historic[0]).toEqual({
      terms_ref: telloyaHostedApprovedAgreementVersionRef,
      plan_version_id: historicPlan,
      state: "OFFERED",
    })

    const closed = await rows<{ terms_ref: string; effective_to: string | null }>(
      `select terms_ref, effective_to::text from public.plan_versions where id = $1`,
      [historicPlan],
    )
    expect(closed[0].terms_ref).toBe(telloyaHostedApprovedAgreementVersionRef)
    expect(closed[0].effective_to).not.toBeNull()

    const live = await rows<{ terms_ref: string; tier_code: string; status: string }>(
      `select terms_ref, tier_code, status from public.plan_versions
       where product_code = 'TELLOYA' and status = 'APPROVED'
         and (effective_to is null or effective_to > now())
       order by tier_code`,
    )
    expect(live).toEqual([
      { terms_ref: telloyaProposedAgreementVersionRef, tier_code: "BASIC", status: "APPROVED" },
    ])

    const complete = await rows<{ terms_ref: string; effective_to: string | null }>(
      `select terms_ref, effective_to::text from public.plan_versions where id = $1`,
      [completePlan],
    )
    expect(complete[0].terms_ref).toBe("COMPLETE-TEST-1")
    expect(complete[0].effective_to).toBeNull()
  })

  it("is idempotent and does not rewrite already issued subscriptions", async () => {
    const first = await rows<{ value: { status: string; versionRef: string; clonedPlans: number } }>(
      `select admin_private.telloya_adopt_connection_agreement_v1() as value`,
    )
    expect(first[0].value).toMatchObject({
      status: "ok",
      versionRef: telloyaProposedAgreementVersionRef,
      clonedPlans: 0,
    })
    const historic = await rows<{ terms_ref: string; plan_version_id: string }>(
      `select terms_ref, plan_version_id::text from public.commercial_subscriptions where id = $1`,
      [historicSub],
    )
    expect(historic[0]).toEqual({
      terms_ref: telloyaHostedApprovedAgreementVersionRef,
      plan_version_id: historicPlan,
    })
    const liveCount = await rows<{ count: number }>(
      `select count(*)::int as count from public.plan_versions
       where product_code = 'TELLOYA' and terms_ref = $1 and status = 'APPROVED'
         and (effective_to is null or effective_to > now())`,
      [telloyaProposedAgreementVersionRef],
    )
    expect(liveCount[0].count).toBe(1)
  })

  it("keeps an issued -B offer eligible on its original agreement after the plan window closes", async () => {
    const classified = await rows<{ value: { kind: string; agreement: { versionRef: string; confirmations: { key: string }[] } } }>(
      `select admin_private.commercial_offer_classify_v1($1, $2) as value`,
      [customer, historicSub],
    )
    expect(classified[0].value.kind).toBe("eligible")
    expect(classified[0].value.agreement.versionRef).toBe(telloyaHostedApprovedAgreementVersionRef)
    expect(classified[0].value.agreement.confirmations.map(item => item.key)).toEqual(
      telloyaHostedApprovedAgreementConfirmations.map(item => item.key),
    )
    const seen = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_v1", [customerSession, "VC-26-W6WUPJ"])
    expect(seen).toMatchObject({
      status: "ready",
      product: "Telloya",
      offerRef: "VC-26-W6WUPJ",
    })
    expect((seen.agreement as { versionRef: string }).versionRef).toBe(telloyaHostedApprovedAgreementVersionRef)
    const bound = await rows<{ terms_ref: string; plan_version_id: string }>(
      `select terms_ref, plan_version_id::text from public.commercial_subscriptions where id = $1`,
      [historicSub],
    )
    expect(bound[0]).toEqual({
      terms_ref: telloyaHostedApprovedAgreementVersionRef,
      plan_version_id: historicPlan,
    })
    const historicWindow = await rows<{ value: boolean }>(
      `select admin_private.commercial_issued_offer_plan_window_ok_v1($1, $2) as value`,
      [historicPlan, historicSub],
    )
    expect(historicWindow[0].value).toBe(true)
  })

  it("does not revive a genuinely expired same-shape -B offer", async () => {
    const windowOk = await rows<{ value: boolean }>(
      `select admin_private.commercial_issued_offer_plan_window_ok_v1($1, $2) as value`,
      [expiredPlan, expiredSub],
    )
    expect(windowOk[0].value).toBe(false)
    const classified = await rows<{ value: { kind: string } }>(
      `select admin_private.commercial_offer_classify_v1($1, $2) as value`,
      [customer, expiredSub],
    )
    expect(classified[0].value.kind).toBe("expired")
    const seen = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_v1", [customerSession, "VC-26-ELDB49"])
    expect(seen).toMatchObject({
      status: "expired",
      offerRef: "VC-26-ELDB49",
    })
    const refused = await rpc<Record<string, unknown>>(
      "customer_portal_commercial_offer_command_v1",
      [customerSession, randomUUID(), "VC-26-ELDB49", JSON.stringify({
        offerVersion: 2,
        priceMinor: 4900,
        taxBehaviour: "NOT_APPLICABLE",
        taxMinor: null,
        cadence: "MONTH",
        agreementRef: telloyaHostedApprovedAgreementVersionRef,
        agreementAccepted: true,
        recurringConsent: true,
        confirmations: Object.fromEntries(
          telloyaHostedApprovedAgreementConfirmations.map(item => [item.key, true]),
        ),
        conditions: {
          tier: "Basic",
          includedMinutes: 120,
          minutesRollover: false,
          baseAmountMinor: 4900,
          guardIncluded: false,
          guardUnitMinor: 999,
          guardQuantity: 0,
          overagePermitted: true,
          overageRateMinor: 25,
          overageOptIn: false,
          overageCapMinor: null,
        },
      })],
    )
    expect(refused).toMatchObject({ status: "expired", offerRef: "VC-26-ELDB49" })
  })

  it("accepts a newly issued -C offer with connection_duty", async () => {
    const live = await rows<{ id: string }>(
      `select id::text from public.plan_versions
       where product_code = 'TELLOYA' and status = 'APPROVED' and terms_ref = $1
         and (effective_to is null or effective_to > now())`,
      [telloyaProposedAgreementVersionRef],
    )
    expect(live).toHaveLength(1)
    await db.query(
      `insert into public.commercial_subscriptions(
        id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
      ) values ($1, 'VC-26-CNEW2Y', $2, $3, 'VOICE', $4, 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', $5)`,
      [newSub, customer, newBusiness, live[0].id, telloyaProposedAgreementVersionRef],
    )
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'TELLOYA', 1, 1)`,
      [newSub],
    )
    await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [newSub])
    await db.query(
      `insert into public.onboarding_requests(
        id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
      ) values ($1, $2, $3, 'alex.connection@example.test', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
      [newRequest, customer, newBusiness, newSub],
    )
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [newRequest, newLocation],
    )
    const seen = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_v1", [customerSession, "VC-26-CNEW2Y"])
    expect(seen).toMatchObject({
      status: "ready",
      product: "Telloya",
      offerRef: "VC-26-CNEW2Y",
    })
    expect((seen.agreement as { versionRef: string }).versionRef).toBe(telloyaProposedAgreementVersionRef)
    expect(((seen.agreement as { confirmations: { key: string }[] }).confirmations).map(item => item.key)).toEqual(
      telloyaProposedAgreementConfirmations.map(item => item.key),
    )
    const accepted = await rpc<Record<string, unknown>>(
      "customer_portal_commercial_offer_command_v1",
      [customerSession, randomUUID(), "VC-26-CNEW2Y", JSON.stringify(acceptPayload(seen))],
    )
    expect(accepted).toMatchObject({ status: "success", existing: false, offerRef: "VC-26-CNEW2Y" })
    const stored = await rows<{ terms: string; confirmations: Record<string, boolean> }>(
      `select agreement_version_ref as terms, confirmations
       from public.commercial_offer_acceptances
       where subscription_id = $1`,
      [newSub],
    )
    expect(stored[0].terms).toBe(telloyaProposedAgreementVersionRef)
    expect(stored[0].confirmations).toEqual({
      business_authority: true,
      recurring_payment: true,
      connection_duty: true,
    })
  })
})
