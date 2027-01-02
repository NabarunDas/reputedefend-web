import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, applyUpgrade, migrationSql, preparePlatform } from "../recovery/harness"
import { migrationHead } from "../recovery/manifest"

const appliedHead = "20261003183002"
const migration = "20261003194353_customer_portal_documents_evidence_v1.sql"
const upgradedFiles = [
  migration,
  "20261003204538_customer_portal_quotes_agreements_permissions_v1.sql",
  "20261003224746_customer_portal_payments_receipts_v1.sql",
  "20261004000625_customer_portal_relaunch_guard_v1.sql",
  "20261004080853_customer_portal_messages_account_v1.sql",
  "20261004223358_data_api_default_privileges_hardening_v1.sql",
  "20261010200000_customer_action_otp_limits_v1.sql",
  "20261013153000_public_request_rate_limit_v1.sql",
  "20261014170000_evidence_content_sha256_v1.sql",
  "20261014234000_paid_service_acceptance_v1.sql",
  "20261015013000_paid_service_acceptance_gate_v1.sql",
  "20261015140000_commercial_eligibility_gate_v1.sql",
  "20261015153000_payment_lane_isolation_v1.sql",
  "20261015230000_dev_stripe_one_shot_v1.sql",
  "20261016175917_admin_journey_02_dev_intake_review_screening_v1.sql",
  "20261017111446_admin_journey_03b_evidence_draft_wording_dev_v1.sql",
  "20261017113702_get_help_legacy_country_match_dev_v1.sql",
  "20261017145801_admin_journey_03c_customer_templates_v2_draft_dev.sql",
  "20261017210826_comms_brand_evidence_request_v3_dev.sql",
  "20261017215625_admin_template_full_body_preview_dev_v1.sql",
  "20261019163645_admin_journey_05_assessment_dev_v1.sql",
  "20261019183000_admin_journey_10b_record_outcome_v1.sql",
  "20261019235000_admin_journey_12a_close_billing_v1.sql",
  "20261020120000_admin_journey_e2e_02_managed_stage_v1.sql",
  "20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql",
  "20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql",
  "20261021132018_dev_send_email_claim_v1.sql",
  "20261021155147_communication_access_preliminary_evidence_v1.sql",
  "20261021214813_gross_customer_price_v1.sql",
  "20261022124813_service_specific_agreements_v1.sql",
  "20261022172455_quote_offer_email_v1.sql",
  "20261023000158_email_confirmation_challenge_v1.sql",
  "20261023091735_email_confirmation_delivery_v1.sql",
  "20261023103232_quote_email_recipient_parity_v1.sql",
  "20261023144943_customer_multi_item_evidence_v1.sql",
  "20261023221028_admin_case_quote_readiness_v1.sql",
  "20261023221042_dev_email_recent_login_30m_v1.sql",
  "20261024085235_admin_recent_signin_30m_v1.sql",
  "20261024190832_quote_offer_email_snapshot_v1.sql",
  "20261024233701_admin_reconcile_accepted_service_v1.sql",
  "20261025020000_guided_payment_request_email_v1.sql",
  "20261025140000_guided_fulfilment_handover_v1.sql",
  "20261025160000_guided_fulfilment_closure_v1.sql",
  "20261025163000_managed_success_verification_v1.sql",
  "20261026140000_checkout_presentation_v1.sql",
  "20261026170000_checkout_refresh_v1.sql",
  "20261026180000_dev_payment_event_worker_v1.sql",
  "20261026190000_dev_payment_receipt_delivery_v1.sql",
  "20261027120000_billing_documents_v1.sql",
  "20261028120000_guided_postpayment_handover_v1.sql",
  "20261028160000_guided_pack_publish_visibility_v1.sql",
  "20261028200000_admin_pack_draft_role_v1.sql",
  "20261028223000_admin_pack_mail_context_volatile_v1.sql",
  "20261029000000_dev_mail_dispatch_v1.sql",
  "20261029010000_dev_mail_shared_dispatch_v1.sql",
  "20261030120000_guided_pack_stage_sync_v1.sql",
  "20261030130000_guided_assessment_pack_basis_v1.sql",
  "20261030200000_guided_payment_request_after_acceptance_v1.sql",
  "20261031120000_guided_pack_ready_dispatch_v1.sql",
  "20261031140000_guided_customer_outcome_v1.sql",
  "20261031150000_customer_case_reference_subjects_v1.sql",
  "20261031160000_customer_portal_idle_timeout_v1.sql",
  "20261101170000_commercial_foundation_v1.sql",
  "20261101180000_admin_commercial_onboarding_v1.sql",
  "20261101190000_customer_invited_mailbox_otp_v1.sql",
  "20261101200000_customer_portal_products_v1.sql",
  "20261102110000_customer_invitation_dispatch_v1.sql",
  "20261102200000_telloya_enquiry_infrastructure_v1.sql",
  "20261103120000_customer_portal_onboarding_status_v1.sql",
  "20261103140000_customer_commercial_offer_acceptance_v1.sql",
  "20261103200518_telloya_enquiry_phase_05a_02_validation.sql",
  "20261103213000_customer_commercial_payment_preparation_v1.sql",
  "20261103230000_customer_commercial_payment_verification_v1.sql",
  "20261104190000_customer_commercial_payment_settlement_v1.sql",
  "20261104220000_customer_commercial_setup_handover_v1.sql",
  "20261105120000_telloya_voice_persistence_v1.sql",
  "20261105130000_admin_commercial_begin_setup_v1.sql",
  "20261105144256_admin_commercial_confirm_preferences_v1.sql",
  "20261105172055_admin_commercial_confirm_ai_configuration_v1.sql",
  "20261105180000_telloya_tier_catalogue_v1.sql",
  "20261105190000_telloya_guard_addon_v1.sql",
  "20261105200000_admin_commercial_record_number_allocation_v1.sql",
  "20261106003939_admin_commercial_record_forwarding_instructions_v1.sql",
  "20261106120000_admin_commercial_verify_agent_test_call_v1.sql",
  "20261106140000_telloya_standard_location_cap_v1.sql",
  "20261106200000_admin_commercial_initiate_agent_test_call_v1.sql",
  "20261107110000_telloya_subscription_usage_ledger_v1.sql",
  "20261107120000_telloya_inbound_admission_reservation_v1.sql",
  "20261110170000_telloya_enquiry_receptionist_questions_v1.sql",
  "20261111130000_telloya_marketing_enquiry_retention_v1.sql",
  "20261112120000_telloya_admin_journey_v1.sql",
  "20261112180000_telloya_sales_context_v1.sql",
  "20261112210000_telloya_offer_draft_v1.sql",
  "20261112223000_telloya_approve_send_offer_v1.sql",
  "20261113120000_telloya_offer_mail_test_allowlist_v1.sql",
  "20261128120000_commercial_recurring_billing_v1.sql",
  "20261128130000_telloya_inbound_admission_usage_ingest_v1.sql",
  "20261128140000_telloya_commercial_checkout_country_eligibility_v1.sql",
  "20261130140000_telloya_r9_15_offer_after_demo_v1.sql",
  "20261130150000_telloya_offer_immediate_dispatch_v1.sql",
  "20261201120000_telloya_offer_premium_email_v2.sql",
  "20261201220000_customer_portal_telloya_workspace_reads_v1.sql",
  "20261202180000_telloya_offer_commercial_eligibility_v1.sql",
  "20261202200000_telloya_commercial_payment_confirmation_v1.sql",
  "20261203010000_customer_setup_questionnaire_v1.sql",
  "20261203120000_customer_portal_setup_handover_plan_v1.sql",
  "20261203180000_customer_portal_commercial_receipt_document_v1.sql",
  "20261203200000_commercial_setup_assistance_consultation_v1.sql",
  "20261204200000_commercial_setup_preference_review_v1.sql",
  "20261205010000_telloya_operational_call_integration_v1.sql",
  "20261207010000_commercial_quantity_trigger_definer_v1.sql",
  "20261207120000_telloya_setup_handover_v1.sql",
  "20261207180000_telloya_allocation_projection_lifecycle_v1.sql",
  "20261208120000_telloya_unconnected_test_recovery_v1.sql",
  "20261208150000_telloya_completed_test_restore_v1.sql",
  "20261208180000_telloya_customer_demonstration_v1.sql",
  "20261208210000_telloya_connection_readiness_v1.sql",
  "20261209140000_telloya_customer_experience_v1.sql",
  "20261209160000_telloya_voice_operations_v1.sql",
  "20261210120000_telloya_operational_rpc_names_v1.sql",
  "20261210140000_telloya_test_notice_presentation_v1.sql",
  "20261211160000_telloya_completed_call_metering_v1.sql",
  "20261211210000_telloya_operational_admission_v1.sql",
  "20261212150000_telloya_activation_readiness_v1.sql",
  "20261212230000_telloya_connection_preparation_form_v1.sql",
  "20261213000000_telloya_connection_preparation_contract_v1.sql",
  "20261213210000_telloya_operational_mvp_v1.sql",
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
  "20261224200000_telloya_service_lifecycle_v1.sql",
  "20261225120000_telloya_managed_routing_admit_v1.sql",
  "20261225140000_telloya_managed_routing_settlement_v1.sql",
  "20261225160000_telloya_managed_routing_admission_bind_v1.sql",
  "20261225180000_telloya_managed_routing_provider_verify_v1.sql",
  "20261225200000_telloya_managed_routing_journey_v1.sql",
  "20261225220000_telloya_managed_routing_progress_v1.sql",
  "20261225240000_telloya_managed_activation_journey_v1.sql",
  "20261226010000_telloya_usage_seconds_metering_v1.sql",
  "20261226180000_profilerelaunch_recovery_email_origin_v1.sql",
  "20261226200000_managed_quote_offer_email_snapshot_v1.sql",
  "20261226220000_authorization_request_draft_v1.sql",
  "20261226230000_pack_draft_activation_gate_v1.sql",
  "20261227120000_customer_portal_google_access_v1.sql",
  "20261227140000_profilerelaunch_experience_v1.sql",
  "20261227160000_intake_preserve_customer_identity_v1.sql",
  "20261228120000_customer_portal_message_action_status_v1.sql",
  "20261228140000_customer_portal_evidence_message_status_v1.sql",
  "20261230120000_public_table_privilege_hardening_v1.sql",
  "20261231120000_telloya_enquiry_review_historical_access_v1.sql",
  "20261231230000_telloya_customer_email_copy_draft_v1.sql",
  "20270101180000_sequence_function_privilege_hardening_v1.sql",
  "20270101200000_monitoring_preserve_customer_identity_v1.sql",
  "20270102120000_customer_evidence_begin_receipt_current_v1.sql",
  "20270102140000_customer_payment_retry_authority_current_v1.sql",
  migrationHead.filename,
].join(",")
const db = new PGlite()

