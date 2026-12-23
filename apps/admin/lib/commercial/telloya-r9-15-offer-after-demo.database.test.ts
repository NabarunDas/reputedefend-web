/**
 * ADMIN-TY-R9-15 end-to-end PGlite regression.
 * Fresh unverified prospect → completed demo attestation → owner-authorized
 * test recipient → approved offer queue → provider load/materialise → invited
 * OTP → eligible membership → agreement/payment eligibility.
 * No pre-seeded mark_ready. No pre-verified contact. No hosted writes.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { pendingMigrations } from "../recovery/manifest"
import { prepareCustomerInvitationLink } from "../communications/link"
import { installTelloyaCatalogueFixture } from "./telloya-catalogue.fixture"
import { syntheticPurchasingEstablishmentSql } from "./purchasing-establishment.fixture"

const db = new PGlite()
const admin = "c0150000-0000-4000-8000-000000009915"
const token = "a9".repeat(32)
const reason = "Completed offline demonstration and confirmed business authority."
const origin = "https://localhost"
const linkEnv = { COMMUNICATIONS_LINK_SECRET: "r9-15-invitation-link-secret-32chars", COMMUNICATIONS_LINK_KEY_VERSION: "1" }
const demoEvidence = "Admin-attested business authority after completed offline demonstration. Confirmed Alex Owner at Owner Yard London workshop."

async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => `$${index + 1}`).join(",")
  return (await db.query<{ value: T }>(`select public.${name}(${params}) as value`, args)).rows[0].value
}

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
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

async function unverifiedProspect(email: string) {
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
  expect(await rpc<Record<string, unknown>>("telloya_sales_context_command_v1", [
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

  // No contact verification. Demo-attested pending membership only.
  const membershipVersion = (await rows<{ record_version: number }>(
    `select record_version from public.business_memberships where customer_id = $1 and business_id = $2`,
    [current.customer_id, current.business_id],
  ))[0].record_version
  expect(await rpc<Record<string, unknown>>("admin_membership_save_v1", [
    token, current.customer_id, current.business_id, membershipVersion, "pending", demoEvidence, randomUUID(),
  ])).toMatchObject({ status: "success" })

  expect(await rpc<Record<string, unknown>>("telloya_sales_context_command_v1", [
    token, randomUUID(), "create_location", {
      enquiryId,
      locationName: "Owner Yard floor",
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

  expect((await rows<{ n: number }>(
    `select count(*)::int as n from public.customer_contact_verifications where customer_id = $1`,
    [current.customer_id],
  ))[0].n).toBe(0)
  expect((await rows<{ n: number }>(
    `select count(*)::int as n from admin_private.onboarding_request_events
     where onboarding_request_id = $1 and operation = 'mark_ready'`,
    [current.id],
  ))[0].n).toBe(0)
  expect((await rows<{ status: string }>(
    `select status from public.business_memberships where customer_id = $1 and business_id = $2`,
    [current.customer_id, current.business_id],
  ))[0].status).toBe("pending")

  await db.exec(syntheticPurchasingEstablishmentSql(current.business_id, admin, "GB"))

  return { enquiryId, requestId: current.id, ...current, email, publicRef }
}

async function provisionTestRecipient(email: string, customerId: string) {
  const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
  await db.query(
    `insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values ($1, 'telloya_offer_mail_test', $2, md5(admin_private.normalize_email_v1($3)), true, now() + interval '1 hour', 'r9-15')`,
    [grantRef, customerId, email],
  )
  return rpc<Record<string, unknown>>("telloya_offer_mail_test_recipient_provision_v1", [
    grantRef, randomUUID(), customerId, email, "r9-15",
  ])
}

describe("ADMIN-TY-R9-15 offer after demo end-to-end", () => {
  it("takes a fresh unverified prospect from demo attestation through invited OTP to agreement eligibility", async () => {
    const email = "r915.unverified@example.test"
    const prospect = await unverifiedProspect(email)
    await approveTemplate()
    await enableMail()

    expect(await provisionTestRecipient(email, prospect.customer_id)).toMatchObject({
      status: "success",
      customerId: prospect.customer_id,
      enabled: true,
    })
    expect((await rows<{ permitted: boolean }>(
      `select admin_private.telloya_offer_mail_test_recipient_permitted_v1($1, admin_private.normalize_email_v1($2)) as permitted`,
      [prospect.customer_id, email],
    ))[0].permitted).toBe(true)
    expect((await rows<{ ready: boolean }>(
      `select admin_private.customer_portal_invitation_ready_v1($1) as ready`,
      [prospect.requestId],
    ))[0].ready).toBe(true)

    expect(await rpc<Record<string, unknown>>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: prospect.enquiryId,
        expectedVersion: 0,
        planTier: "growth",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: "",
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "R9-15 unverified path.",
      },
    ])).toMatchObject({ status: "success", version: 1 })

    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), prospect.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({
      status: "success",
      onboardingRequestId: prospect.requestId,
    })
    expect(isUuid(String(prepared.subscriptionId))).toBe(true)

    const hashes = invitationHashes(prospect.requestId)
    const queued = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), prepared.subscriptionId, prepared.version, origin, hashes,
    ])
    expect(queued).toMatchObject({ status: "queued", portalAccess: "invite", deliveryStatus: "NONE" })

    const communicationId = String(queued.communicationId)
    const stored = (await rows<{
      body_text: string
      body_html: string
      recipient: string
    }>(
      `select body_text, body_html, recipient from public.communications where id = $1`,
      [communicationId],
    ))[0]
    expect(stored.recipient).toBe(email)
    expect(stored.body_text).toContain(`${origin}/login/invite/ready`)
    expect(stored.body_html).toContain(`${origin}/login/invite/ready`)
    expect(stored.body_html).toContain("TELLOYA_OFFER_COMPOSER_CONTRACT_V2")
    expect(stored.body_text).not.toMatch(/\/login\/invite\/[a-f0-9]{64}/)

    const invitation = (await rows<{
      token_hash: string
      generation: number
      onboarding_request_id: string
    }>(
      `select token_hash, generation, onboarding_request_id
       from admin_private.onboarding_invitations
       where communication_id = $1 and revoked_at is null and consumed_at is null`,
      [communicationId],
    ))[0]
    expect(invitation.onboarding_request_id).toBe(prospect.requestId)
    expect(invitation.token_hash).toBe(hashes[invitation.generation - 1])

    const loaded = await rpc<Record<string, unknown>>("communication_load_send_v1", [communicationId, 1])
    expect(loaded).toMatchObject({
      status: "success",
      invitationRequestId: prospect.requestId,
      invitationGeneration: invitation.generation,
      invitationTokenHash: invitation.token_hash,
    })
    const preparedLink = prepareCustomerInvitationLink(
      prospect.requestId,
      invitation.generation,
      linkEnv,
      1,
    )!
    expect(preparedLink.tokenHash).toBe(invitation.token_hash)

    // Duplicate send replays the same communication; no second invite generation.
    expect(await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), prepared.subscriptionId, prepared.version, origin, hashes,
    ])).toMatchObject({ status: "replay", communicationId })

    const offerRef = (await rows<{ public_ref: string }>(
      `select public_ref from public.commercial_subscriptions where id = $1`,
      [prepared.subscriptionId],
    ))[0].public_ref

    // Portal session resolution requires mailbox proof; unverified prospects cannot open the offer.
    const auth = randomUUID()
    await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [auth, email])
    expect(await rpc("customer_portal_session_v1", ["ab".repeat(32)])).toBeNull()

    const pending = createHash("sha256").update(randomBytes(32)).digest("hex")
    expect(await rpc<Record<string, unknown>>("customer_portal_begin_invited_login_v1", [
      invitation.token_hash, pending,
    ])).toMatchObject({ status: "ok", email })
    expect(await rpc("customer_portal_confirm_invited_otp_sent_v1", [pending, invitation.token_hash])).toEqual({
      status: "ok",
    })
    const session = createHash("sha256").update(randomBytes(32)).digest("hex")
    expect(await rpc("customer_portal_finish_invited_otp_v1", [
      pending, session, auth, email, invitation.token_hash,
    ])).toEqual({ status: "ok" })

    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.customer_contact_verifications
       where customer_id = $1 and proof_kind = 'MAILBOX_OTP'`,
      [prospect.customer_id],
    ))[0].n).toBe(1)
    expect((await rows<{ status: string }>(
      `select status from public.business_memberships where customer_id = $1 and business_id = $2`,
      [prospect.customer_id, prospect.business_id],
    ))[0].status).toBe("verified")

    const readyOffer = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_v1", [
      session, offerRef,
    ])
    expect(readyOffer.status).toBe("ready")
    const agreement = readyOffer.agreement as { versionRef: string }
    const conditions = readyOffer.conditions as Record<string, unknown>
    const accepted = await rpc<Record<string, unknown>>("customer_portal_commercial_offer_command_v1", [
      session,
      randomUUID(),
      offerRef,
      JSON.stringify({
        offerVersion: readyOffer.offerVersion,
        priceMinor: readyOffer.priceMinor ?? readyOffer.amountMinor,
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
    expect(accepted.status).toBe("success")

    const payment = await rpc<Record<string, unknown>>("customer_portal_commercial_payment_prepare_v1", [
      session, randomUUID(), offerRef,
    ])
    expect(payment).toMatchObject({ status: "success" })
    expect(Number(payment.amountMinor)).toBeGreaterThan(0)
  })

  it("rejects revoked allowlist, mismatched invite, and unrelated pending membership promotion", async () => {
    const email = "r915.gates@example.test"
    const prospect = await unverifiedProspect(email)
    await approveTemplate()
    await enableMail()

    const provisioned = await provisionTestRecipient(email, prospect.customer_id)
    expect(provisioned).toMatchObject({ status: "success" })
    expect(await rpc<Record<string, unknown>>("telloya_offer_mail_test_recipient_command_v1", [
      token, randomUUID(), "revoke", {
        customerId: prospect.customer_id,
        expectedVersion: provisioned.version,
      },
    ])).toMatchObject({ status: "success" })
    expect((await rows<{ permitted: boolean }>(
      `select admin_private.telloya_offer_mail_test_recipient_permitted_v1($1, admin_private.normalize_email_v1($2)) as permitted`,
      [prospect.customer_id, email],
    ))[0].permitted).toBe(false)

    expect(await rpc<Record<string, unknown>>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: prospect.enquiryId,
        expectedVersion: 0,
        planTier: "growth",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: "",
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "Revoked allowlist.",
      },
    ])).toMatchObject({ status: "success", version: 1 })
    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), prospect.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({ status: "success" })
    expect(await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), prepared.subscriptionId, prepared.version, origin, invitationHashes(prospect.requestId),
    ])).toMatchObject({ status: "denied", reason: "test_recipient_not_allowed" })

    // Re-provision and queue, then revoke invite before OTP.
    expect(await provisionTestRecipient(email, prospect.customer_id)).toMatchObject({ status: "success" })
    const queued = await rpc<Record<string, unknown>>("telloya_offer_mail_v1", [
      token, randomUUID(), prepared.subscriptionId, prepared.version, origin, invitationHashes(prospect.requestId),
    ])
    expect(queued).toMatchObject({ status: "queued" })
    const invitation = (await rows<{ token_hash: string }>(
      `select token_hash from admin_private.onboarding_invitations
       where communication_id = $1 and revoked_at is null`,
      [queued.communicationId],
    ))[0]
    await db.exec(`
      DO $$
      BEGIN
        PERFORM set_config('admin.invitation_maintenance', 'on', true);
        UPDATE admin_private.onboarding_invitations
          SET revoked_at = now()
          WHERE communication_id = '${queued.communicationId}';
        PERFORM set_config('admin.invitation_maintenance', 'off', true);
      END $$;
    `)
    const pending = createHash("sha256").update(randomBytes(32)).digest("hex")
    expect(await rpc<Record<string, unknown>>("customer_portal_begin_invited_login_v1", [
      invitation.token_hash, pending,
    ])).toMatchObject({ status: "unavailable" })

    // Unrelated pending membership with the free-text prefix but no Telloya demo/request must not finalise.
    const strayBusiness = (await db.query<{ id: string }>(
      `insert into public.businesses(display_name) values ('Unrelated Shop') returning id`,
    )).rows[0].id
    await db.query(
      `insert into public.business_memberships(customer_id, business_id, status, evidence)
       values ($1, $2, 'pending', $3)`,
      [prospect.customer_id, strayBusiness, "Pending membership for unrelated shop without Telloya demo."],
    )
    // Prefix-only evidence that looks like demo authority but has no Telloya request binding.
    await db.query(
      `update public.business_memberships set evidence = $3
       where customer_id = $1 and business_id = $2`,
      [prospect.customer_id, strayBusiness, `${demoEvidence} Unrelated shop without Telloya demo.`],
    )
    await db.query(
      `insert into public.customer_contact_verifications(
         customer_id, channel, verified_value, verified_by, evidence
       ) values ($1, 'email', $2, $3, $4)`,
      [prospect.customer_id, email, admin, "Admin-recorded contact for finalise gate check."],
    )
    const finalise = (await rows<{ result: { status: string; finalised: number } }>(
      `select admin_private.telloya_finalise_demo_authority_after_mailbox_v1($1) as result`,
      [prospect.customer_id],
    ))[0].result
    expect(finalise.status).toBe("ok")
    // Matching Telloya membership may finalise; the unrelated prefix-only row must stay pending.
    expect((await rows<{ status: string }>(
      `select status from public.business_memberships where customer_id = $1 and business_id = $2`,
      [prospect.customer_id, strayBusiness],
    ))[0].status).toBe("pending")
  })

  it("withdraws an unaccepted Telloya offer before mailbox OTP", async () => {
    const email = "r915.withdraw@example.test"
    const prospect = await unverifiedProspect(email)

    expect(await rpc<Record<string, unknown>>("telloya_offer_draft_command_v1", [
      token, randomUUID(), "save", {
        enquiryId: prospect.enquiryId,
        expectedVersion: 0,
        planTier: "growth",
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: "",
        proposedGuardQuantity: 0,
        guardLocationIds: [],
        overageOptIn: false,
        overageCapPence: null,
        notes: "Withdraw before OTP.",
      },
    ])).toMatchObject({ status: "success", version: 1 })

    const prepared = await rpc<Record<string, unknown>>("telloya_prepare_offer_from_draft_v1", [
      token, randomUUID(), prospect.enquiryId, 1, reason,
    ])
    expect(prepared).toMatchObject({ status: "success" })
    expect((await rows<{ state: string }>(
      `select state from public.commercial_subscriptions where id = $1`,
      [prepared.subscriptionId],
    ))[0].state).toBe("OFFERED")
    expect((await rows<{ status: string }>(
      `select status from public.business_memberships where customer_id = $1 and business_id = $2`,
      [prospect.customer_id, prospect.business_id],
    ))[0].status).toBe("pending")
    expect((await rows<{ n: number }>(
      `select count(*)::int as n from public.customer_contact_verifications where customer_id = $1`,
      [prospect.customer_id],
    ))[0].n).toBe(0)

    const requestVersion = Number(prepared.requestVersion)
    expect(requestVersion).toBeGreaterThan(0)
    expect(await rpc<Record<string, unknown>>("admin_commercial_command_v1", [
      token, randomUUID(), "decline", { enquiryId: prospect.enquiryId, reason }, requestVersion,
    ])).toMatchObject({ status: "success" })
    expect((await rows<{ state: string; canceled_at: string | null }>(
      `select state, canceled_at from public.commercial_subscriptions where id = $1`,
      [prepared.subscriptionId],
    ))[0]).toMatchObject({ state: "CANCELED" })
    expect((await rows<{ state: string }>(
      `select state from public.onboarding_requests where id = $1`,
      [prospect.requestId],
    ))[0].state).toBe("DECLINED")
  })

  it("refuses non-Telloya OFFERED when membership is only demo-attested pending", async () => {
    const email = "r915.nontelloya@example.test"
    const prospect = await unverifiedProspect(email)
    const completePlan = randomUUID()
    await db.exec(`
      update public.product_catalogue set status = 'APPROVED' where code = 'COMPLETE';
      insert into public.plan_versions(
        id, product_code, version_number, status, effective_from, billing_cadence, currency, terms_ref
      ) values (
        '${completePlan}', 'COMPLETE', 915, 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 'COMPLETE-R915-1'
      );
      insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope) values
        ('${completePlan}', 'TELLOYA', 1, 'LOCATION'),
        ('${completePlan}', 'GUARD', 1, 'LOCATION');
      update public.plan_versions
        set status = 'APPROVED', approved_by = '${admin}', approved_at = now()
        where id = '${completePlan}';
    `)
    const subId = randomUUID()
    await db.query(
      `insert into public.commercial_subscriptions(
         id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
         amount_minor, currency, cadence_snapshot, terms_ref, pilot_ends_at
       ) values (
         $1, 'VC-26-NT2349', $2, $3, 'VOICE', $4, 'NON_BILLABLE_PILOT', 'DRAFT',
         null, 'GBP', 'MONTH', 'COMPLETE-R915-1', now() + interval '14 days'
       )`,
      [subId, prospect.customer_id, prospect.business_id, completePlan],
    )
    await expect(db.query(
      `update public.commercial_subscriptions set state = 'OFFERED' where id = $1`,
      [subId],
    )).rejects.toThrow(/verified membership/i)
    expect((await rows<{ state: string }>(
      `select state from public.commercial_subscriptions where id = $1`,
      [subId],
    ))[0].state).toBe("DRAFT")
  })
})

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}
