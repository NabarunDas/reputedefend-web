import { describe, expect, it } from "vitest"
import {
  CANONICAL_DEV,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
} from "./canonical-dev"
import { manifestFilenames, migrationChain } from "./manifest"
import {
  CANONICAL_DEV_HISTORY_ENVIRONMENT,
  LEGACY_DEV_HISTORY_ENVIRONMENT,
  LOCAL_REHEARSAL_HISTORY_ENVIRONMENT,
  PRODUCTION_HISTORY_ENVIRONMENT,
  logicalName,
  mayApplyMigrations,
  migrationVersion,
  validateMigrationHistory,
  type RemoteMigration,
} from "./history"

const repoFilenames = manifestFilenames()
const appliedChain = migrationChain.filter(entry => entry.appliedToDev)
const infrastructureRemote: RemoteMigration = {
  version: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  name: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name,
}
const infrastructureCandidate = `${DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version}_${DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name}.sql`
// This validator fixture models the complete applied repository chain (202
// versions, including the three foundation files). That is the correct remote
// history for a local rehearsal. Current canonical DEV
// (profilerelaunch-clean-dev / zxrpyhqjlkkyjphctiam) also contains those 202
// applied repository versions plus the separate DEV-only infrastructure row
// 20261223232003, which is not in this synthetic chain. Historical
// profilerelaunch-dev omitted three foundation ledger rows (issue #190); that
// is not the current canonical DEV database. pendingMigrations() contains
// 20270101180000_sequence_function_privilege_hardening_v1.sql, which is not
// in this synthetic applied chain.
// 20261226220000 and 20261226230000 are recorded as applied and must not be
// replayed. 20261226200000 is applied and must not be replayed. 20261226180000 is
// applied and must not be replayed. Production remains at SEC-08 and is NOT
// represented by this synthetic ledger.
const healthyRemote: RemoteMigration[] = appliedChain.map(entry => ({
  version: entry.version,
  name: logicalName(entry.filename),
}))

function codes(result: ReturnType<typeof validateMigrationHistory>): string[] {
  return result.findings.map(finding => finding.code)
}

