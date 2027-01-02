/**
 * Repository migration chain, in the order a rebuild applies it.
 *
 * Current verified state (2027-01-02): canonical DEV is
 * profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam). 207 repository
 * migration versions are applied there through 20270102160000.
 * The repository chain has 207 versions and ends at 20270102160000.
 * pendingMigrations() is empty.
 * Hosted ledger is 208 entries / 207 applied.
 * 20270102160000_customer_guard_subscription_authority_current_v1.sql is applied
 * once. Never replay 20270102160000. Do not apply it to Production.
 * 20270102140000_customer_payment_retry_authority_current_v1.sql is applied
 * once. Never replay 20270102140000. Do not apply it to Production.
 * 20270102120000_customer_evidence_begin_receipt_current_v1.sql is applied
 * once. Never replay 20270102120000. Do not apply it to Production.
 * 20270101200000_monitoring_preserve_customer_identity_v1.sql is applied
 * once. Never replay 20270101200000. Do not apply it to Production.
 * 20270101180000_sequence_function_privilege_hardening_v1.sql is applied
 * once. Never replay 20270101180000. Do not apply it to Production.
 * 20261231230000_telloya_customer_email_copy_draft_v1.sql is applied
 * once. Never replay 20261231230000. Do not apply it to Production.
 * 20261231120000_telloya_enquiry_review_historical_access_v1.sql is applied
 * once. Never replay 20261231120000. Do not apply it to Production.
 * Never replay 20261230120000. Do not apply it to Production.
 * Never replay 20261228140000. Do not apply it to Production.
 * Never replay 20261228120000. Do not apply it to Production.
 * Never replay 20261227160000. Never replay 20261227140000. Never replay 20261227120000. 20261226220000 and 20261226230000 are
 * recorded as applied. Do not replay them. Do not apply them to Production.
 * Hosted ledger count is 208 because of a
 * separate DEV-only infrastructure entry, recorded in
 * apps/admin/lib/recovery/canonical-dev.ts, not here.
 * profilerelaunch-dev (rmzozuiamjcclvtgutgd) is a legacy DEV project and is
 * not the current target of the three develop Preview applications.
 *
 * `appliedToDev` records files whose statements are already in the canonical
 * DEV ledger. Historical comments below that name profilerelaunch-dev or
 * earlier heads are provenance, not the active gate.
 * DEV-HISTORY-01 records the seven versions after `20261015230000` as already
 * applied, so the observed DEV ledger head is `20261019163645`. That is not
 * an instruction to replay those statements, and it does not authorise
 * Production. Production and AWS ApprovedMigrationHead stay at
 * `20261014170000`. Step 10B `20261019183000` and Step 12A `20261019235000` are applied
 * to DEV only. Both remain unapplied to Production. ADMIN-JOURNEY-E2E-02
 * `20261020120000` was applied to DEV only on 20 October 2026 and is not
 * applied to Production. Do not replay it. ADMIN-JOURNEY-E2E-03
 * `20261020150000` was independently applied to DEV on 20 October 2026;
 * it is not applied to Production. Do not replay. ADMIN-JOURNEY-E2E-04
 * `20261020210000` was independently applied to DEV on 20 October 2026.
 * Generated ledger version `20261020122920` was aligned to canonical
 * `20261020210000`. It is not applied to Production. Do not replay.
 * `20261021132018` dev_send_email_claim_v1 was applied to DEV only. The
 * Supabase runner recorded that version, and the repository filename was
 * aligned to it. The SQL was not replayed and it is not applied to
 * Production. `20261021155147` communication_access_preliminary_evidence_v1
 * was applied to DEV once. The repository filename was aligned to that
 * ledger version. The SQL was not replayed and it is not applied to
 * Production. `20261021214813` gross_customer_price_v1 was applied to DEV.
 * The repository filename was aligned to that ledger version. The SQL was
 * not replayed and it is not applied to Production. See
 * `docs/admin/dev-history-01.md`, `docs/admin/admin-journey-12a.md`,
 * `docs/admin/admin-journey-e2e-02.md`,
 * `docs/admin/admin-journey-e2e-03.md` and
 * `docs/admin/admin-journey-e2e-04.md`.
 *
 * This manifest never contains migration SQL. It records the facts a recovery
 * operator needs when a database has to be rebuilt or compared against remote
 * migration history, and it is the input to the history validator and to every
 * rehearsal in this module.
 */

/**
 * `foundation` migrations establish schema that later work depends on and
 * cannot be reordered. `additive` migrations extend an already-running
 * database and must remain forward-only.
 */
export type MigrationKind = "foundation" | "additive"

export type MigrationEntry = {
  /** Supabase migration version: the timestamp prefix of the filename. */
  version: string
  filename: string
  /** Logical delivery step, matching docs/admin/progress.md. */
  step: string
  kind: MigrationKind
  /** True once the migration exists in remote history on canonical DEV profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam). */
  appliedToDev: boolean
  /** True when the migration performs DML outside a function body. */
  containsDataChange: boolean
  /**
   * Always false for an applied migration. Replaying a foundation migration
   * recreates tables; replaying an additive one re-runs its seed DML.
   */
  safeToReplay: false
  /** What a rehearsal should check to prove this migration landed. */
  verification: { category: string; probe: string }
}