const alex = "c10e0000-0000-4000-8000-0000000000a1"
const sam = "c10e0000-0000-4000-8000-0000000000b2"
const alexAuth = "c10e0000-0000-4000-8000-0000000000d4"
const samAuth = "c10e0000-0000-4000-8000-0000000000e5"
const verifier = "c10e0000-0000-4000-8000-0000000000a7"
const business = "c10e0000-0000-4000-8000-000000000011"
const otherBusiness = "c10e0000-0000-4000-8000-000000000012"
const location = "c10e0000-0000-4000-8000-000000000021"
const otherLocation = "c10e0000-0000-4000-8000-000000000022"

const token = () => randomBytes(32).toString("hex")
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const secret = () => hash(randomUUID())
const bucket = "evidence-bucket"

let alexSession = ""
let samSession = ""

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

async function insertCase(options: {
  reference: string
  customer?: string
  status?: string
  workStage?: string
  submittedAt?: string
  closedAt?: string | null
  outcome?: string | null
}) {
  const id = randomUUID()
  await db.query(
    `insert into public.cases(
      id, public_ref, case_type, status, customer_id, business_id, location_id, issue_subtype, issue_description,
      review_url, source, information_accurate_at, privacy_accepted_at, service_track, work_stage, submitted_at,
      closed_at, outcome, intake_snapshot, closure_summary, priority, priority_reason, next_action, assigned
    ) values (
      $1,$2,'PROFILE_RECOVERY',$3,$4,$5,$6,'LEAK-SUBTYPE','LEAK-ISSUE-DESCRIPTION','https://example.test/LEAK-REVIEW-URL','LEAK-SOURCE',
      now(), now(), 'UNDECIDED', $7, $8, $9, $10, '{"leak":"LEAK-INTAKE"}'::jsonb, 'LEAK-CLOSURE-SUMMARY', 'HIGH',
      'LEAK-PRIORITY-REASON', 'LEAK-NEXT-ACTION', true
    )`,
    [
      id, options.reference, options.status ?? "AWAITING_CUSTOMER", options.customer ?? alex, business, location,
      options.workStage ?? "EVIDENCE_COLLECTION", options.submittedAt ?? "2026-05-01T12:00:00Z",
      options.closedAt ?? null, options.outcome ?? null,
    ],
  )
  return id
}

async function request(caseId: string, title: string, createdAt: string, due: string | null = "2026-10-08T12:00:00Z") {
  const id = randomUUID()
  await db.query(
    `insert into public.evidence_requests(id, case_id, title, request_text, status, due_at, created_by, created_at)
     values ($1,$2,$3,'Upload the document that shows control of the profile.','OPEN',$4,$5,$6)`,
    [id, caseId, title, due, verifier, createdAt],
  )
  return id
}

function objectKey(caseId: string, documentId: string, versionId: string) {
  return `cases/${caseId}/documents/${documentId}/versions/${versionId}`
}

