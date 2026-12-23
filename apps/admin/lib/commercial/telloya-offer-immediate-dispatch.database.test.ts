/**
 * ADMIN-TY / issue #528 — immediate TELLOYA_OFFER claim without activation.
 * PGlite only. Fake provider. No hosted writes, no real Resend.
 */
import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { settleDevSendEmailClaim, type DevSendClaim } from "../communications/dev-send"
import { prepareCustomerInvitationLink } from "../communications/link"
import { installTelloyaCatalogueFixture } from "./telloya-catalogue.fixture"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"

const db = new PGlite()
const admin = "c0280000-0000-4000-8000-000000000528"
const token = "b8".repeat(32)
const reason = "Completed offline demonstration and confirmed business authority."
const developOrigin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const demoEvidence = "Admin-attested business authority after completed offline demonstration."
const linkEnv = {
  COMMUNICATIONS_LINK_SECRET: "r9-17-invitation-link-secret-32chars",
  COMMUNICATIONS_LINK_KEY_VERSION: "1",
}

type Json = Record<string, unknown> & {
  status?: string
  reason?: string
  communicationId?: string
  deliveryStatus?: string
  jobType?: string
  leaseToken?: string
  onboardingRequestId?: string
  subscriptionId?: string
  version?: number
  enabled?: boolean
}

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

const signatures: Record<string, string[]> = {
  job_complete_v1: ["p_job", "p_lease"],
  job_fail_v1: ["p_job", "p_lease", "p_error", "p_retryable"],
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const order = signatures[name] ?? Object.keys(args)
      const values = order.map(item => args[item] ?? null)
      return rpc<T>(name, values)
    },
  }
}

function invitationHashes(requestId: string) {
  return [1, 2, 3].map(generation => prepareCustomerInvitationLink(requestId, generation, linkEnv, 1)!.tokenHash)
}

beforeAll(async () => {
    expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql"])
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

async function approveTemplate() {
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
  await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [token])
  expect(await rpc<Json>("admin_settings_command_v1", [
    token, randomUUID(), "approve_template_draft", { id: draft.id }, draft.record_version,
  ])).toMatchObject({ status: "success" })
}

async function enableMail() {
  await db.query(
    "insert into admin_private.telloya_offer_mail_control(singleton, mail_enabled) values (true, true) on conflict (singleton) do update set mail_enabled = true",
  )
}

async function provisionTestRecipient(email: string, customerId: string) {
  const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
  await db.query(
    `insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'immediate')`,
    [grantRef, customerId, email],
  )
  return rpc<Json>("telloya_offer_mail_test_recipient_provision_v1", [
    grantRef, randomUUID(), customerId, email, "immediate",
  ])
}

async function unverifiedPreparedOffer(email: string) {
  const payload = {
    fullName: "Alex Owner",
    email,
    phone: "07123456789",
    businessName: "Immediate Yard",
    websiteUrl: "",
    country: "United Kingdom",
    service: "telloya",
    subject: "Telloya receptionist",
    details: "Please set up Telloya.",
    source: "telloya",
    planTier: "growth",
    locations: "London workshop",
    guardInterested: false,
    guardLocationCount: 0,
  }
  const enquiryId = (await db.query<{ id: string }>(
    `insert into public.enquiries(submission_key, fingerprint, source, payload, internal_status, ack_status)
     values (gen_random_uuid(), md5($1::text), 'telloya', $1::jsonb, 'SKIPPED', 'SKIPPED') returning id`,
    [JSON.stringify(payload)],
  )).rows[0].id
  const publicRef = `TY-26-${enquiryId.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6).padEnd(6, "2")}`
  await db.query(`update public.enquiries set public_ref = $2 where id = $1`, [enquiryId, publicRef])
  await db.query(
    `insert into admin_private.telloya_admin_demos(enquiry_id, status, completed_at, timezone, note, record_version)
     values ($1, 'COMPLETED', now(), 'Europe/London', 'Finished offline.', 2)`,
    [enquiryId],
  )
  expect(await rpc<Json>("telloya_sales_context_command_v1", [
    token, randomUUID(), "bootstrap", { enquiryId },
  ])).toMatchObject({ status: "success" })

  let current = (await rows<{
    id: string
    record_version: number
    customer_id: string
    business_id: string
  }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]

  const membershipVersion = (await rows<{ record_version: number }>(
    `select record_version from public.business_memberships where customer_id = $1 and business_id = $2`,
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect(await rpc<Json>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion, "pending", demoEvidence, randomUUID(),
  ])).toMatchObject({ status: "success" })

  expect(await rpc<Json>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: "Immediate Yard floor",
      country: "United Kingdom",
    },
  ])).toMatchObject({ status: "success" })

  current = (await rows<{
    id: string
    record_version: number
    customer_id: string
    business_id: string
  }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  await db.exec(syntheticPurchasingEstablishmentSql(current.business_id, admin, "GB"))

  expect(await provisionTestRecipient(email, current.customer_id)).toMatchObject({
    status: "success",
    enabled: true,
  })

  expect(await rpc<Json>("telloya_offer_draft_command_v1", [
    token, randomUUID(), "save", {
      enquiryId,
      expectedVersion: 0,
      planTier: "growth",
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: "",
      proposedGuardQuantity: 0,
      guardLocationIds: [],
      overageOptIn: false,
      overageCapPence: null,
      notes: "Immediate dispatch coverage.",
    },
  ])).toMatchObject({ status: "success", version: 1 })

  const prepared = await rpc<Json>("telloya_prepare_offer_from_draft_v1", [
    token, randomUUID(), enquiryId, 1, reason,
  ])
  expect(prepared).toMatchObject({
    status: "success",
    onboardingRequestId: current.id,
  })

  return {
    enquiryId,
    customerId: current.customer_id,
    onboardingRequestId: current.id,
    subscriptionId: String(prepared.subscriptionId),
    version: prepared.version as number,
    publicRef,
  }
}