export const migrationChain: readonly MigrationEntry[] = [
  {
    version: "20260915120000",
    filename: "20260915120000_core_data_foundation_v1.sql",
    step: "Marketing core data foundation",
    kind: "foundation",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "core records", probe: "public.customers" },
  },
  {
    version: "20260915193000",
    filename: "20260915193000_case_intake_transaction_v1.sql",
    step: "Marketing transactional case intake",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "intake idempotency", probe: "public.create_case_intake_v1" },
  },
  {
    version: "20260916000000",
    filename: "20260916000000_relaunch_guard_data_foundation_v1.sql",
    step: "Relaunch Guard intake foundation",
    kind: "foundation",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "monitoring intake", probe: "public.monitoring_requests" },
  },
  {
    version: "20260917080553",
    filename: "20260917080553_single_admin_auth_v1.sql",
    step: "Step 3 single admin account and email OTP",
    kind: "foundation",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "admin identity singleton", probe: "public.admin_identity" },
  },
  {
    version: "20260917160740",
    filename: "20260917160740_admin_audit_foundation_v1.sql",
    step: "Step 4 authorisation and audit foundation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "audit trail", probe: "public.admin_audit_events" },
  },
  {
    version: "20260917183422",
    filename: "20260917183422_admin_client_workspace_v1.sql",
    step: "Step 5 shared records and client workspace",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "verified relationships", probe: "public.business_memberships" },
  },
  {
    version: "20260917185905",
    filename: "20260917185905_admin_enquiry_triage_v1.sql",
    step: "Step 6 persistent enquiries and triage",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "enquiry intake", probe: "public.enquiries" },
  },
  {
    version: "20260918083220",
    filename: "20260918083220_admin_case_workflows_v1.sql",
    step: "Step 7 workflow engine, tasks and cases",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "case workflow", probe: "public.case_tasks" },
  },
  {
    version: "20260918143424",
    filename: "20260918143424_admin_evidence_foundation_v1.sql",
    step: "Step 8 evidence storage foundation",
    kind: "foundation",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "evidence storage metadata", probe: "public.case_document_versions" },
  },
  {
    version: "20260918153627",
    filename: "20260918153627_admin_evidence_workspace_v1.sql",
    step: "Step 8 evidence review workspace",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "evidence review", probe: "public.admin_evidence_review_v1" },
  },
  {
    version: "20260918163150",
    filename: "20260918163150_admin_prepared_packs_v1.sql",
    step: "Step 8 prepared packs",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "prepared packs", probe: "public.case_prepared_pack_items" },
  },
  {
    version: "20260928094817",
    filename: "20260928094817_admin_customer_actions_v1.sql",
    step: "Step 9A agreements and customer actions",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer actions", probe: "public.customer_actions" },
  },
  {
    version: "20260928175738",
    filename: "20260928175738_customer_case_pack_access_v1.sql",
    step: "Step 9B1 customer pack access",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "pack publication", probe: "admin_private.customer_pack_access_receipts" },
  },
  {
    version: "20260929150057",
    filename: "20260929150057_customer_evidence_upload_v1.sql",
    step: "Step 9B2 customer evidence upload",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "upload idempotency", probe: "admin_private.customer_evidence_upload_receipts" },
  },
  {
    version: "20260929183214",
    filename: "20260929183214_jobs_outbox_operational_health_v1.sql",
    step: "Step 10 jobs, outbox and operational health",
    kind: "foundation",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "transactional outbox", probe: "admin_private.job_outbox" },
  },
  {
    version: "20260929210000",
    filename: "20260929210000_communications_outgoing_mail_v1.sql",
    step: "Step 11 outgoing communications",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "outgoing mail", probe: "admin_private.communication_templates" },
  },
  {
    version: "20260929221604",
    filename: "20260929221604_incoming_mail_conversations_v1.sql",
    step: "Step 12 incoming mail and conversations",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "inbound dedupe", probe: "admin_private.inbound_email_receipts" },
  },
  {
    version: "20260929233953",
    filename: "20260929233953_catalogue_quotes_orders_v1.sql",
    step: "Step 13 catalogue, quotes and orders",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "effective-dated catalogue", probe: "public.price_versions" },
  },
  {
    version: "20260930132106",
    filename: "20260930132106_stripe_payments_v1.sql",
    step: "Step 14 upfront and success-fee payments",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "provider idempotency", probe: "public.provider_operations" },
  },
  {
    version: "20260930164529",
    filename: "20260930164529_guard_onboarding_activation_v1.sql",
    step: "Step 15 Guard onboarding and activation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Guard coverage", probe: "public.guard_coverages" },
  },
  {
    version: "20260930180050",
    filename: "20260930180050_guard_subscriptions_billing_v1.sql",
    step: "Step 16 subscriptions, cancellation and refunds",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Guard billing", probe: "public.guard_subscriptions" },
  },
  {
    version: "20260930203750",
    filename: "20260930203750_guard_manual_checks_v1.sql",
    step: "Step 17 manual checks, rota and baselines",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "manual capture only", probe: "public.guard_check_observations" },
  },
  {
    version: "20260930222821",
    filename: "20260930222821_guard_alerts_escalation_v1.sql",
    step: "Step 18 alerts and linked cases",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Guard alerts", probe: "public.guard_alerts" },
  },
  {
    version: "20261001092213",
    filename: "20261001092213_admin_dashboard_search_reports_v1.sql",
    step: "Step 19 dashboard, search and reports",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "saved filters", probe: "public.admin_saved_filters" },
  },
  {
    version: "20261001141218",
    filename: "20261001141218_admin_settings_privacy_operations_v1.sql",
    step: "Step 20 settings, staff and privacy operations",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "versioned settings", probe: "public.admin_setting_versions" },
  },
  {
    version: "20261001175315",
    filename: "20261001175315_google_integration_readiness_v1.sql",
    step: "Step 21 Google integration readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "OAuth state single use", probe: "public.provider_oauth_states" },
  },
  {
    version: "20261001220255",
    filename: "20261001220255_quote_surface_fixes_v1.sql",
    step: "Step 23 quote surface fixes",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "quote action scope and quote list", probe: "public.admin_quote_list_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-02. The remote ledger assigned
    // 20261002194215, not the version the local CLI generated, so the file was
    // renamed to match the applied one and its contents left untouched.
    version: "20261002194215",
    filename: "20261002194215_admin_case_flow_batch_v1.sql",
    step: "UX-3 batch CaseFlow fact projection",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "batch case flow projection", probe: "public.admin_case_flow_facts_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // assigned a generated ledger version; the history row was repaired
    // immediately to the repository version below so remote and source stay aligned.
    version: "20261003120000",
    filename: "20261003120000_case_communications_workspace_v1.sql",
    step: "UX-8 case communications workspace",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "case communications read", probe: "public.admin_case_communications_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003134234; the history row was repaired immediately to
    // 20261003125151 so the remote ledger matches the repository filename.
    version: "20261003125151",
    filename: "20261003125151_customer_portal_auth_foundation_v1.sql",
    step: "UX-10A customer portal authentication",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal session", probe: "public.customer_portal_session_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003180252; the history row was repaired immediately to
    // 20261003154314 so the remote ledger matches the repository filename.
    version: "20261003154314",
    filename: "20261003154314_customer_portal_dashboard_cases_v1.sql",
    step: "UX-10C customer dashboard and cases",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal dashboard", probe: "public.customer_portal_dashboard_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003191113; the history row was repaired immediately to
    // 20261003183002 so the remote ledger matches the repository filename.
    version: "20261003183002",
    filename: "20261003183002_customer_portal_case_workspace_v1.sql",
    step: "UX-10D customer case workspace",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal case", probe: "public.customer_portal_case_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003202103; the history row was repaired immediately to
    // 20261003194353 so the remote ledger matches the repository filename.
    version: "20261003194353",
    filename: "20261003194353_customer_portal_documents_evidence_v1.sql",
    step: "UX-10E customer documents and evidence",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal documents", probe: "public.customer_portal_documents_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003220517; the history row was repaired immediately to
    // 20261003204538 so the remote ledger matches the repository filename.
    version: "20261003204538",
    filename: "20261003204538_customer_portal_quotes_agreements_permissions_v1.sql",
    step: "UX-10F customer quotes, agreements and permissions",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal service", probe: "public.customer_portal_case_service_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-03. Supabase MCP initially
    // registered 20261003234725; the history row was aligned to 20261003224746
    // so the remote ledger matches the repository filename. The schema was not
    // replayed during that alignment.
    version: "20261003224746",
    filename: "20261003224746_customer_portal_payments_receipts_v1.sql",
    step: "UX-10G customer payments and receipts",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal payments", probe: "public.customer_portal_payments_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-04. Supabase MCP initially
    // registered 20261004074806; the history row was aligned to 20261004000625
    // so the remote ledger matches the repository filename. The schema was not
    // replayed during that alignment.
    version: "20261004000625",
    filename: "20261004000625_customer_portal_relaunch_guard_v1.sql",
    step: "UX-10H customer relaunch guard",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal guard", probe: "public.customer_portal_guard_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-04. Supabase MCP initially
    // registered 20261004090629; the history row was aligned to 20261004080853
    // so the remote ledger matches the repository filename. The schema was not
    // replayed during that alignment.
    version: "20261004080853",
    filename: "20261004080853_customer_portal_messages_account_v1.sql",
    step: "UX-10I customer messages and account",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer portal messages", probe: "public.customer_portal_messages_v1" },
  },
  {
    // Applied to profilerelaunch-dev on 2026-10-04. Supabase MCP assigned this
    // exact version, so source and the remote ledger use the same identifier.
    // The migration changes only future default privileges; existing objects
    // and data are unchanged.
    version: "20261004223358",
    filename: "20261004223358_data_api_default_privileges_hardening_v1.sql",
    step: "Production hardening — Data API default privileges",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "future Data API grants", probe: "public.cases" },
  },
  {
    // Applied and verified on profilerelaunch-dev on 2026-10-10.
    // Also applied to Production on 2026-10-13, with verified OTP function grants.
    version: "20261010200000",
    filename: "20261010200000_customer_action_otp_limits_v1.sql",
    step: "SEC-02 customer-action OTP limits",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer action OTP limits", probe: "public.customer_action_begin_otp_v1" },
  },
  {
    // Applied and live-verified on profilerelaunch-dev on 2026-10-13.
    // Also applied to Production on 2026-10-13. Operator-reported AWS
    // SEC-03 scheduled backup 20261014T153911Z passed archive and manifest checks.
    version: "20261013153000",
    filename: "20261013153000_public_request_rate_limit_v1.sql",
    step: "SEC-03 shared public request rate limit",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "public request rate limit", probe: "public.consume_public_rate_limit_v1" },
  },
  {
    // Applied to profilerelaunch-dev (rmzozuiamjcclvtgutgd) on 2026-10-14 as
    // canonical 20261014170000_evidence_content_sha256_v1. No data rows were
    // mutated. Production (cxwwekdzkkjjbiyofrov) applied the canonical
    // migration on 2026-10-14 with 0 evidence rows. AWS ApprovedMigrationHead
    // now matches 20261014170000; scheduled backup 20261014T213909Z passed.
    version: "20261014170000",
    filename: "20261014170000_evidence_content_sha256_v1.sql",
    step: "SEC-08 evidence content SHA-256",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "evidence content SHA-256", probe: "public.evidence_content_sha256_v1" },
  },
  {
    // Applied to DEV only on 2026-10-15. Supabase initially assigned version
    // 20261015085350; verified SQL objects and reconciled the migration-ledger
    // metadata to the canonical repository version, without replaying the SQL.
    // NOT applied to Production. AWS ApprovedMigrationHead stays at 20261014170000.
    version: "20261014234000",
    filename: "20261014234000_paid_service_acceptance_v1.sql",
    step: "COM-13A paid-service acceptance",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "paid service acceptance", probe: "public.accept_paid_service_terms_v1" },
  },
  {
    // Applied to DEV only on 2026-10-15. Supabase initially assigned version
    // 20261015085508; verified RPCs and reconciled the migration-ledger
    // metadata to the canonical repository version, without replaying the SQL.
    // NOT applied to Production. AWS ApprovedMigrationHead stays at 20261014170000.
    // The catalogue remains SOLICITOR_REVIEW/inoperative; approval RPC not called.
    version: "20261015013000",
    filename: "20261015013000_paid_service_acceptance_gate_v1.sql",
    step: "COM-13B paid-service acceptance gate",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "paid service acceptance gate", probe: "public.admin_confirm_paid_service_agreement_v1" },
  },
  {
    // Applied to DEV only on 2026-10-15 from COM-14A source merged at
    // 8824549c013eb8c5c147befddaa49eb6a914f7c4. Supabase initially
    // assigned version 20261015113540; after schema/RLS/negative checks
    // its single migration-history row was aligned to canonical 20261015140000
    // without replaying SQL. NOT applied to Production; AWS ApprovedMigrationHead
    // remains 20261014170000. Only seller's NOT_VAT_REGISTERED fact was seeded.
    // Zero country decisions or business establishments were approved.
    version: "20261015140000",
    filename: "20261015140000_commercial_eligibility_gate_v1.sql",
    step: "COM-14A commercial eligibility gate",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "commercial eligibility gate", probe: "public.admin_record_eligibility_decision_v1" },
  },
  {
    // Applied to DEV only on 2026-10-15 from PAY-ENV-01 merged source
    // c7629dcd15ddce64afa846a77614f7fbf755dc93. Supabase initially assigned
    // 20261015135047; after verifying SQL/RLS/grants and rolled-back lane tests,
    // reconciled only migration ledger metadata to canonical 20261015153000.
    // NOT applied to Production; AWS ApprovedMigrationHead stays 20261014170000.
    // No persistent payment lane row; all payment activation gates remain off.
    version: "20261015153000",
    filename: "20261015153000_payment_lane_isolation_v1.sql",
    step: "PAY-ENV-01 payment lane isolation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "payment lane isolation", probe: "admin_private.payment_expected_livemode_v1" },
  },
  {
    // Applied DEV-only on 2026-10-16 after reviewed PR #203, with its Supabase
    // generated ledger 20261015231210 aligned to canonical 20261015230000.
    // NOT applied to Production; AWS ApprovedMigrationHead remains SEC-08.
    version: "20261015230000",
    filename: "20261015230000_dev_stripe_one_shot_v1.sql",
    step: "PAY-ENV-04 DEV Stripe one-shot",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "DEV Stripe one-shot", probe: "public.admin_dev_stripe_one_shot_claim_v1" },
  },
  {
    // Already applied to DEV on 2026-10-16 as 20261016175917. Statement is the
    // pre-annotation source 84c1c49. Not replayed. Not applied to Production.
    version: "20261016175917",
    filename: "20261016175917_admin_journey_02_dev_intake_review_screening_v1.sql",
    step: "ADMIN-JOURNEY-02 DEV intake review",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "journey intake review", probe: "public.admin_case_journey_decision_v1" },
  },
  {
    // Already applied to DEV on 2026-10-17 as 20261017111446. The statement is
    // the 10491-character evidence-draft file, not the shorter 03A proposal.
    // Not replayed. Not applied to Production. It does not send email.
    version: "20261017111446",
    filename: "20261017111446_admin_journey_03b_evidence_draft_wording_dev_v1.sql",
    step: "ADMIN-JOURNEY-03B DEV evidence draft wording",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "evidence draft wording", probe: "public.admin_communication_revise_evidence_draft_v1" },
  },
  {
    // Already applied to DEV on 2026-10-17 as 20261017113702. Statement is the
    // pre-annotation source fe94576. Not replayed. Not applied to Production.
    // It does not rewrite stored customer, business or location rows.
    version: "20261017113702",
    filename: "20261017113702_get_help_legacy_country_match_dev_v1.sql",
    step: "Get Help DEV legacy country match",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "legacy country match", probe: "public._intake_country_key" },
  },
  {
    // Already applied to DEV on 2026-10-17 as 20261017145801. Inserts version 2
    // templates as DRAFT only. Not replayed. Not applied to Production.
    version: "20261017145801",
    filename: "20261017145801_admin_journey_03c_customer_templates_v2_draft_dev.sql",
    step: "ADMIN-JOURNEY-03C DEV draft templates",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "draft communication templates", probe: "admin_private.communication_templates" },
  },
  {
    // Already applied to DEV on 2026-10-17 as 20261017210826. Inserts evidence
    // request version 3 as DRAFT and does not approve it or send mail.
    // Not replayed. Not applied to Production.
    version: "20261017210826",
    filename: "20261017210826_comms_brand_evidence_request_v3_dev.sql",
    step: "COMMS-BRAND DEV evidence request v3",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "branded evidence draft", probe: "admin_private.brand_evidence_request_snapshot_v1" },
  },
  {
    // Already applied to DEV on 2026-10-17 as 20261017215625. Not replayed.
    // Not applied to Production.
    version: "20261017215625",
    filename: "20261017215625_admin_template_full_body_preview_dev_v1.sql",
    step: "DEV template full-body preview",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "template preview", probe: "admin_private.template_public_json_v1" },
  },
  {
    // Already applied to DEV on 2026-10-19 as 20261019163645. Statement is the
    // Step 5 source at 97e6411, before the later comment annotation.
    // Not replayed. Not applied to Production.
    version: "20261019163645",
    filename: "20261019163645_admin_journey_05_assessment_dev_v1.sql",
    step: "ADMIN-JOURNEY-05 DEV assessment",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "case assessment", probe: "public.admin_case_assessment_command_v1" },
  },
  {
    // Reviewed Step 10B statement. Applied to DEV only on 2026-10-19,
    // canonical ledger version 20261019183000. Not applied to Production.
    version: "20261019183000",
    filename: "20261019183000_admin_journey_10b_record_outcome_v1.sql",
    step: "ADMIN-JOURNEY-10B record outcome",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "pre-closure outcome", probe: "public.admin_case_command_v1" },
  },
  {
    // Reviewed Step 12A statement. Applied to DEV only on 2026-10-20,
    // canonical ledger version 20261019235000. Not applied to Production.
    version: "20261019235000",
    filename: "20261019235000_admin_journey_12a_close_billing_v1.sql",
    step: "ADMIN-JOURNEY-12A close billing prerequisite",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "close billing prerequisite", probe: "public.admin_case_command_v1" },
  },
  {
    // Reviewed ADMIN-JOURNEY-E2E-02 statement. Applied to DEV only on 2026-10-20;
    // stored SQL was an exact match and ledger version aligned to canonical.
    // Not applied to Production. Do not replay.
    version: "20261020120000",
    filename: "20261020120000_admin_journey_e2e_02_managed_stage_v1.sql",
    step: "ADMIN-JOURNEY-E2E-02 Managed stage readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "managed stage readiness", probe: "admin_private.case_stage_ready_v1" },
  },
  {
    // Reviewed ADMIN-JOURNEY-E2E-03 statement. Applied to DEV only on 2026-10-20;
    // stored SQL matched exact source and the canonical ledger version was aligned.
    // Not applied to Production. Do not replay.
    version: "20261020150000",
    filename: "20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql",
    step: "ADMIN-JOURNEY-E2E-03 success-fee outcome guard",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "success-fee outcome guard", probe: "admin_private.admin_payment_command_core_v1" },
  },
  {
    // Reviewed ADMIN-JOURNEY-E2E-04 statement. Applied to DEV only on 2026-10-20.
    // Stored SQL matched the source file. Generated ledger version 20261020122920
    // was aligned to canonical 20261020210000. Not applied to Production. Do not replay.
    version: "20261020210000",
    filename: "20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql",
    step: "ADMIN-JOURNEY-E2E-04 customer terminal outcome",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer terminal outcome", probe: "public.customer_portal_case_v1" },
  },
  {
    // DEV-MAIL-01 Phase B. Applied to DEV only. The Supabase runner recorded
    // version 20261021132018. The repository filename was aligned to that
    // ledger version. The SQL was not replayed. Not applied to Production.
    // A later apply to Production creates the function and does not enable
    // mail, the scheduled worker, or the develop route. Do not replay it.
    version: "20261021132018",
    filename: "20261021132018_dev_send_email_claim_v1.sql",
    step: "DEV-MAIL-01 Phase B DEV send email claim",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "DEV send email claim", probe: "public.admin_dev_send_email_claim_v1" },
  },
  {
    // Preliminary evidence upload. A verified email may open one
    // COMMUNICATION_ACCESS request without a verified business membership.
    // Revoked relationships stay blocked. Published packs stay hidden.
    // Applied to DEV once as ledger version 20261021155147. The repository
    // filename was aligned to that version. The SQL was not replayed.
    // Not applied to Production. Do not replay it.
    version: "20261021155147",
    filename: "20261021155147_communication_access_preliminary_evidence_v1.sql",
    step: "Preliminary COMMUNICATION_ACCESS evidence upload",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "preliminary evidence upload", probe: "admin_private.customer_action_eligible_v1" },
  },
  {
    // COM-GROSS-01. New and repriced quote versions for the five published
    // services keep the customer total equal to the quoted subtotal.
    // Exclusive tax is rejected. Existing rows are not rewritten.
    // Applied to DEV as ledger version 20261021214813. The repository
    // filename was aligned to that version. The SQL was not replayed.
    // Not applied to Production. Do not replay it.
    version: "20261021214813",
    filename: "20261021214813_gross_customer_price_v1.sql",
    step: "COM-GROSS-01 gross customer price",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "gross customer price", probe: "admin_private.enforce_gross_customer_price_v1" },
  },
  {
    // CUSTOMER-QUOTE-04. Inserts the five owner-approved service agreements
    // as unapproved catalogue rows and adds the owner-approval function.
    // A new offer binds a service agreement only after that function runs.
    // The omnibus row and issued quotations are not rewritten.
    // DEV-applied 22 October 2026 at ledger version 20261022124813.
    // Production is not changed; never replay this version.
    version: "20261022124813",
    filename: "20261022124813_service_specific_agreements_v1.sql",
    step: "CUSTOMER-QUOTE-04 service-specific agreements",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "service-specific agreement approval", probe: "public.admin_record_owner_paid_service_agreement_approval_v1" },
  },
  {
    // COMM-QUOTE-01. Queues a quotation email on the existing communications
    // row and SEND_EMAIL outbox. The acceptance bearer is not stored.
    // DEV-applied on 22 October 2026 at the canonical ledger version.
    // Production is not changed; never replay this version.
    version: "20261022172455",
    filename: "20261022172455_quote_offer_email_v1.sql",
    step: "COMM-QUOTE-01 quotation email",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "quotation email", probe: "public.admin_queue_quote_offer_email_v1" },
  },
  {
    // AUTO-EMAIL-VERIFY. A hashed single-use challenge for the case-receipt
    // confirmation button. DEV-applied at ledger 20261023000158; Production unchanged.
    version: "20261023000158",
    filename: "20261023000158_email_confirmation_challenge_v1.sql",
    step: "AUTO-EMAIL-VERIFY case receipt email confirmation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "email confirmation", probe: "public.confirm_email_challenge_v1" },
  },
  {
    // AUTO-EMAIL-VERIFY delivery provenance. Applied and verified in DEV.
    // Canonical source aligned to the existing DEV ledger version without SQL replay.
    // Production unchanged; never replay the DEV-applied migration.
    version: "20261023091735",
    filename: "20261023091735_email_confirmation_delivery_v1.sql",
    step: "AUTO-EMAIL-VERIFY confirmation delivery provenance",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "email confirmation delivery", probe: "public.record_email_confirmation_delivery_v1" },
  },
  {
    // ENV-PARITY. Quotation recipient comes from the verified customer record
    // in both DEV and Production, never a hardcoded test mailbox.
    // DEV-applied once at exact ledger version 20261023103232; source aligned.
    // Does not itself send any email or activate a provider. Production untouched.
    version: "20261023103232",
    filename: "20261023103232_quote_email_recipient_parity_v1.sql",
    step: "ENV-PARITY quotation recipient",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "quotation recipient parity", probe: "public.admin_queue_quote_offer_email_v1" },
  },
  {
    // CUSTOMER-EVIDENCE-MULTI: one secure email link, independently uploaded
    // items and unchanged scanning/review. DEV applied exactly once; repository
    // filename and SQL match the 20261023144943 ledger statement.
    // Production untouched; this migration must never be replayed in DEV.
    version: "20261023144943",
    filename: "20261023144943_customer_multi_item_evidence_v1.sql",
    step: "CUSTOMER-EVIDENCE-MULTI secure upload slots",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "customer multi-document evidence", probe: "public.customer_evidence_begin_v2" },
  },
  {
    // ADMIN-JOURNEY-06. Read-only Step 6 readiness applied to DEV at 20261023221028.
    // Source filename aligned; SQL was not replayed.
    version: "20261023221028",
    filename: "20261023221028_admin_case_quote_readiness_v1.sql",
    step: "ADMIN-JOURNEY-06 quote readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "quote readiness", probe: "public.admin_case_quote_readiness_v1" },
  },
  {
    // ADMIN-JOURNEY-06. DEV email claim recent sign-in is 30 minutes.
    // Applied to DEV at 20261023221042; never replay. Other recent-login windows unchanged.
    version: "20261023221042",
    filename: "20261023221042_dev_email_recent_login_30m_v1.sql",
    step: "ADMIN-JOURNEY-06 DEV email recent sign-in",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "DEV email recent sign-in", probe: "public.admin_dev_send_email_claim_v1" },
  },
  {
    // ADMIN-SEC-REAUTH-30. One 30-minute recent-sign-in window for every
    // remaining Admin step-up. Applied once to DEV at 20261024085235. Not applied to Production.
    version: "20261024085235",
    filename: "20261024085235_admin_recent_signin_30m_v1.sql",
    step: "ADMIN-SEC-REAUTH-30 recent sign-in",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Admin recent sign-in", probe: "admin_private.settings_reauth_ok_v1" },
  },
  {
    // QUOTE-EMAIL-VALIDATION-01. Accepts the approved concise Guided Relaunch
    // quotation email. Applied once to DEV with recorded version 20261024190832.
    // SQL was not replayed and Production remains unchanged.
    version: "20261024190832",
    filename: "20261024190832_quote_offer_email_snapshot_v1.sql",
    step: "QUOTE-EMAIL-VALIDATION-01 quotation email snapshot",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "quotation email snapshot", probe: "admin_private.quote_offer_snapshot_reason_v1" },
  },
  {
    // ADMIN-JOURNEY-07. Records an accepted service order on the case.
    // Applied once to DEV at ledger version 20261024233701. Never replay SQL; Production unchanged.
    // It does not edit a quotation, issue a payment link, or mark an obligation paid.
    version: "20261024233701",
    filename: "20261024233701_admin_reconcile_accepted_service_v1.sql",
    step: "ADMIN-JOURNEY-07 accepted service reconciliation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "accepted service reconciliation", probe: "public.admin_reconcile_accepted_service_v1" },
  },
  {
    // Guided payment request. Already in the DEV ledger at 20261025020000.
    // Do not replay it. Production is unchanged. It does not send mail, open
    // Stripe, or mark an obligation paid.
    version: "20261025020000",
    filename: "20261025020000_guided_payment_request_email_v1.sql",
    step: "Guided payment-request email",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "guided payment request", probe: "public.admin_queue_guided_payment_request_v1" },
  },
  {
    // GUIDED-FULFILMENT handover. Already in the DEV ledger at 20261025140000.
    // Do not replay it. Production is unchanged. It does not send mail, charge
    // a card, or edit an existing case.
    version: "20261025140000",
    filename: "20261025140000_guided_fulfilment_handover_v1.sql",
    step: "GUIDED-FULFILMENT handover",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided fulfilment handover", probe: "public.customer_portal_guided_handover_v1" },
  },
  {
    // GUIDED-FULFILMENT closure. Already in the DEV ledger at 20261025160000.
    // This is the observed DEV head. Do not replay it. Production is unchanged.
    version: "20261025160000",
    filename: "20261025160000_guided_fulfilment_closure_v1.sql",
    step: "GUIDED-FULFILMENT closure",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided fulfilment closure", probe: "public.admin_guided_fulfilment_close_v1" },
  },
  {
    // MANAGED-JOURNEY-E2E. Already in the DEV ledger at 20261025163000.
    // Do not replay it. It was not applied to Production.
    version: "20261025163000",
    filename: "20261025163000_managed_success_verification_v1.sql",
    step: "MANAGED-JOURNEY-E2E success verification",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Managed success verification", probe: "admin_private.success_verification_ready_v1" },
  },
  {
    // PAYMENT-CHECKOUT-BRANDING-DEV-01. Already in the DEV ledger at 20261026140000.
    // Do not replay it. It was not applied to Production.
    version: "20261026140000",
    filename: "20261026140000_checkout_presentation_v1.sql",
    step: "PAYMENT-CHECKOUT-BRANDING-DEV-01 checkout presentation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Checkout presentation", probe: "public.payment_checkout_presentation_v1" },
  },
  {
    // CUSTOMER-CHECKOUT-REFRESH-DEV-02. Already in the DEV ledger at 20261026170000.
    // Do not replay it. Production is unchanged.
    version: "20261026170000",
    filename: "20261026170000_checkout_refresh_v1.sql",
    step: "CUSTOMER-CHECKOUT-REFRESH-DEV-02 checkout refresh",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Checkout refresh", probe: "public.customer_portal_checkout_refresh_v1" },
  },
  {
    // PAYMENTS-E2E-POSTCHECKOUT-01. Already in the DEV ledger at 20261026180000.
    // Do not replay it. It was not applied to Production.
    version: "20261026180000",
    filename: "20261026180000_dev_payment_event_worker_v1.sql",
    step: "PAYMENTS-E2E-POSTCHECKOUT-01 payment event worker",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "DEV payment event worker", probe: "public.dev_payment_event_claim_v1" },
  },
  {
    // PAYMENTS-E2E-POSTCHECKOUT-01. Already in the DEV ledger at 20261026190000.
    // This is the observed DEV head. Do not replay it. It was not applied to Production.
    version: "20261026190000",
    filename: "20261026190000_dev_payment_receipt_delivery_v1.sql",
    step: "PAYMENTS-E2E-POSTCHECKOUT-01 receipt delivery",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "DEV payment receipt delivery", probe: "public.dev_payment_confirmation_claim_v1" },
  },
  {
    // PROFILERELAUNCH-UNIFIED-BILLING-DOCUMENTS-01. Customer billing documents.
    // Already in the DEV ledger, applied once. Do not replay. Not applied to Production.
    // Repository file SHA-256 bb3ff59154e28d73208529557f67cdce144a4cf1b017257198c8be4301ab52e0.
    version: "20261027120000",
    filename: "20261027120000_billing_documents_v1.sql",
    step: "PROFILERELAUNCH-UNIFIED-BILLING-DOCUMENTS-01 billing documents",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Billing documents", probe: "public.customer_portal_invoice_document_v1" },
  },
  {
    // GUIDED-POSTPAYMENT-HANDOVER-01. Already in the DEV ledger, applied once.
    // Do not replay. Not applied to Production.
    // Repository file SHA-256 01f1e7c1a91d5414177da91a8f109e5dd24062ad1d2a863a5b5395b58b01baa4.
    // The applied file does not update an existing case, create a receipt, charge a card, or send mail.
    version: "20261028120000",
    filename: "20261028120000_guided_postpayment_handover_v1.sql",
    step: "GUIDED-POSTPAYMENT-HANDOVER-01 guided post-payment handover",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided post-payment handover", probe: "public.guided_postpayment_reconcile_v1" },
  },
  {
    // GUIDED pack publication. Already in the DEV ledger, applied once.
    // The reviewer aligned generated ledger version 20261028161444 to canonical
    // 20261028160000 after verifying the source. Do not replay. Not applied to Production.
    // Repository file SHA-256 ce08c89bb8a5388bf75c1edb2c33979eca396ea5d92665cf0f799ef9d858ef83.
    // The applied file does not publish a pack, change a document, send mail, or take payment.
    version: "20261028160000",
    filename: "20261028160000_guided_pack_publish_visibility_v1.sql",
    step: "GUIDED pack publication establishes visibility for the confirmed files",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided pack publication", probe: "admin_private.pack_publication_block_v1" },
  },
  {
    // ADMIN-PACK-STEP8. Already in the DEV ledger, applied once.
    // The reviewer aligned generated ledger version 20261028185030 to canonical
    // 20261028200000 after verifying the 23,704-character source. Do not replay.
    // Not applied to Production.
    // Repository file SHA-256 75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368.
    // The applied file does not change a live pack, publish a pack, send mail, or take payment.
    version: "20261028200000",
    filename: "20261028200000_admin_pack_draft_role_v1.sql",
    step: "ADMIN-PACK-STEP8 draft document role change",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Draft pack role", probe: "public.admin_prepared_pack_command_v1" },
  },
  {
    // ADMIN-PACK-PUBLISH-SESSION-01. Already in the DEV ledger, applied once.
    // The reviewer aligned generated ledger version 20261028200606 to canonical
    // 20261028223000 after verifying the 1,698-character source. Do not replay.
    // Not applied to Production. Function bodies, authorisation and the
    // 30-minute session window stay unchanged.
    // Repository file SHA-256 d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c.
    // The applied file does not publish a pack, change a document, send mail, or take payment.
    version: "20261028223000",
    filename: "20261028223000_admin_pack_mail_context_volatile_v1.sql",
    step: "ADMIN-PACK-PUBLISH-SESSION-01 context function volatility",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided pack mail context", probe: "public.admin_guided_pack_mail_context_v1" },
  },
  {
    // GUIDED-PACK-MAIL-AUTO-01. Applied once to DEV.
    // The reviewer aligned generated ledger version 20261029150125 to canonical
    // 20261029000000 after verifying the 20,338-character source. Do not replay.
    // Not applied to Production. The hour-24 name 20261028240000 is not a
    // migration and was not applied.
    // Repository file SHA-256 9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a.
    // The applied file does not insert an activation row, enable pg_cron, or send mail.
    version: "20261029000000",
    filename: "20261029000000_dev_mail_dispatch_v1.sql",
    step: "GUIDED-PACK-MAIL-AUTO-01 develop mail dispatch",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Develop mail dispatch", probe: "public.dev_mail_dispatch_claim_v1" },
  },
  {
    // GUIDED-PACK-MAIL-AUTO-01. Applied once.
    // The reviewer aligned generated ledger version 20261029150239 to canonical
    // 20261029010000 after verifying the 35,478-character source. Do not replay.
    // Not applied to Production. Payment confirmations remain on the
    // payment-event worker.
    // Repository file SHA-256 db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56.
    // The applied file does not insert an activation row, enable pg_cron, or send mail.
    version: "20261029010000",
    filename: "20261029010000_dev_mail_shared_dispatch_v1.sql",
    step: "GUIDED-PACK-MAIL-AUTO-01 shared develop mail dispatch",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Shared develop mail dispatch", probe: "public.dev_mail_dispatch_recovery_v1" },
  },
  {
    // Guided pack publication advances PREPARATION to READY_TO_SUBMIT through
    // the existing case command. Applied once to DEV. Do not replay it and do
    // not apply it to Production. It does not send mail or close a case.
    version: "20261030120000",
    filename: "20261030120000_guided_pack_stage_sync_v1.sql",
    step: "Guided pack publication advances the case to ready for customer submission",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided pack stage", probe: "admin_private.advance_guided_published_pack_stage_v1" },
  },
  {
    // Guided assessment basis. Applied once.
    // Do not replay it and do not apply it to Production. It does not rewrite
    // a stored assessment fingerprint, close a case, send mail, or move a case stage.
    version: "20261030130000",
    filename: "20261030130000_guided_assessment_pack_basis_v1.sql",
    step: "Guided assessment basis excludes prepared pack deliverables",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided assessment basis", probe: "admin_private.assessment_evidence_document_v1" },
  },
  {
    // Action-session Guided payment queue and the request-scoped mail claim.
    // Applied once on DEV. Do not replay it and do not apply it to Production.
    // The queue wrapper does not insert an action, queue an email, or mark a payment.
    // The request claim does not take a communication id, does not call the provider,
    // and leases only a Guided payment request. The portal wrapper no longer sets a
    // dispatch hold. The sweep claim still requires the activation watermark.
    version: "20261030200000",
    filename: "20261030200000_guided_payment_request_after_acceptance_v1.sql",
    step: "Quotation-email acceptance can queue a Guided payment request",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided payment request after acceptance", probe: "public.customer_action_queue_guided_payment_request_v1" },
  },
  {
    // Immediate claim for a published Guided pack and the same lease for the
    // other Admin customer emails that were only queued. Applied once on DEV.
    // Do not replay it and do not apply it to Production.
    // It does not send mail, insert an activation row, or change stored case rows.
    // The sweep claim still requires the activation watermark.
    version: "20261031120000",
    filename: "20261031120000_guided_pack_ready_dispatch_v1.sql",
    step: "A published Guided pack claims its queued pack-ready email",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided pack-ready dispatch", probe: "public.dev_mail_dispatch_claim_pack_v1" },
  },
  {
    // Customer Google-outcome reporting for a published Guided pack.
    // Applied once. Do not replay it and do not apply it to Production.
    // It does not send mail, close a case, change a payment, or edit a stored outcome.
    version: "20261031140000",
    filename: "20261031140000_guided_customer_outcome_v1.sql",
    step: "Customers can report a Guided pack submission and a Google outcome",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Guided customer outcome", probe: "public.customer_portal_guided_handover_v1" },
  },
  {
    // Customer mail leads with the case reference. Quotation, service-order
    // and receipt numbers stay labelled secondary records. Applied once.
    // Do not replay it and do not apply it to Production.
    // It does not rewrite stored communications, quotations, receipts or catalogue rows.
    // Repository file SHA-256 a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1.
    version: "20261031150000",
    filename: "20261031150000_customer_case_reference_subjects_v1.sql",
    step: "Customer mail leads with the case reference",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer case reference", probe: "admin_private.guided_payment_request_snapshot_reason_v1" },
  },
  {
    // Customer Portal idle timeout. Verified DEV ledger head. Applied once.
    // Do not replay it and do not apply it to Production.
    // The top-level UPDATE sets last_activity_at = authenticated_at on existing
    // session rows. That is DML outside a function body, so containsDataChange
    // is true. It does not change customer, case, payment, message, or quotation
    // rows. Repository file is 7,609 bytes. SHA-256
    // bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f.
    version: "20261031160000",
    filename: "20261031160000_customer_portal_idle_timeout_v1.sql",
    step: "Customer Portal sessions expire after 30 minutes idle",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Customer Portal idle timeout", probe: "public.customer_portal_touch_session_v1" },
  },
  {
    // Commercial foundation for Telloya and Complete. Previous DEV ledger head.
    // Applied once to profilerelaunch-dev (rmzozuiamjcclvtgutgd). Do not replay
    // it and do not apply it to Production. Schema only: no customer,
    // subscription, entitlement, or payment rows were created. All 15
    // commercial tables exist and have RLS enabled. containsDataChange stays
    // false. The ledger statement is one statement of 51,901 characters.
    // SHA-256 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb.
    version: "20261101170000",
    filename: "20261101170000_commercial_foundation_v1.sql",
    step: "Multi-product commercial schema",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Commercial foundation", probe: "public.product_catalogue" },
  },
  {
    // Admin Telloya and Complete onboarding commands. Verified DEV ledger head.
    // Applied once to profilerelaunch-dev (rmzozuiamjcclvtgutgd) from merged
    // commit 63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f. Do not replay it and do
    // not apply it to Production. Schema only: no customer, invitation,
    // subscription, or payment rows were created. Both new onboarding history
    // tables have RLS enabled. The new Admin commands are service-role-only.
    // containsDataChange stays false. The ledger statement is one statement of
    // 45,724 characters. SHA-256
    // 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494.
    version: "20261101180000",
    filename: "20261101180000_admin_commercial_onboarding_v1.sql",
    step: "Admin commercial onboarding commands",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Commercial onboarding", probe: "public.admin_commercial_command_v1" },
  },
  {
    // Invited Customer Portal mailbox proof. Verified DEV ledger head.
    // Applied once to profilerelaunch-dev (rmzozuiamjcclvtgutgd) from merged
    // commit 4c251f9de7c73b8bd8334ddfd3a1c14da7cef982. Do not replay it and do
    // not apply it to Production. Schema only: containsDataChange stays false.
    // Existing contact verifications remain 4, all ADMIN_RECORDED. MAILBOX_OTP
    // records are 0. Invitations are 0. Commercial subscriptions are 0. The
    // five new public invited OTP functions are service-role-only.
    // safeToReplay stays false. send_count stays 0. The ledger statement is
    // one statement of 33,172 characters. SHA-256
    // 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67.
    version: "20261101190000",
    filename: "20261101190000_customer_invited_mailbox_otp_v1.sql",
    step: "Invited Customer Portal mailbox proof",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Invited mailbox proof", probe: "public.customer_portal_finish_invited_otp_v1" },
  },
  {
    // Customer Portal products projection. Verified DEV ledger head.
    // Applied once to profilerelaunch-dev (rmzozuiamjcclvtgutgd) from merged
    // commit bc0e60e5d37d7800cbbccd06e922e27ed75d328e. Do not replay it and do
    // not apply it to Production. Schema and one read-only function.
    // containsDataChange stays false. It created no customer, subscription,
    // entitlement, provision, allocation, or invitation rows.
    // public.customer_portal_products_v1(text) is service-role-only.
    // safeToReplay stays false. The ledger statement is one statement of
    // 20,248 characters. SHA-256
    // 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148.
    version: "20261101200000",
    filename: "20261101200000_customer_portal_products_v1.sql",
    step: "Customer Portal products projection",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer products projection", probe: "public.customer_portal_products_v1" },
  },
  {
    // Customer invitation dispatch. Applied once to profilerelaunch-dev from
    // merged commit ae7d7e29a1fb879356b4e9974eb59978ced620c2. Do not replay
    // it and do not apply it to Production. Top-level DML inserts one
    // communication template catalogue row and updates that row to APPROVED.
    // That INSERT and UPDATE are outside a function body, so
    // containsDataChange is true. The catalogue row is not a customer,
    // payment, subscription, invitation, communication, entitlement, session,
    // or provision record. The ledger statement is one statement of 53,986
    // characters. The repository file SHA-256 is
    // 2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f.
    // Exactly one APPROVED CUSTOMER_PORTAL_INVITATION template exists.
    // Invitations, commercial subscriptions and product entitlements are 0.
    // The command, view and dispatch-claim functions are service-role-only.
    version: "20261102110000",
    filename: "20261102110000_customer_invitation_dispatch_v1.sql",
    step: "Customer invitation dispatch",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Customer invitation dispatch", probe: "public.admin_customer_invitation_command_v1" },
  },
  {
    // Telloya enquiry infrastructure. Applied once to profilerelaunch-dev on 2026-11-03.
    // The DEV ledger stores version 20261102200000 with the original 14,815-character SQL.
    // Not applied to Production. Do not replay or repair migration history.
    // Extends existing enquiries table with public_ref column and TY reference generation.
    // Updates create_general_enquiry_v1 and Admin RPC functions backwards-compatibly.
    // Schema and function changes only. containsDataChange stays false.
    // safeToReplay stays false.
    version: "20261102200000",
    filename: "20261102200000_telloya_enquiry_infrastructure_v1.sql",
    step: "Telloya enquiry infrastructure",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya enquiry persistence", probe: "public.generate_enquiry_public_ref" },
  },
  {
    // Customer Portal onboarding progress. Applied once to DEV.
    // When it was applied, the verified DEV ledger contained 98 entries and ended at 20261103120000.
    // Do not replay it. Do not apply it to Production.
    // Read-only function. containsDataChange stays false.
    // It creates no customer, subscription, entitlement, provision, payment,
    // or invitation rows. safeToReplay stays false.
    version: "20261103120000",
    filename: "20261103120000_customer_portal_onboarding_status_v1.sql",
    step: "Customer Portal onboarding progress",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer onboarding progress", probe: "public.customer_portal_onboarding_status_v1" },
  },
  {
    // Customer commercial offer acceptance. Applied once to DEV.
    // When it was applied, the verified DEV ledger contained 99 entries and ended at 20261103140000.
    // The previous ledger contained 98 entries and ended at 20261103120000.
    // Do not replay it. Do not apply it to Production.
    // Schema and function changes only. containsDataChange stays false.
    // It approves no plan or agreement and creates no subscription, payment,
    // or acceptance. The public offer functions are service-role-only.
    // RLS is enabled. An invalid session is rejected.
    // Customer commercial offer read and accept flags stay off.
    // safeToReplay stays false.
    version: "20261103140000",
    filename: "20261103140000_customer_commercial_offer_acceptance_v1.sql",
    step: "Customer commercial offer acceptance",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer commercial offer acceptance", probe: "public.customer_portal_commercial_offer_v1" },
  },
  {
    // Telloya Phase 05A-02 enquiry validation. Applied once to profilerelaunch-dev.
    // When it was applied, the verified DEV ledger contained 100 entries and ended at 20261103200518.
    // The previous ledger contained 99 entries and ended at 20261103140000.
    // Canonical version recorded once. Repository file is 10,317 characters.
    // MD5 ce8975868e0727760bb283a99b2f5dc9.
    // SHA-256 d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab.
    // CREATE OR REPLACE of admin_private.valid_enquiry_v1 only. Signature,
    // volatility, search_path and grants stay as applied in 20261102200000.
    // Live validator checks passed. Permissions are unchanged.
    // No enquiry or email was created. Telloya feature flags remain false.
    // Schema and function changes only, so containsDataChange stays false.
    // Do not replay 20261103200518. Do not apply 20261103200518 to Production.
    // safeToReplay stays false.
    version: "20261103200518",
    filename: "20261103200518_telloya_enquiry_phase_05a_02_validation.sql",
    step: "Telloya enquiry Phase 05A-02 validation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya enquiry validation", probe: "admin_private.valid_enquiry_v1" },
  },
  {
    // Commercial payment preparation. Applied once to profilerelaunch-dev.
    // The verified DEV ledger contains 101 entries and ends at 20261103213000.
    // The previous ledger contained 100 entries and ended at 20261103200518.
    // Canonical version recorded once. Repository file is 44,920 characters.
    // MD5 8db49c31c5d8b41e93e3768017120137.
    // SHA-256 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d.
    // Payment-preparation functions and permissions were verified.
    // Invalid-session and unknown-operation checks passed.
    // No customer or payment records were created.
    // Commercial feature flags remain OFF.
    // Schema and function changes only. containsDataChange stays false.
    // It does not collect a payment, create payment evidence, grant an entitlement,
    // or activate a service.
    // Do not replay 20261103213000. Do not apply 20261103213000 to Production.
    // safeToReplay stays false.
    version: "20261103213000",
    filename: "20261103213000_customer_commercial_payment_preparation_v1.sql",
    step: "Customer commercial payment preparation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer commercial payment preparation", probe: "public.customer_portal_commercial_payment_prepare_v1" },
  },
  {
    // Commercial payment verification. Applied once to profilerelaunch-dev.
    // The verified DEV ledger contains 102 entries and ends at 20261103230000.
    // The previous ledger contained 101 entries and ended at 20261103213000.
    // Canonical version recorded once. Repository file is 12,838 characters.
    // MD5 de03ef27a623a72ae3e4015a33782406.
    // SHA-256 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a.
    // The new public verification functions are restricted to service_role.
    // Invalid provider references are rejected.
    // The commercial payment-evidence blocking trigger remains intact.
    // No commercial subscription or payment evidence was created.
    // Commercial feature flags remain OFF.
    // The Checkout session constraint supports legitimate Stripe test and live ids.
    // Read-only correlation functions. It does not insert commercial_payment_evidence,
    // change a subscription, grant an entitlement, or send mail.
    // Schema and function changes only. containsDataChange stays false.
    // Do not replay 20261103230000. Do not apply 20261103230000 to Production.
    // safeToReplay stays false.
    version: "20261103230000",
    filename: "20261103230000_customer_commercial_payment_verification_v1.sql",
    step: "Customer commercial payment verification",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer commercial payment verification", probe: "public.commercial_payment_receipt_v1" },
  },
  {
    // Commercial payment settlement. Applied once to profilerelaunch-dev.
    // When it was applied, the verified DEV ledger contained 103 entries and ended at 20261104190000.
    // The previous ledger contained 102 entries and ended at 20261103230000.
    // Canonical version recorded once. Repository file is 71,495 characters.
    // MD5 f09048135272dbc84b7ff1c794f18361.
    // SHA-256 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1.
    // Service-role-only settlement RPC permissions were verified.
    // Ordinary payment-evidence inserts remain blocked.
    // Invalid invoice claims and untrusted settlement payloads were rejected.
    // No commercial subscription or payment evidence was created.
    // Commercial feature flags remain OFF.
    // Schema and function changes only. containsDataChange stays false.
    // Do not replay 20261104190000. Do not apply 20261104190000 to Production.
    // safeToReplay stays false.
    version: "20261104190000",
    filename: "20261104190000_customer_commercial_payment_settlement_v1.sql",
    step: "Customer commercial payment settlement",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer commercial payment settlement", probe: "public.commercial_payment_settle_initial_invoice_v1" },
  },
  {
    // Commercial setup handover. Applied once to profilerelaunch-dev
    // (rmzozuiamjcclvtgutgd). When it was applied, the verified DEV ledger
    // contained 104 entries and ended at 20261104220000. The previous ledger
    // contained 103 entries and ended at 20261104190000. Canonical version
    // recorded once.
    // Repository file is 25,436 characters.
    // MD5 690e88917f0166f376d3e8189b60b427.
    // SHA-256 dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3.
    // GitHub blob SHA 639b5c553348537db401e46c15fa7af7bb6d95a3.
    // Public Admin and Customer handover RPCs are service-role-only.
    // Existing customer_portal_products_v1 permissions were preserved.
    // Invalid Admin and customer sessions were rejected.
    // No settlement, entitlement or provisioning data was created.
    // service_provisions_live_closed remains enforced.
    // Commercial feature flags remain OFF.
    // Read-only queue, customer checklist, and products projection.
    // containsDataChange stays false.
    // Do not replay 20261104220000. Do not apply 20261104220000 to Production.
    // safeToReplay stays false.
    version: "20261104220000",
    filename: "20261104220000_customer_commercial_setup_handover_v1.sql",
    step: "Customer commercial setup handover",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Customer commercial setup handover", probe: "public.customer_portal_setup_handover_v1" },
  },
  {
    // Telloya voice persistence. Applied once to profilerelaunch-dev
    // (rmzozuiamjcclvtgutgd). It was the DEV head when the ledger contained
    // 105 entries and ended at 20261105120000. The ledger later contained 112 entries and ended at 20261106003939.
    // It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000. The ledger before that contained
    // 104 entries and ended at 20261104220000. The repository file is unchanged.
    // It is 29,033 characters.
    // MD5 e786c89df769c12f71d8815011a5c1b5.
    // SHA-256 e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3.
    // GitHub SQL blob SHA 03afff8e2a0edf9e965bb8add3ab50b650d5fa73.
    // Schema and functions only. containsDataChange stays false.
    // No commercial subscription or Telloya entitlement was created.
    // Begin setup is applied later in this chain.
    // Do not replay 20261105120000. Do not apply 20261105120000 to Production.
    // safeToReplay stays false.
    version: "20261105120000",
    filename: "20261105120000_telloya_voice_persistence_v1.sql",
    step: "Telloya voice persistence",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya voice persistence", probe: "public.telloya_voice_leads" },
  },
  {
    // Audited Admin begin setup. Applied once to DEV. The verified DEV ledger
    // later contained 112 entries and ended at 20261106003939. It now
    // contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000.
    // Do not replay 20261105130000. Do not apply 20261105130000 to Production.
    // One service-role command creates PENDING TELLOYA entitlements and
    // PROFILE_REQUIRED provisions for a verified paid subscription.
    // It does not confirm preferences, call a provider, allocate a number,
    // enable Guard, change billing, send mail, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    // supabase migration new admin_commercial_begin_setup_v1 wrote an empty
    // file at 20261105104905, which sorts before Telloya voice persistence.
    // This entry is versioned 20261105130000 so it stays strictly later.
    version: "20261105130000",
    filename: "20261105130000_admin_commercial_begin_setup_v1.sql",
    step: "Audited Admin begin setup",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited Admin begin setup", probe: "public.admin_commercial_begin_setup_v1" },
  },
  {
    // Audited confirmation of customer business preferences. Applied once to
    // DEV. The verified DEV ledger later contained 112 entries and ended at
    // 20261106003939. It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000. Begin setup 20261105130000 is applied earlier.
    // Do not replay 20261105144256. Do not apply 20261105144256 to Production.
    // One service-role command stores an append-only confirmed preference for
    // one selected location. It does not call a provider, allocate a number,
    // enable Guard, change billing, send mail, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    // supabase migration new admin_commercial_confirm_preferences_v1 wrote
    // this file at 20261105144256, which is later than Begin Setup.
    version: "20261105144256",
    filename: "20261105144256_admin_commercial_confirm_preferences_v1.sql",
    step: "Audited confirm business preferences",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited confirm business preferences", probe: "public.admin_commercial_confirm_preferences_v1" },
  },
  {
    // Audited operator-attested AI configuration. Applied once to DEV.
    // The verified DEV ledger later contained 112 entries and ended at 20261106003939. It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000.
    // Begin setup 20261105130000 and confirm preferences 20261105144256 are
    // applied earlier.
    // Do not replay 20261105172055. Do not apply 20261105172055 to Production.
    // One service-role command stores an append-only configuration for one
    // selected location and may move that provision from PROFILE_REQUIRED to
    // NUMBER_REQUIRED. The command locks the provider agent reference and
    // keeps one owner across customers, businesses, locations, subscriptions,
    // and both provider environments. OPERATOR_ATTESTED is not an independent
    // provider check. The Admin route records only the server VERCEL_ENV lane.
    // It does not call a provider, allocate a number, enable forwarding, run a
    // test call, enable Guard, change billing, send mail, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    // supabase migration new admin_commercial_confirm_ai_configuration_v1 wrote
    // this file at 20261105172055, which is later than confirm preferences.
    version: "20261105172055",
    filename: "20261105172055_admin_commercial_confirm_ai_configuration_v1.sql",
    step: "Audited confirm AI configuration",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited confirm AI configuration", probe: "public.admin_commercial_confirm_ai_configuration_v1" },
  },
  {
    // Telloya tier identity on the existing commercial catalogue. Applied once
    // to DEV. The verified DEV ledger later contained 112 entries and ended at
    // 20261106003939. It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000. Begin setup 20261105130000, confirm preferences
    // 20261105144256, and confirm AI configuration 20261105172055 are applied
    // earlier in the chain.
    // Do not replay 20261105180000. Do not apply 20261105180000 to Production.
    // Nullable plan_versions.tier_code lets Basic, Growth, Pro and Custom be
    // approved together. A null tier still allows only one current approved
    // plan for that product. No plan, agreement, price, or subscription is inserted.
    // containsDataChange stays false. safeToReplay stays false.
    version: "20261105180000",
    filename: "20261105180000_telloya_tier_catalogue_v1.sql",
    step: "Telloya tier-aware commercial catalogue",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya tier-aware commercial catalogue", probe: "public.admin_commercial_onboarding_v1" },
  },
  {
    // Optional Relaunch Guard on a Telloya offer. Applied once to DEV.
    // The verified DEV ledger later contained 112 entries and ended at 20261106003939. It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000.
    // Begin setup 20261105130000, confirm preferences 20261105144256, confirm
    // AI configuration 20261105172055, and the tier catalogue 20261105180000
    // are applied earlier in the chain.
    // Do not replay 20261105190000. Do not apply 20261105190000 to Production.
    // A confirmed Guard location set is priced at 999 minor units each. Enquiry
    // interest is not a charge. No plan, agreement, price, or subscription is inserted.
    // containsDataChange stays false. safeToReplay stays false.
    version: "20261105190000",
    filename: "20261105190000_telloya_guard_addon_v1.sql",
    step: "Telloya optional Relaunch Guard offer",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya optional Relaunch Guard offer", probe: "admin_private.commercial_offer_guard_locations" },
  },
  {
    // Audited operator-attested telephone allocation. Applied once to DEV.
    // The verified DEV ledger later contained 112 entries and ended at 20261106003939. It now contains 115 entries and ends at 20261106200000. The previous ledger contained 114 entries and ended at 20261106140000.
    // Begin setup 20261105130000, confirm preferences 20261105144256, confirm
    // AI configuration 20261105172055, the tier catalogue 20261105180000, and
    // the Guard offer 20261105190000 are applied earlier.
    // Do not replay 20261105200000. Do not apply 20261105200000 to Production.
    // One service-role command stores an append-only allocation for one
    // selected location and may move that provision from NUMBER_REQUIRED to
    // FORWARDING_REQUIRED. The command locks the telephone number before
    // ownership checks. One number has one owner in this database, including
    // while routing is inactive, across both provider environments. A separate
    // database is not covered. OPERATOR_ATTESTED is not an independent
    // provider check and does not show that the number is routing calls.
    // A correction moves provider_binding_ref to the latest allocation id and
    // keeps number_allocated_at. Each reserved number stores its configured
    // agent. The voice-binding trigger rejects a different agent and rejects
    // active = true for a reserved number and for every commercially owned
    // agent. An agent that already has an active binding cannot be allocated.
    // The command does not write a routing binding, buy a number, enable
    // forwarding, run a test call, enable Guard, change billing, send mail,
    // or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    version: "20261105200000",
    filename: "20261105200000_admin_commercial_record_number_allocation_v1.sql",
    step: "Audited record provider and number allocation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited record provider and number allocation", probe: "public.admin_commercial_record_number_allocation_v1" },
  },
  {
    // Audited forwarding instructions. Applied once to DEV. The ledger later
    // moved to 20261106200000. It previously contained 114 entries and ended
    // at 20261106140000. When this file was the head it contained 112
    // entries and ended at 20261106003939. Begin setup, preferences, AI
    // configuration, the tier catalogue, the Guard offer, and number
    // allocation are applied earlier.
    // Do not replay 20261106003939. Do not apply 20261106003939 to Production.
    // DRAFT stays internal. SHARED sets forwarding_instructed_at and may move
    // FORWARDING_REQUIRED to TEST_REQUIRED. It does not enable forwarding,
    // write a routing binding, run a test call, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    version: "20261106003939",
    filename: "20261106003939_admin_commercial_record_forwarding_instructions_v1.sql",
    step: "Audited record forwarding instructions",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited record forwarding instructions", probe: "public.admin_commercial_record_forwarding_instructions_v1" },
  },
  {
    // Audited direct agent conversation test. Applied once to DEV.
    // Do not replay 20261106120000. Do not apply 20261106120000 to Production.
    // A passed conversation may move TEST_REQUIRED to AWAITING_CONFIRMATION.
    // It does not verify telephone forwarding, write a routing binding, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    version: "20261106120000",
    filename: "20261106120000_admin_commercial_verify_agent_test_call_v1.sql",
    step: "Audited AI receptionist test call",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Audited AI receptionist test call", probe: "public.admin_commercial_verify_agent_test_call_v1" },
  },
  {
    // Standard Telloya location cap. Applied once to DEV. The ledger
    // previously contained 114 entries and ended at 20261106140000. The
    // previous ledger contained 112 entries and ended at
    // 20261106003939. Do not replay 20261106140000. Do not apply
    // 20261106140000 to Production. This file replaces prevent_plan_overlap_v1
    // and adds the one-location check for BASIC, GROWTH and PRO, including a
    // Complete bundle on those tiers. It does not delete number-owner rows,
    // buy a number, or enable forwarding. containsDataChange stays false.
    // safeToReplay stays false. 20261106120000 is applied immediately before
    // this file and must not be replayed.
    version: "20261106140000",
    filename: "20261106140000_telloya_standard_location_cap_v1.sql",
    step: "Telloya standard location cap",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya standard location cap", probe: "admin_private.prevent_plan_overlap_v1" },
  },
  {
    // Controlled web-call initiation. Applied once to DEV. The ledger later
    // moved to 20261107110000. When this file was the head it contained 115
    // entries and ended at 20261106200000. The previous ledger contained 114 entries and ended at
    // 20261106140000. 20261106120000 and 20261106140000 are applied and must
    // not be replayed. Do not replay 20261106200000. Do not apply
    // 20261106200000 to Production. Zero test attempts were created.
    // The controlled test-call flag stays off.
    // The command writes an intent and then a binding from the provider create response.
    // A provider stop is claimed once. A status read can settle the attempt after provider evidence.
    // It does not place a telephone call, enable forwarding, or move a service to live.
    // Writes are inside the command. containsDataChange stays false.
    // safeToReplay stays false.
    version: "20261106200000",
    filename: "20261106200000_admin_commercial_initiate_agent_test_call_v1.sql",
    step: "Controlled AI receptionist web-call initiation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Controlled AI receptionist web-call initiation", probe: "public.admin_commercial_prepare_agent_test_call_v1" },
  },
  {
    // Subscription usage ledger. Applied once to DEV. The ledger later moved
    // to 20261107120000. When this file was the head it contained 116 entries
    // and ended at 20261107110000. The previous ledger contained 115 entries
    // and ended at 20261106200000. Do not replay 20261107110000. Do not apply
    // 20261107110000 to Production. No usage events, reservations, or legal
    // holds were created. Schema and functions only. containsDataChange stays
    // false. safeToReplay stays false.
    version: "20261107110000",
    filename: "20261107110000_telloya_subscription_usage_ledger_v1.sql",
    step: "Telloya subscription usage ledger",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya subscription usage ledger", probe: "admin_private.commercial_usage_events" },
  },
  {
    // Inbound admission reservation. Applied once to DEV. The verified DEV
    // ledger contains 117 entries and ends at 20261107120000. The previous
    // ledger contained 116 entries and ended at 20261107110000. The migration
    // is registered once. The stored SQL matches the committed source. Two
    // private tables have RLS enabled. Three public functions are service-role
    // only. Three triggers were added. Admission records are zero. Production
    // is unchanged. Do not replay 20261107120000. Do not apply 20261107120000
    // to Production. Do not replay 20261107110000. Retell live routing stays
    // disabled. Both usage flags stay off. Schema and functions only.
    // containsDataChange stays false. safeToReplay stays false.
    version: "20261107120000",
    filename: "20261107120000_telloya_inbound_admission_reservation_v1.sql",
    step: "Telloya inbound admission reservation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya inbound admission reservation", probe: "public.commercial_usage_reserve_inbound_v1" },
  },
  {
    // Optional receptionist questions and request intent on the existing
    // enquiry payload. Applied once to DEV. When this file was the head, the
    // verified DEV ledger contained 118 entries and ended at 20261110170000.
    // The previous ledger contained
    // 117 entries and ended at 20261107120000. CREATE OR REPLACE replaces
    // admin_private.valid_enquiry_v1 only. No new table. No enquiry row was
    // created. Production is unchanged. Do not replay 20261110170000. Do not
    // apply 20261110170000 to Production. Do not replay 20261103200518.
    // containsDataChange stays false. safeToReplay stays false.
    version: "20261110170000",
    filename: "20261110170000_telloya_enquiry_receptionist_questions_v1.sql",
    step: "Telloya enquiry receptionist questions",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya enquiry receptionist questions", probe: "admin_private.valid_enquiry_v1" },
  },
  {
    // 90-day retention for ordinary Telloya marketing enquiries. Applied once
    // to DEV. Not applied to Production. Destructive deletion stays off and
    // no schedule is created. The hosted schema_migrations statement is
    // 10,710 characters. The repository file is 10,712 characters. The
    // two-byte difference is the dollar sign and closing quote at the end of
    // the reason check, around character 1075. The installed
    // telloya_marketing_enquiry_holds_reason_check is correct. Do not edit
    // or replay the applied SQL.
    version: "20261111130000",
    filename: "20261111130000_telloya_marketing_enquiry_retention_v1.sql",
    step: "Telloya marketing enquiry retention proposal",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya marketing enquiry retention", probe: "admin_private.telloya_marketing_enquiry_retention_v1" },
  },
  {
    // Telloya admin journey. Applied once to DEV. Not applied to Production.
    // Offline demonstration status, commercial amendment/mail functions, and one
    // DRAFT TELLOYA_OFFER communication template catalogue row. No Retell call,
    // no real email, and no Stripe object. The catalogue INSERT is DML outside a
    // function body, so containsDataChange is true. The template stays DRAFT.
    // The repository file is 79,175 characters. The mail-control table has 0 rows.
    // Zero demonstration rows, zero commercial subscriptions, zero amendments and
    // zero Telloya offer emails were created. TELLOYA_ADMIN_JOURNEY_ENABLED remains
    // off. Do not edit or replay the applied SQL.
    version: "20261112120000",
    filename: "20261112120000_telloya_admin_journey_v1.sql",
    step: "Telloya admin journey proposal",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Telloya admin journey", probe: "admin_private.telloya_admin_demo_transition_v1" },
  },
  {
    // Telloya sales-context composite. Applied once to DEV. Not applied to Production.
    // Single-transaction bootstrap after a completed offline demonstration. Reuses
    // admin_commercial_command_v1. Does not send email, create Stripe objects, or
    // contact Retell. The repository file is 18,615 characters. MD5
    // 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256
    // 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb.
    // Schema and function changes only. containsDataChange is false.
    // public.telloya_sales_context_command_v1 is service-role-only.
    // Zero commercial subscriptions, zero Telloya offer emails and zero enabled
    // mail-control rows were created by the apply. Do not edit or replay the
    // applied SQL. Do not edit or replay 20261112120000.
    version: "20261112180000",
    filename: "20261112180000_telloya_sales_context_v1.sql",
    step: "Telloya sales-context composite proposal",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya sales context", probe: "public.telloya_sales_context_command_v1" },
  },
  {
    // Telloya Admin offer-draft calculator storage. Applied once to DEV. Not
    // applied to Production. Holds Admin draft plan/Guard selections against one
    // Telloya onboarding request. Not a commercial offer, subscription, approved
    // plan, customer quote, email, Stripe object, or Retell action. Official
    // offers still use admin_commercial_command_v1 prepare_offer. Do not edit or
    // replay this file. Do not edit or replay 20261112120000 or 20261112180000.
    // Repository file is 17,672 characters. MD5 199dbfa368261693ed869a134a5fc664.
    // SHA-256 e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55.
    version: "20261112210000",
    filename: "20261112210000_telloya_offer_draft_v1.sql",
    step: "Telloya offer draft calculator storage",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya offer draft", probe: "public.telloya_offer_draft_command_v1" },
  },
  {
    // Telloya Admin approve-and-send offer orchestration. Applied once to DEV.
    // Do not edit or replay 20261112120000, 20261112180000, 20261112210000, or
    // 20261112223000. Do not apply 20261112223000 to Production.
    // R8-R1/R8-R2: draft-estimate preview without catalogue, advisory-locked
    // approve-send receipts, published standard price match,
    // TELLOYA_OFFER_COMPOSER_CONTRACT_V1 bound in DRAFT template body.
    // Adds telloya_prepare_offer_from_draft_v1, telloya_offer_preview_v1,
    // personalised telloya_offer_mail_v1, Admin delivery fields on
    // telloya_offer_admin_v1, and admin_private.telloya_approve_send_receipts.
    // Contains a DRAFT TELLOYA_OFFER body update for the composer contract.
    // containsDataChange is true. safeToReplay remains false.
    // Repository file is 45,006 characters. MD5 d8bdfefcb0bef55f8dcc8b62979e20bf.
    // SHA-256 f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea.
    // Post-apply DEV: TELLOYA_OFFER template v1 remains DRAFT at record_version 2;
    // 0 approved templates; 0 mail controls; 0 subscriptions; 0 offer emails.
    version: "20261112223000",
    filename: "20261112223000_telloya_approve_send_offer_v1.sql",
    step: "Telloya approve-and-send offer orchestration",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: { category: "Telloya approve send", probe: "public.telloya_prepare_offer_from_draft_v1" },
  },
  {
    // ADMIN-TY-R8-D-01A / R1 / R2 / R2-FINAL: fail-closed Telloya offer mail
    // test-recipient allowlist. Applied once to DEV. Do not replay. Do not apply
    // to Production. Do not edit or replay 20261112223000. Schema and functions
    // only: containsDataChange false. Seeds no recipient addresses and does not
    // enable mail_control or approve templates. Repository file is 70,342
    // characters. MD5 0ed68955835e7045e967f0f8882e3338.
    // SHA-256 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5.
    // Post-apply DEV: allowlist/owner-grant tables empty with RLS on and grants
    // revoked from anon/authenticated/service_role; RPCs service-role-only;
    // 0 grants; 0 recipients; mail OFF; 0 subscriptions; TELLOYA_OFFER DRAFT.
    // Automatic send still not operationally enabled.
    // R1: customer_id required; owner-grant provision only; TELLOYA_OFFER dispatch recheck.
    // R2: grants bind bound_customer_id + bound_email_hash; automatic
    // dev_mail_dispatch_candidates_v1 / claim_v1 support TELLOYA_OFFER.
    // R2-FINAL: telloya_offer_mail_provider_ready_v1 last-mile (membership for
    // that business, mail_control, OFFERED, no pending amendment, allowlist,
    // composer contract); begin_provider denies before first_provider_attempt_at.
    version: "20261113120000",
    filename: "20261113120000_telloya_offer_mail_test_allowlist_v1.sql",
    step: "Telloya offer mail test-recipient allowlist",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya offer mail test allowlist", probe: "public.telloya_offer_mail_test_recipient_provision_v1" },
  },
  {
    // ADMIN-TY-R9-02 recurring billing. Applied once to DEV 2026-11-28
    // (ADMIN-TY-R9-06 / issue #494). Repository file unchanged: 83,349
    // characters. MD5 9021cb911a092f9ef24621d4ebcc26f3. SHA-256
    // 837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4.
    // Do not replay 20261128120000. Do not apply 20261128120000 to Production.
    // Schema and functions only. containsDataChange is false. Adds
    // request-vs-provider cancel flag, renewal settle, payment-failure
    // recording, and lifecycle apply. Initial settle stays
    // subscription_create / PAYMENT_PENDING only.
    version: "20261128120000",
    filename: "20261128120000_commercial_recurring_billing_v1.sql",
    step: "Commercial recurring billing reconciliation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Commercial recurring billing", probe: "public.commercial_payment_settle_renewal_invoice_v1" },
  },
  {
    // Telloya C-06B-04A / PR #490 (issue #489). Applied once to DEV 2026-11-28
    // (ADMIN-TY-R9-06 / issue #494). Repository file unchanged: 24,317
    // characters. MD5 d5c3a40884fbdde9fdef4dcbd4d03d74. SHA-256
    // 1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29.
    // Squash-merged to develop as 55ad2eeb. Do not replay 20261128130000.
    // Do not apply 20261128130000 to Production. Schema and functions only.
    // containsDataChange false. Webhook unmounted. Both Telloya voice/usage
    // flags stay off.
    version: "20261128130000",
    filename: "20261128130000_telloya_inbound_admission_usage_ingest_v1.sql",
    step: "Telloya inbound admission usage ingest",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: { category: "Telloya inbound admission usage ingest", probe: "public.commercial_usage_ingest_inbound_admission_v1" },
  },
  {
    // ADMIN-TY-R9-05 / issue #493. Applied once to DEV 2026-11-28
    // (ADMIN-TY-R9-06 / issue #494). Repository file unchanged: 13,612
    // characters. MD5 b5b677b24e5ba1d63787ef143a46d40d. SHA-256
    // 73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96.
    // Do not replay 20261128140000. Do not apply 20261128140000 to Production.
    // Schema/functions only. containsDataChange false. Adds Telloya Checkout
    // purchaser-country + seller VAT fence on prepare (retries included).
    // Complete unchanged.
    version: "20261128140000",
    filename: "20261128140000_telloya_commercial_checkout_country_eligibility_v1.sql",
    step: "Telloya commercial Checkout country eligibility",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya commercial Checkout country eligibility",
      probe: "public.customer_portal_commercial_payment_prepare_v1",
    },
  },
  {
    // ADMIN-TY-R9-15 / issue #524. Applied once to clean DEV. Do not replay.
    // Repository file: 113503 characters. MD5 781e0ac50b311cffde9102f303bf9d68. SHA-256 b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664.
    // Schema/functions only. containsDataChange false. Do not apply to Production.
    // Issues Telloya offers after demo attestation; binds portal invite into offer email;
    // auto-finalises pending demo-attested membership after MAILBOX_OTP.
    version: "20261130140000",
    filename: "20261130140000_telloya_r9_15_offer_after_demo_v1.sql",
    step: "Telloya offer after demo attestation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya offer after demo attestation",
      probe: "public.telloya_demo_authority_status_v1",
    },
  },
  {
    // ADMIN-TY / issue #528. Not yet applied to DEV. ChatGPT applies after merge.
    // Repository file: 23366 characters. MD5 69e2a6fd687fff34d7374f87c63933ab.
    // SHA-256 f0248fee7bfd6d394a6191d7a1332ec279520ce183e392dccef9f780fefe1590.
    // Immediate shared claim for queued TELLOYA_OFFER without activation / worker.
    // Schema/functions only. containsDataChange false. Applied once to DEV.
    // Do not replay. Do not apply to Production.
    version: "20261130150000",
    filename: "20261130150000_telloya_offer_immediate_dispatch_v1.sql",
    step: "Telloya offer immediate shared mail dispatch",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya offer immediate shared mail dispatch",
      probe: "public.dev_mail_dispatch_claim_telloya_offer_v1",
    },
  },
  {
    // ADMIN-TY-R9-18 / issue #530. Verified applied to DEV (ledger 133).
    // Repository file: 62271 characters. MD5 6a14fa5d79d0210636167dfc3750d506.
    // SHA-256 d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94.
    // Premium branded Telloya offer email composer contract V2 + shared preview fields.
    // Inserts one DRAFT TELLOYA_OFFER catalogue row outside a function body, so
    // containsDataChange is true. That catalogue row is not a customer, payment,
    // subscription, invitation, communication or session record. Draft V2 exists.
    // Delivered V1 snapshots remain sendable. Do not approve the draft, enable
    // mail, resend historical offers, replay, or apply to Production.
    version: "20261201120000",
    filename: "20261201120000_telloya_offer_premium_email_v2.sql",
    step: "Telloya offer premium branded email composer V2",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya offer premium branded email composer V2",
      probe: "admin_private.telloya_offer_composer_contract_id_v1",
    },
  },
  {
    // Issue #545 Customer Portal Telloya workspace reads — applied once to DEV.
    // Repository file: 62521 bytes. MD5 9a8ed8c382505db846372b9ed9586a67.
    // SHA-256 20c4cab24c737e7a651d17d85cdbea362e0b0feb65fdd2bd661b8edd7a6b1cd0.
    // Schema and functions only. containsDataChange false. appliedToDev true.
    // Do not replay 20261201220000. Do not apply to Production.
    // Do not edit or replay applied migrations.
    version: "20261201220000",
    filename: "20261201220000_customer_portal_telloya_workspace_reads_v1.sql",
    step: "Customer portal Telloya workspace reads",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer portal Telloya workspace reads",
      probe: "public.customer_portal_telloya_overview_v1",
    },
  },
  {
    // Telloya commercial eligibility before binding offer delivery.
    // Repository file: 25772 bytes. MD5 61ca2f3c042ededd8bd0d43f19f6469d.
    // SHA-256 8a22ab595b219044ce8ed740787a466c7f08330d510d62c316137791b0aa44b7.
    // Schema and functions only. containsDataChange false. appliedToDev true.
    // Reuses telloya_commercial_checkout_eligibility_v1 / commercial_country_v1.
    // Applied once to hosted DEV. Do not replay. Do not apply to Production.
    // Do not edit or replay applied migrations.
    version: "20261202180000",
    filename: "20261202180000_telloya_offer_commercial_eligibility_v1.sql",
    step: "Telloya offer commercial eligibility before delivery",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya offer commercial eligibility",
      probe: "public.admin_business_purchaser_readiness_v1",
    },
  },
  {
    // Source-only commercial payment confirmation return reads.
    // Repository file: 42704 bytes. MD5 d580d81246bd9aeca5c63fd682435d34.
    // SHA-256 7f1c9739a2a33845107126623fab7c5c09bbe49e290f50cfdf9e3b76861a59b6.
    // Schema and functions only. containsDataChange false. appliedToDev true.
    // Applied once to hosted DEV. Do not replay. Do not apply to Production.
    // Do not edit or replay applied migrations.
    version: "20261202200000",
    filename: "20261202200000_telloya_commercial_payment_confirmation_v1.sql",
    step: "Telloya commercial payment confirmation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer commercial payment confirmation",
      probe: "public.customer_portal_commercial_payment_confirmation_v1",
    },
  },
  {
    // Customer setup questionnaire drafts (TELLOYA-SETUP-02). Applied once to
    // DEV as ledger entry 137 / head 20261203010000 and independently verified.
    // Repository file: 28795 bytes. MD5 c0f70213b65bc4fb352a5643ebabefc2.
    // SHA-256 d498ecd77ea7b240a2fb786f92426bb9a27148b23c4cf432f43d1db2e8e1969d.
    // Schema and portal RPCs only. containsDataChange false. Do not edit or
    // replay. Do not apply to Production from this workstream.
    version: "20261203010000",
    filename: "20261203010000_customer_setup_questionnaire_v1.sql",
    step: "Customer setup questionnaire drafts",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer setup questionnaire",
      probe: "public.customer_portal_setup_questionnaire_v1",
    },
  },
  {
    // Keep authoritative plan tier on customer setup handover
    // (TELLOYA-SETUP-02A). Applied once to DEV as ledger entry 138 / head
    // 20261203120000 and independently verified. Repository file: 2531
    // characters / 2533 bytes. MD5 663457a463998e19219fea2048f816f7.
    // SHA-256 b969d1e9c79b1393d5591ca3c7f08729d7c9b540d219ee1625bc21182d50b595.
    // Function change only. containsDataChange false. appliedToDev true.
    // Do not edit or replay. Do not apply to Production from this workstream.
    version: "20261203120000",
    filename: "20261203120000_customer_portal_setup_handover_plan_v1.sql",
    step: "Customer setup handover plan tier",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer commercial setup handover",
      probe: "public.customer_portal_setup_handover_v1",
    },
  },
  {
    // Commercial receipt BillingDocument fields + history list
    // (TELLOYA-SETUP-02B). Applied once to DEV as ledger entry 139 / head
    // 20261203180000 and independently verified. Repository file: 8125
    // characters / 8127 bytes. MD5 a62be4f92f9192605bb42f52b835eaff.
    // SHA-256 061207f5d527603651360cfe3944f1d9cebff5fc0289a6a7e65fbd1039c2534b.
    // Function change only. containsDataChange false. appliedToDev true.
    // Do not edit or replay. Do not apply to Production from this workstream.
    version: "20261203180000",
    filename: "20261203180000_customer_portal_commercial_receipt_document_v1.sql",
    step: "Customer commercial receipt document presentation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer commercial receipt document",
      probe: "public.customer_portal_commercial_receipt_v1",
    },
  },
  {
    // Applied once to DEV (TELLOYA-SETUP-03). Repository file: 87792
    // characters / 87794 bytes. MD5 2f47cf14485a58fd095f6ec963f9d391.
    // SHA-256 335e76a26b0cf3836584deb1a35b354b3778bc53a29413ddc4d5b6688f5b36ad.
    // Schema and functions only. containsDataChange false. Independently
    // verified as applied exactly once. Do not replay. Do not apply to
    // Production.
    version: "20261203200000",
    filename: "20261203200000_commercial_setup_assistance_consultation_v1.sql",
    step: "Commercial setup assistance and consultation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Commercial setup assistance consultation",
      probe: "public.customer_portal_setup_assistance_v1",
    },
  },
  {
    // Applied once to DEV (TELLOYA-SETUP-04). Independently verified as
    // applied exactly once. Repository file: 70319 characters / 70349 bytes.
    // MD5 2c22570397e13de62fb4abae42607646. SHA-256
    // 9e24175fb6e217fb0388f224eac90042ba52ebfcbf497e6526de0cd34cbd3a31.
    // containsDataChange true because the file inserts six DRAFT communication
    // template catalogue rows outside a function body. Those rows are not
    // customer, payment, subscription, invitation, communication or session
    // records. Templates stay DRAFT. Do not approve, dispatch mail, replay, or
    // apply to Production.
    version: "20261204200000",
    filename: "20261204200000_commercial_setup_preference_review_v1.sql",
    step: "Commercial setup preference review",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Commercial setup preference review",
      probe: "public.customer_portal_setup_preference_review_v1",
    },
  },
  {
    // Applied once to clean DEV (TELLOYA-SETUP-05). Independently verified as
    // applied exactly once. Repository file: 118324 characters / 118328 bytes.
    // MD5 09c745ef871abf2f0c03ed31cbfd2cf8. SHA-256
    // fb92ef19f1137f2d8688697504c0f047be6369e77a2b7924998463368b487d93.
    // containsDataChange true because the file inserts one DRAFT
    // TELLOYA_ENQUIRY_CAPTURED catalogue row outside a function body. That row
    // is not a customer, payment, subscription, invitation, communication or
    // session record. The template stays DRAFT. Do not approve, dispatch mail,
    // open admission, replay, or apply to Production.
    version: "20261205010000",
    filename: "20261205010000_telloya_operational_call_integration_v1.sql",
    step: "Telloya operational call integration",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya operational call integration",
      probe: "public.telloya_operational_ingest_event_v1",
    },
  },
  {
    // Applied once to clean DEV. Schema and one function attribute. No data change.
    // Repository file: 3030 characters / 3030 bytes. MD5
    // 70c2de85069df9de7873ec90156ded8e. SHA-256
    // 796a7d2256247e85a1d04101b58cd9cc20073903a5f44b46edbc53deaf747845.
    // Do not replay. Do not apply to Production.
    version: "20261207010000",
    filename: "20261207010000_commercial_quantity_trigger_definer_v1.sql",
    step: "Commercial quantity trigger definer",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Commercial purchased quantity",
      probe: "admin_private.enforce_purchased_location_quantity_v1",
    },
  },
  {
    // Applied once to DEV. Records confirmed customer preferences for
    // authorised locations and keeps a paid accepted offer readable.
    // No data change. Repository file: 82240 bytes. MD5
    // 2235ba113bdfd0c5f81c7d10fd755a43. SHA-256
    // eaf4dd38a3b31544f1b6bd74f818ecc0327b036a6307a4d9a3a902bf434ea47e.
    // Do not replay. Do not apply to Production.
    version: "20261207120000",
    filename: "20261207120000_telloya_setup_handover_v1.sql",
    step: "Telloya setup handover",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya setup handover",
      probe: "public.admin_commercial_record_confirmed_preferences_v1",
    },
  },
  {
    // Applied once on hosted DEV. A recorded telephone allocation stays
    // complete after forwarding and later lifecycle states. No data change.
    // Repository file: 29617 bytes. MD5 4f84f0f939fd5187b2967db8b8dc63c7.
    // SHA-256 62a639ae81501c9500b132e2bff6f0c7c7b2170c767aa9c8d562375c9e9e5580.
    // Do not replay. Do not apply to Production.
    version: "20261207180000",
    filename: "20261207180000_telloya_allocation_projection_lifecycle_v1.sql",
    step: "Telloya allocation projection lifecycle",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya allocation projection lifecycle",
      probe: "admin_private.commercial_persistent_allocation_id_v1",
    },
  },
  {
    // Applied once on hosted DEV. A never-connected controlled web call can
    // be closed from authoritative provider evidence. No data change.
    // Repository file: 9910 bytes. MD5 a59b462cfe97bbfa298790a981018035.
    // SHA-256 b7300a603479c65fbd53db831d144f74788f201c59910d49316abf89e75ab569.
    // Do not replay. Do not apply to Production.
    version: "20261208120000",
    filename: "20261208120000_telloya_unconnected_test_recovery_v1.sql",
    step: "Telloya unconnected test recovery",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya unconnected test recovery",
      probe: "public.admin_commercial_settle_agent_test_call_v1",
    },
  },
  {
    // Applied once on hosted DEV. A completed provider-ended conversation is
    // restored for its first staff assessment. No data change.
    // Repository file: 64317 bytes. MD5 6ff9cca0effe24d7bf9ff8217033a819.
    // SHA-256 0c068c36ab696ac3e98b72813db910b2d96462bb137a9514f761f954c87417c6.
    // Do not replay. Do not apply to Production.
    version: "20261208150000",
    filename: "20261208150000_telloya_completed_test_restore_v1.sql",
    step: "Telloya completed test restore",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya completed test restore",
      probe: "public.admin_commercial_read_agent_test_attempt_v1",
    },
  },
  {
    // Applied once on hosted DEV. Customer demonstration and receptionist
    // acceptance follow a verified internal test. One draft communication
    // template row. Do not replay. Do not apply to Production.
    // Repository file: 87939 bytes. MD5 5174f7b557145e7b820c6455a20f4d16.
    // SHA-256 5a77f327725ad51dc37a36e97b6b0bd5aed8dd11ed7137c4a3d787c8f747f31c.
    version: "20261208180000",
    filename: "20261208180000_telloya_customer_demonstration_v1.sql",
    step: "Telloya customer demonstration",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya customer demonstration",
      probe: "public.admin_commercial_receptionist_demonstration_v1",
    },
  },
  {
    // Applied to DEV as ledger entry 149. Do not replay. Do not apply to Production.
    // A passed connection cannot be recorded, and live activation stays closed.
    // Repository file: 72590 bytes. MD5 2a0a28ea16d9980aa1582ecbf26dbddc.
    // SHA-256 06ecfaed9027ebca951ed5c6cf014f256d7297175d21851f587c7d565bb2f021.
    version: "20261208210000",
    filename: "20261208210000_telloya_connection_readiness_v1.sql",
    step: "Telloya connection and activation readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya connection and activation readiness",
      probe: "public.admin_commercial_connection_verification_v1",
    },
  },
  {
    // Applied to DEV as ledger entry 150. Do not replay. Do not apply to Production.
    // Earlier source-only notes describe the status before this ledger read.
    // Customer forwarding confirmation and the published receptionist snapshot.
    // Confirmation is not verification, and live activation stays closed.
    // Do not replay 20261208210000.
    // Repository file: 102826 bytes. MD5 09f88c82cd1b8da441b393ca44710567.
    // SHA-256 b8c74ee7082a4d640152c8665c48994c3d05b1833be90214e249d08496f3f7cf.
    version: "20261209140000",
    filename: "20261209140000_telloya_customer_experience_v1.sql",
    step: "Telloya customer experience",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya customer experience",
      probe: "public.customer_portal_forwarding_confirmation_v1",
    },
  },
  {
    // Applied to DEV as ledger entry 151. Do not replay. Do not apply to Production.
    // Earlier source-only notes describe the status before this ledger read.
    // Telephone preparation, controlled test sessions, and correlation of an
    // open test window onto the existing Retell ingest.
    // Does not drop service_provisions_live_closed. Do not replay 20261209140000.
    // Repository file: 193218 bytes. MD5 e8d9115460eda429f3e51f6e5d74099b.
    // SHA-256 4786d57935f174a3664d765667bea389fb09240db2e34b929efe6bb78998c130.
    version: "20261209160000",
    filename: "20261209160000_telloya_voice_operations_v1.sql",
    step: "Telloya voice operations",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya voice operations",
      probe: "public.admin_commercial_open_telephone_test_v1",
    },
  },
  {
    // Applied to DEV as ledger entry 152. Do not replay. Do not apply to Production.
    // Earlier source-only notes describe the status before this ledger read.
    // Names the public ingest and diagnostic arguments PostgREST matches.
    // Does not change the ingest body.
    // Repository file: 12873 bytes. MD5 ea7866786e8339e8887e8c080fdf5b67.
    // SHA-256 2f45869a8516b7e8316f2a07c603ebd316fb91e6e4051b6bfb8b2d54241722f4.
    version: "20261210120000",
    filename: "20261210120000_telloya_operational_rpc_names_v1.sql",
    step: "Telloya operational RPC names",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya operational RPC names",
      probe: "public.telloya_operational_ingest_event_v1",
    },
  },
  {
    // Applied to DEV as ledger entry 153. Do not replay. Do not apply to Production.
    // Earlier source-only notes describe the status before this ledger read.
    // Branded controlled-test notice version 2 stays DRAFT.
    // Customer summary reads are scoped to the summary on screen.
    // Do not replay 20261210120000.
    // Repository file: 37021 bytes. MD5 bcb6d69342909a0212bce6d4b098848c.
    // SHA-256 912e6ec75bfa93c42e5a9af5d1454193cfbc73266e86b42ad0093a4c96ee9347.
    version: "20261210140000",
    filename: "20261210140000_telloya_test_notice_presentation_v1.sql",
    step: "Telloya test notice presentation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya test notice presentation",
      probe: "public.admin_commercial_preview_test_notice_v1",
    },
  },
  {
    // Completed-call metering. Applied once on DEV as ledger entry 154.
    // Head 20261211160000. Do not replay this file. Do not apply it to Production.
    // Earlier notes that called it source-only describe the status before this ledger read.
    // Historical 60-second reservation rows are not deleted. New bindings store
    // 0 seconds. No charge, message, LIVE change, or forwarding verification.
    version: "20261211160000",
    filename: "20261211160000_telloya_completed_call_metering_v1.sql",
    step: "Telloya completed-call metering",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya completed-call metering",
      probe: "admin_private.commercial_usage_reserve_inbound_v1",
    },
  },

  {
    // Operational call admission. Applied once on DEV. The previous verified DEV
    // ledger was 155 entries ending at 20261211210000. Do not replay this file. Do not
    // apply it to Production. Repository file: 37442 bytes.
    // MD5 5d52078b38059487bdf1b91a77336936.
    // SHA-256 0c8d6c58890777854b330a0fa53d755571b58db2c08a09e086e26ad30ba5a8a4.
    version: "20261211210000",
    filename: "20261211210000_telloya_operational_admission_v1.sql",
    step: "Telloya operational call admission",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya operational call admission",
      probe: "public.commercial_operational_reserve_inbound_v1",
    },
  },

  {
    // Closed activation readiness. Applied once on DEV. The verified DEV ledger
    // is 156 entries ending at 20261212150000. Do not replay this file. Do not
    // apply it to Production. No release row, no LIVE change, no forwarding
    // proof, and no mail send.
    version: "20261212150000",
    filename: "20261212150000_telloya_activation_readiness_v1.sql",
    step: "Telloya activation readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya activation readiness",
      probe: "public.admin_telloya_activation_command_v1",
    },
  },

  {
    // Connection preparation form. Applied once on DEV. Do not replay it.
    // Do not apply it to Production. A draft does not release the answering
    // number. A record does not mark forwarding verified and does not turn
    // answering on.
    version: "20261212230000",
    filename: "20261212230000_telloya_connection_preparation_form_v1.sql",
    step: "Telloya connection preparation form",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya connection preparation form",
      probe: "public.admin_commercial_save_connection_preparation_v1",
    },
  },

  {
    // Evidence contract for connection instructions. Applied once on hosted DEV
    // as ledger entry 158. Do not replay it. Do not apply it to Production.
    // Sharing a guide does not release
    // the answering number. A separate release command can succeed only for a
    // server-built catalogue service when the controlled-test checks pass.
    // It does not mark forwarding verified and does not turn answering on.
    version: "20261213000000",
    filename: "20261213000000_telloya_connection_preparation_contract_v1.sql",
    step: "Telloya connection preparation contract",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya connection preparation contract",
      probe: "admin_private.connection_preparation_contract_met_v1",
    },
  },
  {
    // Operational call journey. Applied once on hosted DEV as ledger entry 159.
    // Do not replay it. Do not apply it to Production. It does not activate a
    // customer or turn answering on.
    version: "20261213210000",
    filename: "20261213210000_telloya_operational_mvp_v1.sql",
    step: "Telloya operational MVP",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya operational MVP",
      probe: "admin_private.commercial_connection_sync_readiness_v1",
    },
  },
  {
    // Customer setup projection. Applied to DEV. Do not replay. Do not apply
    // it to Production. It does not release a number by itself, mark
    // forwarding verified, or turn answering on.
    version: "20261214000000",
    filename: "20261214000000_telloya_setup_handover_projection_v1.sql",
    step: "Telloya setup handover projection",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya setup handover projection",
      probe: "admin_private.commercial_forwarding_projection_v1",
    },
  },
  {
    // Subscription lifecycle reads and the stale-failure guard. Applied to
    // DEV. Do not replay. Do not apply it to Production. It does not call
    // Stripe, send mail, change a price, or turn answering on.
    version: "20261214120000",
    filename: "20261214120000_commercial_subscription_lifecycle_reads_v1.sql",
    step: "Commercial subscription lifecycle reads",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Commercial subscription lifecycle reads",
      probe: "public.customer_portal_commercial_billing_v1",
    },
  },
  {
    // Managed Business Number add-on schema, catalogue amount extension, and
    // application-side routing ledger. Applied to DEV. Do not replay. Do not
    // apply it to Production. It does not provision a telephone number, call
    // Stripe, send mail, change a live price, or turn answering on.
    version: "20261218230000",
    filename: "20261218230000_telloya_managed_business_number_v1.sql",
    step: "Telloya Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya Managed Business Number",
      probe: "admin_private.commercial_offer_managed_number",
    },
  },
  {
    // Corrective Telloya enquiry allowlist for connectionPreference and
    // forwardingSupport. Applied to DEV. Do not replay. Do not apply it to
    // Production. It does not send mail, change a live price, or replay
    // 20261218230000.
    version: "20261219180000",
    filename: "20261219180000_telloya_enquiry_connection_preference_v1.sql",
    step: "Telloya enquiry connection preference",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya enquiry connection preference",
      probe: "admin_private.valid_enquiry_v1",
    },
  },
  {
    // Forward-only offer email composition from the saved draft or issued offer,
    // including Managed Business Number. Applied to DEV. Do not replay. Do not
    // apply it to Production. It does not send mail, change a live price, or
    // replay 20261201120000, 20261218230000, or 20261219180000.
    version: "20261220120000",
    filename: "20261220120000_telloya_offer_email_managed_number_v1.sql",
    step: "Telloya offer email Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya offer email Managed Business Number",
      probe: "public.telloya_offer_preview_v1",
    },
  },
  {
    // Forward-only prepare_offer transaction that persists Managed Business
    // Number, the £9.99 charge and 1,000 routing minutes before OFFERED.
    // Applied to DEV. Do not replay. Do not apply it to Production. It does
    // not send mail, change a live price, or replay 20261130140000,
    // 20261218230000, or 20261220120000.
    version: "20261220180000",
    filename: "20261220180000_telloya_prepare_offer_managed_number_v1.sql",
    step: "Telloya prepare offer Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya prepare offer Managed Business Number",
      probe: "public.telloya_prepare_offer_from_draft_v1",
    },
  },
  {
    // Forward-only offer-mail amount validation, HTML/text composition, and a
    // staff-authorised read-only readiness RPC. Applied to DEV. Do not replay.
    // Do not apply it to Production. It does not send mail, change a live
    // price, queue email, or replay 20261201120000, 20261220120000, or
    // 20261220180000.
    version: "20261220190000",
    filename: "20261220190000_telloya_offer_mail_managed_number_v1.sql",
    step: "Telloya offer mail Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya offer mail Managed Business Number",
      probe: "public.telloya_offer_mail_readiness_v1",
    },
  },
  {
    // Forward-only customer onboarding eligibility that reuses
    // commercial_offer_classify_v1, plus Managed Business Number services,
    // invitation-bound offer continue, and dual-wording email validation.
    // Applied to DEV. Do not replay. Do not apply it to Production. It does
    // not change catalogue prices, Stripe, telephony, DEV offer rows, or
    // approved agreements. Do not replay 20261103120000, 20261202200000,
    // 20261218230000, or 20261220190000.
    version: "20261220200000",
    filename: "20261220200000_customer_offer_eligibility_managed_number_v1.sql",
    step: "Customer offer eligibility Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Customer offer eligibility Managed Business Number",
      probe: "public.customer_portal_invitation_offer_ref_v1",
    },
  },
  {
    // Owner-approved Telloya connection agreement TELLOYA-REVIEW-2026-12-20-C.
    // Inserts the approved row and retargets currently effective Telloya
    // plans that still name TELLOYA-REVIEW-2026-11-28-B. Issued offers keep
    // their snapshotted terms. Applied to DEV. Do not replay. Do not apply to
    // Production.
    version: "20261220210000",
    filename: "20261220210000_telloya_connection_agreement_v1.sql",
    step: "Telloya connection agreement",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya connection agreement",
      probe: "admin_private.telloya_adopt_connection_agreement_v1",
    },
  },
  {
    version: "20261221120000",
    filename: "20261221120000_telloya_issued_offer_revision_v1.sql",
    step: "Telloya issued offer revision",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya issued offer revision",
      probe: "public.telloya_offer_revision_v1",
    },
  },
  {
    version: "20261221140000",
    filename: "20261221140000_telloya_payment_prepare_managed_number_v1.sql",
    step: "Telloya payment prepare Managed Business Number",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya payment prepare Managed Business Number",
      probe: "public.customer_portal_commercial_payment_prepare_v1",
    },
  },
  {
    version: "20261221180000",
    filename: "20261221180000_telloya_post_payment_setup_v1.sql",
    step: "Telloya post-payment Setup Centre and payment confirmation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya post-payment Setup Centre",
      probe: "public.customer_portal_ensure_telloya_payment_confirmation_v1",
    },
  },
  {
    version: "20261222120000",
    filename: "20261222120000_telloya_setup_defect_remediation_v1.sql",
    step: "Telloya setup defect remediation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya usage period labels",
      probe: "admin_private.customer_portal_telloya_period_label_v1",
    },
  },
  {
    version: "20261222180000",
    filename: "20261222180000_telloya_mbn_provisioning_progress_v1.sql",
    step: "Telloya Managed Business Number provisioning progress",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya Managed Business Number provisioning",
      probe: "public.admin_commercial_agent_test_preflight_v1",
    },
  },
  {
    version: "20261222210000",
    filename: "20261222210000_telloya_dev_test_number_release_v1.sql",
    step: "Telloya DEV test-number release",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya DEV test-number release",
      probe: "public.admin_commercial_release_test_number_v1",
    },
  },
  {
    version: "20261223120000",
    filename: "20261223120000_telloya_setup_activation_readiness_v1.sql",
    step: "Telloya telephone setup and activation readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya activation readiness evaluate",
      probe: "public.admin_telloya_activation_command_v1",
    },
  },
  {
    version: "20261223140000",
    filename: "20261223140000_telloya_customer_journey_polish_v1.sql",
    step: "Telloya customer journey polish",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya customer journey polish",
      probe: "public.admin_receptionist_review_mail_attach_v1",
    },
  },
  {
    version: "20261223180000",
    filename: "20261223180000_telloya_receptionist_reapproval_v1.sql",
    step: "Telloya receptionist reapproval after setup invalidation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya receptionist reapproval",
      probe: "admin_private.current_receptionist_acceptance_v1",
    },
  },
  {
    version: "20261223200000",
    filename: "20261223200000_telloya_operational_e2e_v1.sql",
    step: "Telloya operational E2E, DEV mail parity, and email brand",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya operational E2E",
      probe: "public.admin_telloya_dev_operational_grant_v1",
    },
  },
  {
    version: "20261223210000",
    filename: "20261223210000_telloya_activation_lifecycle_v1.sql",
    step: "Telloya paid entitlement lifecycle and DEV activation confirmation v3",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya activation lifecycle",
      probe: "admin_private.telloya_apply_paid_entitlement_v1",
    },
  },
  {
    version: "20261224120000",
    filename: "20261224120000_telloya_operational_inbound_caller_v1.sql",
    step: "Telloya operational inbound caller contract",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya operational inbound caller",
      probe: "public.commercial_operational_reserve_inbound_v1",
    },
  },
  {
    version: "20261224180000",
    filename: "20261224180000_telloya_e2e_remediation_v1.sql",
    step: "Telloya final Twilio E2E remediation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya E2E remediation",
      probe: "admin_private.telloya_dev_operational_grant_enforce_due_v1",
    },
  },
  {
    // Applied once to canonical DEV profilerelaunch-clean-dev
    // (zxrpyhqjlkkyjphctiam). Do not replay. Do not apply to Production.
    // Distinguishes DEV operational suspension from incomplete setup in
    // Customer Portal historical reads. Cancellation, a revoked entitlement
    // and an expired entitlement take precedence over a SUSPENDED provision
    // and over an activation hold. It does not send mail, change provider
    // routing, or restart onboarding.
    version: "20261224200000",
    filename: "20261224200000_telloya_service_lifecycle_v1.sql",
    step: "Telloya service lifecycle historical portal reads",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya service lifecycle",
      probe: "admin_private.customer_portal_telloya_next_action_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Admits a Managed Business Number inbound before any mobile or AI dial.
    // Ordinary Twilio numbers are refused. Controlled setup uses an open
    // DIRECT_REACHABILITY session for the exact DEV customer, DID and
    // approved caller and does not mark verification passed. It does not send
    // mail, change provider routing, or consume AI minutes for a mobile ring.
    version: "20261225120000",
    filename: "20261225120000_telloya_managed_routing_admit_v1.sql",
    step: "Telloya managed routing caller admission",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing admission",
      probe: "public.telloya_managed_routing_admit_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Controlled DIRECT_REACHABILITY calls never consume customer routing or
    // operational AI allowance. Admit auto-detects an Admin-opened test
    // session. AI reservation stays on admit-ai with a stable call id.
    // Carrier seconds are stored separately from allowance. It does not send
    // mail, charge overage, or change provider routing.
    version: "20261225140000",
    filename: "20261225140000_telloya_managed_routing_settlement_v1.sql",
    step: "Telloya managed routing settlement and Admin routing tests",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing settlement",
      probe: "public.telloya_managed_routing_ingest_event_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Controlled tests bind the verified customer agent and published version.
    // Call classification is stored against the call identity at admit.
    // Customer allowance requires a matching authorised admission or
    // reservation. It does not send mail, charge overage, or change provider
    // routing.
    version: "20261225160000",
    filename: "20261225160000_telloya_managed_routing_admission_bind_v1.sql",
    step: "Telloya managed routing admission binding and call-identity metering",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing admission binding",
      probe: "public.telloya_managed_routing_open_test_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Audited VoIPline/Asterisk verification binds the dedicated Managed
    // Business Number DID. Does not fabricate a Retell phone-number API read,
    // allocate a conversation-test number, or set LIVE.
    version: "20261225180000",
    filename: "20261225180000_telloya_managed_routing_provider_verify_v1.sql",
    step: "Telloya managed routing VoIPline/Asterisk provider verification",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing provider verification",
      probe: "public.telloya_managed_routing_verify_provider_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Managed Business Number readiness, published-version re-verification,
    // and genuine controlled routing-test evidence. Does not manufacture
    // Retell QA or set LIVE.
    version: "20261225200000",
    filename: "20261225200000_telloya_managed_routing_journey_v1.sql",
    step: "Telloya managed routing journey readiness and evidence",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing journey",
      probe: "public.telloya_managed_routing_evidence_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Managed Business Number provision progress from NUMBER_REQUIRED to
    // AWAITING_CONFIRMATION when current provider binding and controlled
    // routing evidence are valid. Authorised reconcile repairs already-passed
    // setups without a repeat live call. Does not set LIVE or bypass customer
    // approval.
    version: "20261225220000",
    filename: "20261225220000_telloya_managed_routing_progress_v1.sql",
    step: "Telloya managed routing demonstration readiness",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed routing demonstration readiness",
      probe: "public.telloya_managed_routing_reconcile_progress_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Managed Business Number connection projection, all-location summary and
    // notice evidence, and portal controlled-test summaries. Does not
    // manufacture evidence or set LIVE.
    version: "20261225240000",
    filename: "20261225240000_telloya_managed_activation_journey_v1.sql",
    step: "Telloya managed activation journey",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya managed activation journey",
      probe: "admin_private.commercial_connection_projection_managed_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // Customer AI and Managed Business Number allowances consume eligible
    // seconds. Historical usage rows are not rewritten. Provider ceil-minutes
    // stay on the raw routing row. Automated overage charging stays disabled.
    // containsDataChange is true because existing reservation rows are
    // backfilled: reserved_seconds = reserved_minutes * 60. Warning
    // used_seconds stays nullable and is not invented from rounded minutes.
    version: "20261226010000",
    filename: "20261226010000_telloya_usage_seconds_metering_v1.sql",
    step: "Telloya usage seconds metering",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya usage seconds metering",
      probe: "admin_private.telloya_managed_routing_used_seconds_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // CREATE OR REPLACE only: evidence request plain text gains the company
    // legal footer, and the DEV mail origin allowlist accepts the Recovery
    // light logo URL already used by TypeScript customer mail. No rows change.
    version: "20261226180000",
    filename: "20261226180000_profilerelaunch_recovery_email_origin_v1.sql",
    step: "ProfileRelaunch Recovery email origin",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "ProfileRelaunch Recovery email origin",
      probe: "admin_private.dev_mail_link_reason_core_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to Production.
    // CREATE OR REPLACE of quote_offer_snapshot_reason_v1 so concise Managed
    // Review / Managed Relaunch SUCCESS_FEE emails validate quotation
    // reference, service, contracted price, currency, Pay today vs success
    // fee, and success conditions in both HTML and plain text. Extra custom
    // stored lines must appear in both channels. Existing Guided and previous
    // Managed snapshots remain valid. The transient connector-generated
    // version was reconciled to this canonical version.
    version: "20261226200000",
    filename: "20261226200000_managed_quote_offer_email_snapshot_v1.sql",
    step: "Managed quotation email snapshot",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "quotation email snapshot",
      probe: "admin_private.quote_offer_snapshot_reason_v1",
    },
  },
  {
    // Applied once to hosted canonical DEV. Do not replay. Do not apply to
    // Production. Adds admin_draft_authorization_request_v1, live
    // authorization-request revalidation at queue and load_send, and CASE_UPDATE
    // origin extraction in communication_load_send_v1.
    version: "20261226220000",
    filename: "20261226220000_authorization_request_draft_v1.sql",
    step: "Authorization request draft",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "authorization request draft",
      probe: "public.admin_draft_authorization_request_v1",
    },
  },
  {
    // Applied once to hosted canonical DEV. Do not replay. Do not apply to
    // Production. Enforces the pack-create activation gate inside
    // admin_prepared_pack_command_v1 so a direct RPC cannot draft a pack
    // before PREPARATION.
    version: "20261226230000",
    filename: "20261226230000_pack_draft_activation_gate_v1.sql",
    step: "Pack draft activation gate",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "pack draft activation gate",
      probe: "public.admin_prepared_pack_command_v1",
    },
  },
  {
    // Applied to canonical DEV. Do not replay. Do not apply to Production.
    // Projects customer Google Manager access from current
    // location_manager_access rows onto the owned-case service RPC. Also
    // aligns managed notice snapshot copy with Managed Review and the
    // contracted success-fee invoice sentence.
    version: "20261227120000",
    filename: "20261227120000_customer_portal_google_access_v1.sql",
    step: "Customer portal Google access",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "customer portal Google access",
      probe: "public.customer_portal_case_service_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to
    // Production. CREATE OR REPLACE of quote_offer_snapshot_reason_v1 so
    // concise Managed SUCCESS_FEE emails validate Payable today / Conditional
    // success fee. Also projects intake/screening flags and communication
    // customerActionId on admin_case_flow_facts_v1. No Meadow or production
    // data changes.
    version: "20261227140000",
    filename: "20261227140000_profilerelaunch_experience_v1.sql",
    step: "ProfileRelaunch experience",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "ProfileRelaunch experience",
      probe: "admin_private.quote_offer_snapshot_reason_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Never replay 20261227140000. CREATE OR REPLACE of
    // create_case_intake_v1 so a later Get Help enquiry that reuses an
    // existing customer email cannot overwrite that customer's verified
    // identity or contact fields. submittedContactName and
    // submittedContactPhone are stored on the case intake snapshot.
    // Historical rows are not rewritten.
    version: "20261227160000",
    filename: "20261227160000_intake_preserve_customer_identity_v1.sql",
    step: "Intake identity preservation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "intake identity preservation",
      probe: "public.create_case_intake_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to
    // Production. Never replay 20261227160000. Never replay 20261227140000.
    // DROP/CREATE of customer_portal_message_threads_v1 and REPLACE of
    // customer_portal_message_entries_v1 so portal messages project a
    // customer-safe actionStatus from the communication that owns the action.
    // Closed conversations are not treated as completed actions.
    // Historical communications are not rewritten. Action identifiers are
    // not returned.
    version: "20261228120000",
    filename: "20261228120000_customer_portal_message_action_status_v1.sql",
    step: "Portal message action status",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "portal message action status",
      probe: "admin_private.customer_portal_linked_action_status_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to
    // Production. Never replay 20261228140000. Never replay 20261228120000.
    // CREATE OR REPLACE of customer_portal_linked_action_status_v1 so a
    // fulfilled evidence request projects as completed even when the
    // COMMUNICATION_ACCESS action remains OPEN. Historical rows are not
    // rewritten. Action identifiers are not returned.
    version: "20261228140000",
    filename: "20261228140000_customer_portal_evidence_message_status_v1.sql",
    step: "Portal evidence message status",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "portal evidence message status",
      probe: "admin_private.customer_portal_linked_action_status_v1",
    },
  },
  {
    // Applied once to canonical DEV. Do not replay. Do not apply to
    // Production. Never replay previously applied files.
    // Revokes leftover TRUNCATE/REFERENCES/TRIGGER/MAINTAIN on postgres-owned
    // public application tables and postgres table defaults (schema public and
    // global). Skips extension-managed tables. Fails closed on unresolved
    // effective leftovers, including PUBLIC and inherited grants. Does not
    // rewrite role memberships. Does not revoke SELECT/INSERT/UPDATE/DELETE.
    // Does not modify supabase_admin or Supabase-managed schemas.
    version: "20261230120000",
    filename: "20261230120000_public_table_privilege_hardening_v1.sql",
    step: "Public table privilege hardening",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "public table privilege hardening",
      probe: "public.cases",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Aligns customer_portal_telloya_enquiry_review_v1 with the
    // historical-access predicate used by the enquiry read RPC so entitled
    // owned historical enquiries can be reviewed while the service is
    // operationally suspended. Cancellation, revoked or expired entitlement,
    // setup and other negatives stay denied. EXECUTE remains
    // service_role-only. Review history stays append-only.
    version: "20261231120000",
    filename: "20261231120000_telloya_enquiry_review_historical_access_v1.sql",
    step: "Telloya historical enquiry review",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "Telloya historical enquiry review",
      probe: "public.customer_portal_telloya_enquiry_review_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Inserts seven DRAFT catalogue rows and replaces payment
    // and offer composer prose. Hosted DEV later approved those seven new
    // versions through the admin settings UI; 13 earlier catalogue rows
    // were unchanged. Does not rewrite queues or touch
    // TELLOYA_ACTIVATION_CONFIRMATION v1/v2/v3.
    version: "20261231230000",
    filename: "20261231230000_telloya_customer_email_copy_draft_v1.sql",
    step: "Telloya customer email copy draft",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: true,
    safeToReplay: false,
    verification: {
      category: "Telloya customer email copy draft",
      probe: "admin_private.telloya_payment_confirmation_compose_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Revokes leftover anon/authenticated sequence privileges,
    // postgres sequence UPDATE defaults, and unnecessary admin_private PUBLIC
    // EXECUTE, and pins the remaining non-empty SECURITY DEFINER search_paths
    // to empty. Preserves service_role object grants, owner rights, payment
    // ledger, agreement, Guard and provider event insert paths, and
    // supabase_admin managed defaults.
    version: "20270101180000",
    filename: "20270101180000_sequence_function_privilege_hardening_v1.sql",
    step: "Sequence and private-function privilege hardening",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "sequence and private-function privilege hardening",
      probe: "public.generate_case_public_ref",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. CREATE OR REPLACE of public.create_monitoring_request_v1
    // so a later public monitoring submission cannot overwrite an existing
    // customer's identity or contact. Submitted contact stays on the
    // monitoring snapshot. Does not rewrite historical rows, enable
    // MONITORING_PERSISTENCE_ENABLED, or change unrelated case or Telloya
    // functions. Never replay 20270101200000. Never replay 20270101180000.
    // Never replay 20261227160000.
    version: "20270101200000",
    filename: "20270101200000_monitoring_preserve_customer_identity_v1.sql",
    step: "Monitoring intake identity preservation",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "monitoring intake identity preservation",
      probe: "public.create_monitoring_request_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Evidence-upload begin receipt replay must recheck current
    // authority instead of returning historic success. Preserves signatures,
    // role grants, SECURITY DEFINER, empty search_path, original fingerprint
    // and receipt lock. Does not rewrite historical rows, switch buckets,
    // reset customer data, or enable MONITORING_PERSISTENCE_ENABLED.
    // Never replay 20270101200000. Never replay 20270101180000.
    version: "20270102120000",
    filename: "20270102120000_customer_evidence_begin_receipt_current_v1.sql",
    step: "Customer evidence begin receipt current authority",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "customer evidence begin receipt current authority",
      probe: "public.customer_evidence_begin_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Payment command receipts are idempotency evidence only and
    // must recheck current session, owned case, selector, action, order,
    // obligation, attempt and lane before returning provider-bound success,
    // resume or needs_cancel. Preserves signatures, role grants, SECURITY
    // DEFINER, empty search_path, original fingerprint and receipt lock.
    // Does not rewrite historical rows. Never replay 20270102140000.
    // Never replay 20270102120000. Never replay 20270101200000.
    // Never replay 20270101180000.
    version: "20270102140000",
    filename: "20270102140000_customer_payment_retry_authority_current_v1.sql",
    step: "Customer payment retry current authority",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "customer payment retry current authority",
      probe: "public.customer_portal_payment_command_v1",
    },
  },
  {
    // Applied once to canonical DEV. Never replay. Do not apply to
    // Production. Guard command receipts are idempotency evidence only and
    // must recheck current session, coverage, action, membership,
    // subscription, offer, consent, cancellation intent and lane before
    // returning provider-bound success. Preserves signatures, role grants,
    // SECURITY DEFINER, empty search_path, original fingerprint and receipt
    // lock. Does not rewrite historical rows. Never replay 20270102160000.
    // Never replay 20270102140000. Never replay 20270102120000.
    // Never replay 20270101200000. Never replay 20270101180000.
    version: "20270102160000",
    filename: "20270102160000_customer_guard_subscription_authority_current_v1.sql",
    step: "Customer Guard subscription current authority",
    kind: "additive",
    appliedToDev: true,
    containsDataChange: false,
    safeToReplay: false,
    verification: {
      category: "customer Guard subscription current authority",
      probe: "public.customer_portal_guard_command_v1",
    },
  },
]