describe("the migration history validator", () => {
  it("reports a clean chain when the repository, manifest and remote history agree", () => {
    const result = validateMigrationHistory({ repoFilenames, remote: healthyRemote })
    expect(result.status).toBe("clean")
    expect(result.findings).toEqual([])
    expect(result.compared).toBe(appliedChain.length)
    expect(mayApplyMigrations(result)).toBe(true)
  })

  it("keeps synthetic remote history aligned through the observed DEV head", () => {
    const pending = migrationChain.filter(entry => !entry.appliedToDev)
    expect(pending.map(entry => entry.version)).toEqual(["20270101180000"])
    expect(healthyRemote.at(-1)).toEqual({
      version: "20261231230000",
      name: "telloya_customer_email_copy_draft_v1",
    })
    const appliedPredecessor = healthyRemote.slice(0, -3)
    expect(appliedPredecessor.at(-1)).toEqual({
      version: "20261228140000",
      name: "customer_portal_evidence_message_status_v1",
    })
    const previousTail = appliedPredecessor.slice(0, -9)
    expect(previousTail.slice(-48).map(entry => entry.version)).toEqual([
      "20261207010000",
      "20261207120000",
      "20261207180000",
      "20261208120000",
      "20261208150000",
      "20261208180000",
      "20261208210000",
      "20261209140000",
      "20261209160000",
      "20261210120000",
      "20261210140000",
      "20261211160000",
      "20261211210000",
      "20261212150000",
      "20261212230000",
      "20261213000000",
      "20261213210000",
      "20261214000000",
      "20261214120000",
      "20261218230000",
      "20261219180000",
      "20261220120000",
      "20261220180000",
      "20261220190000",
      "20261220200000",
      "20261220210000",
      "20261221120000",
      "20261221140000",
      "20261221180000",
      "20261222120000",
      "20261222180000",
      "20261222210000",
      "20261223120000",
      "20261223140000",
      "20261223180000",
      "20261223200000",
      "20261223210000",
      "20261224120000",
      "20261224180000",
      "20261224200000",
      "20261225120000",
      "20261225140000",
      "20261225160000",
      "20261225180000",
      "20261225200000",
      "20261225220000",
      "20261225240000",
      "20261226010000",
    ])
    const priorApplied = previousTail.slice(0, -48)
    expect(previousTail.at(-1)).toEqual({
      version: "20261226010000",
      name: "telloya_usage_seconds_metering_v1",
    })
    expect(previousTail.at(-2)).toEqual({
      version: "20261225240000",
      name: "telloya_managed_activation_journey_v1",
    })
    expect(previousTail.at(-3)).toEqual({
      version: "20261225220000",
      name: "telloya_managed_routing_progress_v1",
    })
    expect(previousTail.at(-4)).toEqual({
      version: "20261225200000",
      name: "telloya_managed_routing_journey_v1",
    })
    expect(previousTail.at(-5)).toEqual({
      version: "20261225180000",
      name: "telloya_managed_routing_provider_verify_v1",
    })
    expect(previousTail.at(-6)).toEqual({
      version: "20261225160000",
      name: "telloya_managed_routing_admission_bind_v1",
    })
    expect(previousTail.at(-7)).toEqual({
      version: "20261225140000",
      name: "telloya_managed_routing_settlement_v1",
    })
    expect(previousTail.at(-8)).toEqual({
      version: "20261225120000",
      name: "telloya_managed_routing_admit_v1",
    })
    expect(previousTail.at(-9)).toEqual({
      version: "20261224200000",
      name: "telloya_service_lifecycle_v1",
    })
    expect(previousTail.at(-10)).toEqual({
      version: "20261224180000",
      name: "telloya_e2e_remediation_v1",
    })
    expect(previousTail.at(-11)).toEqual({
      version: "20261224120000",
      name: "telloya_operational_inbound_caller_v1",
    })
    expect(previousTail.at(-12)).toEqual({
      version: "20261223210000",
      name: "telloya_activation_lifecycle_v1",
    })
    expect(previousTail.at(-13)).toEqual({
      version: "20261223200000",
      name: "telloya_operational_e2e_v1",
    })
    expect(previousTail.at(-14)).toEqual({
      version: "20261223180000",
      name: "telloya_receptionist_reapproval_v1",
    })
    expect(previousTail.at(-15)).toEqual({
      version: "20261223140000",
      name: "telloya_customer_journey_polish_v1",
    })
    expect(previousTail.at(-16)).toEqual({
      version: "20261223120000",
      name: "telloya_setup_activation_readiness_v1",
    })
    expect(previousTail.at(-17)).toEqual({
      version: "20261222210000",
      name: "telloya_dev_test_number_release_v1",
    })
    expect(previousTail.at(-18)).toEqual({
      version: "20261222180000",
      name: "telloya_mbn_provisioning_progress_v1",
    })
    expect(previousTail.at(-19)).toEqual({
      version: "20261222120000",
      name: "telloya_setup_defect_remediation_v1",
    })
    expect(previousTail.at(-20)).toEqual({
      version: "20261221180000",
      name: "telloya_post_payment_setup_v1",
    })
    expect(previousTail.at(-21)).toEqual({
      version: "20261221140000",
      name: "telloya_payment_prepare_managed_number_v1",
    })
    expect(previousTail.at(-22)).toEqual({
      version: "20261221120000",
      name: "telloya_issued_offer_revision_v1",
    })
    expect(previousTail.at(-23)).toEqual({
      version: "20261220210000",
      name: "telloya_connection_agreement_v1",
    })
    expect(previousTail.at(-24)).toEqual({
      version: "20261220200000",
      name: "customer_offer_eligibility_managed_number_v1",
    })
    expect(previousTail.at(-25)).toEqual({
      version: "20261220190000",
      name: "telloya_offer_mail_managed_number_v1",
    })
    expect(previousTail.at(-26)).toEqual({
      version: "20261220180000",
      name: "telloya_prepare_offer_managed_number_v1",
    })
    expect(previousTail.at(-27)).toEqual({
      version: "20261220120000",
      name: "telloya_offer_email_managed_number_v1",
    })
    expect(previousTail.at(-28)).toEqual({
      version: "20261219180000",
      name: "telloya_enquiry_connection_preference_v1",
    })
    expect(previousTail.at(-29)).toEqual({
      version: "20261218230000",
      name: "telloya_managed_business_number_v1",
    })
    expect(previousTail.at(-30)).toEqual({
      version: "20261214120000",
      name: "commercial_subscription_lifecycle_reads_v1",
    })
    expect(previousTail.at(-31)).toEqual({
      version: "20261214000000",
      name: "telloya_setup_handover_projection_v1",
    })
    expect(previousTail.at(-32)).toEqual({
      version: "20261213210000",
      name: "telloya_operational_mvp_v1",
    })
    expect(previousTail.at(-33)).toEqual({
      version: "20261213000000",
      name: "telloya_connection_preparation_contract_v1",
    })
    expect(previousTail.at(-34)).toEqual({
      version: "20261212230000",
      name: "telloya_connection_preparation_form_v1",
    })
    expect(previousTail.at(-35)).toEqual({
      version: "20261212150000",
      name: "telloya_activation_readiness_v1",
    })
    expect(previousTail.at(-36)).toEqual({
      version: "20261211210000",
      name: "telloya_operational_admission_v1",
    })
    expect(previousTail.at(-37)).toEqual({
      version: "20261211160000",
      name: "telloya_completed_call_metering_v1",
    })
    expect(previousTail.at(-38)).toEqual({
      version: "20261210140000",
      name: "telloya_test_notice_presentation_v1",
    })
    expect(previousTail.at(-39)).toEqual({
      version: "20261210120000",
      name: "telloya_operational_rpc_names_v1",
    })
    expect(previousTail.at(-40)).toEqual({
      version: "20261209160000",
      name: "telloya_voice_operations_v1",
    })
    expect(previousTail.at(-41)).toEqual({
      version: "20261209140000",
      name: "telloya_customer_experience_v1",
    })
    expect(previousTail.at(-42)).toEqual({
      version: "20261208210000",
      name: "telloya_connection_readiness_v1",
    })
    expect(previousTail.at(-43)).toEqual({
      version: "20261208180000",
      name: "telloya_customer_demonstration_v1",
    })
    expect(previousTail.at(-44)).toEqual({
      version: "20261208150000",
      name: "telloya_completed_test_restore_v1",
    })
    expect(previousTail.at(-45)).toEqual({
      version: "20261208120000",
      name: "telloya_unconnected_test_recovery_v1",
    })
    expect(previousTail.at(-46)).toEqual({
      version: "20261207180000",
      name: "telloya_allocation_projection_lifecycle_v1",
    })
    expect(previousTail.at(-47)).toEqual({
      version: "20261207120000",
      name: "telloya_setup_handover_v1",
    })
    expect(previousTail.at(-48)).toEqual({
      version: "20261207010000",
      name: "commercial_quantity_trigger_definer_v1",
    })
    expect(priorApplied.at(-1)).toEqual({
      version: "20261205010000",
      name: "telloya_operational_call_integration_v1",
    })
    expect(priorApplied.at(-2)).toEqual({
      version: "20261204200000",
      name: "commercial_setup_preference_review_v1",
    })
    expect(priorApplied.at(-3)).toEqual({
      version: "20261203200000",
      name: "commercial_setup_assistance_consultation_v1",
    })
    expect(priorApplied.at(-4)).toEqual({
      version: "20261203180000",
      name: "customer_portal_commercial_receipt_document_v1",
    })
    expect(priorApplied.at(-5)).toEqual({
      version: "20261203120000",
      name: "customer_portal_setup_handover_plan_v1",
    })
    expect(priorApplied.at(-6)).toEqual({
      version: "20261203010000",
      name: "customer_setup_questionnaire_v1",
    })
    expect(priorApplied.at(-7)).toEqual({
      version: "20261202200000",
      name: "telloya_commercial_payment_confirmation_v1",
    })
    expect(priorApplied.at(-8)).toEqual({
      version: "20261202180000",
      name: "telloya_offer_commercial_eligibility_v1",
    })
    expect(priorApplied.at(-9)).toEqual({
      version: "20261201220000",
      name: "customer_portal_telloya_workspace_reads_v1",
    })
    expect(priorApplied.at(-10)).toEqual({
      version: "20261201120000",
      name: "telloya_offer_premium_email_v2",
    })
    expect(priorApplied.at(-11)).toEqual({
      version: "20261130150000",
      name: "telloya_offer_immediate_dispatch_v1",
    })
    expect(priorApplied.at(-12)).toEqual({
      version: "20261130140000",
      name: "telloya_r9_15_offer_after_demo_v1",
    })
    expect(priorApplied.at(-13)).toEqual({
      version: "20261128140000",
      name: "telloya_commercial_checkout_country_eligibility_v1",
    })
    expect(priorApplied.at(-14)).toEqual({
      version: "20261128130000",
      name: "telloya_inbound_admission_usage_ingest_v1",
    })
    expect(priorApplied.at(-15)).toEqual({
      version: "20261128120000",
      name: "commercial_recurring_billing_v1",
    })
    expect(priorApplied.at(-16)).toEqual({
      version: "20261113120000",
      name: "telloya_offer_mail_test_allowlist_v1",
    })
    expect(priorApplied.at(-17)).toEqual({
      version: "20261112223000",
      name: "telloya_approve_send_offer_v1",
    })
    expect(priorApplied.at(-18)).toEqual({
      version: "20261112210000",
      name: "telloya_offer_draft_v1",
    })
    expect(priorApplied.at(-19)).toEqual({
      version: "20261112180000",
      name: "telloya_sales_context_v1",
    })
    expect(priorApplied.at(-20)).toEqual({
      version: "20261112120000",
      name: "telloya_admin_journey_v1",
    })
    expect(priorApplied.at(-21)).toEqual({
      version: "20261111130000",
      name: "telloya_marketing_enquiry_retention_v1",
    })
    expect(priorApplied.at(-22)).toEqual({
      version: "20261110170000",
      name: "telloya_enquiry_receptionist_questions_v1",
    })
    expect(priorApplied.at(-23)).toEqual({
      version: "20261107120000",
      name: "telloya_inbound_admission_reservation_v1",
    })
    expect(priorApplied.at(-24)).toEqual({
      version: "20261107110000",
      name: "telloya_subscription_usage_ledger_v1",
    })
    expect(priorApplied.at(-25)).toEqual({
      version: "20261106200000",
      name: "admin_commercial_initiate_agent_test_call_v1",
    })
    expect(priorApplied.at(-26)).toEqual({
      version: "20261106140000",
      name: "telloya_standard_location_cap_v1",
    })
    expect(priorApplied.at(-27)).toEqual({
      version: "20261106120000",
      name: "admin_commercial_verify_agent_test_call_v1",
    })
    expect(priorApplied.at(-28)).toEqual({
      version: "20261106003939",
      name: "admin_commercial_record_forwarding_instructions_v1",
    })
    expect(priorApplied.at(-29)).toEqual({
      version: "20261105200000",
      name: "admin_commercial_record_number_allocation_v1",
    })
    expect(priorApplied.at(-30)).toEqual({
      version: "20261105190000",
      name: "telloya_guard_addon_v1",
    })
    expect(priorApplied.at(-31)).toEqual({
      version: "20261105180000",
      name: "telloya_tier_catalogue_v1",
    })
    expect(priorApplied.at(-32)).toEqual({
      version: "20261105172055",
      name: "admin_commercial_confirm_ai_configuration_v1",
    })
    expect(priorApplied.at(-33)).toEqual({
      version: "20261105144256",
      name: "admin_commercial_confirm_preferences_v1",
    })
    expect(priorApplied.at(-34)).toEqual({
      version: "20261105130000",
      name: "admin_commercial_begin_setup_v1",
    })
    expect(priorApplied.at(-35)).toEqual({
      version: "20261105120000",
      name: "telloya_voice_persistence_v1",
    })
    expect(priorApplied.at(-36)).toEqual({
      version: "20261104220000",
      name: "customer_commercial_setup_handover_v1",
    })
    expect(healthyRemote.some(row => row.version === "20261015230000" && row.name === "dev_stripe_one_shot_v1")).toBe(true)
    const result = validateMigrationHistory({ repoFilenames, remote: healthyRemote })
    expect(result.status).toBe("clean")
    expect(codes(result)).toEqual([])
    expect(mayApplyMigrations(result)).toBe(true)
  })

  it("treats a ledger that stops at SEC-03 as missing the applied DEV SEC-08 migration", () => {
    const stopped = healthyRemote.filter(row => row.version <= "20261013153000")
    expect(stopped.at(-1)).toEqual({
      version: "20261013153000",
      name: "public_request_rate_limit_v1",
    })
    const result = validateMigrationHistory({ repoFilenames, remote: stopped })
    expect(codes(result)).toContain("applied_not_in_remote")
    expect(result.status).toBe("diverged")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the DEV send-email claim after the filename was aligned", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261021132018_dev_send_email_claim_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the gross-price migration after the filename was aligned", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261021214813_gross_customer_price_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the customer invitation dispatch now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261102110000_customer_invitation_dispatch_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the customer products projection now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261101200000_customer_portal_products_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the invited mailbox OTP migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261101190000_customer_invited_mailbox_otp_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the admin commercial onboarding migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261101180000_admin_commercial_onboarding_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the commercial foundation migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261101170000_commercial_foundation_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the idle-timeout migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261031160000_customer_portal_idle_timeout_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the case-reference migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261031150000_customer_case_reference_subjects_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the Guided pack dispatch and customer outcome migrations now that DEV has received them", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: [
        "20261031120000_guided_pack_ready_dispatch_v1.sql",
        "20261031140000_guided_customer_outcome_v1.sql",
      ],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the guided pack stage and assessment basis migrations now that DEV has received them", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: [
        "20261030120000_guided_pack_stage_sync_v1.sql",
        "20261030130000_guided_assessment_pack_basis_v1.sql",
        "20261030200000_guided_payment_request_after_acceptance_v1.sql",
      ],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the develop mail dispatch migrations now that DEV has received them", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261029000000_dev_mail_dispatch_v1.sql", "20261029010000_dev_mail_shared_dispatch_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the context volatility migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261028223000_admin_pack_mail_context_volatile_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the draft-role migration now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261028200000_admin_pack_draft_role_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay Guided pack publication now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261028160000_guided_pack_publish_visibility_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the Guided post-payment handover now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261028120000_guided_postpayment_handover_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay billing documents now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261027120000_billing_documents_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the preliminary evidence migration after the filename was aligned", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261021155147_communication_access_preliminary_evidence_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay a DEV-HISTORY-01 statement that DEV has already applied", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261019163645_admin_journey_05_assessment_dev_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay SEC-08 now that DEV has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261014170000_evidence_content_sha256_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the UX-10H Guard migration now that dev has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261004000625_customer_portal_relaunch_guard_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the UX-10G payments migration now that dev has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261003224746_customer_portal_payments_receipts_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the UX-3 projection now that dev has received it", () => {
    // The remote ledger assigned 20261002194215 rather than the version the
    // local CLI generated, so the file was renamed to match. Offering it again
    // must read as a replay of an applied migration, not as a new change.
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261002194215_admin_case_flow_batch_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("fails closed when remote history was never collected", () => {
    const result = validateMigrationHistory({ repoFilenames, remote: null })
    expect(result.status).toBe("blocked")
    expect(codes(result)).toContain("remote_history_unavailable")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("fails closed when remote history cannot be read as versions and names", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: [{ version: "not-a-version", name: "" } as RemoteMigration],
    })
    expect(result.status).toBe("blocked")
    expect(codes(result)).toContain("remote_history_malformed")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("detects an applied migration that is missing from remote history", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote.filter(row => row.version !== "20261001141218"),
    })
    expect(codes(result)).toContain("applied_not_in_remote")
    expect(result.status).toBe("diverged")
  })

  it("detects a remote migration the repository does not provide", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: [...healthyRemote, { version: "20261002090000", name: "applied_out_of_band_v1" }],
    })
    expect(codes(result)).toContain("remote_not_in_repo")
  })

  it("detects a duplicated logical migration in remote history", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: [...healthyRemote, { version: "20261002090000", name: "google_integration_readiness_v1" }],
    })
    expect(codes(result)).toContain("duplicate_logical_migration")
  })

  it("detects the same migration name applied under a different version", () => {
    const drifted = healthyRemote.map(row =>
      row.version === "20261001175315" ? { version: "20261001153235", name: row.name } : row,
    )
    const result = validateMigrationHistory({ repoFilenames, remote: drifted })
    expect(codes(result)).toContain("version_drift")
  })

  it("detects an applied migration that has been renamed in the repository", () => {
    const renamed = repoFilenames.map(name =>
      name === "20261001175315_google_integration_readiness_v1.sql"
        ? "20261001175315_google_integration_readiness_v2.sql"
        : name,
    )
    const result = validateMigrationHistory({ repoFilenames: renamed, remote: healthyRemote })
    expect(codes(result)).toContain("applied_migration_renamed")
  })

  it("detects an applied migration file that has been deleted", () => {
    const result = validateMigrationHistory({
      repoFilenames: repoFilenames.filter(name => !name.startsWith("20261001141218")),
      remote: healthyRemote,
    })
    expect(codes(result)).toContain("applied_file_missing")
  })

  it("detects a repository migration the manifest does not describe", () => {
    const result = validateMigrationHistory({
      repoFilenames: [...repoFilenames, "20261002090000_untracked_change_v1.sql"],
      remote: healthyRemote,
    })
    expect(codes(result)).toContain("repo_file_unmanifested")
  })

  it("detects remote history applied in a different order from the manifest", () => {
    const reordered = [...healthyRemote]
    const last = reordered.pop() as RemoteMigration
    reordered.splice(2, 0, last)
    const result = validateMigrationHistory({ repoFilenames, remote: reordered })
    expect(codes(result)).toContain("order_divergence")
  })

  it("refuses an attempt to replay a migration that is already applied", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261001175315_google_integration_readiness_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to treat a foundation migration as a new additive change", () => {
    // Offering a foundation migration as something to apply is how a live
    // schema gets recreated. It is reported as a foundation mistake as well as
    // a replay, because the two call for different conversations.
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20260915120000_core_data_foundation_v1.sql"],
    })
    expect(codes(result)).toContain("foundation_treated_as_new")
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the UX-10I migration now that dev has received it", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261004080853_customer_portal_messages_account_v1.sql"],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay Step 10B and the prior observed DEV head", () => {
    const pending = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261019183000_admin_journey_10b_record_outcome_v1.sql"],
    })
    expect(codes(pending)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(pending)).toBe(false)
    const historical = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261019163645_admin_journey_05_assessment_dev_v1.sql"],
    })
    expect(codes(historical)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(historical)).toBe(false)
    const outcome = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql"],
    })
    expect(codes(outcome)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(outcome)).toBe(false)
  })

  it("permits a genuinely new migration once the chain is confirmed", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: ["20261002090000_future_additive_change_v1.sql"],
    })
    expect(result.status).toBe("clean")
    expect(mayApplyMigrations(result)).toBe(true)
  })

  it("derives a version and a logical name from a filename", () => {
    expect(migrationVersion("20261001175315_google_integration_readiness_v1.sql")).toBe("20261001175315")
    expect(logicalName("20261001175315_google_integration_readiness_v1.sql")).toBe("google_integration_readiness_v1")
  })
})