describe("Telloya offer immediate shared dispatch", () => {
  it("claims without activation, materialises invitation, and records provider acceptance", async () => {
    const email = "r9.immediate.ok@example.test"
    await approveTemplate()
    await enableMail()
    expect((await rows<{ n: number }>("select count(*)::int as n from admin_private.dev_mail_dispatch_activation"))[0].n).toBe(0)

    const offer = await unverifiedPreparedOffer(email)
    const hashes = invitationHashes(offer.onboardingRequestId)
    const queued = await rpc<Json>("telloya_offer_mail_v1", [
      token, randomUUID(), offer.subscriptionId, offer.version, developOrigin, hashes,
    ])
    expect(queued).toMatchObject({ status: "queued", deliveryStatus: "NONE", portalAccess: "invite" })
    const communicationId = String(queued.communicationId)

    expect(await rpc<Json>("dev_mail_dispatch_claim_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "before_activation",
    })

    const claimed = await rpc<Json>("dev_mail_dispatch_claim_telloya_offer_v1", [communicationId, developOrigin])
    expect(claimed).toMatchObject({
      status: "success",
      jobType: "SEND_EMAIL",
      replay: false,
    })
    expect(typeof claimed.leaseToken).toBe("string")

    const sent: string[] = []
    const settled = await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed as DevSendClaim,
      provider: {
        async send(message) {
          sent.push(message.text)
          return { ok: true, providerMessageId: "msg_telloya_immediate", replay: false }
        },
      },
      env: linkEnv,
    })
    expect(settled).toBe("succeeded")
    expect(sent[0]).toContain(`${developOrigin}/login/invite/`)
    expect(sent[0]).not.toContain("/login/invite/ready")

    expect((await rows<{ status: string; lifecycle: string; delivery_status: string }>(
      "select status, lifecycle, delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0]).toEqual({
      status: "SENT",
      lifecycle: "QUEUED",
      delivery_status: "PROVIDER_ACCEPTED",
    })

    expect(await rpc<Json>("dev_mail_dispatch_claim_telloya_offer_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "already_processed",
    })
  })

  it("refuses revoked or suppressed recipients while the communication stays queued", async () => {
    await approveTemplate()
    await enableMail()
    const email = "r9.immediate.revoked@example.test"
    const offer = await unverifiedPreparedOffer(email)
    const hashes = invitationHashes(offer.onboardingRequestId)
    const queued = await rpc<Json>("telloya_offer_mail_v1", [
      token, randomUUID(), offer.subscriptionId, offer.version, developOrigin, hashes,
    ])
    const communicationId = String(queued.communicationId)
    const provisioned = (await rows<{ record_version: number }>(
      `select record_version from admin_private.telloya_offer_mail_test_recipients where customer_id = $1`,
      [offer.customerId],
    ))[0]
    expect(await rpc<Json>("telloya_offer_mail_test_recipient_command_v1", [
      token, randomUUID(), "revoke", {
        customerId: offer.customerId,
        expectedVersion: provisioned.record_version,
      },
    ])).toMatchObject({ status: "success", enabled: false })

    expect(await rpc<Json>("dev_mail_dispatch_claim_telloya_offer_v1", [communicationId, developOrigin])).toMatchObject({
      status: "denied",
      reason: "test_recipient_not_allowed",
    })
    expect((await rows<{ lifecycle: string; delivery_status: string }>(
      "select lifecycle, delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0]).toEqual({ lifecycle: "QUEUED", delivery_status: "NONE" })

    const suppressedEmail = "r9.immediate.suppressed@example.test"
    const suppressed = await unverifiedPreparedOffer(suppressedEmail)
    const suppressedHashes = invitationHashes(suppressed.onboardingRequestId)
    const suppressedQueued = await rpc<Json>("telloya_offer_mail_v1", [
      token, randomUUID(), suppressed.subscriptionId, suppressed.version, developOrigin, suppressedHashes,
    ])
    await db.query(
      `insert into admin_private.email_suppressions(address_normalized, reason)
       values (admin_private.normalize_email_v1($1), 'COMPLAINED')
       on conflict do nothing`,
      [suppressedEmail],
    )
    expect(await rpc<Json>("dev_mail_dispatch_claim_telloya_offer_v1", [
      String(suppressedQueued.communicationId), developOrigin,
    ])).toMatchObject({ status: "denied", reason: "suppressed" })

    expect(await rpc<Json>("dev_mail_dispatch_claim_telloya_offer_v1", [
      randomUUID(), developOrigin,
    ])).toMatchObject({ status: "denied", reason: "not_queued" })
  })
})