async function customerVersion(options: {
  caseId: string
  requestId: string
  filename: string
  upload?: string
  scan?: string
  validation?: string
  review?: string
  visible?: boolean
  uploadedAt?: string | null
  note?: string | null
}) {
  const documentId = randomUUID()
  const versionId = randomUUID()
  await db.query(
    `insert into public.case_documents(id, case_id, evidence_request_id, title, created_by)
     values ($1,$2,$3,'Customer file',$4)`,
    [documentId, options.caseId, options.requestId, alexAuth],
  )
  await db.query(
    `insert into public.case_document_versions(
      id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
      storage_bucket, storage_key, upload_status, scan_status, validation_status, review_status, review_note,
      customer_visible, created_by, uploaded_at, submission_source, customer_action_id, customer_evidence_request_id, portal_submission
    ) values (
      $1,$2,1,$3,'application/pdf',2048,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'CUSTOMER',null,$14,true
    )`,
    [
      versionId, documentId, options.filename, bucket, objectKey(options.caseId, documentId, versionId),
      options.upload ?? "UPLOADED", options.scan ?? "PENDING", options.validation ?? "PENDING", options.review ?? "UNREVIEWED",
      options.note ?? null, options.visible ?? false, alexAuth, options.uploadedAt === undefined ? "2026-05-02T12:00:00Z" : options.uploadedAt,
      options.requestId,
    ],
  )
  return { documentId, versionId }
}