/**
 * The newest migration in the repository. A project rebuilt from source
 * receives the whole chain, so a clean-schema rehearsal records this as its
 * schema head.
 */
export const migrationHead = migrationChain[migrationChain.length - 1]

/**
 * Current verified state (2027-01-02): canonical DEV profilerelaunch-clean-dev
 * (zxrpyhqjlkkyjphctiam) hosted ledger 208 entries, latest applied version
 * `20270102160000`. Repository chain 207 versions ending at `20270102160000`.
 * pendingMigrations() is empty.
 * Hosted ledger is 208 / 207 applied.
 * `20270102160000_customer_guard_subscription_authority_current_v1.sql` is applied
 * once. Never replay 20270102160000. Do not apply it to Production.
 * `20270102140000_customer_payment_retry_authority_current_v1.sql` is applied
 * once. Never replay 20270102140000. Do not apply it to Production.
 * `20270102120000_customer_evidence_begin_receipt_current_v1.sql` is applied
 * once. Never replay 20270102120000. Do not apply it to Production.
 * `20270101200000_monitoring_preserve_customer_identity_v1.sql` is applied
 * once. Never replay 20270101200000. Do not apply it to Production.
 * 20270101180000_sequence_function_privilege_hardening_v1.sql is
 * applied once. Never replay 20270101180000. Do not apply it to Production.
 * 20261231230000_telloya_customer_email_copy_draft_v1.sql is
 * applied once. Never replay it. Do not apply it to Production.
 * 20261231120000_telloya_enquiry_review_historical_access_v1.sql is
 * applied once. Never replay it. Do not apply it to Production.
 * Never replay 20261230120000. Do not apply it to Production.
 * Never replay 20261228140000. Do not apply it to Production. Never replay
 * 20261228120000. Do not apply it to Production. Never replay
 * 20261227160000. Never replay 20261227140000. Never replay 20261227120000. 20261226220000 and
 * 20261226230000 are recorded as applied to hosted canonical DEV. Do not
 * replay them. Do not apply them to Production.
 * Do not replay 20261226200000. Do not apply 20261226200000 to Production.
 * Do not replay 20261226180000. Do not apply it to Production.
 * Extra hosted entry `20261223232003` is DEV-only infrastructure
 * provenance and is not in this chain. See apps/admin/lib/recovery/canonical-dev.ts.
 *
 * Historical observations (not the active gate): earlier comments recorded
 * ledger head `20261224180000` (entry 181) with eight pending files. Those
 * eight files are now applied. Do not replay them. Do not apply them to
 * Production. `20261224180000` was applied once and must not be replayed. `20261213210000` was applied once and must not be replayed. `20261213000000` was applied once to DEV and must not be
 * replayed. Do not apply it to Production. `20261212230000` was applied once to DEV and must not be
 * replayed. Do not apply it to Production. `20261212150000` was applied once to DEV and must not be
 * replayed. Do not apply it to Production. `20261211210000` was applied once
 * to DEV and must not be replayed. Do not apply it to Production.
 * Historical pending lists that named `20261224200000` through `20261225240000` are obsolete; those files are applied. `20261224180000` was applied once and `20261211160000` was applied once and
 * must not be replayed. `20261210140000`, `20261210120000`,
 * `20261209160000`, and `20261209140000` are applied on DEV and must not be
 * replayed. Do not apply them to Production. Earlier notes that called
 * `20261211160000` source-only describe the status before this ledger read.
 * The previous verified DEV ledger contained 153 entries and ended at
 * `20261210140000`. The previous verified DEV ledger contained 149 entries
 * and ended at `20261208210000`.
 * `20261207180000` is applied exactly once and must not be replayed.
 * `20261207120000` is applied exactly once and must not be replayed.
 * `20261207010000` is applied exactly once and must not be replayed.
 * The previous live DEV ledger contained 138 entries and ended at
 * `20261203120000`. The previous ledger contained 137 entries and ended at
 * `20261203010000`. The previous ledger contained 136 entries and ended at
 * `20261202200000`. The previous ledger contained 131 entries and ended at
 * `20261130140000`. The previous ledger contained 127 entries and ended at
 * `20261128140000`. The previous ledger contained 124 entries and ended at
 * `20261113120000`. The ledger before that contained 123 entries and ended at
 * `20261112223000`. The ledger before that contained 122 entries and ended at
 * `20261112210000`. The ledger before that contained 121 entries and ended at
 * `20261112180000`. The ledger before that contained 120 entries and ended at
 * `20261112120000`. The ledger before that contained 119 entries and ended at
 * `20261111130000`. The ledger before that contained 118 entries and ended at
 * `20261110170000`. The ledger before that contained 117 entries and ended at
 * `20261107120000`. The ledger before that contained 116 entries and ended at
 * `20261107110000`. The ledger before that contained 115 entries and ended at
 * `20261106200000`. The ledger before that contained 114 entries and ended at
 * `20261106140000`. The ledger before that contained 112 entries and ended at
 * `20261106003939`.
 * `20261201120000` telloya_offer_premium_email_v2 was applied once to DEV
 * (draft V2 catalogue row present; delivered V1 preserved) and must not be
 * replayed. Do not apply `20261201120000` to Production.
 * `20261130150000` telloya_offer_immediate_dispatch_v1 was applied once to DEV
 * and must not be replayed. Do not apply `20261130150000` to Production.
 * `20261128120000`, `20261128130000` and `20261128140000` were applied once to
 * DEV on 2026-11-28 (ADMIN-TY-R9-06) and must not be replayed. Do not apply
 * any of them to Production. `20261106120000` and `20261106140000` were applied
 * once and must not be replayed. Do not apply either file to Production. The
 * seven commercial migrations through
 * admin_commercial_record_forwarding_instructions_v1 were applied once to DEV
 * project rmzozuiamjcclvtgutgd. The previous ledger contained 105 entries and
 * ended at `20261105120000`. Telloya voice persistence was applied once to DEV
 * project rmzozuiamjcclvtgutgd.
 * The repository file is unchanged: 29,033 characters, MD5
 * e786c89df769c12f71d8815011a5c1b5, SHA-256
 * e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3,
 * GitHub SQL blob SHA 03afff8e2a0edf9e965bb8add3ab50b650d5fa73.
 * Schema and functions only. containsDataChange is false.
 * No commercial subscription or Telloya entitlement was created.
 * Begin setup is applied later in this chain. Do not replay `20261105120000` or apply
 * it to Production. The previous head `20261104220000` had 104 entries.
 * Commercial setup handover was applied once to DEV project rmzozuiamjcclvtgutgd.
 * The repository file is 25,436 characters. MD5
 * 690e88917f0166f376d3e8189b60b427. SHA-256
 * dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3.
 * GitHub SQL blob SHA 639b5c553348537db401e46c15fa7af7bb6d95a3.
 * Public Admin and Customer handover RPCs are service-role-only.
 * Existing customer_portal_products_v1 permissions were preserved.
 * Invalid Admin and customer sessions were rejected. No settlement,
 * entitlement or provisioning data was created. service_provisions_live_closed
 * remains enforced. Commercial feature flags remain OFF.
 * Schema and function changes only. containsDataChange is false.
 * Do not replay `20261104220000` or apply it to Production. The previous
 * head `20261104190000` had 103 entries. Commercial
 * payment settlement was applied once to DEV. The repository file is
 * 71,495 characters. MD5 f09048135272dbc84b7ff1c794f18361. SHA-256
 * 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1.
 * Service-role-only settlement RPC permissions were verified.
 * Ordinary payment-evidence inserts remain blocked. Invalid invoice claims
 * and untrusted settlement payloads were rejected. No commercial subscription
 * or payment evidence was created. Commercial feature flags remain OFF.
 * Schema and function changes only. containsDataChange is false.
 * Do not replay `20261104190000` or apply it to Production. The previous
 * head `20261103230000` had 102 entries. Commercial
 * payment verification was applied once to DEV. The repository file is
 * 12,838 characters. MD5 de03ef27a623a72ae3e4015a33782406. SHA-256
 * 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a.
 * The new public verification functions are restricted to service_role.
 * Invalid provider references are rejected. The commercial payment-evidence
 * blocking trigger remains intact. No commercial subscription or payment
 * evidence was created. Commercial feature flags remain OFF. The Checkout
 * session constraint supports legitimate Stripe test and live ids.
 * Do not replay `20261103230000` or apply it to Production. The previous
 * head `20261103213000` had 101 entries. Commercial payment preparation was
 * applied once to DEV. The repository file is 44,920 characters. MD5
 * 8db49c31c5d8b41e93e3768017120137. SHA-256
 * 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d.
 * Schema and function changes only. containsDataChange is false.
 * Payment-preparation functions and permissions were verified.
 * Invalid-session and unknown-operation checks passed. No customer or
 * payment records were created. Commercial feature flags remain OFF.
 * Do not replay `20261103213000` or apply it to Production. The previous
 * head `20261103200518` had 100 entries. The head before that,
 * `20261103140000`, had 99 entries. Telloya Phase 05A-02 validation was
 * applied once to DEV. The repository file is 10,317 characters. MD5
 * ce8975868e0727760bb283a99b2f5dc9. SHA-256
 * d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab.
 * CREATE OR REPLACE of admin_private.valid_enquiry_v1 only. Signature,
 * IMMUTABLE, search_path and grants are unchanged. containsDataChange is
 * false. Live validator checks passed. Permissions are unchanged. No enquiry
 * or email was created. Telloya feature flags remain false. Do not replay
 * `20261103200518` or apply it to Production. The previous head
 * `20261103120000` had 98 entries. Commercial offer acceptance was
 * applied once to DEV. The repository file is 60,883 characters. SHA-256
 * 8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76.
 * containsDataChange is false. No plan, agreement, subscription, payment,
 * or acceptance was created. The public offer functions are service-role-only.
 * RLS is enabled. An invalid session is rejected. Customer commercial offer
 * read and accept flags remain off. Do not replay `20261103140000` or apply
 * it to Production. The previous head `20261102200000` had 97 entries. Telloya
 * enquiry infrastructure was applied once to DEV on 2026-11-03, preserving
 * its canonical version and complete original 14,815-character SQL.
 * Schema/function changes only: nullable public_ref, TY reference generation,
 * backward-compatible enquiry and Admin RPCs. containsDataChange is false.
 * The public enquiry RPCs grant EXECUTE only to service_role; enquiries RLS
 * remains enabled. Verification created no enquiry or email. Do not replay
 * `20261102200000` or apply it to Production. The preceding DEV head
 * `20261102110000` had 96 ledger entries. Its invitation catalogue DML
 * sets containsDataChange true. Do not replay it or apply it to Production.
 * TELLOYA_ENQUIRY_ENABLED remains false in Vercel Preview/develop.
 * The previous head `20261101200000` remains applied. The verified live DEV
 * ledger previously contained 95 entries and ended there. The products file is
 * schema only, so containsDataChange stays false.
 * Do not replay `20261101200000`. It is not applied to Production. It created
 * no customer, subscription, entitlement, provision, allocation, or invitation
 * rows. public.customer_portal_products_v1(text) is service-role-only. The
 * ledger statement is one statement of 20,248 characters. SHA-256
 * 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148.
 * The previous head `20261101190000` remains applied. The invited mailbox file
 * is schema only, so containsDataChange stays false. Do not replay
 * `20261101190000`. It is not applied to Production.
 * Existing contact verifications remain 4, all ADMIN_RECORDED. MAILBOX_OTP
 * records are 0. Invitations are 0. Commercial subscriptions are 0. The five
 * new public invited OTP functions are service-role-only. The ledger statement
 * is one statement of 33,172 characters. SHA-256
 * 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67.
 * The previous head `20261101180000` remains applied. The onboarding file is
 * schema only, so containsDataChange stays false. Do not replay
 * `20261101180000`. It is not applied to Production.
 * No customer, invitation, subscription, or payment rows were created. Both
 * new onboarding history tables have RLS enabled. The new Admin commands are
 * service-role-only. The ledger statement is one statement of 45,724
 * characters. SHA-256
 * 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494.
 * The previous head `20261101170000` remains applied. The commercial foundation
 * file is schema only, so containsDataChange stays false. Do not replay
 * `20261101170000`. It is not applied to Production. No customer, subscription,
 * entitlement, or payment rows were created. All 15 commercial tables exist
 * and have RLS enabled. The ledger statement is one statement of 51,901
 * characters. SHA-256
 * 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb.
 * The previous head `20261031160000` remains applied. The idle-timeout file
 * updates existing session rows outside a function body, so containsDataChange
 * is true. Do not replay `20261031160000`. It is not applied to Production.
 * Customer case-reference subjects were applied once to DEV and must not be
 * replayed. Do not replay `20261031150000`. It is not applied to Production.
 * Guided customer outcome and Guided pack-ready dispatch were applied once to
 * DEV and must not be replayed. Do not replay `20261031140000` or
 * `20261031120000`. They are not applied to Production. Guided payment request
 * after acceptance, Guided assessment basis and Guided pack stage sync were
 * applied once to DEV and must not be replayed. Do not replay `20261030200000`.
 * They are not applied to Production. The shared dispatcher `20261029010000`
 * remains applied and must not be replayed. Develop mail dispatch
 * `20261029000000` remains applied and must not be replayed. Context function
 * volatility `20261028223000` and draft document role `20261028200000` remain
 * applied and must not be replayed. `20261105130000`, `20261105144256`,
 * `20261105172055`, `20261105180000`, `20261105190000`, `20261105200000`
 * and `20261106003939` are already applied on DEV and must not be replayed.
 * Do not replay them. Do not apply them to Production.
 * The DEV head at that point was `20261208180000` (148 ledger entries). The
 * repository migration head at that point was `20261208210000`.
 * `pendingMigrations()` then contained source-only
 * `20261208210000_telloya_connection_readiness_v1.sql`.
 * `20261208180000` was applied once to DEV and must not be replayed.
 * `20261208150000` was applied once to DEV and must not be replayed.
 * `20261207180000_telloya_allocation_projection_lifecycle_v1.sql` was applied
 * once to DEV and must not be replayed. Do not apply it to Production.
 * `20261207120000_telloya_setup_handover_v1.sql` was applied once to DEV
 * and must not be replayed. Do not apply it to Production.
 * `20261205010000_telloya_operational_call_integration_v1.sql` was applied
 * once to DEV and must not be replayed. Do not apply it to Production.
 * `20261204200000_commercial_setup_preference_review_v1.sql` was applied once
 * to DEV and must not be replayed. Do not apply it to Production.
 * `20261203200000_commercial_setup_assistance_consultation_v1.sql`,
 * `20261203180000_customer_portal_commercial_receipt_document_v1.sql`,
 * `20261203120000_customer_portal_setup_handover_plan_v1.sql`,
 * `20261202180000_telloya_offer_commercial_eligibility_v1.sql` and
 * `20261202200000_telloya_commercial_payment_confirmation_v1.sql` are
 * applied on hosted DEV and must not be replayed. Do not apply them to
 * Production. Verified DEV ledger contains 140 entries. Draft TELLOYA_OFFER V2 catalogue row exists; delivered V1 snapshots
 * remain sendable. Do not approve the draft, enable mail, or resend historical
 * offers from this record alone.
 * `20261130140000` telloya_r9_15_offer_after_demo_v1 was applied once to DEV
 * (113503 characters; MD5 781e0ac50b311cffde9102f303bf9d68; SHA-256
 * b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664) and must
 * not be replayed. Do not apply `20261130140000` to Production.
 * `20261128120000`
 * commercial_recurring_billing_v1 was applied once to DEV and must not be
 * replayed. Do not apply `20261128120000` to Production. Repository file is
 * 83,349 characters. MD5 9021cb911a092f9ef24621d4ebcc26f3. SHA-256
 * 837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4.
 * containsDataChange is false. `20261128130000`
 * telloya_inbound_admission_usage_ingest_v1 was applied once to DEV and must
 * not be replayed. Do not apply `20261128130000` to Production. Repository
 * file is 24,317 characters. MD5 d5c3a40884fbdde9fdef4dcbd4d03d74. SHA-256
 * 1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29.
 * containsDataChange is false. Webhook remains unmounted. Voice/usage flags
 * stay off. `20261128140000`
 * telloya_commercial_checkout_country_eligibility_v1 was applied once to DEV
 * and must not be replayed. Do not apply `20261128140000` to Production.
 * Repository file is 13,612 characters. MD5 b5b677b24e5ba1d63787ef143a46d40d.
 * SHA-256 73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96.
 * containsDataChange is false. `20261113120000`
 * telloya_offer_mail_test_allowlist_v1 was applied once to DEV. Repository
 * file is 70,342 characters. MD5 0ed68955835e7045e967f0f8882e3338. SHA-256
 * 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5.
 * containsDataChange is false. Allowlist and owner-grant tables have RLS enabled
 * with grants revoked from anon, authenticated and service_role. Provision and
 * related RPCs are service-role-only. Zero owner grants, zero allowlist
 * recipients, zero enabled mail-control rows, zero commercial subscriptions and
 * TELLOYA_OFFER remains DRAFT. Automatic send remains not operationally enabled.
 * Do not edit or replay `20261113120000`. Do not apply `20261113120000` to
 * Production. `20261112223000`
 * telloya_approve_send_offer_v1 was applied once to DEV. The repository file is 45,006 characters. MD5
 * d8bdfefcb0bef55f8dcc8b62979e20bf. SHA-256
 * f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea.
 * containsDataChange is true. admin_private.telloya_approve_send_receipts has
 * RLS enabled. public.telloya_offer_preview_v1,
 * public.telloya_prepare_offer_from_draft_v1, public.telloya_offer_mail_v1 and
 * public.telloya_offer_admin_v1 are service-role-only. TELLOYA_OFFER template v1
 * remains DRAFT at record_version 2 with the composer-contract body. Zero
 * approved template versions, zero approval receipts, zero commercial
 * subscriptions, zero Telloya offer emails and zero enabled mail-control rows
 * were created by the apply. Do not edit or replay `20261112223000`. Do not
 * apply `20261112223000` to Production. `20261112210000` telloya_offer_draft_v1
 * was applied once to DEV. The repository file is 17,672 characters. MD5
 * 199dbfa368261693ed869a134a5fc664. SHA-256
 * e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55.
 * containsDataChange is false. public.telloya_offer_draft_v1 and
 * public.telloya_offer_draft_command_v1 are service-role-only. Zero draft rows,
 * zero draft audit events, zero commercial subscriptions, zero Telloya offer
 * emails and zero enabled mail-control rows were created by the apply. Do not
 * edit or replay `20261112210000`. Do not apply `20261112210000` to Production.
 * `20261112180000` was applied once to DEV. The repository file is 18,615
 * characters. MD5 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256
 * 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb.
 * containsDataChange is false. public.telloya_sales_context_command_v1 is
 * service-role-only. Zero commercial subscriptions, zero Telloya offer emails
 * and zero enabled mail-control rows were created by the apply. Do not edit or
 * replay `20261112180000`. Do not apply `20261112180000` to Production.
 * `20261112120000` was applied once to DEV. The repository file is 79,175
 * characters. containsDataChange is true. The template stays DRAFT. The
 * mail-control table has 0 rows. Zero demonstration rows, zero commercial
 * subscriptions, zero amendments and zero Telloya offer emails were created.
 * TELLOYA_ADMIN_JOURNEY_ENABLED remains off. Do not edit or replay
 * `20261112120000`. Do not apply `20261112120000` to Production.
 * `20261111130000` was applied once to DEV. The hosted statement is 10,710
 * characters and the repository file is 10,712 characters. The two-byte
 * difference is the dollar sign and closing quote at the end of the reason
 * check, around character 1075. The installed check is correct. Do not edit
 * or replay `20261111130000`. Do not apply `20261111130000` to Production.
 * `20261110170000` was applied once to DEV.
 * Do not replay `20261110170000`. Do not apply `20261110170000` to Production.
 * `20261107120000` was applied once to DEV. Do not replay `20261107120000`.
 * Do not apply `20261107120000` to Production. Admission records are zero.
 * `20261107110000` was applied once to DEV. Do not replay `20261107110000`.
 * Do not apply `20261107110000` to Production. No usage events, reservations,
 * or legal holds were created.
 * `20261106200000` was applied once to DEV.
 * Do not replay `20261106200000`. Do not apply `20261106200000` to Production.
 * `20261106120000` and `20261106140000` are already applied on DEV and must not
 * be replayed. Do not apply `20261106120000` or `20261106140000` to Production.
 * `20261105120000` is already applied on DEV and must not be replayed.
 * Do not replay `20261105120000`. Do not apply `20261105120000` to Production.
 * `20261104220000` is already applied on DEV and must not be
 * replayed. Do not replay `20261104220000`. Do not apply `20261104220000`
 * to Production.
 * `20261104190000` is already applied on DEV and must not be replayed.
 * Do not replay `20261104190000`. Do not apply `20261104190000` to Production.
 * `20261103230000` is already applied on DEV and must not be replayed.
 * Do not apply 20261103230000 to Production.
 * `20261103213000` is already applied on DEV and must not be replayed.
 * Do not apply 20261103213000 to Production.
 * `20261103200518` is already applied on DEV and must not be replayed.
 * Do not apply 20261103200518 to Production.
 * `20261103140000` is already applied on DEV and must not be replayed.
 * Do not apply 20261103140000 to Production.
 * Do not replay it. `20261103120000` is already applied on DEV and must not be replayed.
 * `20261102110000` is already applied on DEV and must not be replayed.
 * Do not apply `20261102110000` to Production.
 * containsDataChange is true because the file inserts one communication
 * template catalogue row and updates it to APPROVED outside a function body.
 * That catalogue row is not a customer, payment, subscription, invitation,
 * communication, or session record.
 * `20261101200000` must not be replayed or applied to Production.
 * `20261101190000` remains applied, with the previous ledger at 94 entries,
 * and must not be replayed or applied to Production.
 * Current canonical DEV includes all 192 repository versions, including the
 * three foundation files. Historical profilerelaunch-dev omitted those three
 * from its ledger (issue #190); that is not the current canonical DEV database.
 * Production remains on its own historical migration head `20261014170000`.
 */
