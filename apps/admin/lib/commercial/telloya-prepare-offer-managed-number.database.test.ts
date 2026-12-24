/**
 * Real-command PGlite coverage for Telloya Growth offer issuance with Managed
 * Business Number. Calls telloya_prepare_offer_from_draft_v1, not seeded
 * subscription fixtures. No hosted apply, live email, Stripe, Retell, or
 * telephony writes.
 */
import { createHash, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { settleDevSendEmailClaim, type DevSendClaim } from "../communications/dev-send"
import { createIdempotentMailProvider } from "../communications/mail"
import { prepareCustomerInvitationLink } from "../communications/link"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"
import { installTelloyaCatalogueFixture } from "./telloya-catalogue.fixture"
import {
  offerEmailControlsApproved,
} from "./telloya-offer-mail-readiness"

const linkEnv = {
  COMMUNICATIONS_LINK_SECRET: "r9-17-invitation-link-secret-32chars",
  COMMUNICATIONS_LINK_KEY_VERSION: "1",
}

const db = new PGlite()
const admin = "c01c0000-0000-4000-8000-00000000a101"
const token = "cf".repeat(32)
const reason = "Approve the saved Growth quotation after the offline demo."
const demoEvidence = "Admin-attested business authority after completed offline demonstration."
const developOrigin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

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
      return rpc<T>(name, order.map(item => args[item] ?? null))
    },
  }
}

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