async function publish(caseId: string, filename: string, options: { eligible?: boolean } = {}) {
  const requestId = await request(caseId, "Published source", "2026-04-01T12:00:00Z", null)
  const documentId = randomUUID()
  const versionId = randomUUID()
  const eligible = options.eligible !== false
  await db.query(
    `insert into public.case_documents(id, case_id, evidence_request_id, title, created_by)
     values ($1,$2,$3,'Prepared letter',$4)`,
    [documentId, caseId, requestId, verifier],
  )
  await db.query(
    `insert into public.case_document_versions(
      id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
      storage_bucket, storage_key, upload_status, scan_status, scan_checked_at, validation_status, validated_at,
      review_status, review_note, reviewed_by, reviewed_at, customer_visible, created_by, uploaded_at
    ) values (
      $1,$2,1,$3,'application/pdf',4096,'leak-evidence-bucket',$4,'UPLOADED',$5,now(),$6,now(),
      $7,'LEAK-REVIEW-NOTE',$8,now(),$9,$8,now()
    )`,
    [
      versionId, documentId, filename, objectKey(caseId, documentId, versionId),
      eligible ? "NO_THREATS_FOUND" : "PENDING",
      eligible ? "VALID" : "PENDING",
      eligible ? "ACCEPTED" : "UNREVIEWED",
      verifier,
      eligible,
    ],
  )
  if (!eligible) return { packId: null, versionId, requestId }
  const packId = randomUUID()
  await db.query(
    `insert into public.case_prepared_packs(id, case_id, pack_number, status, created_by)
     values ($1,$2,1,'DRAFT',$3)`,
    [packId, caseId, verifier],
  )
  await db.query(
    `insert into public.case_prepared_pack_items(
      pack_id, document_id, version_id, position, document_title, original_filename, content_type, size_bytes, added_by
    ) values ($1,$2,$3,1,'Prepared letter',$4,'application/pdf',4096,$5)`,
    [packId, documentId, versionId, filename, verifier],
  )
  await db.query(
    `update public.case_prepared_packs
     set status = 'APPROVED', approval_note = 'Approved for the customer portal test.',
         approved_by = $2, approved_at = now(), published_at = now(), published_by = $2,
         publication_note = 'Published for the customer portal test.'
     where id = $1`,
    [packId, verifier],
  )
  return { packId, versionId, requestId }
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db, { through: appliedHead })
  const upgraded = await applyUpgrade(db, appliedHead)
  if (upgraded.applied.map(item => item.entry.filename).join(",") !== upgradedFiles) {
    throw new Error(`expected ${upgradedFiles}, applied ${upgraded.head}`)
  }
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${alexAuth}', 'alex@example.com', now()),
      ('${samAuth}', 'sam@example.com', now());
    insert into public.customers(id, full_name, email) values
      ('${alex}', 'Alex', 'alex@example.com'),
      ('${sam}', 'Sam', 'sam@example.com');
    insert into public.businesses(id, display_name) values
      ('${business}', 'Harbour Bakery'),
      ('${otherBusiness}', 'Other Bakery');
    insert into public.locations(id, business_id, country, location_name) values
      ('${location}', '${business}', 'UK', 'High Street'),
      ('${otherLocation}', '${otherBusiness}', 'UK', 'Side Street');
  `)
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1,'email',$2,$3,'Verified from a live call with the customer.'),
            ($4,'email',$5,$3,'Verified from a live call with the customer.')`,
    [alex, "alex@example.com", verifier, sam, "sam@example.com"],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1,$2,'verified', now(), $3, 'Companies House match discussed on a live call.'),
            ($4,$2,'verified', now(), $3, 'Companies House match discussed on a live call.')`,
    [alex, business, verifier, sam],
  )
  const pendingAlex = hash(token())
  if ((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["alex@example.com", pendingAlex])).status !== "ok") throw new Error("alex login")
  if ((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pendingAlex])).status !== "ok") throw new Error("alex otp")
  alexSession = hash(token())
  if ((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pendingAlex, alexSession, alexAuth, "alex@example.com"])).status !== "ok") throw new Error("alex finish")
  const pendingSam = hash(token())
  if ((await rpc<{ status: string }>("customer_portal_begin_login_v1", ["sam@example.com", pendingSam])).status !== "ok") throw new Error("sam login")
  if ((await rpc<{ status: string }>("customer_portal_confirm_otp_sent_v1", [pendingSam])).status !== "ok") throw new Error("sam otp")
  samSession = hash(token())
  if ((await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pendingSam, samSession, samAuth, "sam@example.com"])).status !== "ok") throw new Error("sam finish")
}, 180000)

afterAll(async () => { await db.close() })

describe("customer documents migration", () => {
  it("adds portal evidence functions without a second evidence table", () => {
    const sql = migrationSql(migration)
    expect(sql).toContain("customer_portal_documents_v1")
    expect(sql).toContain("customer_portal_evidence_begin_v1")
    expect(sql).toContain("customer_published_pack_documents_v1")
    expect(sql).toContain("portal_submission")
    expect(sql).not.toMatch(/create table/i)
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete|all)\s+on/i)
    expect(sql).not.toMatch(/execute\s+['$]/i)
    expect(sql).not.toMatch(/\bformat\s*\(/i)
    expect(sql).not.toMatch(/case_events/)
  })
})

describe("portal document ownership", () => {
  it("shows only the signed-in customer's evidence and hides internal fields", async () => {
    const caseId = await insertCase({ reference: "PR-26-EVDCA2" })
    const openId = await request(caseId, "Proof of control", "2026-05-01T12:00:00Z")
    const receivedId = await request(caseId, "Received file", "2026-05-01T12:01:00Z")
    await customerVersion({ caseId, requestId: receivedId, filename: "received.pdf", uploadedAt: "2026-05-02T12:00:00Z" })
    const checkedId = await request(caseId, "Checked file", "2026-05-01T12:02:00Z")
    await customerVersion({
      caseId, requestId: checkedId, filename: "checked.pdf", scan: "NO_THREATS_FOUND", validation: "PENDING",
    })
    const reviewId = await request(caseId, "Review file", "2026-05-01T12:03:00Z")
    await customerVersion({
      caseId, requestId: reviewId, filename: "review.pdf", scan: "NO_THREATS_FOUND", validation: "VALID",
    })
    const acceptedId = await request(caseId, "Accepted file", "2026-05-01T12:04:00Z")
    await customerVersion({
      caseId, requestId: acceptedId, filename: "accepted.pdf", scan: "NO_THREATS_FOUND", validation: "VALID",
      review: "ACCEPTED", visible: true,
    })
    const rejectedId = await request(caseId, "Rejected file", "2026-05-01T12:05:00Z")
    await customerVersion({
      caseId, requestId: rejectedId, filename: "rejected.pdf", scan: "NO_THREATS_FOUND", validation: "VALID",
      review: "REJECTED", note: "LEAK-REVIEW-NOTE",
    })
    const pendingId = await request(caseId, "Pending file", "2026-05-01T12:06:00Z")
    await customerVersion({
      caseId, requestId: pendingId, filename: "pending.pdf", upload: "PENDING_UPLOAD", uploadedAt: null,
    })
    const adminDocument = randomUUID()
    const adminVersion = randomUUID()
    await db.query(
      `insert into public.case_documents(id, case_id, title, created_by) values ($1,$2,'Secret admin document',$3)`,
      [adminDocument, caseId, verifier],
    )
    await db.query(
      `insert into public.case_document_versions(
        id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
        storage_bucket, storage_key, upload_status, scan_status, validation_status, review_status, review_note,
        customer_visible, created_by, uploaded_at
      ) values ($1,$2,1,'secret-admin-only.pdf','application/pdf',100,'leak-evidence-bucket',$3,'UPLOADED','NO_THREATS_FOUND','VALID','ACCEPTED','LEAK-REVIEW-NOTE',false,$4,now())`,
      [adminVersion, adminDocument, objectKey(caseId, adminDocument, adminVersion), verifier],
    )
    await publish(caseId, "published-letter.pdf")

    const overview = await rpc<Record<string, unknown>>("customer_portal_documents_v1", [alexSession])
    const encoded = JSON.stringify(overview)
    expect(encoded).toContain("Proof of control")
    expect(encoded).toContain("received.pdf")
    expect(encoded).toContain("RECEIVED")
    expect(encoded).toContain("BEING_CHECKED")
    expect(encoded).toContain("UNDER_REVIEW")
    expect(encoded).toContain("ACCEPTED")
    expect(encoded).toContain("NEEDS_ANOTHER")
    expect(encoded).toContain("UPLOAD_IN_PROGRESS")
    expect(encoded).toContain("published-letter.pdf")
    expect(encoded).toContain("PR-26-EVDCA2")
    expect(encoded).not.toContain("secret-admin-only.pdf")
    expect(encoded).not.toContain("LEAK-")
    expect(encoded).not.toContain("leak-evidence-bucket")
    expect(encoded).not.toContain(caseId)
    expect(encoded).not.toContain(openId)
    expect(encoded).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(encoded).not.toMatch(/PENDING_UPLOAD|NO_THREATS_FOUND|storageKey|storage_bucket|review_note|created_by/)

    const detail = await rpc<{ found: boolean; requests: Array<{ selector: string; canUpload: boolean; state: string }> }>(
      "customer_portal_case_documents_v1",
      [alexSession, "PR-26-EVDCA2"],
    )
    expect(detail.found).toBe(true)
    expect(detail.requests.find(item => item.state === "NOT_SUBMITTED")?.canUpload).toBe(true)
    expect(detail.requests.find(item => item.state === "ACCEPTED")?.canUpload).toBe(false)
    expect(detail.requests.find(item => item.state === "NEEDS_ANOTHER")?.canUpload).toBe(false)
    expect(JSON.stringify(detail)).not.toContain(caseId)

    const other = await rpc("customer_portal_case_documents_v1", [samSession, "PR-26-EVDCA2"])
    const missing = await rpc("customer_portal_case_documents_v1", [alexSession, "PR-26-ZZZZZ9"])
    expect(other).toEqual({ found: false })
    expect(missing).toEqual({ found: false })
    expect(await rpc("customer_portal_documents_v1", ["not-a-session"])).toBeNull()
    expect(await rpc("customer_portal_case_documents_v1", [null, "PR-26-EVDCA2"])).toBeNull()
  })

  it("does not treat a shared business as ownership and rejects a dead session", async () => {
    await insertCase({ reference: "PR-26-EVDSB2", customer: sam })
    expect(await rpc("customer_portal_case_documents_v1", [alexSession, "PR-26-EVDSB2"])).toEqual({ found: false })
    const samOverview = JSON.stringify(await rpc("customer_portal_documents_v1", [samSession]))
    expect(samOverview).not.toContain("PR-26-EVDCA2")

    await db.query(
      `update admin_private.customer_portal_sessions
       set authenticated_at = now() - interval '2 hours', created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute'
       where token_hash = $1`,
      [alexSession],
    )
    expect(await rpc("customer_portal_documents_v1", [alexSession])).toBeNull()
    await db.query(
      `update admin_private.customer_portal_sessions
       set authenticated_at = now(), created_at = now(), expires_at = now() + interval '8 hours'
       where token_hash = $1`,
      [alexSession],
    )
    await db.query(
      "update admin_private.customer_portal_sessions set revoked_at = now(), revocation_reason = 'sign_out' where token_hash = $1",
      [alexSession],
    )
    expect(await rpc("customer_portal_case_documents_v1", [alexSession, "PR-26-EVDCA2"])).toBeNull()
    await db.query(
      "update admin_private.customer_portal_sessions set revoked_at = null, revocation_reason = '' where token_hash = $1",
      [alexSession],
    )
    await db.query("update auth.users set email = 'moved@example.com' where id = $1", [alexAuth])
    expect(await rpc("customer_portal_documents_v1", [alexSession])).toBeNull()
    await db.query("update auth.users set email = 'alex@example.com' where id = $1", [alexAuth])
  })
})

describe("portal evidence upload", () => {
  it("reuses the customer evidence lifecycle and refuses every other case", async () => {
    const caseId = await insertCase({ reference: "PR-26-EVDCC2" })
    const otherCase = await insertCase({ reference: "PR-26-EVDDD2" })
    await request(caseId, "Portal proof", "2026-06-01T12:00:00Z")
    const otherRequest = await request(otherCase, "Other proof", "2026-06-01T12:00:00Z")
    const actionsBefore = Number((await rows<{ n: number }>("select count(*)::int as n from public.customer_actions"))[0].n)
    const requestId = randomUUID()
    const begun = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDCC2", "er-1", "portal-proof.pdf", "application/pdf", 1200, bucket,
    ])
    expect(begun.status).toBe("success")
    expect(begun.storageKey).toMatch(/^cases\//)
    const replay = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDCC2", "er-1", "portal-proof.pdf", "application/pdf", 1200, bucket,
    ])
    expect(replay).toEqual(begun)
    const conflict = await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDCC2", "er-1", "other.pdf", "application/pdf", 1200, bucket,
    ])
    expect(conflict).toEqual({ status: "conflict" })
    const replaced = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDCC2", "er-1", "replacement.pdf", "application/pdf", 1400, bucket,
    ])
    expect(replaced.status).toBe("success")
    expect(replaced.storageKey).not.toBe(begun.storageKey)
    const active = await rows<{ n: number; source: string; portal: boolean; action: string | null; request: string }>(
      `select count(*)::int as n
       from public.case_document_versions
       where customer_evidence_request_id = $1 and submission_source = 'CUSTOMER' and upload_status in ('PENDING_UPLOAD','UPLOADED')`,
      [(await rows<{ id: string }>("select id from public.evidence_requests where case_id = $1", [caseId]))[0].id],
    )
    expect(active[0].n).toBe(1)
    const provenance = await rows<{ source: string; portal: boolean; action: string | null; review: string; visible: boolean }>(
      `select submission_source as source, portal_submission as portal, customer_action_id as action, review_status as review, customer_visible as visible
       from public.case_document_versions where storage_key = $1`,
      [replaced.storageKey],
    )
    expect(provenance[0]).toEqual({ source: "CUSTOMER", portal: true, action: null, review: "UNREVIEWED", visible: false })
    expect(Number((await rows<{ n: number }>("select count(*)::int as n from public.customer_actions"))[0].n)).toBe(actionsBefore)

    const tooBig = await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDCC2", "er-1", "huge.pdf", "application/pdf", 10485761, bucket,
    ])
    const wrongType = await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDCC2", "er-1", "notes.exe", "application/octet-stream", 20, bucket,
    ])
    expect(tooBig).toEqual({ status: "invalid" })
    expect(wrongType).toEqual({ status: "invalid" })

    expect(await rpc("customer_portal_evidence_begin_v1", [
      samSession, randomUUID(), "PR-26-EVDCC2", "er-1", "portal-proof.pdf", "application/pdf", 1200, bucket,
    ])).toEqual({ status: "unavailable" })
    expect((await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDDD2", "er-1", "portal-proof.pdf", "application/pdf", 1200, bucket,
    ])).status).toBe("success")
    const firstRequest = (await rows<{ id: string }>("select id from public.evidence_requests where case_id = $1", [caseId]))[0].id
    const attached = await rows<{ request: string; filename: string }>(
      `select customer_evidence_request_id as request, original_filename as filename
       from public.case_document_versions
       where submission_source = 'CUSTOMER' and upload_status in ('PENDING_UPLOAD','UPLOADED')`,
    )
    expect(attached.filter(row => row.filename === "replacement.pdf").map(row => row.request)).toEqual([firstRequest])
    expect(attached.filter(row => row.filename === "portal-proof.pdf").map(row => row.request)).toEqual([otherRequest])

    const finalizeKey = randomUUID()
    const finalized = await rpc<{ status: string }>("customer_portal_evidence_finalize_v1", [
      alexSession, finalizeKey, "PR-26-EVDCC2", "er-1",
    ])
    expect(finalized).toEqual({ status: "success" })
    const again = await rpc<{ status: string }>("customer_portal_evidence_finalize_v1", [
      alexSession, finalizeKey, "PR-26-EVDCC2", "er-1",
    ])
    expect(again).toEqual({ status: "success" })
    const fresh = await rpc<{ status: string }>("customer_portal_evidence_finalize_v1", [
      alexSession, randomUUID(), "PR-26-EVDCC2", "er-1",
    ])
    expect(fresh).toEqual({ status: "success" })
    const stored = await rows<{ upload: string; review: string; visible: boolean; scan: string }>(
      `select upload_status as upload, review_status as review, customer_visible as visible, scan_status as scan
       from public.case_document_versions where storage_key = $1`,
      [replaced.storageKey],
    )
    expect(stored[0]).toEqual({ upload: "UPLOADED", review: "UNREVIEWED", visible: false, scan: "PENDING" })
    const blocked = await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDCC2", "er-1", "third.pdf", "application/pdf", 1500, bucket,
    ])
    expect(blocked).toEqual({ status: "conflict" })

    await db.query("update public.cases set status = 'CLOSED', work_stage = 'FINISHED', closed_at = now(), outcome = 'RESTORED' where id = $1", [otherCase])
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDDD2", "er-1", "late.pdf", "application/pdf", 1200, bucket,
    ])).toEqual({ status: "unavailable" })
    const cancelled = await insertCase({ reference: "PR-26-EVDEE2" })
    await request(cancelled, "Cancelled proof", "2026-06-02T12:00:00Z")
    await db.query("update public.cases set status = 'CANCELLED', work_stage = 'FINISHED', closed_at = now() where id = $1", [cancelled])
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, randomUUID(), "PR-26-EVDEE2", "er-1", "late.pdf", "application/pdf", 1200, bucket,
    ])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_portal_evidence_begin_v1", [null, randomUUID(), "PR-26-EVDCC2", "er-1", "portal-proof.pdf", "application/pdf", 1200, bucket])).toBeNull()
  })

  it("does not treat a historic begin receipt as authority after the current pending version is gone", async () => {
    const caseId = await insertCase({ reference: "PR-26-EVDRP2" })
    await request(caseId, "Replay proof", "2026-06-03T12:00:00Z")
    const receiptsBefore = Number((await rows<{ n: number }>("select count(*)::int as n from admin_private.customer_evidence_upload_receipts"))[0].n)
    const versionsBefore = Number((await rows<{ n: number }>("select count(*)::int as n from public.case_document_versions"))[0].n)
    const requestId = randomUUID()
    const begun = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDRP2", "er-1", "replay-proof.pdf", "application/pdf", 1300, bucket,
    ])
    expect(begun.status).toBe("success")
    const pendingReplay = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDRP2", "er-1", "replay-proof.pdf", "application/pdf", 1300, bucket,
    ])
    expect(pendingReplay).toEqual(begun)
    expect(Number((await rows<{ n: number }>("select count(*)::int as n from admin_private.customer_evidence_upload_receipts"))[0].n)).toBe(receiptsBefore + 1)
    expect(Number((await rows<{ n: number }>(
      `select count(*)::int as n from public.case_document_versions
       where storage_key = $1 and upload_status = 'PENDING_UPLOAD'`,
      [begun.storageKey],
    ))[0].n)).toBe(1)

    const finalized = await rpc<{ status: string }>("customer_portal_evidence_finalize_v1", [
      alexSession, randomUUID(), "PR-26-EVDRP2", "er-1",
    ])
    expect(finalized).toEqual({ status: "success" })
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, requestId, "PR-26-EVDRP2", "er-1", "replay-proof.pdf", "application/pdf", 1300, bucket,
    ])).toEqual({ status: "conflict" })

    const closedCase = await insertCase({ reference: "PR-26-EVDRQ2" })
    await request(closedCase, "Closed replay", "2026-06-03T13:00:00Z")
    const closedKey = randomUUID()
    const closedBegin = await rpc<{ status: string }>("customer_portal_evidence_begin_v1", [
      alexSession, closedKey, "PR-26-EVDRQ2", "er-1", "closed-replay.pdf", "application/pdf", 1300, bucket,
    ])
    expect(closedBegin.status).toBe("success")
    await db.query("update public.cases set status = 'CLOSED', work_stage = 'FINISHED', closed_at = now(), outcome = 'RESTORED' where id = $1", [closedCase])
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, closedKey, "PR-26-EVDRQ2", "er-1", "closed-replay.pdf", "application/pdf", 1300, bucket,
    ])).toEqual({ status: "unavailable" })

    const fulfilledCase = await insertCase({ reference: "PR-26-EVDRR2" })
    const fulfilledRequest = await request(fulfilledCase, "Fulfilled replay", "2026-06-03T14:00:00Z")
    const fulfilledKey = randomUUID()
    const fulfilledBegin = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, fulfilledKey, "PR-26-EVDRR2", "er-1", "fulfilled-replay.pdf", "application/pdf", 1300, bucket,
    ])
    expect(fulfilledBegin.status).toBe("success")
    await db.query("update public.evidence_requests set status = 'FULFILLED' where id = $1", [fulfilledRequest])
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, fulfilledKey, "PR-26-EVDRR2", "er-1", "fulfilled-replay.pdf", "application/pdf", 1300, bucket,
    ])).toEqual({ status: "unavailable" })

    const failedCase = await insertCase({ reference: "PR-26-EVDRS2" })
    await request(failedCase, "Failed replay", "2026-06-03T15:00:00Z")
    const failedKey = randomUUID()
    const failedBegin = await rpc<{ status: string; storageKey: string }>("customer_portal_evidence_begin_v1", [
      alexSession, failedKey, "PR-26-EVDRS2", "er-1", "failed-replay.pdf", "application/pdf", 1300, bucket,
    ])
    expect(failedBegin.status).toBe("success")
    await db.query("update public.case_document_versions set upload_status = 'FAILED' where storage_key = $1", [failedBegin.storageKey])
    expect(await rpc("customer_portal_evidence_begin_v1", [
      alexSession, failedKey, "PR-26-EVDRS2", "er-1", "failed-replay.pdf", "application/pdf", 1300, bucket,
    ])).toEqual({ status: "unavailable" })
    expect(Number((await rows<{ n: number }>("select count(*)::int as n from public.case_document_versions"))[0].n)).toBeGreaterThan(versionsBefore)
  })
})

describe("published documents", () => {
  it("returns only the current eligible pack and rechecks a download", async () => {
    const caseId = await insertCase({ reference: "PR-26-EVDFF2" })
    const published = await publish(caseId, "customer-letter.pdf")
    const unsafeCase = await insertCase({ reference: "PR-26-EVDGG2" })
    await publish(unsafeCase, "unsafe-letter.pdf", { eligible: false })
    const hidden = JSON.stringify(await rpc("customer_portal_documents_v1", [alexSession]))
    expect(hidden).toContain("customer-letter.pdf")
    expect(hidden).not.toContain("unsafe-letter.pdf")
    expect(hidden).not.toContain("LEAK-REVIEW-NOTE")
    expect(hidden).not.toContain(published.versionId)

    const resolved = await rpc<{ found: boolean; available: boolean; storageKey?: string }>("customer_portal_document_resolve_v1", [
      alexSession, "PR-26-EVDFF2", "pd-1",
    ])
    expect(resolved.found).toBe(true)
    expect(resolved.available).toBe(true)
    expect(resolved.storageKey).toContain(published.versionId)
    const access = await rpc<{ status: string }>("customer_portal_document_access_v1", [
      alexSession, randomUUID(), "PR-26-EVDFF2", "pd-1",
    ])
    expect(access).toEqual({ status: "success" })
    const replayId = randomUUID()
    expect(await rpc("customer_portal_document_access_v1", [alexSession, replayId, "PR-26-EVDFF2", "pd-1"])).toEqual({ status: "success" })
    expect(await rpc("customer_portal_document_access_v1", [alexSession, replayId, "PR-26-EVDFF2", "pd-2"])).toEqual({ status: "conflict" })

    await db.query(
      `update public.case_prepared_packs
       set unpublished_at = now(), unpublished_by = $2, unpublished_reason = 'Withdrawn from the customer.'
       where id = $1`,
      [published.packId, verifier],
    )
    const after = JSON.stringify(await rpc("customer_portal_documents_v1", [alexSession]))
    expect(after).not.toContain("customer-letter.pdf")
    expect(await rpc("customer_portal_document_resolve_v1", [alexSession, "PR-26-EVDFF2", "pd-1"])).toEqual({ found: true, available: false })
    expect(await rpc("customer_portal_document_resolve_v1", [samSession, "PR-26-EVDFF2", "pd-1"])).toEqual({ found: false })
    expect(await rpc("customer_portal_document_resolve_v1", ["dead", "PR-26-EVDFF2", "pd-1"])).toBeNull()
  })
})

describe("portal document privileges", () => {
  const publicFns = [
    "public.customer_portal_documents_v1(text)",
    "public.customer_portal_case_documents_v1(text,text)",
    "public.customer_portal_evidence_begin_v1(text,uuid,text,text,text,text,bigint,text)",
    "public.customer_portal_evidence_target_v1(text,text,text)",
    "public.customer_portal_evidence_finalize_v1(text,uuid,text,text)",
    "public.customer_portal_document_resolve_v1(text,text,text)",
    "public.customer_portal_document_access_v1(text,uuid,text,text)",
  ]
  const privateFns = [
    "admin_private.customer_portal_actor_v1(text)",
    "admin_private.customer_evidence_state_v1(text,text,text,text)",
    "admin_private.customer_portal_owned_case_v1(uuid,text)",
    "admin_private.customer_portal_evidence_selector_v1(uuid,text)",
    "admin_private.customer_published_pack_documents_v1(uuid)",
    "admin_private.customer_portal_case_evidence_v1(uuid)",
    "admin_private.customer_evidence_begin_cached_current_v1(jsonb,uuid,uuid,boolean,uuid,uuid,text,text,text,text,text,bigint,text)",
  ]

  async function canExecute(role: string, signature: string) {
    return (await rows<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, signature]))[0].ok
  }

  it("lets service_role execute only the public portal functions", async () => {
    for (const role of ["public", "anon", "authenticated"]) {
      for (const signature of [...publicFns, ...privateFns]) expect(await canExecute(role, signature)).toBe(false)
    }
    for (const signature of publicFns) expect(await canExecute("service_role", signature)).toBe(true)
    for (const signature of privateFns) expect(await canExecute("service_role", signature)).toBe(false)
    expect(await rows<{ ok: boolean }>(
      "select has_table_privilege('anon', 'public.case_document_versions', 'SELECT') as ok",
    )).toEqual([{ ok: false }])
    await db.exec("set role service_role")
    try {
      await expect(db.query("select admin_private.customer_portal_case_evidence_v1($1)", [randomUUID()])).rejects.toThrow(/permission denied/)
    } finally {
      await db.exec("reset role")
    }
    const searchPaths = await rows<{ proname: string; config: string[] | null }>(
      `select p.proname, p.proconfig as config
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where p.proname in (
         'customer_portal_evidence_begin_v1',
         'customer_evidence_begin_v1',
         'customer_evidence_begin_v2',
         'customer_evidence_begin_cached_current_v1'
       )`,
    )
    for (const row of searchPaths) {
      expect(row.config).toEqual(['search_path=""'])
    }
  })
})

type ActionPack = {
  kind: string
  caseReference: string
  pack: { items: { versionId: string; originalFilename: string }[] } | null
  evidenceRequests: { requestId: string; title: string }[]
} | null

async function person(email: string, name: string) {
  const customerId = randomUUID()
  const authId = randomUUID()
  await db.query(
    `insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())`,
    [authId, email],
  )
  await db.query(
    `insert into public.customers(id, full_name, email) values ($1, $2, $3)`,
    [customerId, name, email],
  )
  return { customerId, authId, email }
}

async function verifyEmail(customerId: string, email: string) {
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1, 'email', $2, $3, 'Verified from a live call with the customer.')`,
    [customerId, email, verifier],
  )
}