export const appliedMigrationHead = [...migrationChain].reverse().find(entry => entry.appliedToDev)!

/** Migrations that exist in source review but have not reached canonical DEV. */
export function pendingMigrations(): MigrationEntry[] {
  return migrationChain.filter(entry => !entry.appliedToDev)
}

export {
  CANONICAL_DEV,
  CANONICAL_DEV_LEDGER,
  CUSTOMER_PORTAL_EVIDENCE_MESSAGE_STATUS,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  MANAGED_QUOTE_OFFER_SNAPSHOT,
  PACK_DRAFT_ACTIVATION_GATE,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  PUBLIC_TABLE_PRIVILEGE_HARDENING,
  SEQUENCE_FUNCTION_PRIVILEGE_HARDENING,
  TELLOYA_CUSTOMER_EMAIL_COPY_DRAFT,
  TELLOYA_ENQUIRY_REVIEW_HISTORICAL_ACCESS,
  CUSTOMER_PORTAL_GOOGLE_ACCESS,
  RECOVERY_EMAIL_ORIGIN,
  USAGE_SECONDS_METERING,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"

export function manifestFilenames(): string[] {
  return migrationChain.map(entry => entry.filename)
}

export function manifestVersions(): string[] {
  return migrationChain.map(entry => entry.version)
}

export function findMigration(filename: string): MigrationEntry | null {
  return migrationChain.find(entry => entry.filename === filename) ?? null
}

/**
 * The chain up to and including `version`, used to represent a running
 * database at an earlier checkpoint before an upgrade rehearsal.
 */
export function chainThrough(version: string): MigrationEntry[] {
  const index = migrationChain.findIndex(entry => entry.version === version)
  if (index < 0) throw new Error(`unknown migration version ${version}`)
  return migrationChain.slice(0, index + 1)
}

/** The migrations a database at `version` has not yet received. */
export function chainAfter(version: string): MigrationEntry[] {
  const index = migrationChain.findIndex(entry => entry.version === version)
  if (index < 0) throw new Error(`unknown migration version ${version}`)
  return migrationChain.slice(index + 1)
}