function withInfrastructure(remote: readonly RemoteMigration[], extra: RemoteMigration = infrastructureRemote): RemoteMigration[] {
  return [...remote, extra].sort((left, right) => left.version.localeCompare(right.version))
}

describe("canonical DEV infrastructure ledger recognition", () => {
  it("accepts the 203-entry canonical DEV ledger when the extra row is the authorised infrastructure entry", () => {
    const remote = withInfrastructure(healthyRemote)
    expect(remote).toHaveLength(203)
    expect(remote.filter(row => row.version === infrastructureRemote.version)).toEqual([infrastructureRemote])
    const result = validateMigrationHistory({
      repoFilenames,
      remote,
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(CANONICAL_DEV_HISTORY_ENVIRONMENT.projectRef).toBe("zxrpyhqjlkkyjphctiam")
    expect(CANONICAL_DEV.projectRef).toBe("zxrpyhqjlkkyjphctiam")
    expect(result.status).toBe("clean")
    expect(result.findings).toEqual([])
    expect(mayApplyMigrations(result)).toBe(true)
  })

  it("keeps the applied repository chain valid for a local rehearsal", () => {
    expect(healthyRemote).toHaveLength(202)
    expect(healthyRemote.some(row => row.version === infrastructureRemote.version)).toBe(false)
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      environment: LOCAL_REHEARSAL_HISTORY_ENVIRONMENT,
    })
    expect(result.status).toBe("clean")
    expect(result.findings).toEqual([])
    expect(mayApplyMigrations(result)).toBe(true)
  })

  it("rejects an unexpected remote migration even on canonical DEV", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote, { version: "20261002090000", name: "applied_out_of_band_v1" }),
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(result.status).toBe("diverged")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("rejects an authorised-looking row with the wrong name", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote, { version: infrastructureRemote.version, name: "unrelated_extension_install" }),
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("rejects an authorised-looking row with the wrong version", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote, { version: "20261223232004", name: infrastructureRemote.name }),
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("rejects a duplicated authorised infrastructure entry", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: [...withInfrastructure(healthyRemote), infrastructureRemote],
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("duplicate_logical_migration")
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the infrastructure entry on canonical DEV", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote),
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
      candidates: [infrastructureCandidate],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses to replay the infrastructure entry during a local rehearsal", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      environment: LOCAL_REHEARSAL_HISTORY_ENVIRONMENT,
      candidates: [infrastructureCandidate],
    })
    expect(codes(result)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("does not grant the DEV-only exception to Production", () => {
    expect(PRODUCTION_HISTORY_ENVIRONMENT.projectRef).toBe(HISTORICAL_PRODUCTION_HEAD.projectRef)
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote),
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(result.findings.some(finding => finding.version === infrastructureRemote.version && finding.name === infrastructureRemote.name)).toBe(true)
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("does not grant the DEV-only exception to legacy DEV", () => {
    expect(LEGACY_DEV_HISTORY_ENVIRONMENT.projectRef).toBe(LEGACY_DEV.projectRef)
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote),
      environment: LEGACY_DEV_HISTORY_ENVIRONMENT,
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("does not grant the exception when canonical_dev is claimed with the wrong project ref", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote),
      environment: { kind: "canonical_dev", projectRef: LEGACY_DEV.projectRef },
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("does not grant a generic unknown-remote exception when the environment is omitted", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: withInfrastructure(healthyRemote),
    })
    expect(codes(result)).toContain("remote_not_in_repo")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("recognises the Production-specific country-match row only on Production", () => {
    const overlay: RemoteMigration = {
      version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
      name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    }
    const withOverlay = [...healthyRemote, overlay]
    const onProduction = validateMigrationHistory({
      repoFilenames,
      remote: withOverlay,
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
    })
    expect(onProduction.findings.some(finding =>
      finding.code === "remote_not_in_repo" && finding.version === overlay.version
    )).toBe(false)
    expect(onProduction.findings.some(finding => finding.code === "production_apply_not_authorised")).toBe(true)
    expect(onProduction.status).toBe("diverged")
    expect(mayApplyMigrations(onProduction)).toBe(false)

    const onDev = validateMigrationHistory({
      repoFilenames,
      remote: withOverlay,
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(onDev.findings.some(finding =>
      finding.code === "remote_not_in_repo" && finding.version === overlay.version
    )).toBe(true)

    const replay = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      candidates: [`${overlay.version}_${overlay.name}.sql`],
    })
    expect(codes(replay)).toContain("replay_of_applied_migration")
    expect(mayApplyMigrations(replay)).toBe(false)
  })

  it("keeps a 42-row Production transcription fail-closed on the DEV-chain validator", () => {
    const productionRemote = migrationChain
      .filter(entry => entry.version <= HISTORICAL_PRODUCTION_HEAD.version)
      .map(entry => ({ version: entry.version, name: logicalName(entry.filename) }))
    productionRemote.push({
      version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
      name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    })
    const result = validateMigrationHistory({
      repoFilenames,
      remote: productionRemote,
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
    })
    expect(result.status).toBe("diverged")
    expect(codes(result)).toContain("applied_not_in_remote")
    expect(codes(result)).toContain("production_apply_not_authorised")
    expect(result.findings.some(finding =>
      finding.code === "remote_not_in_repo" && finding.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version
    )).toBe(false)
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("does not authorise a Production apply from a complete DEV ledger plus the overlay", () => {
    const overlay: RemoteMigration = {
      version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
      name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    }
    const result = validateMigrationHistory({
      repoFilenames,
      remote: [...healthyRemote, overlay],
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
      candidates: ["20261017120000_paid_service_acceptance_prod_v1.sql"],
    })
    expect(result.environmentKind).toBe("production")
    expect(result.status).toBe("diverged")
    expect(codes(result)).toContain("production_apply_not_authorised")
    expect(mayApplyMigrations(result)).toBe(false)
  })

  it("refuses a Production project ref even when the history kind claims canonical_dev", () => {
    const result = validateMigrationHistory({
      repoFilenames,
      remote: healthyRemote,
      environment: { kind: "canonical_dev", projectRef: HISTORICAL_PRODUCTION_HEAD.projectRef },
      candidates: ["20261017120000_paid_service_acceptance_prod_v1.sql"],
    })
    expect(result.environmentKind).toBe("canonical_dev")
    expect(result.status).toBe("diverged")
    expect(codes(result)).toContain("production_apply_not_authorised")
    expect(mayApplyMigrations(result)).toBe(false)
  })
})
