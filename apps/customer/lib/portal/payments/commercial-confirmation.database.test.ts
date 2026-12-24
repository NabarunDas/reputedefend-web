import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../../../../admin/lib/recovery/harness"
import { syntheticPurchasingEstablishmentSql } from "../../../../admin/lib/commercial/purchasing-establishment.fixture"
import { appliedMigrationHead, pendingMigrations } from "../../../../admin/lib/recovery/manifest"

const db = new PGlite()
const alex = "a033a100-0000-4000-8000-0000000000a1"
const alexAuth = "a033a100-0000-4000-8000-0000000000d4"
const otherAuth = "a033a100-0000-4000-8000-0000000000d5"
const actor = "a033a100-0000-4000-8000-0000000000aa"
const bakery = "a033a100-0000-4000-8000-000000000011"
const high = "a033a100-0000-4000-8000-000000000021"
const dock = "a033a100-0000-4000-8000-000000000022"

type Row = Record<string, unknown>

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function q(sql: string, params: unknown[] = []) {
  return db.query(sql, params)
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql", "20261223200000_telloya_operational_e2e_v1.sql", "20261223210000_telloya_activation_lifecycle_v1.sql", "20261224120000_telloya_operational_inbound_caller_v1.sql", "20261224180000_telloya_e2e_remediation_v1.sql"])
  expect(appliedMigrationHead.filename).toBe("20261213210000_telloya_operational_mvp_v1.sql")
  await preparePlatform(db)
  await applyChain(db)
  await db.exec("BEGIN")
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex.confirm@example.com', now()),
      ('${otherAuth}', 'other.confirm@example.com', now()),
      ('${actor}', 'actor.confirm@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex Confirm', 'alex.confirm@example.com');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex.confirm@example.com', '${actor}', 'Verified from a live call with the customer.');
    insert into public.businesses(id, display_name) values ('${bakery}', 'Confirm Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street'),
      ('${dock}', '${bakery}', 'GB', 'Dock');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Confirm Bakery');
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(bakery, actor, "GB"))
  await q(
    `insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
     on conflict (code) do nothing`,
  )
}, 300000)

afterAll(async () => {
  await db.exec("ROLLBACK")
  await db.close()
})

it("resolves owned commercial confirmation without trusting URL alone, and advances timeline after checkout", async () => {
  const pending = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["alex.confirm@example.com", pending])).status).toBe("ok")
  expect((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])).status).toBe("ok")
  const session = hash(randomBytes(32).toString("hex"))
  expect((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, session, alexAuth, "alex.confirm@example.com"])).status).toBe("ok")

  const plan = randomUUID()
  const terms = "TELLOYA-CONFIRM-01"
  await q(
    `insert into public.plan_versions(
      id, product_code, version_number, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) values ($1, 'TELLOYA', 1, 'DRAFT', now() - interval '30 days', 'MONTH', 'GBP', 4900, 'NOT_APPLICABLE', $2)`,
    [plan, terms],
  )
  await q(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', 2, 'LOCATION')`,
    [plan],
  )
  await q(`update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`, [plan, actor])
  const title = "Telloya service agreement"
  const body = "This agreement covers the named Telloya service for the selected locations only."
  const cancellation = "Cancel in writing before the next billing date."
  const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }])
  await q(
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
  const subscription = randomUUID()
  await q(
    `insert into public.commercial_subscriptions(
      id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
      amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref
    ) values ($1, 'VC-26-CNF2RM', $2, $3, 'VOICE', $4, 'BILLABLE', 'DRAFT', 4900, 'GBP', 'NOT_APPLICABLE', null, 'MONTH', $5)`,
    [subscription, alex, bakery, plan, terms],
  )
  await q(
    `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
     values ($1, 'TELLOYA', 1, 2)`,
    [subscription],
  )
  await q(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [subscription])
  const requestRow = randomUUID()
  await q(
    `insert into public.onboarding_requests(
      id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
    ) values ($1, $2, $3, 'alex.confirm@example.com', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
    [requestRow, alex, bakery, subscription],
  )
  for (const location of [high, dock]) {
    await q(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [requestRow, location],
    )
  }
  await q(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'BASIC', 'Basic', 100, false, 4900, null, 25,
      admin_private.commercial_plan_conditions_hash_v1('BASIC', 100, false, 4900, null, 25),
      'APPROVED', $3, now()
    )`,
    [randomUUID(), plan, actor],
  )
  const version = (await rows<{ record_version: number }>(
    `select record_version from public.commercial_subscriptions where id = $1`,
    [subscription],
  ))[0].record_version
  const accepted = await rpc<Row>("customer_portal_commercial_offer_command_v1", [
    session,
    randomUUID(),
    "VC-26-CNF2RM",
    JSON.stringify({
      offerVersion: version,
      priceMinor: 4900,
      taxBehaviour: "NOT_APPLICABLE",
      taxMinor: null,
      cadence: "MONTH",
      agreementRef: terms,
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: { business_authority: true },
      conditions: {
        tier: "Basic",
        includedMinutes: 100,
        minutesRollover: false,
        baseAmountMinor: 4900,
        guardIncluded: false,
        guardUnitMinor: null,
        guardQuantity: 0,
        overagePermitted: true,
        overageRateMinor: 25,
        overageOptIn: false,
        overageCapMinor: null,
      },
    }),
  ])
  expect(accepted.status).toBe("success")

  const prepared = await rpc<Row>("customer_portal_commercial_payment_prepare_v1", [
    session,
    randomUUID(),
    "VC-26-CNF2RM",
  ])
  expect(prepared).toMatchObject({ status: "success", amountMinor: 4900 })

  expect(await rpc<Row>("commercial_payment_record_checkout_v1", [
    prepared.providerOperationId,
    "cs_test_confirm_session_01",
  ])).toMatchObject({ status: "success", activated: false })

  const pendingConfirm = await rpc<Row>("customer_portal_commercial_payment_confirmation_v1", [
    session,
    "VC-26-CNF2RM",
    "cs_test_confirm_session_01",
  ])
  expect(pendingConfirm).toMatchObject({
    status: "pending",
    offerRef: "VC-26-CNF2RM",
    product: "Telloya",
    amountMinor: 4900,
    checkoutMatched: true,
    checkoutStarted: true,
    setupEligible: false,
  })
  expect(String(pendingConfirm.message)).toMatch(/don't start another payment/i)
  expect(JSON.stringify(pendingConfirm)).not.toMatch(/evt_|pi_|invoice/)

  expect(await rpc<Row>("customer_portal_commercial_payment_confirmation_v1", [
    session,
    "VC-26-ZZZZZZ",
    null,
  ])).toMatchObject({ status: "unauthorized" })

  const onboarding = await rpc<{ requests: Array<{ statusLabel: string; nextStep: string; offerState: string | null }> }>(
    "customer_portal_onboarding_status_v1",
    [session],
  )
  expect(onboarding.requests[0]).toMatchObject({
    statusLabel: "Checking your payment",
    offerState: "accepted",
  })
  expect(onboarding.requests[0].nextStep).toMatch(/checking your payment/i)

  const products = await rpc<{ businesses: Array<{ telloya: { status: string; locations: Array<{ nextStep: string }> } }> }>(
    "customer_portal_products_v1",
    [session],
  )
  expect(products.businesses[0].telloya.status).toBe("pending")
  expect(products.businesses[0].telloya.locations[0].nextStep).toMatch(/checking your payment/i)
})