beforeAll(async () => {
  expect(pendingMigrations().map(entry => entry.filename)).toEqual([
    "20261214000000_telloya_setup_handover_projection_v1.sql",
    "20261214120000_commercial_subscription_lifecycle_reads_v1.sql",
    "20261218230000_telloya_managed_business_number_v1.sql",
    "20261219180000_telloya_enquiry_connection_preference_v1.sql",
    "20261220120000_telloya_offer_email_managed_number_v1.sql",
    "20261220180000_telloya_prepare_offer_managed_number_v1.sql",
    "20261220190000_telloya_offer_mail_managed_number_v1.sql",
    "20261220200000_customer_offer_eligibility_managed_number_v1.sql",
    "20261220210000_telloya_connection_agreement_v1.sql",
    "20261221120000_telloya_issued_offer_revision_v1.sql",
    "20261221140000_telloya_payment_prepare_managed_number_v1.sql",
    "20261221180000_telloya_post_payment_setup_v1.sql",
    "20261222120000_telloya_setup_defect_remediation_v1.sql",
    "20261222180000_telloya_mbn_provisioning_progress_v1.sql",
    "20261222210000_telloya_dev_test_number_release_v1.sql",
    "20261223120000_telloya_setup_activation_readiness_v1.sql",
    "20261223140000_telloya_customer_journey_polish_v1.sql",
    "20261223180000_telloya_receptionist_reapproval_v1.sql",
    "20261223200000_telloya_operational_e2e_v1.sql",
    "20261223210000_telloya_activation_lifecycle_v1.sql",
    "20261224120000_telloya_operational_inbound_caller_v1.sql",
    "20261224180000_telloya_e2e_remediation_v1.sql",
  ])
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

function invitationHashes(requestId: string) {
  return [1, 2, 3].map(generation => prepareCustomerInvitationLink(requestId, generation, linkEnv, 1)!.tokenHash)
}

async function readyEnquiry(email: string, options: { verified?: boolean } = {}) {
  const verified = options.verified !== false
  const payload = {
    fullName: "Alex Owner",
    email,
    phone: "07123456789",
    businessName: "Owner Yard",
    websiteUrl: "",
    country: "United Kingdom",
    service: "telloya",
    subject: "Telloya receptionist",
    details: "Please set up Telloya.",
    source: "telloya",
    planTier: "growth",
    locations: "London workshop",
    guardInterested: true,
    guardLocationCount: 1,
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
  expect((await rpc<Record<string, unknown>>("telloya_sales_context_command_v1", [
    token, randomUUID(), "bootstrap", { enquiryId },
  ])).status).toBe("success")
  let current = (await rows<{ id: string; record_version: number; customer_id: string; business_id: string }>(
    `select id, record_version, customer_id, business_id from public.onboarding_requests
     where enquiry_id = $1 and state not in ('CLOSED','DECLINED')`,
    [enquiryId],
  ))[0]
  if (verified) {
    await db.query(
      `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
       values ($1, 'email', $2, $3, $4)`,
      [current.customer_id, email, admin, reason],
    )
  }
  const membershipVersion = (await rows<{ record_version: number }>(
    `select record_version from public.business_memberships where customer_id = $1 and business_id = $2`,
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect((await rpc<Record<string, unknown>>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion,
    verified ? "verified" : "pending",
    verified ? reason : demoEvidence,
    randomUUID(),
  ])).status).toBe("success")
  expect((await rpc<Record<string, unknown>>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: "Owner Yard floor",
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
  return { enquiryId, ...current, guardId: guard }
}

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
  expect(draft).toBeTruthy()
  await db.query("update public.admin_sessions set created_at = now() where token_hash = $1", [token])
  expect(await rpc<Record<string, unknown>>("admin_settings_command_v1", [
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
    ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'issuance')`,
    [grantRef, customerId, email],
  )
  const result = await rpc<Record<string, unknown>>("telloya_offer_mail_test_recipient_provision_v1", [
    grantRef, randomUUID(), customerId, email, "issuance",
  ])
  expect(result).toMatchObject({ status: "success", customerId, enabled: true })
}

async function saveGrowthDraft(input: {
  enquiryId: string
  managed: boolean
  guardIds: string[]
  tier?: "basic" | "growth" | "pro"
  notes?: string
  customRequirements?: string
}) {
  const saved = await rpc<Record<string, unknown>>("telloya_offer_draft_command_v1", [
    token, randomUUID(), "save", {
      enquiryId: input.enquiryId,
      expectedVersion: 0,
      planTier: input.tier ?? "growth",
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: input.customRequirements ?? "",
      proposedGuardQuantity: input.guardIds.length,
      guardLocationIds: input.guardIds,
      proposedManagedBusinessNumber: input.managed,
      overageOptIn: false,
      overageCapPence: null,
      notes: input.notes ?? "Growth quotation for issuance coverage.",
    },
  ])
  expect(saved).toMatchObject({ status: "success", version: 1 })
  return saved
}

async function customerOnboardingStatus(email: string) {
  const authId = randomUUID()
  await db.query(
    "insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())",
    [authId, email],
  )
  const pending = createHash("sha256").update(`${email}-pending`).digest("hex")
  const started = await rpc<{ status: string }>("customer_portal_begin_login_v1", [email, pending])
  expect(started.status).toBe("ok")
  const confirmed = await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pending])
  expect(confirmed.status).toBe("ok")
  const sessionHash = createHash("sha256").update(`${email}-session`).digest("hex")
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [
    pending, sessionHash, authId, email,
  ])
  expect(finished.status).toBe("ok")
  return rpc<{ requests: Array<Record<string, unknown>> } | null>(
    "customer_portal_onboarding_status_v1",
    [sessionHash],
  )
}

async function issuedOffer(subscriptionId: string) {
  const subscription = (await rows<{
    id: string
    state: string
    amount_minor: number
  }>(
    `select id, state, amount_minor from public.commercial_subscriptions where id = $1`,
    [subscriptionId],
  ))[0]
  const managed = await rows<{ amount_minor: number; routing_minutes: number; connection_method: string }>(
    `select amount_minor, routing_minutes, connection_method
     from admin_private.commercial_offer_managed_number where subscription_id = $1`,
    [subscriptionId],
  )
  const guards = await rows<{ location_id: string }>(
    `select location_id from admin_private.commercial_offer_guard_locations where subscription_id = $1`,
    [subscriptionId],
  )
  return { subscription, managed, guards }
}

describe("Telloya prepare-offer Managed Business Number", () => {
  it("issues Growth combinations through the real command with matching email composition", async () => {
    const cases: {
      email: string
      managed: boolean
      guard: boolean
      amount: number
      total: string
    }[] = [
      { email: "issue.growth.only@example.test", managed: false, guard: false, amount: 7900, total: "£79.00" },
      { email: "issue.growth.mbn@example.test", managed: true, guard: false, amount: 8899, total: "£88.99" },
      { email: "issue.growth.guard@example.test", managed: false, guard: true, amount: 8899, total: "£88.99" },
      { email: "issue.growth.both@example.test", managed: true, guard: true, amount: 9898, total: "£98.98" },
    ]
    for (const item of cases) {
      const opened = await readyEnquiry(item.email)
      await saveGrowthDraft({
        enquiryId: opened.enquiryId,
        managed: item.managed,
        guardIds: item.guard ? [opened.guardId] : [],
      })
      const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
        token, randomUUID(), opened.enquiryId, 1, reason,
      ])
      expect(prepared).toMatchObject({
        status: "success",
        existing: false,
        amountMinor: item.amount,
      })
      expect(typeof prepared.subscriptionId).toBe("string")
      const persisted = await issuedOffer(prepared.subscriptionId as string)
      expect(persisted.subscription).toMatchObject({
        state: "OFFERED",
        amount_minor: item.amount,
      })
      if (item.managed) {
        expect(persisted.managed).toEqual([{
          amount_minor: 999,
          routing_minutes: 1000,
          connection_method: "managed_business_number",
        }])
      } else {
        expect(persisted.managed).toEqual([])
      }
      expect(persisted.guards).toHaveLength(item.guard ? 1 : 0)
      if (item.guard) expect(persisted.guards[0].location_id).toBe(opened.guardId)

      const preview = await rpc<Record<string, unknown>>("telloya_offer_preview_v1", [
        token, opened.enquiryId, "",
      ])
      expect(preview).toMatchObject({ status: "ready", previewOnly: true, sendable: false })
      const fields = preview.composeFields as Record<string, unknown>
      expect(fields.planLabel).toBe("Growth")
      expect(fields.basePrice).toBe("£79.00")
      expect(fields.totalPrice).toBe(item.total)
      if (item.managed) {
        expect(String(fields.managedNumberText)).toContain("Managed Business Number")
        expect(String(fields.managedNumberText)).toContain("£9.99")
        expect(String(fields.managedNumberText)).toContain("1,000 mobile routing minutes")
      } else {
        expect(fields.managedNumberText == null || fields.managedNumberText === "").toBe(true)
      }
      if (item.guard) {
        expect(String(fields.guardText)).toContain("1 location")
        expect(String(fields.guardText)).toContain("£9.99")
      } else {
        expect(fields.guardText).toBe("not included")
      }

      const composed = await rpc<Record<string, unknown>>("telloya_offer_compose_context_v1", [
        token, prepared.subscriptionId, "https://localhost",
      ])
      expect(composed).toMatchObject({
        status: "ready",
        planLabel: "Growth",
        basePrice: "£79.00",
        totalPrice: item.total,
        draftEstimate: false,
      })
      if (item.managed) {
        expect(String(composed.managedNumberText)).toContain("1,000 mobile routing minutes")
        expect(String(preview.text)).toContain("Managed Business Number: Included at")
        expect(String(preview.text)).not.toContain("Managed Business Number: Managed Business Number")
      } else {
        expect(String(preview.text)).not.toContain("\nManaged Business Number: ")
      }
      const status = await customerOnboardingStatus(item.email)
      expect(status?.requests).toEqual(expect.arrayContaining([expect.objectContaining({
        product: "Telloya",
        stage: "awaiting_customer",
        statusLabel: "Your offer is ready",
        waitingFor: "you",
        customerActionRequired: true,
        offerState: "eligible",
      })]))
      expect(JSON.stringify(status)).not.toMatch(/There is nothing to accept or pay/)
    }
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
    ))[0].n).toBe(0)
  })

  it("rolls failed issuance back, protects duplicate send, and retries the same fingerprint", async () => {
    const opened = await readyEnquiry("issue.growth.retry@example.test")
    await saveGrowthDraft({ enquiryId: opened.enquiryId, managed: true, guardIds: [] })
    const before = (await rows<{ n: number }>(
      "select count(*)::int as n from public.commercial_subscriptions",
    ))[0].n

    const stale = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 99, reason,
    ])
    expect(stale.status).toBe("stale_draft")
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.commercial_subscriptions",
    ))[0].n).toBe(before)
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_offer_managed_number managed
       join public.onboarding_requests req on req.commercial_subscription_id = managed.subscription_id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)

    await db.exec("BEGIN")
    const inner = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])
    expect(inner).toMatchObject({ status: "success", amountMinor: 8899 })
    await db.exec("ROLLBACK")
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.commercial_subscriptions sub
       join public.onboarding_requests req on req.commercial_subscription_id = sub.id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)

    const key = randomUUID()
    const first = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, key, opened.enquiryId, 1, reason,
    ])
    expect(first).toMatchObject({ status: "success", existing: false, amountMinor: 8899 })
    const replay = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, key, opened.enquiryId, 1, reason,
    ])
    expect(replay).toEqual(first)
    const conflict = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, key, opened.enquiryId, 2, reason,
    ])
    expect(conflict).toMatchObject({ status: "conflict", reason: "fingerprint" })
    const existing = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])
    expect(existing).toMatchObject({
      status: "success",
      existing: true,
      subscriptionId: first.subscriptionId,
      amountMinor: 8899,
    })
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.commercial_subscriptions sub
       join public.onboarding_requests req on req.commercial_subscription_id = sub.id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(1)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
    ))[0].n).toBe(0)
  })

  it("does not reject an existing-number offer because a free-text note mentions Managed Business Number", async () => {
    const opened = await readyEnquiry("issue.growth.note.mbn@example.test")
    await saveGrowthDraft({
      enquiryId: opened.enquiryId,
      managed: false,
      guardIds: [],
      notes: "Customer asked about Managed Business Number but will keep the existing number.",
      customRequirements: "Discussed Managed Business Number; remaining on existing-number forwarding.",
    })
    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({ status: "success", amountMinor: 7900 })
    const preview = await rpc<Record<string, unknown>>("telloya_offer_preview_v1", [
      token, opened.enquiryId, "",
    ])
    expect(preview).toMatchObject({ status: "ready", sendable: false })
    expect(String(preview.text)).not.toContain("\nManaged Business Number: ")
    expect(String(preview.html)).not.toContain(">Managed Business Number</td>")
  })

  it("issues Basic existing-number and Pro Managed Business Number through the real command", async () => {
    const basic = await readyEnquiry("issue.basic.existing@example.test")
    await saveGrowthDraft({ enquiryId: basic.enquiryId, managed: false, guardIds: [], tier: "basic" })
    const basicOffer = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), basic.enquiryId, 1, reason,
    ])
    expect(basicOffer).toMatchObject({ status: "success", amountMinor: 4900 })
    const basicStatus = await customerOnboardingStatus("issue.basic.existing@example.test")
    expect(basicStatus?.requests).toEqual(expect.arrayContaining([expect.objectContaining({
      offerState: "eligible",
      statusLabel: "Your offer is ready",
      customerActionRequired: true,
    })]))

    const pro = await readyEnquiry("issue.pro.mbn@example.test")
    await saveGrowthDraft({ enquiryId: pro.enquiryId, managed: true, guardIds: [pro.guardId], tier: "pro" })
    const proOffer = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), pro.enquiryId, 1, reason,
    ])
    expect(proOffer).toMatchObject({ status: "success", amountMinor: 13998 })
    const proStatus = await customerOnboardingStatus("issue.pro.mbn@example.test")
    expect(proStatus?.requests).toEqual(expect.arrayContaining([expect.objectContaining({
      offerState: "eligible",
      statusLabel: "Your offer is ready",
    })]))
  })

  it("leaves the existing-number journey unchanged when Managed Business Number is not selected", async () => {
    const opened = await readyEnquiry("issue.growth.existing@example.test")
    await saveGrowthDraft({ enquiryId: opened.enquiryId, managed: false, guardIds: [] })
    const current = (await rows<{ record_version: number }>(
      `select record_version from public.onboarding_requests where enquiry_id = $1`,
      [opened.enquiryId],
    ))[0]
    const invalid = await rpc<Record<string, unknown>>("admin_commercial_command_v1", [
      token, randomUUID(), "prepare_offer", {
        enquiryId: opened.enquiryId,
        planVersionId: (await rows<{ id: string }>(
          `select id from public.plan_versions
           where product_code = 'TELLOYA' and status = 'APPROVED' and tier_code = 'GROWTH'
           order by version_number desc limit 1`,
        ))[0].id,
        guardLocationIds: [],
        managedBusinessNumber: "yes",
        reason,
      }, current.record_version,
    ])
    expect(invalid).toMatchObject({ status: "invalid" })
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.commercial_subscriptions sub
       join public.onboarding_requests req on req.commercial_subscription_id = sub.id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)

    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), opened.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({ status: "success", amountMinor: 7900 })
    const persisted = await issuedOffer(prepared.subscriptionId as string)
    expect(persisted.subscription.state).toBe("OFFERED")
    expect(persisted.managed).toEqual([])
    expect(persisted.guards).toEqual([])
    const composed = await rpc<Record<string, unknown>>("telloya_offer_compose_context_v1", [
      token, prepared.subscriptionId, "https://localhost",
    ])
    expect(composed.totalPrice).toBe("£79.00")
    expect(composed.managedNumberText == null || composed.managedNumberText === "").toBe(true)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
    ))[0].n).toBe(0)
  })

  it("rolls a genuine managed-number insert failure back with the subscription, add-on, linkage and receipts", async () => {
    const opened = await readyEnquiry("issue.growth.mbn.rollback@example.test")
    await saveGrowthDraft({ enquiryId: opened.enquiryId, managed: true, guardIds: [opened.guardId] })
    const key = randomUUID()
    const beforeLink = (await rows<{ commercial_subscription_id: string | null }>(
      `select commercial_subscription_id from public.onboarding_requests where enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].commercial_subscription_id
    expect(beforeLink).toBeNull()
    const prepareKey = (await rows<{ id: string }>(
      "select admin_private.commercial_request_uuid_v1($1, 'prepare') as id",
      [key],
    ))[0].id

    await db.exec(`
      CREATE FUNCTION admin_private.force_mbn_insert_failure() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        RAISE EXCEPTION 'forced managed-number insert failure' USING ERRCODE = '23514';
      END $$;
      CREATE TRIGGER force_mbn_insert_failure
      BEFORE INSERT ON admin_private.commercial_offer_managed_number
      FOR EACH ROW EXECUTE FUNCTION admin_private.force_mbn_insert_failure();
    `)
    try {
      const failed = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
        token, key, opened.enquiryId, 1, reason,
      ])
      expect(failed).toMatchObject({ status: "denied", reason: "offer_persist" })
    } finally {
      await db.exec(`
        DROP TRIGGER IF EXISTS force_mbn_insert_failure ON admin_private.commercial_offer_managed_number;
        DROP FUNCTION IF EXISTS admin_private.force_mbn_insert_failure();
      `)
    }

    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.commercial_subscriptions sub
       join public.onboarding_requests req on req.commercial_subscription_id = sub.id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)
    expect((await rows<{ commercial_subscription_id: string | null }>(
      `select commercial_subscription_id from public.onboarding_requests where enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].commercial_subscription_id).toBeNull()
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_offer_managed_number managed
       join public.onboarding_requests req on req.commercial_subscription_id = managed.subscription_id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from admin_private.commercial_offer_guard_locations addon
       join public.onboarding_requests req on req.commercial_subscription_id = addon.subscription_id
       where req.enquiry_id = $1`,
      [opened.enquiryId],
    ))[0].n).toBe(0)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.commercial_command_receipts where request_id = $1",
      [prepareKey],
    ))[0].n).toBe(0)
    expect((await rows<{ n: number }>(
      "select count(*)::int as n from admin_private.telloya_approve_send_receipts where request_id = $1",
      [key],
    ))[0].n).toBe(0)
  })

  async function queueAndDeliver(input: {
    subscriptionId: unknown
    version: unknown
    hashes?: string[]
  }) {
    const mailArgs = () => [
      token, randomUUID(), input.subscriptionId, input.version, developOrigin,
      ...(input.hashes ? [input.hashes] : []),
    ]
    const queued = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", mailArgs())
    expect(queued).toMatchObject({ status: "queued", deliveryStatus: "NONE" })
    const communicationId = String(queued.communicationId)
    const replay = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", mailArgs())
    expect(replay).toMatchObject({ status: "replay", communicationId, deliveryStatus: "NONE" })
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where commercial_subscription_id = $1 and template_key = 'TELLOYA_OFFER' and lifecycle is distinct from 'CANCELLED'`,
      [input.subscriptionId],
    ))[0].n).toBe(1)
    const claimed = await rpc<DevSendClaim>("dev_mail_dispatch_claim_telloya_offer_v1", [
      communicationId, developOrigin,
    ])
    expect(claimed).toMatchObject({ status: "success", jobType: "SEND_EMAIL", replay: false })
    const provider = createIdempotentMailProvider()
    expect(await settleDevSendEmailClaim({
      rpc: namedRpc(),
      claim: claimed,
      provider,
      env: {
        ...linkEnv,
        COMMUNICATIONS_SEND_ENABLED: "true",
      },
    })).toBe("succeeded")
    expect(provider.effects).toBe(1)
    expect((await rows<{ delivery_status: string }>(
      "select delivery_status from public.communications where id = $1",
      [communicationId],
    ))[0].delivery_status).toBe("PROVIDER_ACCEPTED")
    const afterDelivery = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", mailArgs())
    expect(afterDelivery).toMatchObject({ status: "replay", communicationId })
    return communicationId
  }

  it("queues every Growth combination through mocked delivery with matching amounts", async () => {
    await enableMail()
    await approveTemplate()
    const cases: {
      email: string
      managed: boolean
      guard: boolean
      amount: number
      total: string
    }[] = [
      { email: "issue.growth.mail.only@example.test", managed: false, guard: false, amount: 7900, total: "£79.00" },
      { email: "issue.growth.mail.mbn@example.test", managed: true, guard: false, amount: 8899, total: "£88.99" },
      { email: "issue.growth.mail.guard@example.test", managed: false, guard: true, amount: 8899, total: "£88.99" },
      { email: "issue.growth.mail.both@example.test", managed: true, guard: true, amount: 9898, total: "£98.98" },
    ]
    for (const item of cases) {
      const opened = await readyEnquiry(item.email)
      await saveGrowthDraft({
        enquiryId: opened.enquiryId,
        managed: item.managed,
        guardIds: item.guard ? [opened.guardId] : [],
      })
      const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
        token, randomUUID(), opened.enquiryId, 1, reason,
      ])
      expect(prepared).toMatchObject({ status: "success", amountMinor: item.amount })
      const composed = await rpc<Record<string, unknown>>("telloya_offer_compose_context_v1", [
        token, prepared.subscriptionId, developOrigin,
      ])
      expect(composed).toMatchObject({
        status: "ready",
        totalPrice: item.total,
        basePrice: "£79.00",
      })
      await provisionTestRecipient(item.email, opened.customer_id)
      const beforeReadiness = (await rows<{ n: number }>(
        "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
      ))[0].n
      const readiness = await rpc<Record<string, unknown>>("telloya_offer_mail_readiness_v1", [
        token, opened.customer_id,
      ])
      expect(readiness).toMatchObject({
        status: "success",
        mailEnabled: true,
        templateApproved: true,
        recipientAuthorised: true,
      })
      expect((await rows<{ n: number }>(
        "select count(*)::int as n from public.communications where template_key = 'TELLOYA_OFFER'",
      ))[0].n).toBe(beforeReadiness)
      expect(offerEmailControlsApproved({
        applicationMailConfigured: false,
        mailEnabled: true,
        templateApproved: true,
        recipientAuthorised: true,
        unavailable: false,
      })).toBe(true)
      const communicationId = await queueAndDeliver({
        subscriptionId: prepared.subscriptionId,
        version: prepared.version,
      })
      const stored = (await rows<{ body_text: string; body_html: string }>(
        "select body_text, body_html from public.communications where id = $1",
        [communicationId],
      ))[0]
      expect(stored.body_text).toContain(item.total)
      expect(stored.body_html).toContain(item.total)
      expect(stored.body_html).toContain("TELLOYA_OFFER_COMPOSER_CONTRACT_V2")
      if (item.managed) {
        expect(stored.body_text).toContain("Managed Business Number")
        expect(stored.body_text).toContain("£9.99")
        expect(stored.body_text).toContain("1,000 mobile routing minutes")
        expect(stored.body_html).toContain("Managed Business Number")
        expect(stored.body_html).toContain("£9.99")
        expect(stored.body_html).toContain("1,000 mobile routing minutes")
      } else if (!item.guard) {
        expect(stored.body_text).not.toContain("Managed Business Number")
        expect(stored.body_html).not.toContain("Managed Business Number")
      } else {
        expect(stored.body_text).not.toContain("Managed Business Number")
        expect(stored.body_html).not.toContain("Managed Business Number")
      }
    }
  })

  it("queues the unverified-customer invitation path and rejects an unauthorised recipient", async () => {
    await enableMail()
    await approveTemplate()
    const invited = await readyEnquiry("issue.growth.mail.invite@example.test", { verified: false })
    await saveGrowthDraft({ enquiryId: invited.enquiryId, managed: true, guardIds: [] })
    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), invited.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({ status: "success", amountMinor: 8899 })
    await provisionTestRecipient("issue.growth.mail.invite@example.test", invited.customer_id)
    const missingHashes = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), prepared.subscriptionId, prepared.version, developOrigin,
    ])
    expect(missingHashes).toMatchObject({ status: "denied", reason: "invitation_hashes" })
    const communicationId = await queueAndDeliver({
      subscriptionId: prepared.subscriptionId,
      version: prepared.version,
      hashes: invitationHashes(invited.id),
    })
    const stored = (await rows<{ body_text: string; body_html: string }>(
      "select body_text, body_html from public.communications where id = $1",
      [communicationId],
    ))[0]
    expect(stored.body_text).toContain("£88.99")
    expect(stored.body_text).toContain("Managed Business Number")
    expect(stored.body_text).toContain("1,000 mobile routing minutes")
    expect(stored.body_html).toContain("£88.99")
    expect(stored.body_html).toContain(`${developOrigin}/login/invite/ready`)

    const blocked = await readyEnquiry("issue.growth.mail.blocked@example.test")
    await saveGrowthDraft({ enquiryId: blocked.enquiryId, managed: true, guardIds: [blocked.guardId] })
    const blockedOffer = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), blocked.enquiryId, 1, reason,
    ])
    expect(blockedOffer).toMatchObject({ status: "success", amountMinor: 9898 })
    const beforeBlocked = (await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where commercial_subscription_id = $1 and template_key = 'TELLOYA_OFFER'`,
      [blockedOffer.subscriptionId],
    ))[0].n
    expect(await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), blockedOffer.subscriptionId, blockedOffer.version, developOrigin,
    ])).toMatchObject({ status: "queued" })
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.communications
       where commercial_subscription_id = $1 and template_key = 'TELLOYA_OFFER'`,
      [blockedOffer.subscriptionId],
    ))[0].n).toBe(beforeBlocked + 1)
    const missingCustomer = await rpc<Record<string, unknown>>("telloya_offer_mail_readiness_v1", [
      token, "00000000-0000-4000-8000-00000000f099",
    ])
    expect(missingCustomer).toMatchObject({ status: "unavailable" })
    expect(await rpc<Record<string, unknown>>("telloya_offer_mail_readiness_v1", [
      "not-a-staff-token", invited.customer_id,
    ])).toMatchObject({ status: "unauthorized" })
  })

  it("accepts queued offer bodies that still use the pre-display Managed Business Number wording", async () => {
    const managed = "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes"
    const href = `${developOrigin}/portal/onboarding/offer/VC-26-T49EBU`
    const composed = (await db.query<{ value: { subject: string; text: string; html: string } }>(
      `select admin_private.telloya_offer_compose_v1(
        'TY-26-2MJESY', 'Alex', 'Growth', '300 AI receptionist minutes',
        '£79.00', 'Not included', '£88.99', null, false, $1, $2
      ) as value`,
      [href, managed],
    )).rows[0].value
    expect(composed.text).toContain("Included at £9.99")
    expect(composed.text).not.toContain("Managed Business Number included at")
    const oldText = composed.text.replaceAll("Included at £9.99", "Managed Business Number included at £9.99")
    const oldHtml = composed.html.replaceAll("Included at £9.99", "Managed Business Number included at £9.99")
    expect(oldText).toContain("Managed Business Number included at £9.99")
    const accepted = (await db.query<{ value: string | null }>(
      `select admin_private.telloya_offer_body_reason_v1(
        'TY-26-2MJESY', 'Growth', '300 AI receptionist minutes',
        '£79.00', 'Not included', '£88.99', $1, $2, $3, $4, $5
      ) as value`,
      [href, composed.subject, oldText, oldHtml, managed],
    )).rows[0].value
    expect(accepted).toBeNull()
    const current = (await db.query<{ value: string | null }>(
      `select admin_private.telloya_offer_body_reason_v1(
        'TY-26-2MJESY', 'Growth', '300 AI receptionist minutes',
        '£79.00', 'Not included', '£88.99', $1, $2, $3, $4, $5
      ) as value`,
      [href, composed.subject, composed.text, composed.html, managed],
    )).rows[0].value
    expect(current).toBeNull()
  })
})
