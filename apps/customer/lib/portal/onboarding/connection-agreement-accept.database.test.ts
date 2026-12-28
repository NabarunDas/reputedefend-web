/**
 * Integrated rehearsal of the owner-approved Telloya connection agreement.
 * Database offer read → customer parser → acceptance form payload → API
 * validator → database accept. Applies 20261220210000 in this disposable
 * database only. Does not apply SQL to DEV or Production.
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
} from "../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-proposed-connection-agreement"
import { applyChain, applyUpgrade, preparePlatform } from "../../../../admin/lib/recovery/harness"
import { migrationHead, pendingMigrations } from "../../../../admin/lib/recovery/manifest"
import { acceptOfferCommandBody } from "./accept-offer-payload"
import { parseCommercialOfferCommandBody } from "./offer-command"
import { parseCommercialOffer } from "./offer-types"

const db = new PGlite()
const actor = "a033c100-0000-4000-8000-0000000000aa"
const customer = "a033c100-0000-4000-8000-0000000000b1"
const customerAuth = "a033c100-0000-4000-8000-0000000000d4"
const bakery = "a033c100-0000-4000-8000-000000000011"
const high = "a033c100-0000-4000-8000-000000000021"
const growthPlan = "a033c100-0000-4000-8000-000000000031"
const growthSub = "a033c100-0000-4000-8000-000000000041"
const growthRequest = "a033c100-0000-4000-8000-000000000051"
const hostedConfirmations = JSON.stringify(telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })))
let session = ""

async function rows<T>(sql: string, params: unknown[] = []) {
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
  if (started.status !== "ok") throw new Error(`login did not start: ${JSON.stringify(started)}`)
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  if (confirmed.status !== "ok") throw new Error(`otp confirm failed: ${JSON.stringify(confirmed)}`)
  const sessionHash = hash(randomBytes(32).toString("hex"))
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(`otp finish failed: ${JSON.stringify(finished)}`)
  return sessionHash
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261227160000_intake_preserve_customer_identity_v1.sql", "20261228120000_customer_portal_message_action_status_v1.sql"])
  expect(migrationHead.filename).toBe("20261228120000_customer_portal_message_action_status_v1.sql")
  expect(migrationHead.appliedToDev).toBe(false)
  await preparePlatform(db)
  await applyChain(db, { through: "20261220200000" })
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${actor}', 'actor.growthmbn@example.test', now()),
      ('${customerAuth}', 'alex.growthmbn@example.test', now());
    insert into public.customers(id, full_name, email) values
      ('${customer}', 'Alex Baker', 'alex.growthmbn@example.test');
    insert into public.businesses(id, display_name) values ('${bakery}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${high}', '${bakery}', 'GB', 'High Street');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${customer}', 'email', 'alex.growthmbn@example.test', '${actor}', 'Verified from a live call with the customer.');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${customer}', '${bakery}', 'verified', now(), '${actor}', 'Mailbox already proved for Growth Managed Business Number acceptance.');
    insert into public.product_catalogue(code, name, kind, status) values
      ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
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
    ) values ($1, 'TELLOYA', 1, 'GROWTH', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 7900, 'NOT_APPLICABLE', $2)`,
    [growthPlan, telloyaHostedApprovedAgreementVersionRef],
  )
  await db.query(
    `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
     values ($1, 'TELLOYA', 1, 'LOCATION')`,
    [growthPlan],
  )
  await db.query(
    `insert into public.commercial_plan_conditions(
      id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    ) values (
      $1, $2, 'GROWTH', 'Growth', 300, false, 7900, 999, 25,
      admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, 7900, 999, 25),
      'APPROVED', $3, now()
    )`,
    [randomUUID(), growthPlan, actor],
  )
  await db.query(
    `update public.plan_versions set status = 'APPROVED', approved_by = $2, approved_at = now() where id = $1`,
    [growthPlan, actor],
  )
  const upgrade = await applyUpgrade(db, "20261220200000", { stopBefore: "20261221120000" })
  expect(upgrade.head).toBe("20261220210000")
  session = await portalSession("alex.growthmbn@example.test", customerAuth)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("connection agreement customer acceptance", () => {
  it("accepts a £88.99 Growth + Managed Business Number -C offer through parser, form payload, API validation, and the database", async () => {
    const live = await rows<{ id: string }>(
      `select id::text from public.plan_versions
       where product_code = 'TELLOYA' and status = 'APPROVED' and terms_ref = $1
         and tier_code = 'GROWTH'
         and (effective_to is null or effective_to > now())`,
      [telloyaProposedAgreementVersionRef],
    )
    expect(live).toHaveLength(1)
    await db.query(
      `insert into public.commercial_subscriptions(
        id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
      ) values ($1, 'VC-26-GMBN89', $2, $3, 'VOICE', $4, 'BILLABLE', 'DRAFT', 8899, 'GBP', 'NOT_APPLICABLE', 'MONTH', $5)`,
      [growthSub, customer, bakery, live[0].id, telloyaProposedAgreementVersionRef],
    )
    await db.query(
      `insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
       values ($1, 'TELLOYA', 1, 1)`,
      [growthSub],
    )
    await db.query(
      `insert into admin_private.commercial_offer_managed_number(
        subscription_id, amount_minor, routing_minutes, connection_method
      ) values ($1, 999, 1000, 'managed_business_number')`,
      [growthSub],
    )
    await db.query(`update public.commercial_subscriptions set state = 'OFFERED' where id = $1`, [growthSub])
    await db.query(
      `insert into public.onboarding_requests(
        id, customer_id, business_id, email_snapshot, product_code, plan_family, state, commercial_subscription_id
      ) values ($1, $2, $3, 'alex.growthmbn@example.test', 'TELLOYA', 'VOICE', 'OFFERED', $4)`,
      [growthRequest, customer, bakery, growthSub],
    )
    await db.query(
      `insert into admin_private.onboarding_request_locations(onboarding_request_id, location_id) values ($1, $2)`,
      [growthRequest, high],
    )

    const row = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_v1", [session, "VC-26-GMBN89"])
    const connectionDuty = (row.agreement as { confirmations: { key: string; label: string }[] })
      .confirmations.find(item => item.key === "connection_duty")
    expect(connectionDuty?.label).toHaveLength(248)
    expect(connectionDuty?.label).toBe(
      telloyaProposedAgreementConfirmations.find(item => item.key === "connection_duty")?.label,
    )

    const parsed = parseCommercialOffer(row)
    expect(parsed?.status).toBe("ready")
    if (parsed?.status !== "ready") throw new Error("expected a ready commercial offer")
    expect(parsed.agreement.versionRef).toBe(telloyaProposedAgreementVersionRef)
    expect(parsed.priceMinor).toBe(8899)
    expect(parsed.conditions).toMatchObject({
      tier: "Growth",
      includedMinutes: 300,
      baseAmountMinor: 7900,
      managedBusinessNumberIncluded: true,
      managedBusinessNumberMinor: 999,
      managedRoutingMinutes: 1000,
    })
    expect(parsed.agreement.confirmations.find(item => item.key === "connection_duty")?.label).toHaveLength(248)

    const payload = acceptOfferCommandBody(parsed, {
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: Object.fromEntries(parsed.agreement.confirmations.map(item => [item.key, true])),
      overageOptIn: false,
      overageCapMinor: null,
    })
    expect(payload.conditions).toMatchObject({
      managedBusinessNumberIncluded: true,
      managedBusinessNumberMinor: 999,
      managedRoutingMinutes: 1000,
    })

    const validated = parseCommercialOfferCommandBody(payload)
    expect(validated).not.toBeNull()
    expect(validated?.selector).toBe("VC-26-GMBN89")
    expect(validated?.data.priceMinor).toBe(8899)
    expect(validated?.data.conditions).toMatchObject({
      managedBusinessNumberIncluded: true,
      managedBusinessNumberMinor: 999,
      managedRoutingMinutes: 1000,
    })

    const accepted = await rpc<Record<string, unknown>>(
      "customer_portal_commercial_offer_command_v1",
      [session, randomUUID(), validated!.selector, JSON.stringify(validated!.data)],
    )
    expect(accepted).toMatchObject({ status: "success", existing: false, offerRef: "VC-26-GMBN89" })

    const stored = await rows<{
      terms: string
      amount: number
      confirmations: Record<string, boolean>
      managed: boolean
      managed_minor: number | null
      routing: number | null
    }>(
      `select agreement_version_ref as terms, amount_minor as amount, confirmations,
              managed_business_number_included as managed,
              managed_business_number_amount_minor as managed_minor,
              managed_routing_minutes as routing
       from public.commercial_offer_acceptances
       where subscription_id = $1`,
      [growthSub],
    )
    expect(stored[0].terms).toBe(telloyaProposedAgreementVersionRef)
    expect(stored[0].amount).toBe(8899)
    expect(stored[0].confirmations).toEqual({
      business_authority: true,
      recurring_payment: true,
      connection_duty: true,
    })
    expect(stored[0].managed).toBe(true)
    expect(stored[0].managed_minor).toBe(999)
    expect(stored[0].routing).toBe(1000)
  })
})
