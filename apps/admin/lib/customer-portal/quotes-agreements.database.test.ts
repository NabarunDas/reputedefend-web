import { createHash, randomBytes, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { syntheticPurchasingEstablishmentSql } from "../commercial/purchasing-establishment.fixture"
import { applyChain, applyUpgrade, migrationSql, preparePlatform } from "../recovery/harness"
import { migrationHead } from "../recovery/manifest"
import { paidQuoteCommand } from "../commercial/paid-quote-acceptance"
import { SYNTHETIC_APPROVAL_EVIDENCE, SYNTHETIC_APPROVAL_REQUEST } from "../commercial/paid-service-approval.fixture"

const appliedHead = "20261003194353"
const migration = "20261003204538_customer_portal_quotes_agreements_permissions_v1.sql"
const upgradedFiles = [
  migration,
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

const alex = "c10f0000-0000-4000-8000-0000000000a2"
const sam = "c10f0000-0000-4000-8000-0000000000b2"
const alexAuth = "c10f0000-0000-4000-8000-0000000000d4"
const samAuth = "c10f0000-0000-4000-8000-0000000000e5"
const verifier = "c10f0000-0000-4000-8000-0000000000a7"
const adminToken = "b".repeat(64)
const business = "c10f0000-0000-4000-8000-000000000022"
const location = "c10f0000-0000-4000-8000-000000000023"

const token = () => randomBytes(32).toString("hex")
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const requestId = () => randomUUID()

type ServiceView = {
  found?: boolean
  case?: { reference: string; businessName: string; locationName: string | null; serviceTrack: string }
  quote?: {
    reference: string
    serviceName: string
    scope: string
    standardAmountMinor: number
    discountAmountMinor: number
    quotedAmountMinor: number
    taxAmountMinor: number
    totalAmountMinor: number
    currency: string
    taxBehaviour: string
    status: string
    canAccept: boolean
    orderReference: string | null
    paymentNext: string | null
  } | null
  serviceAgreement?: { title: string; body: string; status: string; versionNumber: number; canAccept: boolean } | null
  casePermission?: { title: string; status: string; canAccept: boolean; acceptedAt: string | null } | null
  googleAccess?: { status: string } | null
  actions?: Array<{ selector: string; kind: string; target: string | null }>
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

async function count(sql: string, params: unknown[] = []) {
  return Number((await rows<{ n: number }>(sql, params))[0]?.n ?? 0)
}

async function portalSession(email: string, authUser: string) {
  const pending = hash(token())
  await rpc("customer_portal_begin_login_v1", [email, pending])
  await rpc("customer_portal_confirm_otp_sent_v1", [pending])
  const sessionHash = hash(token())
  const finished = await rpc<{ status: string }>("customer_portal_finish_otp_v1", [pending, sessionHash, authUser, email])
  if (finished.status !== "ok") throw new Error(finished.status)
  return sessionHash
}

async function insertCase(
  reference: string,
  customer = alex,
  status = "UNDER_REVIEW",
  track = "GUIDED",
  options: { workStage?: string; locationId?: string } = {},
) {
  const id = randomUUID()
  await db.query(
    `insert into public.cases(
      id, public_ref, case_type, status, customer_id, business_id, location_id, issue_description,
      information_accurate_at, privacy_accepted_at, service_track, work_stage, submitted_at, intake_snapshot
    ) values ($1,$2,'PROFILE_RECOVERY',$3,$4,$5,$6,'Synthetic issue kept inside the database.', now(), now(), $7, $8, now(), '{}'::jsonb)`,
    [id, reference, status, customer, business, options.locationId ?? location, track, options.workStage ?? "SERVICE_SELECTION"],
  )
  return id
}

const GOOGLE_STATUSES = ["not_yet_required", "unverified", "verified", "revoked", "unavailable"] as const
type GoogleStatus = (typeof GOOGLE_STATUSES)[number]

function parseGoogleContract(value: unknown): { status: GoogleStatus } | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "object" || Array.isArray(value)) return undefined
  const keys = Object.keys(value)
  if (keys.length !== 1 || keys[0] !== "status") return undefined
  const status = (value as { status: unknown }).status
  if (typeof status !== "string" || !(GOOGLE_STATUSES as readonly string[]).includes(status)) return undefined
  return { status: status as GoogleStatus }
}

function presentGoogleContract(options: {
  serviceTrack: string
  locationName: string | null
  permissionRecorded: boolean
  historicalActivation?: boolean
  google?: { status: GoogleStatus } | null
}) {
  if (options.serviceTrack !== "MANAGED") return "not_applicable"
  if (options.google) {
    if (options.google.status === "unverified" && !options.permissionRecorded && !options.historicalActivation) {
      return "not_yet_required"
    }
    return options.google.status
  }
  if (options.historicalActivation) return "unknown"
  if (!options.locationName) return "unavailable"
  if (!options.permissionRecorded) return "not_yet_required"
  return "unknown"
}

async function setManagerAccess(locationId: string, status: "VERIFIED" | "REVOKED") {
  if (status === "VERIFIED") {
    await db.query(
      `insert into public.location_manager_access(
        business_id, location_id, status, access_level, verified_at, verified_by, evidence
      ) values ($1,$2,'VERIFIED','MANAGER', now(), $3, $4)
      on conflict (location_id) do update set
        status='VERIFIED', access_level='MANAGER', verified_at=now(), verified_by=excluded.verified_by,
        evidence=excluded.evidence, revoked_at=null, revoked_by=null, revocation_reason=''`,
      [business, locationId, verifier, "Manager access confirmed on a live screenshare."],
    )
    return
  }
  await db.query(
    `insert into public.location_manager_access(
      business_id, location_id, status, access_level, revoked_at, revoked_by, revocation_reason, evidence
    ) values ($1,$2,'REVOKED','MANAGER', now(), $3, $4, $5)
    on conflict (location_id) do update set
      status='REVOKED', revoked_at=now(), revoked_by=excluded.revoked_by,
      revocation_reason=excluded.revocation_reason, evidence=excluded.evidence`,
    [business, locationId, verifier, "Access was withdrawn after the listing changed.", "Manager access confirmed on a live screenshare."],
  )
}

async function quote(options: {
  caseId: string
  quoteRef: string
  customer?: string
  serviceCode?: string
  paymentModel?: string
  tax?: string
  standard?: number
  discountBps?: number
  serviceName?: string
}) {
  const customer = options.customer ?? alex
  const serviceCode = options.serviceCode ?? "GUIDED_RELAUNCH"
  const standard = options.standard ?? 29900
  const discountBps = options.discountBps ?? 0
  const discount = Math.round(standard * discountBps / 10000)
  const subtotal = standard - discount
  const taxBehaviour = options.tax ?? "NOT_APPLICABLE"
  const taxRate = taxBehaviour === "INCLUSIVE" ? 2000 : null
  const tax = taxBehaviour === "INCLUSIVE" ? Math.round((subtotal * 2000) / 12000) : 0
  const total = subtotal
  const policy = discountBps === 2000 ? "PAID_GUARD_MANAGED_20" : "NONE"
  const snapshot = randomUUID()
  const quoteId = randomUUID()
  const version = randomUUID()
  if (discountBps === 2000) {
    // A historical qualified snapshot is enough for the portal to render stored
    // amounts. The coverage trigger demands a live Guard relationship, which
    // this projection test is not exercising.
    await db.exec("alter table public.quote_discount_snapshots disable trigger quote_discount_snapshots_guard_coverage")
    await db.query(
      `insert into public.quote_discount_snapshots(
        id, location_id, coverage_basis, coverage_status, coverage_type, paid_vs_included, issue_predates_paid_coverage,
        service_code, policy_id, discount_bps, qualification_result, reason_code, standard_amount_minor, discount_amount_minor,
        discounted_subtotal_minor, recorded_by, source
      ) values ($1,$2,'PAID','ACTIVE','PAID_GUARD','PAID',false,$3,$4,$5,'QUALIFIED','QUALIFIED',$6,$7,$8,$9,'ADMIN_RECORDED')`,
      [snapshot, location, serviceCode, policy, discountBps, standard, discount, subtotal, verifier],
    )
    await db.exec("alter table public.quote_discount_snapshots enable trigger quote_discount_snapshots_guard_coverage")
  } else {
    await db.query(
      `insert into public.quote_discount_snapshots(
        id, location_id, coverage_basis, coverage_status, coverage_type, paid_vs_included, service_code,
        policy_id, discount_bps, qualification_result, reason_code, standard_amount_minor, discount_amount_minor,
        discounted_subtotal_minor, recorded_by, source
      ) values ($1,$2,'NONE','UNKNOWN','NONE','UNPROVEN',$3,$4,$5,'NOT_QUALIFIED','SYNTHETIC_PORTAL',$6,$7,$8,$9,'ADMIN_RECORDED')`,
      [snapshot, location, serviceCode, policy, discountBps, standard, discount, subtotal, verifier],
    )
  }
  await db.query(
    `insert into public.quotes(id, public_ref, customer_id, business_id, location_id, case_id, status, created_by)
     values ($1,$2,$3,$4,$5,$6,'OFFERED',$7)`,
    [quoteId, options.quoteRef, customer, business, location, options.caseId, verifier],
  )
  const inserted = await db.query<{ id: string }>(
    `insert into public.quote_versions(
      id, quote_id, version_number, status, customer_id, business_id, location_id, case_id, service_code, price_version_id,
      service_name, payment_model, scope_text, exclusions_text, success_definition, standard_amount_minor, discount_policy_id,
      discount_bps, discount_amount_minor, quoted_subtotal_minor, tax_behaviour, tax_rate_bps, tax_amount_minor, total_amount_minor,
      currency, discount_snapshot_id, valid_until, payment_timing_text, terms_reference, created_by, offered_at, offered_by
    )
    select $1, $2, 1, 'OFFERED', $3, $4, $5, $6, $7, p.id, $8, $9,
      'We prepare the profile relaunch for this location.', 'Directory listings outside this location are excluded.',
      'Success means the profile is submitted for reinstatement.',
      $10, $11, $12, $13, $14, $15, $16, $17, $18, 'GBP', $19, now() + interval '30 days',
      'You pay the quoted amount before work starts.', 'The service terms sent with this quote apply.', $20, now(), $20
    from public.price_versions p
    where p.service_code = $7 and p.status = 'APPROVED'
    order by p.effective_from
    limit 1
    returning id`,
    [version, quoteId, customer, business, location, options.caseId, serviceCode, options.serviceName ?? "Guided profile help", options.paymentModel ?? "UPFRONT", standard, policy, discountBps, discount, subtotal, taxBehaviour, taxRate, tax, total, snapshot, verifier],
  )
  if (!inserted.rows[0]) throw new Error(`no price for ${serviceCode}`)
  await db.query("update public.quotes set current_version_id = $1 where id = $2", [version, quoteId])
  return { quoteId, version }
}

async function agreement(caseId: string, kind: string, title: string, customer = alex, versionNumber = 1) {
  const id = randomUUID()
  await db.query(
    `insert into public.agreement_versions(
      id, case_id, customer_id, business_id, location_id, agreement_kind, version_number, title, body_text, scope_text, content_hash, created_by
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'This permission covers only the case described here.', $10, $11)`,
    [id, caseId, customer, business, location, kind, versionNumber, title, `${title} body that the customer must be able to read in full.`, hash(`${title}:${versionNumber}`), verifier],
  )
  return id
}

async function action(options: {
  caseId: string
  kind: string
  customer?: string
  email?: string
  quoteVersionId?: string
  agreementVersionId?: string
  authorizationId?: string
  expires?: string
}) {
  const id = randomUUID()
  const secret = hash(randomUUID())
  await db.query(
    `insert into public.customer_actions(
      id, customer_id, business_id, location_id, case_id, kind, agreement_version_id, quote_version_id, authorization_id,
      secret_hash, expected_email_snapshot, expires_at, created_by
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, coalesce($12::timestamptz, now() + interval '2 days'), $13)`,
    [
      id, options.customer ?? alex, business, location, options.caseId, options.kind,
      options.agreementVersionId ?? null, options.quoteVersionId ?? null, options.authorizationId ?? null,
      secret, options.email ?? "alex@example.com", options.expires ?? null, verifier,
    ],
  )
  return { id, secret }
}

async function selector(actionId: string) {
  return (await rows<{ value: string }>("select admin_private.customer_portal_action_selector_v1($1) as value", [actionId]))[0].value
}

async function command(session: string, reference: string, actionId: string, operation: string, data: Record<string, unknown>, request = requestId()) {
  return rpc<{ status: string; orderRef?: string; authorizationStatus?: string }>("customer_portal_service_command_v1", [
    session, request, reference, await selector(actionId), operation, data,
  ])
}

let alexSession = ""
let samSession = ""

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
    insert into public.businesses(id, display_name) values ('${business}', 'Harbour Bakery');
    insert into public.locations(id, business_id, country, location_name) values ('${location}', '${business}', 'UK', 'High Street');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${alex}', 'email', 'alex@example.com', '${verifier}', 'Verified from a live call with the customer.'),
      ('${sam}', 'email', 'sam@example.com', '${verifier}', 'Verified from a live call with the customer.');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${alex}', '${business}', 'verified', now(), '${verifier}', 'Companies House match discussed on a live call.'),
      ('${sam}', '${business}', 'verified', now(), '${verifier}', 'Companies House match discussed on a live call.');
    insert into auth.users(id, email, email_confirmed_at) values ('${verifier}', 'admin@profilerelaunch.com', now());
    update public.admin_identity set auth_user_id = '${verifier}', enabled = true where singleton;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${adminToken}', '${verifier}', now());
  `)
  await db.exec(syntheticPurchasingEstablishmentSql(business, verifier))
  const approved = await rpc<{ status: string }>("admin_confirm_paid_service_agreement_v1", [adminToken, SYNTHETIC_APPROVAL_REQUEST, SYNTHETIC_APPROVAL_EVIDENCE])
  if (approved.status !== "confirmed") throw new Error(approved.status ?? "approval missing")
  alexSession = await portalSession("alex@example.com", alexAuth)
  samSession = await portalSession("sam@example.com", samAuth)
}, 180000)

afterAll(async () => { await db.close() })

describe("customer portal service migration", () => {
  it("adds functions only and does not weaken table grants", () => {
    const sql = migrationSql(migration)
    expect(sql).not.toMatch(/create table/i)
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete|all)\s+on/i)
    expect(sql).not.toMatch(/execute\s+['$]/i)
    expect(sql).not.toMatch(/\bformat\s*\(/i)
    expect(sql).toContain("customer_commercial_apply_v1")
    expect(sql).toContain("customer_portal_case_service_v1")
    expect(sql).toContain("customer_action_command_core_v1")
  })
})

describe("service projection ownership", () => {
  it("shows only the owned case and hides internal identifiers", async () => {
    const caseId = await insertCase("PR-26-SVCAAA")
    const offered = await quote({
      caseId, quoteRef: "QT-26-SVCAAA", standard: 29900, discountBps: 0, serviceName: "Guided profile help",
    })
    const created = await action({ caseId, kind: "QUOTE_ACCEPTANCE", quoteVersionId: offered.version })
    const samCase = await insertCase("PR-26-SVCSAM", sam)
    const samQuote = await quote({ caseId: samCase, quoteRef: "QT-26-SVCSAM", customer: sam })
    await action({ caseId: samCase, kind: "QUOTE_ACCEPTANCE", customer: sam, email: "sam@example.com", quoteVersionId: samQuote.version })

    const own = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCAAA"])
    expect(own.found).toBe(true)
    expect(own.case).toMatchObject({ reference: "PR-26-SVCAAA", businessName: "Harbour Bakery", locationName: "High Street", serviceTrack: "GUIDED" })
    expect(own.quote).toMatchObject({
      reference: "QT-26-SVCAAA",
      serviceName: "Guided profile help",
      scope: "We prepare the profile relaunch for this location.",
      standardAmountMinor: 29900,
      discountAmountMinor: 0,
      quotedAmountMinor: 29900,
      totalAmountMinor: 29900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      status: "offered",
      canAccept: true,
    })
    expect(own.googleAccess).toBeNull()
    expect(own.actions?.[0]).toMatchObject({ kind: "quote", target: null, selector: await selector(created.id) })
    const serialised = JSON.stringify(own)
    expect(serialised).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(serialised).not.toContain(created.secret)
    expect(serialised).not.toContain("alex@example.com")
    expect(await rpc("customer_portal_case_service_v1", [alexSession, "PR-26-SVCSAM"])).toEqual({ found: false })
    expect(await rpc("customer_portal_case_service_v1", [alexSession, "PR-26-ZZZZZ9"])).toEqual({ found: false })
    expect(await rpc("customer_portal_case_service_v1", [hash("missing"), "PR-26-SVCAAA"])).toBeNull()
  })

  it("returns the immutable discounted snapshot rather than today's catalogue", async () => {
    const caseId = await insertCase("PR-26-SVCDSC", alex, "UNDER_REVIEW", "MANAGED")
    const offered = await quote({
      caseId, quoteRef: "QT-26-SVCDSC", serviceCode: "MANAGED_RELAUNCH", paymentModel: "SUCCESS_FEE",
      standard: 29900, discountBps: 2000, serviceName: "Managed profile help", tax: "INCLUSIVE",
    })
    await action({ caseId, kind: "QUOTE_ACCEPTANCE", quoteVersionId: offered.version })
    const view = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCDSC"])
    expect(view.quote).toMatchObject({
      standardAmountMinor: 29900,
      discountAmountMinor: 5980,
      quotedAmountMinor: 23920,
      taxAmountMinor: 3987,
      totalAmountMinor: 23920,
      taxBehaviour: "INCLUSIVE",
      canAccept: true,
    })
  })
})

describe("Google Manager access projection", () => {
  it("aligns managed notice snapshot copy with the customer email wording", () => {
    const sql = migrationSql("20261227120000_customer_portal_google_access_v1.sql")
    expect(sql).toContain("chosen_label := 'Managed Review';")
    expect(sql).not.toContain("Managed Review Protection")
    expect(sql).toContain("It is the contracted success fee, payable within 14 days from the signed-in Customer Portal.")
    expect(sql).not.toContain("WHEN 'invoice' THEN 'Your success fee invoice is ready. It is payable within 14 days")
  })

  it("projects current location manager records through the owned-case RPC and parser", async () => {
    const verifiedLocation = randomUUID()
    const revokedLocation = randomUUID()
    await db.query(
      `insert into public.locations(id, business_id, country, location_name) values
        ($1, $2, 'UK', 'Verified Street'),
        ($3, $2, 'UK', 'Revoked Street')`,
      [verifiedLocation, business, revokedLocation],
    )
    await insertCase("PR-26-MGRVER", alex, "UNDER_REVIEW", "MANAGED", { locationId: verifiedLocation })
    await insertCase("PR-26-MGRREV", alex, "UNDER_REVIEW", "MANAGED", { locationId: revokedLocation })
    await insertCase("PR-26-MGRABS", alex, "UNDER_REVIEW", "MANAGED")
    await insertCase("PR-26-MGRHST", alex, "UNDER_REVIEW", "MANAGED", { workStage: "READY_TO_SUBMIT" })
    const samCase = await insertCase("PR-26-MGRSAM", sam, "UNDER_REVIEW", "MANAGED", { locationId: revokedLocation })
    await setManagerAccess(verifiedLocation, "VERIFIED")
    await setManagerAccess(revokedLocation, "REVOKED")

    const verified = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-MGRVER"])
    expect(verified.found).toBe(true)
    expect(parseGoogleContract(verified.googleAccess)).toEqual({ status: "verified" })
    expect(JSON.stringify(verified)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(JSON.stringify(verified)).not.toContain("screenshare")
    expect(JSON.stringify(verified)).not.toContain("MANAGER")
    expect(presentGoogleContract({
      serviceTrack: verified.case!.serviceTrack,
      locationName: verified.case!.locationName,
      permissionRecorded: Boolean(verified.casePermission),
      google: parseGoogleContract(verified.googleAccess),
    })).toBe("verified")

    const revoked = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-MGRREV"])
    expect(parseGoogleContract(revoked.googleAccess)).toEqual({ status: "revoked" })
    expect(presentGoogleContract({
      serviceTrack: revoked.case!.serviceTrack,
      locationName: revoked.case!.locationName,
      permissionRecorded: Boolean(revoked.casePermission),
      google: parseGoogleContract(revoked.googleAccess),
    })).toBe("revoked")

    const unverified = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-MGRABS"])
    expect(parseGoogleContract(unverified.googleAccess)).toEqual({ status: "unverified" })
    expect(presentGoogleContract({
      serviceTrack: unverified.case!.serviceTrack,
      locationName: unverified.case!.locationName,
      permissionRecorded: false,
      google: parseGoogleContract(unverified.googleAccess),
    })).toBe("not_yet_required")

    const historical = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-MGRHST"])
    expect(historical.casePermission).toBeNull()
    expect(parseGoogleContract(historical.googleAccess)).toEqual({ status: "unverified" })
    expect(presentGoogleContract({
      serviceTrack: historical.case!.serviceTrack,
      locationName: historical.case!.locationName,
      permissionRecorded: Boolean(historical.casePermission),
      historicalActivation: true,
      google: parseGoogleContract(historical.googleAccess),
    })).toBe("unverified")
    expect(presentGoogleContract({
      serviceTrack: historical.case!.serviceTrack,
      locationName: historical.case!.locationName,
      permissionRecorded: false,
      historicalActivation: true,
    })).toBe("unknown")

    expect(await rpc("customer_portal_case_service_v1", [alexSession, "PR-26-MGRSAM"])).toEqual({ found: false })
    const samView = await rpc<ServiceView>("customer_portal_case_service_v1", [samSession, "PR-26-MGRSAM"])
    expect(parseGoogleContract(samView.googleAccess)).toEqual({ status: "revoked" })
    expect(samCase).toBeTruthy()

    const unavailable = await rows<{ value: unknown }>(
      "select admin_private.customer_portal_google_access_view_v1($1, $2, 'MANAGED') as value",
      [randomUUID(), alex],
    )
    expect(parseGoogleContract(unavailable[0].value)).toEqual({ status: "unavailable" })
    expect(presentGoogleContract({
      serviceTrack: "MANAGED",
      locationName: "High Street",
      permissionRecorded: true,
      google: { status: "unavailable" },
    })).toBe("unavailable")

    const guided = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCAAA"])
    expect(guided.googleAccess).toBeNull()
    expect(presentGoogleContract({
      serviceTrack: guided.case!.serviceTrack,
      locationName: guided.case!.locationName,
      permissionRecorded: Boolean(guided.casePermission),
      google: parseGoogleContract(guided.googleAccess),
    })).toBe("not_applicable")
  })
})

describe("portal commercial commands", () => {
  it("accepts a quote once, replays the same request, and rejects a conflicting replay", async () => {
    const caseId = await insertCase("PR-26-SVCACC")
    const offered = await quote({ caseId, quoteRef: "QT-26-SVCACC" })
    const created = await action({ caseId, kind: "QUOTE_ACCEPTANCE", quoteVersionId: offered.version })
    const key = requestId()
    const confirmation = paidQuoteCommand({ quoteVersionId: offered.version, serviceCode: "GUIDED_RELAUNCH" })
    const first = await command(alexSession, "PR-26-SVCACC", created.id, "accept_quote", confirmation, key)
    expect(first.status).toBe("success")
    expect(await count("select count(*)::int as n from public.quote_acceptances where quote_version_id = $1", [offered.version])).toBe(1)
    expect(await count("select count(*)::int as n from public.service_orders where quote_version_id = $1", [offered.version])).toBe(1)
    expect(await count("select count(*)::int as n from public.paid_service_acceptances where quote_version_id = $1", [offered.version])).toBe(1)
    expect(await command(alexSession, "PR-26-SVCACC", created.id, "accept_quote", confirmation, key)).toMatchObject({ status: "success" })
    expect(await count("select count(*)::int as n from public.service_orders where quote_version_id = $1", [offered.version])).toBe(1)
    expect(await command(alexSession, "PR-26-SVCACC", created.id, "decline_quote", { confirmed: true }, key)).toEqual({ status: "conflict" })
    const after = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCACC"])
    expect(after.quote?.status).toBe("accepted")
    expect(after.quote?.orderReference).toMatch(/^SO-/)
    expect(after.quote?.paymentNext).toBe("payment")
    expect(after.actions).toEqual([])
  })

  it("does not create a second order when the secure link and the portal both accept", async () => {
    const portalFirst = await insertCase("PR-26-SVCPRT")
    const portalQuote = await quote({ caseId: portalFirst, quoteRef: "QT-26-SVCPRT" })
    const portalAction = await action({ caseId: portalFirst, kind: "QUOTE_ACCEPTANCE", quoteVersionId: portalQuote.version })
    expect((await command(alexSession, "PR-26-SVCPRT", portalAction.id, "accept_quote", paidQuoteCommand({ quoteVersionId: portalQuote.version, serviceCode: "GUIDED_RELAUNCH" }))).status).toBe("success")
    const linkHash = hash(token())
    await db.query(
      "insert into admin_private.customer_action_sessions(token_hash, action_id, auth_user_id, expires_at) values ($1,$2,$3, now() + interval '1 hour')",
      [linkHash, portalAction.id, alexAuth],
    )
    const linked = await rpc<{ status: string }>("customer_action_command_v1", [linkHash, requestId(), "accept", { accepted: true }])
    expect(linked.status).toBe("success")
    expect(await count("select count(*)::int as n from public.service_orders where case_id = $1", [portalFirst])).toBe(1)

    const linkFirst = await insertCase("PR-26-SVCLNK")
    const linkQuote = await quote({ caseId: linkFirst, quoteRef: "QT-26-SVCLNK" })
    const linkAction = await action({ caseId: linkFirst, kind: "QUOTE_ACCEPTANCE", quoteVersionId: linkQuote.version })
    const firstHash = hash(token())
    await db.query(
      "insert into admin_private.customer_action_sessions(token_hash, action_id, auth_user_id, expires_at) values ($1,$2,$3, now() + interval '1 hour')",
      [firstHash, linkAction.id, alexAuth],
    )
    const legacy = await rpc<{ kind: string; quote: { serviceName: string; totalAmountMinor: number } }>("customer_action_session_v1", [firstHash])
    expect(legacy.kind).toBe("QUOTE_ACCEPTANCE")
    expect(legacy.quote.serviceName).toBe("Guided profile help")
    expect(legacy.quote.totalAmountMinor).toBe(29900)
    expect((await rpc<{ status: string }>("customer_action_command_v1", [firstHash, requestId(), "accept", paidQuoteCommand({ quoteVersionId: linkQuote.version, serviceCode: "GUIDED_RELAUNCH" })])).status).toBe("success")
    expect((await command(alexSession, "PR-26-SVCLNK", linkAction.id, "accept_quote", { accepted: true })).status).toBe("unavailable")
    expect(await count("select count(*)::int as n from public.service_orders where case_id = $1", [linkFirst])).toBe(1)
    const session = await rpc<{ kind: string; quote: { serviceName: string } }>("customer_action_session_v1", [hash("absent")])
    expect(session).toBeNull()
  })

  it("rejects expired, revoked, superseded, unconfirmed-tax and closed-case quote changes", async () => {
    const expiredCase = await insertCase("PR-26-SVCEXP")
    const expiredQuote = await quote({ caseId: expiredCase, quoteRef: "QT-26-SVCEXP" })
    const expiredAction = await action({ caseId: expiredCase, kind: "QUOTE_ACCEPTANCE", quoteVersionId: expiredQuote.version, expires: "2020-01-02T00:00:00Z" })
    expect((await command(alexSession, "PR-26-SVCEXP", expiredAction.id, "accept_quote", { accepted: true })).status).toBe("unavailable")

    const revokedCase = await insertCase("PR-26-SVCRVK")
    const revokedQuote = await quote({ caseId: revokedCase, quoteRef: "QT-26-SVCRVK" })
    const revokedAction = await action({ caseId: revokedCase, kind: "QUOTE_ACCEPTANCE", quoteVersionId: revokedQuote.version })
    await db.query("update public.customer_actions set status = 'REVOKED', revoked_at = now() where id = $1", [revokedAction.id])
    expect((await command(alexSession, "PR-26-SVCRVK", revokedAction.id, "accept_quote", { accepted: true })).status).toBe("unavailable")

    const replacedCase = await insertCase("PR-26-SVCREP")
    const replacedQuote = await quote({ caseId: replacedCase, quoteRef: "QT-26-SVCREP" })
    const replacedAction = await action({ caseId: replacedCase, kind: "QUOTE_ACCEPTANCE", quoteVersionId: replacedQuote.version })
    await db.query("update public.quote_versions set status = 'SUPERSEDED' where id = $1", [replacedQuote.version])
    await db.query("update public.quotes set status = 'SUPERSEDED' where id = $1", [replacedQuote.quoteId])
    expect((await command(alexSession, "PR-26-SVCREP", replacedAction.id, "accept_quote", { accepted: true })).status).toBe("unavailable")

    const taxCase = await insertCase("PR-26-SVCTAX")
    const taxQuote = await quote({ caseId: taxCase, quoteRef: "QT-26-SVCTAX", tax: "UNCONFIRMED" })
    const taxAction = await action({ caseId: taxCase, kind: "QUOTE_ACCEPTANCE", quoteVersionId: taxQuote.version })
    expect((await command(alexSession, "PR-26-SVCTAX", taxAction.id, "accept_quote", { accepted: true })).status).toBe("denied")
    expect(await count("select count(*)::int as n from public.quote_acceptances where quote_version_id = $1", [taxQuote.version])).toBe(0)

    const declineCase = await insertCase("PR-26-SVCDEC")
    const declineQuote = await quote({ caseId: declineCase, quoteRef: "QT-26-SVCDEC" })
    const declineAction = await action({ caseId: declineCase, kind: "QUOTE_ACCEPTANCE", quoteVersionId: declineQuote.version })
    expect((await command(alexSession, "PR-26-SVCDEC", declineAction.id, "decline_quote", { confirmed: true })).status).toBe("success")
    expect((await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCDEC"])).quote?.status).toBe("declined")
    expect(await count("select count(*)::int as n from public.quote_acceptances where quote_id = $1", [declineQuote.quoteId])).toBe(0)

    const closed = await insertCase("PR-26-SVCCLS")
    const closedQuote = await quote({ caseId: closed, quoteRef: "QT-26-SVCCLS" })
    const closedAction = await action({ caseId: closed, kind: "QUOTE_ACCEPTANCE", quoteVersionId: closedQuote.version })
    await db.query("update public.cases set status = 'CLOSED', work_stage = 'FINISHED', closed_at = now() where id = $1", [closed])
    expect((await command(alexSession, "PR-26-SVCCLS", closedAction.id, "accept_quote", { accepted: true })).status).toBe("unavailable")
    expect((await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCCLS"])).quote?.reference).toBe("QT-26-SVCCLS")
  })

  it("accepts each agreement once and completes only an eligible revocation for that authorisation", async () => {
    const caseId = await insertCase("PR-26-SVCAGR", alex, "UNDER_REVIEW", "MANAGED")
    const serviceVersion = await agreement(caseId, "SERVICE_AGREEMENT", "ProfileRelaunch service agreement")
    const serviceAction = await action({ caseId, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: serviceVersion })
    expect((await command(alexSession, "PR-26-SVCAGR", serviceAction.id, "accept_agreement", { accepted: true })).status).toBe("success")
    expect(await count("select count(*)::int as n from public.authorization_records where case_id = $1 and authorization_kind = 'SERVICE_AGREEMENT' and status = 'ACTIVE'", [caseId])).toBe(1)
    const replacement = await agreement(caseId, "SERVICE_AGREEMENT", "Replacement service agreement", alex, 2)
    const second = await action({ caseId, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: replacement })
    expect((await command(alexSession, "PR-26-SVCAGR", second.id, "accept_agreement", { accepted: true })).status).toBe("conflict")
    expect(await count("select count(*)::int as n from public.authorization_records where case_id = $1 and authorization_kind = 'SERVICE_AGREEMENT' and status = 'ACTIVE'", [caseId])).toBe(1)

    const declineCase = await insertCase("PR-26-SVCADN")
    const declineVersion = await agreement(declineCase, "SERVICE_AGREEMENT", "Declined service agreement")
    const declineAction = await action({ caseId: declineCase, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: declineVersion })
    expect((await command(alexSession, "PR-26-SVCADN", declineAction.id, "decline_agreement", { confirmed: true })).status).toBe("success")
    expect((await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCADN"])).serviceAgreement?.status).toBe("declined")

    const permissionCase = await insertCase("PR-26-SVCPRM", alex, "UNDER_REVIEW", "MANAGED")
    const permissionVersion = await agreement(permissionCase, "CASE_MANAGEMENT_PERMISSION", "Case management permission")
    const permissionAction = await action({ caseId: permissionCase, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: permissionVersion })
    expect((await command(alexSession, "PR-26-SVCPRM", permissionAction.id, "accept_agreement", { accepted: true })).status).toBe("success")
    const accepted = await rpc<ServiceView>("customer_portal_case_service_v1", [alexSession, "PR-26-SVCPRM"])
    expect(accepted.casePermission).toMatchObject({ status: "accepted", title: "Case management permission" })
    expect(accepted.casePermission?.acceptedAt).toBeTruthy()
    expect(accepted.actions).toEqual([])
    const authorizationId = (await rows<{ id: string }>("select id from public.authorization_records where case_id = $1 and status = 'ACTIVE'", [permissionCase]))[0].id
    const revocation = await action({ caseId: permissionCase, kind: "AUTHORIZATION_REVOCATION", authorizationId })
    expect((await command(samSession, "PR-26-SVCPRM", revocation.id, "revoke_authorization", { confirmed: true })).status).toBe("not_found")
    expect((await command(alexSession, "PR-26-SVCPRM", revocation.id, "revoke_authorization", { confirmed: true })).status).toBe("success")
    expect(await count("select count(*)::int as n from public.authorization_records where id = $1 and status = 'REVOKED'", [authorizationId])).toBe(1)
    const source = (await rows<{ source: string }>("select source from public.authorization_records where id = $1", [authorizationId]))[0].source
    expect(source).toBe("CUSTOMER_OTP")
    const eventSource = (await rows<{ source: string }>("select details->>'source' as source from public.authorization_events where authorization_id = $1 and event = 'AUTHORIZATION_REVOKED'", [authorizationId]))[0].source
    expect(eventSource).toBe("CUSTOMER_PORTAL")

    const staleCase = await insertCase("PR-26-SVCSTL", alex, "UNDER_REVIEW", "MANAGED")
    const staleVersion = await agreement(staleCase, "CASE_MANAGEMENT_PERMISSION", "Stale permission")
    const staleAccept = await action({ caseId: staleCase, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: staleVersion })
    expect((await command(alexSession, "PR-26-SVCSTL", staleAccept.id, "accept_agreement", { accepted: true })).status).toBe("success")
    const staleAuth = (await rows<{ id: string }>("select id from public.authorization_records where case_id = $1", [staleCase]))[0].id
    const staleRevoke = await action({ caseId: staleCase, kind: "AUTHORIZATION_REVOCATION", authorizationId: staleAuth })
    await db.query("update public.customer_actions set status = 'REVOKED', revoked_at = now() where id = $1", [staleRevoke.id])
    expect((await command(alexSession, "PR-26-SVCSTL", staleRevoke.id, "revoke_authorization", { confirmed: true })).status).toBe("unavailable")
    expect(await count("select count(*)::int as n from public.authorization_records where id = $1 and status = 'ACTIVE'", [staleAuth])).toBe(1)
  })

  it("keeps the new functions service-role only and the legacy command delegated", async () => {
    const publicFns = [
      "public.customer_portal_case_service_v1(text,text)",
      "public.customer_portal_service_command_v1(text,uuid,text,text,text,jsonb)",
    ]
    const privateFns = [
      "admin_private.customer_portal_action_selector_v1(uuid)",
      "admin_private.customer_commercial_apply_v1(uuid,uuid,uuid,text,text,jsonb,text,uuid,uuid,text)",
      "admin_private.customer_portal_quote_view_v1(uuid,uuid,text)",
      "admin_private.customer_portal_agreement_view_v1(uuid,uuid,text,text)",
      "admin_private.customer_portal_service_actions_v1(uuid,uuid,text)",
      "admin_private.customer_portal_google_access_view_v1(uuid,uuid,text)",
    ]
    const can = async (role: string, signature: string) =>
      (await rows<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, signature]))[0].ok
    for (const role of ["public", "anon", "authenticated"]) {
      for (const signature of [...publicFns, ...privateFns]) expect(await can(role, signature)).toBe(false)
    }
    for (const signature of publicFns) expect(await can("service_role", signature)).toBe(true)
    for (const signature of privateFns) expect(await can("service_role", signature)).toBe(false)
    expect((await rows<{ ok: boolean }>("select has_table_privilege('anon', 'public.quotes', 'SELECT') as ok"))[0].ok).toBe(false)
    const definition = (await rows<{ def: string }>("select pg_get_functiondef('admin_private.customer_action_command_core_v1(text,uuid,text,jsonb)'::regprocedure) as def"))[0].def
    expect(definition).toContain("customer_commercial_apply_v1")
    const wrapper = (await rows<{ def: string }>("select pg_get_functiondef('public.customer_action_command_v1(text,uuid,text,jsonb)'::regprocedure) as def"))[0].def
    expect(wrapper).toContain("customer_action_command_core_v1")
  })
})