async function communicationAction(customerId: string, email: string, caseId: string, requestId: string) {
  const id = randomUUID()
  const actionSecret = secret()
  await db.query(
    `insert into public.customer_actions(
      id, customer_id, business_id, location_id, case_id, kind, evidence_request_id, link_key_version,
      secret_hash, expected_email_snapshot, expires_at, created_by
    ) values ($1,$2,$3,$4,$5,'COMMUNICATION_ACCESS',$6,1,$7,$8, now() + interval '14 days', $9)`,
    [id, customerId, business, location, caseId, requestId, actionSecret, email, verifier],
  )
  return { id, actionSecret }
}

async function actionOtp(actionId: string, actionSecret: string, authId: string, email: string) {
  const pending = secret()
  const session = secret()
  expect(await rpc("customer_action_exchange_v1", [actionId, actionSecret, pending])).toMatchObject({
    status: "ok",
    kind: "COMMUNICATION_ACCESS",
  })
  expect(await rpc("customer_action_begin_otp_v1", [pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_confirm_otp_sent_v1", [pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_attempt_otp_v1", [pending])).toMatchObject({ status: "ok" })
  expect(await rpc("customer_action_finish_otp_v1", [pending, session, authId, email])).toMatchObject({
    status: "ok",
    kind: "COMMUNICATION_ACCESS",
  })
  return session
}

describe("preliminary COMMUNICATION_ACCESS evidence", () => {
  it("exchanges, verifies OTP and uploads one request without a verified business membership", async () => {
    const pat = await person("pat@example.com", "Pat")
    await verifyEmail(pat.customerId, pat.email)
    const ownCase = await insertCase({ reference: "PR-26-PRELM2", customer: pat.customerId })
    const otherCase = await insertCase({ reference: "PR-26-XTHER2", customer: sam })
    const ownRequest = await request(ownCase, "Owner photo", "2026-10-02T12:00:00Z")
    const sibling = await request(ownCase, "Sibling proof", "2026-10-03T12:00:00Z")
    const otherRequest = await request(otherCase, "Other case proof", "2026-10-04T12:00:00Z")
    const published = await publish(ownCase, "prepared-letter.pdf")
    const otherPublished = await publish(otherCase, "other-letter.pdf")
    const action = await communicationAction(pat.customerId, pat.email, ownCase, ownRequest)
    const session = await actionOtp(action.id, action.actionSecret, pat.authId, pat.email)

    const pack = await rpc<ActionPack>("customer_case_pack_v1", [session])
    expect(pack?.kind).toBe("COMMUNICATION_ACCESS")
    expect(pack?.caseReference).toBe("PR-26-PRELM2")
    expect(pack?.pack).toBeNull()
    expect(pack?.evidenceRequests.map(item => item.requestId)).toEqual([ownRequest])
    expect(JSON.stringify(pack)).not.toContain("Sibling proof")
    expect(JSON.stringify(pack)).not.toContain("Other case proof")
    expect(JSON.stringify(pack)).not.toContain("prepared-letter.pdf")
    expect(JSON.stringify(pack)).not.toContain("other-letter.pdf")
    expect(JSON.stringify(pack)).not.toContain(published.versionId)
    expect(JSON.stringify(pack)).not.toContain(otherPublished.versionId)

    expect(await rpc("customer_case_pack_version_v1", [session, published.versionId])).toBeNull()
    expect(await rpc("customer_case_pack_version_v1", [session, otherPublished.versionId])).toBeNull()
    expect(await rpc("customer_case_pack_access_v1", [session, randomUUID(), published.versionId, "view"])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_case_pack_access_v1", [session, randomUUID(), otherPublished.versionId, "download"])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_portal_documents_v1", [session])).toBeNull()
    expect(await rpc("customer_portal_dashboard_v1", [session])).toBeNull()
    expect(await rpc("customer_portal_cases_v1", [session, "active", null, null])).toBeNull()

    expect(await rpc("customer_evidence_begin_v1", [session, randomUUID(), otherRequest, "other.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_evidence_begin_v1", [session, randomUUID(), sibling, "sibling.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_evidence_begin_v1", [session, randomUUID(), ownRequest, "owner.pdf", "application/pdf", 1024, "test-evidence"])).toMatchObject({ status: "success" })
    expect(await rpc("customer_evidence_begin_v1", [session, randomUUID(), otherRequest, "other-again.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })

    const samAction = await communicationAction(sam, "sam@example.com", otherCase, otherRequest)
    const samSession = await actionOtp(samAction.id, samAction.actionSecret, samAuth, "sam@example.com")
    const samPack = await rpc<ActionPack>("customer_case_pack_v1", [samSession])
    expect(samPack?.pack).toBeNull()
    expect(samPack?.evidenceRequests.map(item => item.requestId)).toEqual([otherRequest])
    expect(JSON.stringify(samPack)).not.toContain("Owner photo")
    expect(JSON.stringify(samPack)).not.toContain(published.versionId)
    expect(await rpc("customer_evidence_begin_v1", [samSession, randomUUID(), ownRequest, "crossed.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
    expect(await rpc("customer_case_pack_version_v1", [samSession, published.versionId])).toBeNull()

    await db.query(
      `insert into public.business_memberships(customer_id, business_id, status, evidence)
       values ($1, $2, 'revoked', 'Relationship withdrawn after a recorded review.')`,
      [pat.customerId, business],
    )
    expect(await rpc("customer_action_exchange_v1", [action.id, action.actionSecret, secret()])).toEqual({ status: "unavailable" })
    expect(await rpc<ActionPack>("customer_case_pack_v1", [session])).toBeNull()
    expect(await rpc("customer_evidence_begin_v1", [session, randomUUID(), ownRequest, "after-revoke.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
  })

  it("keeps case access, agreements, quotes, payments and Guard behind verified authority", async () => {
    const pat = await person("rio@example.com", "Rio")
    await verifyEmail(pat.customerId, pat.email)
    const caseId = await insertCase({ reference: "PR-26-RJAXX2", customer: pat.customerId })
    const requestId = await request(caseId, "Rio photo", "2026-10-05T12:00:00Z")
    const published = await publish(caseId, "rio-letter.pdf")
    const pending = await communicationAction(pat.customerId, pat.email, caseId, requestId)
    await db.query(
      `insert into public.business_memberships(customer_id, business_id, status, evidence)
       values ($1, $2, 'pending', 'Authority is still being checked.')`,
      [pat.customerId, business],
    )
    expect(await rpc("customer_action_exchange_v1", [pending.id, pending.actionSecret, secret()])).toMatchObject({
      status: "ok",
      kind: "COMMUNICATION_ACCESS",
    })

    const caseSecret = secret()
    const caseAction = randomUUID()
    await db.query(
      `insert into public.customer_actions(
        id, customer_id, business_id, location_id, case_id, kind, secret_hash, expected_email_snapshot, expires_at, created_by
      ) values ($1,$2,$3,$4,$5,'CASE_ACCESS',$6,$7, now() + interval '2 days', $8)`,
      [caseAction, pat.customerId, business, location, caseId, caseSecret, pat.email, verifier],
    )
    expect(await rpc("customer_action_exchange_v1", [caseAction, caseSecret, secret()])).toEqual({ status: "unavailable" })

    const agreementId = randomUUID()
    await db.query(
      `insert into public.agreement_versions(
        id, case_id, customer_id, business_id, location_id, agreement_kind, version_number, title, body_text, scope_text, content_hash, created_by
      ) values ($1,$2,$3,$4,$5,'SERVICE_AGREEMENT',1,'Service terms','These service terms are the agreement the customer would accept.',
        'This permission covers only the case described here.', $6, $7)`,
      [agreementId, caseId, pat.customerId, business, location, secret(), verifier],
    )
    const agreementSecret = secret()
    const agreementAction = randomUUID()
    await db.query(
      `insert into public.customer_actions(
        id, customer_id, business_id, location_id, case_id, kind, agreement_version_id, secret_hash, expected_email_snapshot, expires_at, created_by
      ) values ($1,$2,$3,$4,$5,'AGREEMENT_ACCEPTANCE',$6,$7,$8, now() + interval '2 days', $9)`,
      [agreementAction, pat.customerId, business, location, caseId, agreementId, agreementSecret, pat.email, verifier],
    )
    expect(await rpc("customer_action_exchange_v1", [agreementAction, agreementSecret, secret()])).toEqual({ status: "unavailable" })

    const definition = (await rows<{ def: string }>(
      "select pg_get_functiondef('admin_private.customer_action_eligible_v1(public.customer_actions)'::regprocedure) as def",
    ))[0].def
    expect(definition).toContain("p_action.kind = 'COMMUNICATION_ACCESS'")
    expect(definition).toContain("m.status = 'revoked'")
    expect(definition).toContain("m.status = 'verified'")
    for (const kind of ["QUOTE_ACCEPTANCE", "GUIDED_PAYMENT", "INVOICE_PAYMENT", "GUARD_PERMISSION", "GUARD_SUBSCRIPTION_START", "GUARD_PRICE_CHANGE_ACCEPTANCE"]) {
      expect(definition).toContain(kind)
    }
    const branchStart = definition.indexOf("p_action.kind = 'COMMUNICATION_ACCESS'")
    const communicationBranch = definition.slice(branchStart, definition.indexOf("ELSE", branchStart))
    expect(communicationBranch).toContain("revoked")
    expect(communicationBranch).not.toContain("verified")

    await db.query(
      `update public.business_memberships
       set status = 'verified', verified_at = now(), verified_by = $3, evidence = 'Companies House match discussed on a live call.'
       where customer_id = $1 and business_id = $2`,
      [pat.customerId, business, verifier],
    )
    const casePending = secret()
    const caseSession = secret()
    expect(await rpc("customer_action_exchange_v1", [caseAction, caseSecret, casePending])).toMatchObject({ status: "ok", kind: "CASE_ACCESS" })
    expect(await rpc("customer_action_begin_otp_v1", [casePending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_confirm_otp_sent_v1", [casePending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_attempt_otp_v1", [casePending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_finish_otp_v1", [casePending, caseSession, pat.authId, pat.email])).toMatchObject({ status: "ok", kind: "CASE_ACCESS" })
    const wide = await rpc<ActionPack>("customer_case_pack_v1", [caseSession])
    expect(wide?.pack?.items.map(item => item.originalFilename)).toEqual(["rio-letter.pdf"])
    expect(await rpc("customer_case_pack_version_v1", [caseSession, published.versionId])).toMatchObject({ versionId: published.versionId })

    for (const role of ["public", "anon", "authenticated", "service_role"]) {
      expect((await rows<{ ok: boolean }>(
        "select has_function_privilege($1, 'admin_private.customer_action_eligible_v1(public.customer_actions)', 'EXECUTE') as ok",
        [role],
      ))[0].ok).toBe(false)
    }
    for (const signature of [
      "public.customer_case_pack_v1(text)",
      "public.customer_case_pack_version_v1(text,uuid)",
      "public.customer_case_pack_access_v1(text,uuid,uuid,text)",
    ]) {
      expect((await rows<{ ok: boolean }>("select has_function_privilege('anon', $1, 'EXECUTE') as ok", [signature]))[0].ok).toBe(false)
      expect((await rows<{ ok: boolean }>("select has_function_privilege('service_role', $1, 'EXECUTE') as ok", [signature]))[0].ok).toBe(true)
    }
  })
})
