import { describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { appliedMigrationHead, chainAfter, chainThrough, findMigration, manifestFilenames, manifestVersions, migrationChain, migrationHead, pendingMigrations } from "./manifest"
import { logicalName, migrationVersion } from "./history"

const directory = new URL("../../../../supabase/migrations/", import.meta.url)
const repositoryFilenames = readdirSync(directory).filter(name => name.endsWith(".sql")).sort()

describe("the migration chain manifest", () => {
  it("describes every migration in the repository exactly once", () => {
    expect(manifestFilenames()).toEqual(repositoryFilenames)
  })

  it("is ordered the way PostgreSQL received it", () => {
    expect(manifestVersions()).toEqual([...manifestVersions()].sort())
    expect(new Set(manifestVersions()).size).toBe(manifestVersions().length)
    expect(manifestVersions()).toEqual(repositoryFilenames.map(migrationVersion))
  })

  it("records the observed DEV ledger head, with Production/AWS still at SEC-08", () => {
    expect(appliedMigrationHead.filename).toBe("20270102160000_customer_guard_subscription_authority_current_v1.sql")
    expect(appliedMigrationHead.version).toBe("20270102160000")
    expect(appliedMigrationHead.appliedToDev).toBe(true)
    expect(appliedMigrationHead.containsDataChange).toBe(false)
    expect(appliedMigrationHead.safeToReplay).toBe(false)
    expect(migrationHead.filename).toBe("20270102160000_customer_guard_subscription_authority_current_v1.sql")
    expect(migrationHead.version).toBe("20270102160000")
    expect(migrationHead.appliedToDev).toBe(true)
    expect(findMigration("20261231230000_telloya_customer_email_copy_draft_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: true,
      safeToReplay: false,
    })
    expect(findMigration("20261226180000_profilerelaunch_recovery_email_origin_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261231120000_telloya_enquiry_review_historical_access_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const reviewHistoricalSql = readFileSync(new URL("20261231120000_telloya_enquiry_review_historical_access_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(reviewHistoricalSql)).toBe(13759)
    expect(createHash("md5").update(reviewHistoricalSql).digest("hex")).toBe("f6510c9817cd93661f64ea22e25b118e")
    expect(createHash("sha256").update(reviewHistoricalSql).digest("hex")).toBe("e7a057d1e7625b3a51f463180efec472b575265a62303938430919441076a9cc")
    expect(reviewHistoricalSql).toContain("customer_portal_telloya_historical_access_v1")
    expect(reviewHistoricalSql).toContain("INTO STRICT lead")
    expect(reviewHistoricalSql).not.toMatch(/IN\s*\(\s*'active'\s*,\s*'pilot'\s*,\s*'suspended'\s*\)/)
    const lifecycleSql = readFileSync(new URL("20261214120000_commercial_subscription_lifecycle_reads_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(lifecycleSql)).toBe(33275)
    expect(createHash("md5").update(lifecycleSql).digest("hex")).toBe("48a18fd3b36bbdaf054bf9d2a69e563e")
    expect(createHash("sha256").update(lifecycleSql).digest("hex")).toBe("ca4c810f4210611f8a69488893d2209b93f635993ad9f33964c7aaab23b029cd")
    const projectionSql = readFileSync(new URL("20261214000000_telloya_setup_handover_projection_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(projectionSql)).toBe(16035)
    expect(createHash("md5").update(projectionSql).digest("hex")).toBe("701cd89515732fb9a22b3357987d1ba7")
    expect(createHash("sha256").update(projectionSql).digest("hex")).toBe("8a20a1016e3b506501ca8e2ba967da2136549f459940e5785f1f8aafdc9c2e20")
    const noticeSql = readFileSync(new URL("20261210140000_telloya_test_notice_presentation_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(noticeSql)).toBe(37021)
    expect(createHash("md5").update(noticeSql).digest("hex")).toBe("bcb6d69342909a0212bce6d4b098848c")
    expect(createHash("sha256").update(noticeSql).digest("hex")).toBe("912e6ec75bfa93c42e5a9af5d1454193cfbc73266e86b42ad0093a4c96ee9347")
    const meteringSql = readFileSync(new URL("20261211160000_telloya_completed_call_metering_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(meteringSql)).toBe(59373)
    expect(createHash("md5").update(meteringSql).digest("hex")).toBe("26c646aa2b92f3910779c006db99640a")
    expect(createHash("sha256").update(meteringSql).digest("hex")).toBe("cd3cc37454b1bd5d05c109371a151bdd2f0ec3bb5184aa27931a1f4c0486f822")
    const admissionSql = readFileSync(new URL("20261211210000_telloya_operational_admission_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(admissionSql)).toBe(37442)
    expect(createHash("md5").update(admissionSql).digest("hex")).toBe("5d52078b38059487bdf1b91a77336936")
    expect(createHash("sha256").update(admissionSql).digest("hex")).toBe("0c8d6c58890777854b330a0fa53d755571b58db2c08a09e086e26ad30ba5a8a4")
    const headSql = readFileSync(new URL("20261212150000_telloya_activation_readiness_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(headSql)).toBe(46720)
    expect(createHash("md5").update(headSql).digest("hex")).toBe("24a07a4b4679b95b8e0d7d3c556077a2")
    expect(createHash("sha256").update(headSql).digest("hex")).toBe("20bf7afa36443ac846d6d21bd7244f05f3003df19fbe41593ad842e1c5344bb2")
    expect(findMigration("20261211160000_telloya_completed_call_metering_v1.sql")?.appliedToDev).toBe(true)
    const rpcSql = readFileSync(new URL("20261210120000_telloya_operational_rpc_names_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(rpcSql)).toBe(12873)
    expect(createHash("md5").update(rpcSql).digest("hex")).toBe("ea7866786e8339e8887e8c080fdf5b67")
    expect(createHash("sha256").update(rpcSql).digest("hex")).toBe("2f45869a8516b7e8316f2a07c603ebd316fb91e6e4051b6bfb8b2d54241722f4")
    const voiceSql = readFileSync(new URL("20261209160000_telloya_voice_operations_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(voiceSql)).toBe(193218)
    expect(createHash("md5").update(voiceSql).digest("hex")).toBe("e8d9115460eda429f3e51f6e5d74099b")
    expect(createHash("sha256").update(voiceSql).digest("hex")).toBe("4786d57935f174a3664d765667bea389fb09240db2e34b929efe6bb78998c130")
    const experienceSql = readFileSync(new URL("20261209140000_telloya_customer_experience_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(experienceSql)).toBe(102826)
    expect(createHash("md5").update(experienceSql).digest("hex")).toBe("09f88c82cd1b8da441b393ca44710567")
    expect(createHash("sha256").update(experienceSql).digest("hex")).toBe("b8c74ee7082a4d640152c8665c48994c3d05b1833be90214e249d08496f3f7cf")
    const connectionSql = readFileSync(new URL("20261208210000_telloya_connection_readiness_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(connectionSql)).toBe(72590)
    expect(createHash("md5").update(connectionSql).digest("hex")).toBe("2a0a28ea16d9980aa1582ecbf26dbddc")
    expect(createHash("sha256").update(connectionSql).digest("hex")).toBe("06ecfaed9027ebca951ed5c6cf014f256d7297175d21851f587c7d565bb2f021")
    const allocationSql = readFileSync(new URL("20261207180000_telloya_allocation_projection_lifecycle_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(allocationSql)).toBe(29617)
    expect(createHash("md5").update(allocationSql).digest("hex")).toBe("4f84f0f939fd5187b2967db8b8dc63c7")
    expect(createHash("sha256").update(allocationSql).digest("hex")).toBe("62a639ae81501c9500b132e2bff6f0c7c7b2170c767aa9c8d562375c9e9e5580")
    const handoverSql = readFileSync(new URL("20261207120000_telloya_setup_handover_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(handoverSql)).toBe(82240)
    expect(createHash("md5").update(handoverSql).digest("hex")).toBe("2235ba113bdfd0c5f81c7d10fd755a43")
    expect(createHash("sha256").update(handoverSql).digest("hex")).toBe("eaf4dd38a3b31544f1b6bd74f818ecc0327b036a6307a4d9a3a902bf434ea47e")
    expect(migrationHead.appliedToDev).toBe(true)
    expect(migrationHead.containsDataChange).toBe(false)
    expect(migrationHead.safeToReplay).toBe(false)
    const connectionAgreementSql = readFileSync(new URL("20261220210000_telloya_connection_agreement_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(connectionAgreementSql)).toBe(50311)
    expect(createHash("md5").update(connectionAgreementSql).digest("hex")).toBe("0fd10d852e48c3e3c169dfb77db4d2d6")
    expect(createHash("sha256").update(connectionAgreementSql).digest("hex")).toBe("f7030da636abcd53e9681f5abbd571a09586226c2e42ce38bfb082e55cf28c69")
    const issuedRevisionSql = readFileSync(new URL("20261221120000_telloya_issued_offer_revision_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(issuedRevisionSql)).toBe(19802)
    expect(createHash("md5").update(issuedRevisionSql).digest("hex")).toBe("43277b8a30eab2988dee66c9ffe7ab89")
    expect(createHash("sha256").update(issuedRevisionSql).digest("hex")).toBe("5f5f9a60f5b694ac19041b27fdd65e6b24ff7fc797d1ef657a89ee081fc351c8")
    const paymentPrepareSql = readFileSync(new URL("20261221140000_telloya_payment_prepare_managed_number_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(paymentPrepareSql)).toBe(20804)
    expect(createHash("md5").update(paymentPrepareSql).digest("hex")).toBe("cc6b7ff190368ef92f3f01e33cab4000")
    expect(createHash("sha256").update(paymentPrepareSql).digest("hex")).toBe("217e17f154da024c68459970f1f5f8ecbad6c15f95d21721b6de2b09a9e89a7c")
    const postPaymentSql = readFileSync(new URL("20261221180000_telloya_post_payment_setup_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(postPaymentSql)).toBe(54289)
    expect(createHash("md5").update(postPaymentSql).digest("hex")).toBe("fcfb2ca672092b87a87b56573c9c7345")
    expect(createHash("sha256").update(postPaymentSql).digest("hex")).toBe("23448f694d30744fdf51b22606c00452a17f6936967fce0b02e0de75d52e701c")
    expect(postPaymentSql).toContain("TELLOYA_PAYMENT_CONFIRMATION")
    expect(postPaymentSql).toContain("managed_business_number")
    expect(postPaymentSql).toContain("Relaunch Guard")
    expect(postPaymentSql).toContain("regexp_matches(body, 'https?://[^[:space:]<>\"]+', 'g')")
    expect(postPaymentSql).not.toContain("position('#' in body)")
    expect(postPaymentSql).not.toContain("SET template_key = 'TELLOYA_OFFER'")
    const remediationSql = readFileSync(new URL("20261222120000_telloya_setup_defect_remediation_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(remediationSql)).toBe(38214)
    expect(createHash("md5").update(remediationSql).digest("hex")).toBe("d07bd867268de3518ced0406eef675d5")
    expect(createHash("sha256").update(remediationSql).digest("hex")).toBe("0e63dc7c2d2733e80ff68f9ba1fc74c3206d814cde1e0806f11875a60a64536f")
    expect(remediationSql).toContain("customer_portal_telloya_period_label_v1")
    expect(remediationSql).toContain("Europe/London")
    expect(remediationSql).toContain("Offer a callback only inside these approved windows")
    expect(remediationSql).toContain("record_confirmed_review_preferences_v1")
    expect(remediationSql).toContain("PROFILE_REQUIRED")
    expect(remediationSql).toContain("awaiting_reconfirmation")
    expect(remediationSql).not.toMatch(/^INSERT INTO/m)
    const provisioningSql = readFileSync(new URL("20261222180000_telloya_mbn_provisioning_progress_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(provisioningSql)).toBe(69546)
    expect(createHash("md5").update(provisioningSql).digest("hex")).toBe("2760947d703713e05208363ddf01975c")
    expect(createHash("sha256").update(provisioningSql).digest("hex")).toBe("83c052268863d1511cc8a4d643d352060ee66da96852789e365c7dbbdb3286d3")
    expect(provisioningSql).toContain("connectionMethod")
    expect(provisioningSql).not.toContain("telloya_mbn_open_controlled_test_v1")
    expect(provisioningSql).toContain("commercial_agent_test_evidence_instruction_ref")
    expect(provisioningSql).toContain("instruction_version IS NOT NULL")
    expect(provisioningSql).toContain("Record provider and number allocation")
    expect(provisioningSql).toContain("Record forwarding instructions")
    expect(provisioningSql).toContain("Telephone number and forwarding")
    expect(provisioningSql).not.toContain("Configure the Managed Business Number")
    expect(provisioningSql).not.toContain("Assign the Managed Business Number")
    expect(provisioningSql).toContain("admin_commercial_agent_test_preflight_v1")
    expect(provisioningSql).not.toMatch(/^INSERT INTO/m)
    expect(provisioningSql).not.toMatch(/^CREATE TABLE/m)
    const releaseSql = readFileSync(new URL("20261222210000_telloya_dev_test_number_release_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(releaseSql)).toBe(56094)
    expect(createHash("md5").update(releaseSql).digest("hex")).toBe("0d094115aab62b0e3832b1c5bb19ef95")
    expect(createHash("sha256").update(releaseSql).digest("hex")).toBe("64ee6145af170cfa71b362f68071015d455efbcfafe2fe1675f434789aad7565")
    expect(releaseSql).toContain("admin_commercial_release_test_number_v1")
    expect(releaseSql).toContain("commercial_provider_number_occupancies")
    expect(releaseSql).toContain("Do not apply 20261222210000 to hosted DEV")
    expect(releaseSql).toContain("Do not apply 20261222210000 to Production")
    expect(releaseSql).not.toMatch(/\bretell\b/i)
    expect(releaseSql).not.toMatch(/^INSERT INTO/m)
    const readinessSql = readFileSync(new URL("20261223120000_telloya_setup_activation_readiness_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(readinessSql)).toBe(31783)
    expect(createHash("md5").update(readinessSql).digest("hex")).toBe("f2d414ea23e8639044d92fc0751b46fe")
    expect(createHash("sha256").update(readinessSql).digest("hex")).toBe("45b2d75697a735c4f24572326d038d5f98305a43fc3a15b6688b7468fd21f5a5")
    expect(readinessSql).toContain("admin_telloya_activation_command_v1")
    expect(readinessSql).toContain("SETUP_RECEPTIONIST_REVIEW")
    expect(readinessSql).toContain("dev_mail_link_reason_payment_v1")
    expect(readinessSql).toContain("p_operation = 'release'")
    expect(readinessSql).not.toContain("p_operation IN ('evaluate', 'release')")
    expect(readinessSql).toContain("Do not apply 20261223120000 to hosted DEV")
    expect(readinessSql).toContain("Do not apply 20261223120000 to Production")
    expect(readinessSql).not.toMatch(/\bretell\b/i)
    expect(readinessSql).not.toMatch(/^INSERT INTO/m)
    const polishSql = readFileSync(new URL("20261223140000_telloya_customer_journey_polish_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(polishSql)).toBe(32164)
    expect(createHash("md5").update(polishSql).digest("hex")).toBe("10c6974c2c58599f9c7f4ae0c5e7b505")
    expect(createHash("sha256").update(polishSql).digest("hex")).toBe("49fd89f69bdf061febb753948dc9ebed94d34f041ffc5fcd8c356964359efb4b")
    expect(polishSql).toContain("admin_receptionist_review_mail_attach_v1")
    expect(polishSql).toContain("admin_receptionist_review_mail_mark_attach_failed_v1")
    expect(polishSql).toContain("attach_pending")
    expect(polishSql).toContain("summaryOnCall")
    expect(polishSql).toContain("Internal QA complete")
    expect(polishSql).toContain("Controlled test processed")
    expect(polishSql).toContain("content_locked = true")
    expect(polishSql).toContain("false, 1")
    expect(polishSql).toContain("Do not apply 20261223140000 to hosted DEV")
    expect(polishSql).toContain("Do not apply 20261223140000 to Production")
    expect(polishSql).not.toContain("admin_telloya_activation_command_v1")
    expect(polishSql).not.toMatch(/\bretell\b/i)
    expect(polishSql).not.toMatch(/^INSERT INTO/m)
    const reapprovalSql = readFileSync(new URL("20261223180000_telloya_receptionist_reapproval_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(reapprovalSql)).toBe(218309)
    expect(createHash("md5").update(reapprovalSql).digest("hex")).toBe("0688f96847a56c28ac89c0809ccf2152")
    expect(createHash("sha256").update(reapprovalSql).digest("hex")).toBe("c5fd93861d65315812f4f0ca3ef4acf1af2e635a04f8b2095ee0fb4fbb7b35e8")
    expect(reapprovalSql).toContain("current_receptionist_acceptance_v1")
    expect(reapprovalSql).toContain("current_receptionist_approval_cycle_seq_v1")
    expect(reapprovalSql).toContain("current_receptionist_qa_passed_v1")
    expect(reapprovalSql).toContain("snapshot_attestation_id")
    expect(reapprovalSql).toContain("commercial_receptionist_acceptances_version_key")
    expect(reapprovalSql).toContain("Do not apply 20261223180000 to hosted DEV")
    expect(reapprovalSql).toContain("Do not apply 20261223180000 to Production")
    expect(reapprovalSql).not.toContain("DELETE FROM admin_private.commercial_receptionist_acceptances")
    expect(reapprovalSql).not.toContain("admin_telloya_activation_command_v1")
    expect(reapprovalSql).not.toMatch(/\bretell\b/i)
    expect(reapprovalSql).not.toMatch(/^INSERT INTO/m)
    const e2eSql = readFileSync(new URL("20261223200000_telloya_operational_e2e_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(e2eSql)).toBe(171456)
    expect(createHash("md5").update(e2eSql).digest("hex")).toBe("dd1049bec15ef8769e5a099ffd7875b7")
    expect(createHash("sha256").update(e2eSql).digest("hex")).toBe("3af68bc1bcf0ac5cdd87f8c35e67b610efc08c9b470080348fd7ac94364c67bd")
    expect(e2eSql).not.toMatch(/UPDATE\s+admin_private\.commercial_command_receipts/)
    expect(e2eSql).toContain("dev_mail_legacy_hold")
    expect(e2eSql).toContain("admin_telloya_dev_operational_grant_v1")
    expect(e2eSql).toContain("admin_dev_mail_emergency_pause_v1")
    expect(e2eSql).toContain("service_provision_live_permitted_v1")
    expect(e2eSql).toContain("telloya_dev_database_identity")
    expect(e2eSql).toContain("telloya_activation_confirmation_mail_ready_v1")
    expect(e2eSql).toContain("telloya_activation_communications")
    expect(e2eSql).toContain("grant_required")
    expect(e2eSql).toContain("'TEST_REQUIRED'")
    expect(e2eSql).toContain("Your Telloya receptionist is now answering calls for this location.")
    expect(e2eSql).toContain("Do not apply 20261223200000 to hosted DEV")
    expect(e2eSql).toContain("Do not apply 20261223200000 to Production")
    expect(e2eSql).toContain("#10261F")
    const lifecycleActivationSql = readFileSync(new URL("20261223210000_telloya_activation_lifecycle_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(lifecycleActivationSql)).toBe(62108)
    expect(createHash("md5").update(lifecycleActivationSql).digest("hex")).toBe("4f767c9dcf7ace6c7479b132acf67806")
    expect(createHash("sha256").update(lifecycleActivationSql).digest("hex")).toBe("d4a2b568084eda15d064efceb3f9931ccac668c7075b739b428b67076ef28ffa")
    expect(lifecycleActivationSql).toContain("telloya_apply_paid_entitlement_v1")
    expect(lifecycleActivationSql).toContain("telloya_apply_paid_entitlement_after_settlement")
    expect(lifecycleActivationSql).not.toContain("telloya_apply_paid_entitlement_after_evidence")
    expect(lifecycleActivationSql).toContain("verified_paid_period")
    expect(lifecycleActivationSql).toContain("TELLOYA_ACTIVATION_CONFIRMATION', 3")
    expect(lifecycleActivationSql).toContain("This is not a live business telephone service")
    expect(lifecycleActivationSql).toContain("telloya_activation_confirmation_render_ok_v1")
    expect(lifecycleActivationSql).toContain("Do not apply 20261223210000 to hosted DEV")
    expect(lifecycleActivationSql).toContain("Do not apply 20261223210000 to Production")
    expect(lifecycleActivationSql).not.toMatch(/\bretell\b/i)
    expect(lifecycleActivationSql).not.toMatch(/update\s+admin_private\.communication_templates/i)
    const inboundCallerSql = readFileSync(new URL("20261224120000_telloya_operational_inbound_caller_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(inboundCallerSql)).toBe(9232)
    expect(createHash("md5").update(inboundCallerSql).digest("hex")).toBe("625134d24f83c345a53758cff2fa4cbc")
    expect(createHash("sha256").update(inboundCallerSql).digest("hex")).toBe("4fd303fbb4126985cfb2f3702f80b684dff452e406ffcb9c180dc6cd93505f23")
    expect(inboundCallerSql).toContain("p_payload ->> 'approvedCallerE164'")
    expect(inboundCallerSql).not.toContain("p_payload ->> 'fromNumber'")
    expect(inboundCallerSql).toContain("Do not apply 20261224120000 to hosted DEV")
    expect(inboundCallerSql).toContain("Do not apply 20261224120000 to Production")
    const e2eRemediationSql = readFileSync(new URL("20261224180000_telloya_e2e_remediation_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(e2eRemediationSql)).toBe(55245)
    expect(createHash("md5").update(e2eRemediationSql).digest("hex")).toBe("140de9d82bca92b7190bc7bd547b4b5c")
    expect(createHash("sha256").update(e2eRemediationSql).digest("hex")).toBe("2b78e37c9f745476030a81fefd38ea5bbcde5e7d01652613de93829970d04acb")
    expect(e2eRemediationSql).toContain("telloya_dev_operational_grant_enforce_due_v1")
    expect(e2eRemediationSql).toContain("telloya_dev_operational_grant_enforce_due_for_customer_v1")
    expect(e2eRemediationSql).toContain("telloya_dev_database_identity_ok_v1")
    expect(e2eRemediationSql).toContain("admin_telloya_managed_services_v1")
    expect(e2eRemediationSql).toContain("telloya_approved_receptionist_name_v1")
    expect(e2eRemediationSql).toContain("'accepted'")
    expect(e2eRemediationSql).toContain("'delivered'")
    expect(e2eRemediationSql).not.toContain("WHEN delivery IN ('DELIVERED', 'PROVIDER_ACCEPTED') THEN 'sent'")
    expect(e2eRemediationSql).toContain("AND NOT (outbox.delivery_status = 'delivered')")
    expect(e2eRemediationSql).toMatch(/WHEN delivery = 'DELIVERED' THEN 'delivered'[\s\S]*WHEN NEW\.status LIKE 'skipped_%' THEN 'skipped'/)
    expect(e2eRemediationSql).toContain("admin_commercial_setup_queue_v1")
    expect(e2eRemediationSql).toContain("admin_commercial_setup_item_v1")
    expect(e2eRemediationSql).toContain("1 call this period")
    expect(e2eRemediationSql).toContain("1 enquiry this period")
    expect(e2eRemediationSql).toContain("Do not apply 20261224180000 to hosted DEV")
    expect(e2eRemediationSql).toContain("Do not apply 20261224180000 to Production")
    const lifecyclePortalSql = readFileSync(new URL("20261224200000_telloya_service_lifecycle_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(lifecyclePortalSql)).toBe(45531)
    expect(createHash("md5").update(lifecyclePortalSql).digest("hex")).toBe("512b0a54e17767e0b76beb627e627f81")
    expect(createHash("sha256").update(lifecyclePortalSql).digest("hex")).toBe("087748c0307af19ad42a23fb174b330fdcf762ab736c94f505ba738523293d20")
    expect(lifecyclePortalSql).toContain("customer_portal_telloya_next_action_v1")
    expect(lifecyclePortalSql).toContain("customer_portal_telloya_historical_access_v1")
    expect(lifecyclePortalSql).toContain("customer_portal_telloya_authorized_locations_v1")
    expect(lifecyclePortalSql).toContain("customer_portal_telloya_resolve_location_v1")
    expect(lifecyclePortalSql).toContain("WHEN chosen.raw_status IN ('cancelled', 'expired')")
    expect(lifecyclePortalSql).toContain("WHEN loc.raw_status IN ('cancelled', 'expired') THEN loc.raw_status")
    expect(lifecyclePortalSql).toContain("New calls are paused. Historical calls, enquiries and usage remain available.")
    expect(lifecyclePortalSql).toContain("'active', 'pilot', 'suspended'")
    expect(lifecyclePortalSql).toContain("Do not apply 20261224200000 to hosted DEV")
    expect(lifecyclePortalSql).toContain("Do not apply 20261224200000 to Production")
    expect(lifecyclePortalSql).not.toMatch(/\bretell\b/i)
    const admitSql = readFileSync(new URL("20261225120000_telloya_managed_routing_admit_v1.sql", directory), "utf8")
    expect(admitSql).toContain("telloya_managed_routing_admit_v1")
    expect(admitSql).toContain("telloya_managed_assigned_subscription_v1")
    expect(admitSql).toContain("controlled_setup")
    expect(admitSql).toContain("DIRECT_REACHABILITY")
    expect(admitSql).toContain("not_managed_number")
    expect(admitSql).toContain("Do not apply 20261225120000 to hosted DEV")
    expect(admitSql).toContain("Do not apply 20261225120000 to Production")
    expect(admitSql).not.toContain("UPDATE admin_private.telloya_managed_number_setup")
    const settlementSql = readFileSync(new URL("20261225140000_telloya_managed_routing_settlement_v1.sql", directory), "utf8")
    expect(settlementSql).toContain("telloya_managed_routing_ingest_event_v1")
    expect(settlementSql).toContain("telloya_managed_routing_open_test_v1")
    expect(settlementSql).toContain("telloya_managed_routing_leg_events")
    expect(settlementSql).toContain("overageCharged")
    expect(settlementSql).toContain("Do not apply 20261225140000 to hosted DEV")
    expect(settlementSql).toContain("Do not apply 20261225140000 to Production")
    expect(settlementSql).not.toContain("commercial_operational_reserve_inbound_v1")
    expect(settlementSql).toContain("telloya_managed_routing_lock_v1")
    expect(settlementSql).toContain("ON CONFLICT (event_id) DO NOTHING")
    expect(findMigration("20261225140000_telloya_managed_routing_settlement_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing settlement",
      probe: "public.telloya_managed_routing_ingest_event_v1",
    })
    const bindSql = readFileSync(new URL("20261225160000_telloya_managed_routing_admission_bind_v1.sql", directory), "utf8")
    expect(bindSql).toContain("telloya_managed_routing_test_bindings")
    expect(bindSql).toContain("telloya_managed_routing_call_admissions")
    expect(bindSql).toContain("provider_admission_unverified")
    expect(bindSql).toContain("admission_required")
    expect(bindSql).toContain("configuration_changed")
    expect(bindSql).not.toContain("agent_mbn_setup_01")
    expect(bindSql).toContain("Do not apply 20261225160000 to hosted DEV")
    expect(bindSql).toContain("Do not apply 20261225160000 to Production")
    expect(findMigration("20261225160000_telloya_managed_routing_admission_bind_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing admission binding",
      probe: "public.telloya_managed_routing_open_test_v1",
    })
    const verifySql = readFileSync(new URL("20261225180000_telloya_managed_routing_provider_verify_v1.sql", directory), "utf8")
    expect(verifySql).toContain("telloya_managed_routing_verify_provider_v1")
    expect(verifySql).toContain("asterisk_voipline_attested")
    expect(verifySql).toContain("telloya_managed_routing_provider_verifications")
    expect(verifySql).toContain("telloya_managed_routing_missing_prerequisites_v1")
    expect(verifySql).not.toContain("phone_number_type")
    expect(verifySql).toContain("Do not apply 20261225180000 to hosted DEV")
    expect(verifySql).toContain("Do not apply 20261225180000 to Production")
    expect(findMigration("20261225180000_telloya_managed_routing_provider_verify_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing provider verification",
      probe: "public.telloya_managed_routing_verify_provider_v1",
    })
    const journeySql = readFileSync(new URL("20261225200000_telloya_managed_routing_journey_v1.sql", directory), "utf8")
    expect(journeySql).toContain("telloya_managed_routing_test_evidence")
    expect(journeySql).toContain("telloya_managed_routing_evidence_complete_v1")
    expect(journeySql).toContain("current_receptionist_qa_passed_v1")
    expect(journeySql).toContain("version_mismatch")
    expect(journeySql).toContain("manufacture commercial_agent_test_evidence")
    expect(journeySql).toContain("telloya_managed_number_setup_verified_shape")
    expect(journeySql).toContain("telloya_managed_routing_confirm_observation_v1")
    expect(journeySql).toContain("telloya_managed_routing_observed_calls_v1")
    expect(journeySql).toContain("routingCalls")
    expect(journeySql).toContain("retell_connected")
    expect(journeySql).toContain("telloya_managed_routing_observation_confirmations")
    expect(journeySql).toContain("eligibleFacets")
    expect(journeySql).toContain("facet_call_mismatch")
    expect(journeySql).toContain("started = ended - max(allowance, carrier, 0)")
    expect(journeySql).toContain("current verified configuration")
    expect(journeySql).toContain("Local receptionist configuration version and published Retell version are")
    expect(journeySql).toContain("Do not apply 20261225200000 to hosted DEV")
    expect(journeySql).toContain("Do not apply 20261225200000 to Production")
    expect(findMigration("20261225200000_telloya_managed_routing_journey_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing journey",
      probe: "public.telloya_managed_routing_evidence_v1",
    })
    const progressSql = readFileSync(new URL("20261225220000_telloya_managed_routing_progress_v1.sql", directory), "utf8")
    expect(progressSql).toContain("telloya_managed_routing_reconcile_progress_v1")
    expect(progressSql).toContain("'NUMBER_REQUIRED'")
    expect(progressSql).toContain("AWAITING_CONFIRMATION")
    expect(progressSql).toContain("admin_commercial_receptionist_demonstration_v1")
    expect(progressSql).toContain("not_managed_number")
    expect(progressSql).toContain("incomplete_evidence")
    expect(progressSql).toContain("telloya_managed_routing_lock_v1")
    expect(progressSql).toContain("destination_verified")
    expect(progressSql).toContain("telloya_activation_controls")
    expect(progressSql).toContain("Do not apply 20261225220000 to hosted DEV")
    expect(progressSql).toContain("Do not apply 20261225220000 to Production")
    expect(progressSql).toContain("Does not mark the service live")
    expect(findMigration("20261225220000_telloya_managed_routing_progress_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing demonstration readiness",
      probe: "public.telloya_managed_routing_reconcile_progress_v1",
    })
    const activationSql = readFileSync(new URL("20261225240000_telloya_managed_activation_journey_v1.sql", directory), "utf8")
    expect(activationSql).toContain("commercial_connection_projection_managed_v1")
    expect(activationSql).toContain("commercial_connection_projection_standard_v1")
    expect(activationSql).toContain("telloya_managed_location_test_summary_visible_v1")
    expect(activationSql).toContain("telloya_managed_current_test_summary_id_v1")
    expect(activationSql).toContain("stale_summary")
    expect(activationSql).toContain("every applicable entitled location")
    expect(activationSql).toContain("p_location IS NULL OR summary.location_id = p_location")
    expect(activationSql).toContain("Do not apply 20261225240000 to hosted DEV")
    expect(activationSql).toContain("Do not apply 20261225240000 to Production")
    expect(activationSql).toContain("Does not mark the service live")
    expect(findMigration("20261225240000_telloya_managed_activation_journey_v1.sql")?.verification).toEqual({
      category: "Telloya managed activation journey",
      probe: "admin_private.commercial_connection_projection_managed_v1",
    })
    expect(findMigration("20261013153000_public_request_rate_limit_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261015230000_dev_stripe_one_shot_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261019163645_admin_journey_05_assessment_dev_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261019183000_admin_journey_10b_record_outcome_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261019183000_admin_journey_10b_record_outcome_v1.sql")?.safeToReplay).toBe(false)
  })

  it("never marks any migration as safe to replay", () => {
    for (const entry of migrationChain) expect(entry.safeToReplay).toBe(false)
  })

  it("records COM-13, COM-14A and PAY-ENV-01 as DEV-applied without authorising Production", () => {
    expect(pendingMigrations().map(entry => entry.version)).toEqual([])
    expect(findMigration("20261130140000_telloya_r9_15_offer_after_demo_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261130150000_telloya_offer_immediate_dispatch_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261201120000_telloya_offer_premium_email_v2.sql")).toMatchObject({
      version: "20261201120000",
      appliedToDev: true,
      containsDataChange: true,
    })
    const premiumSql = readFileSync(new URL("20261201120000_telloya_offer_premium_email_v2.sql", directory), "utf8")
    expect(premiumSql).toContain("TELLOYA_OFFER_COMPOSER_CONTRACT_V2")
    expect(premiumSql).toContain('src="https://telloya.com/brand/telloya-connected-t-lockup-email.png"')
    expect(premiumSql).toContain('alt="Telloya"')
    expect(premiumSql).toContain("'https://telloya.com/brand/telloya-connected-t-lockup-email.png'")
    expect(premiumSql).toContain("Version-bound provider readiness")
    expect(premiumSql).toMatch(/v_has_v1 := position\('TELLOYA_OFFER_COMPOSER_CONTRACT_V1'/)
    expect(premiumSql).toMatch(/v_has_v2 := position\('TELLOYA_OFFER_COMPOSER_CONTRACT_V2'/)
    expect(premiumSql).toContain("AND templates.version = v_comm.template_version")
    expect(premiumSql).toContain("v_template_status NOT IN ('APPROVED', 'RETIRED')")
    expect(createHash("md5").update(premiumSql).digest("hex")).toBe("6a14fa5d79d0210636167dfc3750d506")
    expect(createHash("sha256").update(premiumSql).digest("hex")).toBe("d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94")

    expect(findMigration("20261128120000_commercial_recurring_billing_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      verification: {
        category: "Commercial recurring billing",
        probe: "public.commercial_payment_settle_renewal_invoice_v1",
      },
    })
    expect(findMigration("20261128130000_telloya_inbound_admission_usage_ingest_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      verification: {
        category: "Telloya inbound admission usage ingest",
        probe: "public.commercial_usage_ingest_inbound_admission_v1",
      },
    })
    expect(findMigration("20261128140000_telloya_commercial_checkout_country_eligibility_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      verification: {
        category: "Telloya commercial Checkout country eligibility",
        probe: "public.customer_portal_commercial_payment_prepare_v1",
      },
    })
    expect(findMigration("20261106120000_admin_commercial_verify_agent_test_call_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261106140000_telloya_standard_location_cap_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const ledgerGap = [
      "20260915120000_core_data_foundation_v1.sql",
      "20260915193000_case_intake_transaction_v1.sql",
      "20260916000000_relaunch_guard_data_foundation_v1.sql",
    ]
    expect(ledgerGap.every(filename => findMigration(filename)?.appliedToDev === true)).toBe(true)
    expect(migrationChain.filter(entry => entry.appliedToDev).length - ledgerGap.length).toBe(204)
    expect(findMigration("20261028160000_guided_pack_publish_visibility_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261028160000_guided_pack_publish_visibility_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261028120000_guided_postpayment_handover_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261028120000_guided_postpayment_handover_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261027120000_billing_documents_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261025163000_managed_success_verification_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261026140000_checkout_presentation_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261026170000_checkout_refresh_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261026180000_dev_payment_event_worker_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261026190000_dev_payment_receipt_delivery_v1.sql")?.appliedToDev).toBe(true)
    const workerSql = readFileSync(new URL("20261026180000_dev_payment_event_worker_v1.sql", directory), "utf8")
    const receiptSql = readFileSync(new URL("20261026190000_dev_payment_receipt_delivery_v1.sql", directory), "utf8")
    expect(createHash("sha256").update(workerSql).digest("hex")).toBe("7cfdce15799b3d49cd356a5692d2364ff1deadf1aa039588fab9252f87c421d8")
    expect(createHash("sha256").update(receiptSql).digest("hex")).toBe("2304f0760ad42a64f82c7cee5f8081ef5789deda3f9e3e3373691f10f1949611")
    const billingSql = readFileSync(new URL("20261027120000_billing_documents_v1.sql", directory), "utf8")
    expect(createHash("sha256").update(billingSql).digest("hex")).toBe("bb3ff59154e28d73208529557f67cdce144a4cf1b017257198c8be4301ab52e0")
    const handoverSql = readFileSync(new URL("20261028120000_guided_postpayment_handover_v1.sql", directory), "utf8")
    expect(createHash("sha256").update(handoverSql).digest("hex")).toBe("01f1e7c1a91d5414177da91a8f109e5dd24062ad1d2a863a5b5395b58b01baa4")
    const publicationSql = readFileSync(new URL("20261028160000_guided_pack_publish_visibility_v1.sql", directory), "utf8")
    expect(publicationSql.length).toBe(30023)
    expect(createHash("sha256").update(publicationSql).digest("hex")).toBe("ce08c89bb8a5388bf75c1edb2c33979eca396ea5d92665cf0f799ef9d858ef83")
    const roleSql = readFileSync(new URL("20261028200000_admin_pack_draft_role_v1.sql", directory), "utf8")
    expect(roleSql.length).toBe(23704)
    expect(createHash("sha256").update(roleSql).digest("hex")).toBe("75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368")
    expect(roleSql).not.toContain("PR-26-GHNLB9")
    expect(findMigration("20261028200000_admin_pack_draft_role_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261028200000_admin_pack_draft_role_v1.sql")?.safeToReplay).toBe(false)
    const volatilitySql = readFileSync(new URL("20261028223000_admin_pack_mail_context_volatile_v1.sql", directory), "utf8")
    expect(volatilitySql.length).toBe(1698)
    expect(createHash("sha256").update(volatilitySql).digest("hex")).toBe("d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c")
    expect(volatilitySql).not.toContain("PR-26-GHNLB9")
    expect(findMigration("20261028223000_admin_pack_mail_context_volatile_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261028223000_admin_pack_mail_context_volatile_v1.sql")?.safeToReplay).toBe(false)
    const dispatchSql = readFileSync(new URL("20261029000000_dev_mail_dispatch_v1.sql", directory), "utf8")
    expect(dispatchSql.length).toBe(20338)
    expect(createHash("sha256").update(dispatchSql).digest("hex")).toBe("9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a")
    expect(dispatchSql).not.toContain("PR-26-GHNLB9")
    expect(findMigration("20261029000000_dev_mail_dispatch_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261029000000_dev_mail_dispatch_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261029000000_dev_mail_dispatch_v1.sql")?.containsDataChange).toBe(false)
    const sharedSql = readFileSync(new URL("20261029010000_dev_mail_shared_dispatch_v1.sql", directory), "utf8")
    expect(sharedSql.length).toBe(35478)
    expect(createHash("sha256").update(sharedSql).digest("hex")).toBe("db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56")
    expect(sharedSql).not.toContain("PR-26-GHNLB9")
    expect(findMigration("20261029010000_dev_mail_shared_dispatch_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261029010000_dev_mail_shared_dispatch_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261029010000_dev_mail_shared_dispatch_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261023000158_email_confirmation_challenge_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261023000158_email_confirmation_challenge_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261023091735_email_confirmation_delivery_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261023091735_email_confirmation_delivery_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration(appliedMigrationHead.filename)?.appliedToDev).toBe(true)
    expect(findMigration(appliedMigrationHead.filename)?.containsDataChange).toBe(false)
    expect(findMigration(appliedMigrationHead.filename)?.safeToReplay).toBe(false)
    expect(findMigration("20261112223000_telloya_approve_send_offer_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261112223000_telloya_approve_send_offer_v1.sql")?.containsDataChange).toBe(true)
    expect(findMigration("20261112223000_telloya_approve_send_offer_v1.sql")?.safeToReplay).toBe(false)
    // The location cap is the DEV ledger head. It was applied once.
    // Do not replay 20261106140000. Do not apply 20261106140000 to Production.
    // The test-call file is applied immediately before it.
    // Do not replay 20261106120000. Do not apply 20261106120000 to Production.
    // Forwarding instructions were applied once.
    // Do not replay 20261106003939. Do not apply 20261106003939 to Production.
    // Do not replay 20261105120000. Do not apply 20261105120000 to Production.
    // Do not replay 20261104220000. Do not apply 20261104220000 to Production.
    // Do not replay 20261104190000. Do not apply 20261104190000 to Production.
    // Do not replay 20261103230000. Do not apply 20261103230000 to Production.
    // The repository head is the applied admission migration.
    // Do not replay 20261107120000. Do not apply 20261107120000 to Production.
    // Do not replay 20261106200000. Do not apply 20261106200000 to Production.
    expect(findMigration("20261207010000_commercial_quantity_trigger_definer_v1.sql")?.verification).toEqual({
      category: "Commercial purchased quantity",
      probe: "admin_private.enforce_purchased_location_quantity_v1",
    })
    expect(findMigration("20261208210000_telloya_connection_readiness_v1.sql")?.verification).toEqual({
      category: "Telloya connection and activation readiness",
      probe: "public.admin_commercial_connection_verification_v1",
    })
    expect(findMigration("20261211160000_telloya_completed_call_metering_v1.sql")?.verification).toEqual({
      category: "Telloya completed-call metering",
      probe: "admin_private.commercial_usage_reserve_inbound_v1",
    })
    expect(findMigration("20261211210000_telloya_operational_admission_v1.sql")?.verification).toEqual({
      category: "Telloya operational call admission",
      probe: "public.commercial_operational_reserve_inbound_v1",
    })
    expect(findMigration("20261224180000_telloya_e2e_remediation_v1.sql")?.verification).toEqual({
      category: "Telloya E2E remediation",
      probe: "admin_private.telloya_dev_operational_grant_enforce_due_v1",
    })
    expect(findMigration("20261225240000_telloya_managed_activation_journey_v1.sql")?.verification).toEqual({
      category: "Telloya managed activation journey",
      probe: "admin_private.commercial_connection_projection_managed_v1",
    })
    expect(findMigration("20261226010000_telloya_usage_seconds_metering_v1.sql")?.verification).toEqual({
      category: "Telloya usage seconds metering",
      probe: "admin_private.telloya_managed_routing_used_seconds_v1",
    })
    expect(findMigration("20261226200000_managed_quote_offer_email_snapshot_v1.sql")?.verification).toEqual({
      category: "quotation email snapshot",
      probe: "admin_private.quote_offer_snapshot_reason_v1",
    })
    expect(findMigration("20261220210000_telloya_connection_agreement_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261220210000_telloya_connection_agreement_v1.sql")?.containsDataChange).toBe(true)
    expect(findMigration("20261220210000_telloya_connection_agreement_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration(appliedMigrationHead.filename)?.appliedToDev).toBe(true)
    expect(findMigration(migrationHead.filename)?.appliedToDev).toBe(true)
    expect(findMigration(migrationHead.filename)?.containsDataChange).toBe(false)
    expect(findMigration(migrationHead.filename)?.safeToReplay).toBe(false)
    expect(findMigration("20261209160000_telloya_voice_operations_v1.sql")?.verification).toEqual({
      category: "Telloya voice operations",
      probe: "public.admin_commercial_open_telephone_test_v1",
    })
    expect(findMigration("20261210120000_telloya_operational_rpc_names_v1.sql")?.verification).toEqual({
      category: "Telloya operational RPC names",
      probe: "public.telloya_operational_ingest_event_v1",
    })
    expect(findMigration("20261210140000_telloya_test_notice_presentation_v1.sql")?.verification).toEqual({
      category: "Telloya test notice presentation",
      probe: "public.admin_commercial_preview_test_notice_v1",
    })
    expect(findMigration("20261214000000_telloya_setup_handover_projection_v1.sql")?.verification).toEqual({
      category: "Telloya setup handover projection",
      probe: "admin_private.commercial_forwarding_projection_v1",
    })
    expect(findMigration("20261214120000_commercial_subscription_lifecycle_reads_v1.sql")?.verification).toEqual({
      category: "Commercial subscription lifecycle reads",
      probe: "public.customer_portal_commercial_billing_v1",
    })
    expect(findMigration("20261218230000_telloya_managed_business_number_v1.sql")?.verification).toEqual({
      category: "Telloya Managed Business Number",
      probe: "admin_private.commercial_offer_managed_number",
    })
    expect(findMigration("20261219180000_telloya_enquiry_connection_preference_v1.sql")?.verification).toEqual({
      category: "Telloya enquiry connection preference",
      probe: "admin_private.valid_enquiry_v1",
    })
    expect(findMigration("20261220120000_telloya_offer_email_managed_number_v1.sql")?.verification).toEqual({
      category: "Telloya offer email Managed Business Number",
      probe: "public.telloya_offer_preview_v1",
    })
    expect(findMigration("20261220180000_telloya_prepare_offer_managed_number_v1.sql")?.verification).toEqual({
      category: "Telloya prepare offer Managed Business Number",
      probe: "public.telloya_prepare_offer_from_draft_v1",
    })
    expect(findMigration("20261220190000_telloya_offer_mail_managed_number_v1.sql")?.verification).toEqual({
      category: "Telloya offer mail Managed Business Number",
      probe: "public.telloya_offer_mail_readiness_v1",
    })
    expect(findMigration("20261220200000_customer_offer_eligibility_managed_number_v1.sql")?.verification).toEqual({
      category: "Customer offer eligibility Managed Business Number",
      probe: "public.customer_portal_invitation_offer_ref_v1",
    })
    expect(findMigration("20261220210000_telloya_connection_agreement_v1.sql")?.verification).toEqual({
      category: "Telloya connection agreement",
      probe: "admin_private.telloya_adopt_connection_agreement_v1",
    })
    expect(findMigration("20261221120000_telloya_issued_offer_revision_v1.sql")?.verification).toEqual({
      category: "Telloya issued offer revision",
      probe: "public.telloya_offer_revision_v1",
    })
    expect(findMigration("20261221140000_telloya_payment_prepare_managed_number_v1.sql")?.verification).toEqual({
      category: "Telloya payment prepare Managed Business Number",
      probe: "public.customer_portal_commercial_payment_prepare_v1",
    })
    expect(findMigration("20261221180000_telloya_post_payment_setup_v1.sql")?.verification).toEqual({
      category: "Telloya post-payment Setup Centre",
      probe: "public.customer_portal_ensure_telloya_payment_confirmation_v1",
    })
    expect(findMigration("20261222120000_telloya_setup_defect_remediation_v1.sql")?.verification).toEqual({
      category: "Telloya usage period labels",
      probe: "admin_private.customer_portal_telloya_period_label_v1",
    })
    expect(findMigration("20261222180000_telloya_mbn_provisioning_progress_v1.sql")?.verification).toEqual({
      category: "Telloya Managed Business Number provisioning",
      probe: "public.admin_commercial_agent_test_preflight_v1",
    })
    expect(findMigration("20261222210000_telloya_dev_test_number_release_v1.sql")?.verification).toEqual({
      category: "Telloya DEV test-number release",
      probe: "public.admin_commercial_release_test_number_v1",
    })
    expect(findMigration("20261223120000_telloya_setup_activation_readiness_v1.sql")?.verification).toEqual({
      category: "Telloya activation readiness evaluate",
      probe: "public.admin_telloya_activation_command_v1",
    })
    expect(findMigration("20261223140000_telloya_customer_journey_polish_v1.sql")?.verification).toEqual({
      category: "Telloya customer journey polish",
      probe: "public.admin_receptionist_review_mail_attach_v1",
    })
    expect(findMigration("20261223180000_telloya_receptionist_reapproval_v1.sql")?.verification).toEqual({
      category: "Telloya receptionist reapproval",
      probe: "admin_private.current_receptionist_acceptance_v1",
    })
    expect(findMigration("20261223200000_telloya_operational_e2e_v1.sql")?.verification).toEqual({
      category: "Telloya operational E2E",
      probe: "public.admin_telloya_dev_operational_grant_v1",
    })
    expect(findMigration("20261223210000_telloya_activation_lifecycle_v1.sql")?.verification).toEqual({
      category: "Telloya activation lifecycle",
      probe: "admin_private.telloya_apply_paid_entitlement_v1",
    })
    expect(findMigration("20261224120000_telloya_operational_inbound_caller_v1.sql")?.verification).toEqual({
      category: "Telloya operational inbound caller",
      probe: "public.commercial_operational_reserve_inbound_v1",
    })
    expect(findMigration("20261224200000_telloya_service_lifecycle_v1.sql")?.verification).toEqual({
      category: "Telloya service lifecycle",
      probe: "admin_private.customer_portal_telloya_next_action_v1",
    })
    expect(findMigration("20261225120000_telloya_managed_routing_admit_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing admission",
      probe: "public.telloya_managed_routing_admit_v1",
    })
    expect(findMigration("20261225160000_telloya_managed_routing_admission_bind_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing admission binding",
      probe: "public.telloya_managed_routing_open_test_v1",
    })
    expect(findMigration("20261225180000_telloya_managed_routing_provider_verify_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing provider verification",
      probe: "public.telloya_managed_routing_verify_provider_v1",
    })
    expect(findMigration("20261225200000_telloya_managed_routing_journey_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing journey",
      probe: "public.telloya_managed_routing_evidence_v1",
    })
    expect(findMigration("20261225220000_telloya_managed_routing_progress_v1.sql")?.verification).toEqual({
      category: "Telloya managed routing demonstration readiness",
      probe: "public.telloya_managed_routing_reconcile_progress_v1",
    })
    expect(findMigration("20261226180000_profilerelaunch_recovery_email_origin_v1.sql")?.verification).toEqual({
      category: "ProfileRelaunch Recovery email origin",
      probe: "admin_private.dev_mail_link_reason_core_v1",
    })
    expect(findMigration("20261226200000_managed_quote_offer_email_snapshot_v1.sql")?.verification).toEqual({
      category: "quotation email snapshot",
      probe: "admin_private.quote_offer_snapshot_reason_v1",
    })
    expect(findMigration("20261226230000_pack_draft_activation_gate_v1.sql")?.verification).toEqual({
      category: "pack draft activation gate",
      probe: "public.admin_prepared_pack_command_v1",
    })
    expect(findMigration("20261227140000_profilerelaunch_experience_v1.sql")?.verification).toEqual({
      category: "ProfileRelaunch experience",
      probe: "admin_private.quote_offer_snapshot_reason_v1",
    })
    expect(findMigration("20261228140000_customer_portal_evidence_message_status_v1.sql")?.verification).toEqual({
      category: "portal evidence message status",
      probe: "admin_private.customer_portal_linked_action_status_v1",
    })
    expect(findMigration("20261230120000_public_table_privilege_hardening_v1.sql")?.verification).toEqual({
      category: "public table privilege hardening",
      probe: "public.cases",
    })
    expect(findMigration("20261231120000_telloya_enquiry_review_historical_access_v1.sql")?.verification).toEqual({
      category: "Telloya historical enquiry review",
      probe: "public.customer_portal_telloya_enquiry_review_v1",
    })
    expect(findMigration("20261231230000_telloya_customer_email_copy_draft_v1.sql")?.verification).toEqual({
      category: "Telloya customer email copy draft",
      probe: "admin_private.telloya_payment_confirmation_compose_v1",
    })
    expect(findMigration("20270101180000_sequence_function_privilege_hardening_v1.sql")?.verification).toEqual({
      category: "sequence and private-function privilege hardening",
      probe: "public.generate_case_public_ref",
    })
    expect(findMigration("20270101200000_monitoring_preserve_customer_identity_v1.sql")?.verification).toEqual({
      category: "monitoring intake identity preservation",
      probe: "public.create_monitoring_request_v1",
    })
    expect(findMigration("20270102120000_customer_evidence_begin_receipt_current_v1.sql")?.verification).toEqual({
      category: "customer evidence begin receipt current authority",
      probe: "public.customer_evidence_begin_v1",
    })
    expect(findMigration("20270102140000_customer_payment_retry_authority_current_v1.sql")?.verification).toEqual({
      category: "customer payment retry current authority",
      probe: "public.customer_portal_payment_command_v1",
    })
    expect(findMigration(appliedMigrationHead.filename)?.verification).toEqual({
      category: "customer Guard subscription current authority",
      probe: "public.customer_portal_guard_command_v1",
    })
    expect(findMigration(migrationHead.filename)?.verification).toEqual({
      category: "customer Guard subscription current authority",
      probe: "public.customer_portal_guard_command_v1",
    })
    expect(findMigration("20270101200000_monitoring_preserve_customer_identity_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    expect(findMigration("20270102120000_customer_evidence_begin_receipt_current_v1.sql")).toMatchObject({
      version: "20270102120000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    expect(findMigration("20270102140000_customer_payment_retry_authority_current_v1.sql")).toMatchObject({
      version: "20270102140000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    const evidenceReceiptSql = readFileSync(new URL("20270102120000_customer_evidence_begin_receipt_current_v1.sql", directory), "utf8")
    expect(createHash("sha256").update(evidenceReceiptSql).digest("hex")).toBe("2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33")
    expect(evidenceReceiptSql).toContain("admin_private.customer_evidence_begin_cached_current_v1")
    expect(evidenceReceiptSql).toContain("CREATE OR REPLACE FUNCTION public.customer_evidence_begin_v1(")
    expect(evidenceReceiptSql).toContain("CREATE OR REPLACE FUNCTION public.customer_evidence_begin_v2(")
    expect(evidenceReceiptSql).toContain("CREATE OR REPLACE FUNCTION public.customer_portal_evidence_begin_v1(")
    expect(evidenceReceiptSql).toContain("Source-only. Do not apply without owner approval.")
    expect(evidenceReceiptSql).toContain("Do not apply to Production.")
    const paymentRetrySql = readFileSync(new URL("20270102140000_customer_payment_retry_authority_current_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(paymentRetrySql)).toBe(42171)
    expect(createHash("md5").update(paymentRetrySql).digest("hex")).toBe("f32386e11a43fadb9784887439685446")
    expect(createHash("sha256").update(paymentRetrySql).digest("hex")).toBe("0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc")
    expect(paymentRetrySql).toContain("admin_private.customer_payment_cached_current_v1")
    expect(paymentRetrySql).toContain("CREATE OR REPLACE FUNCTION public.customer_portal_payment_command_v1(")
    expect(paymentRetrySql).toContain("CREATE OR REPLACE FUNCTION public.customer_portal_checkout_attempt_v1(")
    expect(paymentRetrySql).toContain("CREATE OR REPLACE FUNCTION public.customer_portal_checkout_refresh_v1(")
    expect(paymentRetrySql).toContain("CREATE OR REPLACE FUNCTION admin_private.customer_payment_apply_v1(")
    expect(paymentRetrySql).toContain("Source-only. Do not apply without owner approval.")
    expect(paymentRetrySql).toContain("Do not apply to Production.")
    expect(findMigration("20270102160000_customer_guard_subscription_authority_current_v1.sql")).toMatchObject({
      version: "20270102160000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    const guardAuthoritySql = readFileSync(new URL("20270102160000_customer_guard_subscription_authority_current_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(guardAuthoritySql)).toBe(63165)
    expect(createHash("md5").update(guardAuthoritySql).digest("hex")).toBe("79314a05fe268ff3cd2dc24556370922")
    expect(createHash("sha256").update(guardAuthoritySql).digest("hex")).toBe("4ee5b306bd482ef45407096285c143f96f03a957d78bfe9a1bdd9f3006d21e42")
    expect(guardAuthoritySql).toContain("admin_private.customer_guard_cached_current_v1")
    expect(guardAuthoritySql).toContain("CREATE OR REPLACE FUNCTION public.customer_portal_guard_command_v1(")
    expect(guardAuthoritySql).toContain("CREATE OR REPLACE FUNCTION public.customer_guard_subscription_command_v1(")
    expect(guardAuthoritySql).toContain("CREATE OR REPLACE FUNCTION public.customer_action_command_v1(")
    expect(guardAuthoritySql).toContain("CREATE OR REPLACE FUNCTION admin_private.accept_guard_price_change_v1(")
    expect(guardAuthoritySql).toContain("CREATE OR REPLACE FUNCTION public.guard_record_price_schedule_v1(")
    expect(guardAuthoritySql).toContain("Source-only. Do not apply without owner approval.")
    expect(guardAuthoritySql).toContain("Do not apply to Production.")
    expect(guardAuthoritySql).toContain("Never replay 20270102140000")
    const monitoringIdentitySql = readFileSync(new URL("20270101200000_monitoring_preserve_customer_identity_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(monitoringIdentitySql)).toBe(15669)
    expect(createHash("md5").update(monitoringIdentitySql).digest("hex")).toBe("6d1adf8bc9a08d969de8e75a0135a959")
    expect(createHash("sha256").update(monitoringIdentitySql).digest("hex")).toBe("9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8")
    expect(monitoringIdentitySql).toContain("CREATE OR REPLACE FUNCTION public.create_monitoring_request_v1(")
    expect(monitoringIdentitySql).not.toMatch(/UPDATE public\.customers[\s\S]*full_name/)
    expect(findMigration("20261228120000_customer_portal_message_action_status_v1.sql")?.verification).toEqual({
      category: "portal message action status",
      probe: "admin_private.customer_portal_linked_action_status_v1",
    })
    expect(findMigration("20261227160000_intake_preserve_customer_identity_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      verification: {
        category: "intake identity preservation",
        probe: "public.create_case_intake_v1",
      },
    })
    expect(findMigration("20261226220000_authorization_request_draft_v1.sql")?.verification).toEqual({
      category: "authorization request draft",
      probe: "public.admin_draft_authorization_request_v1",
    })
    expect(findMigration("20261209140000_telloya_customer_experience_v1.sql")?.verification).toEqual({
      category: "Telloya customer experience",
      probe: "public.customer_portal_forwarding_confirmation_v1",
    })
    expect(findMigration("20261203010000_customer_setup_questionnaire_v1.sql")).toMatchObject({
      version: "20261203010000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      verification: {
        category: "Customer setup questionnaire",
        probe: "public.customer_portal_setup_questionnaire_v1",
      },
    })
    const questionnaireSql = readFileSync(new URL("20261203010000_customer_setup_questionnaire_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(questionnaireSql)).toBe(28795)
    expect(createHash("md5").update(questionnaireSql).digest("hex")).toBe("c0f70213b65bc4fb352a5643ebabefc2")
    expect(createHash("sha256").update(questionnaireSql).digest("hex")).toBe(
      "d498ecd77ea7b240a2fb786f92426bb9a27148b23c4cf432f43d1db2e8e1969d",
    )
    const planHandoverSql = readFileSync(new URL("20261203120000_customer_portal_setup_handover_plan_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(planHandoverSql)).toBe(2533)
    expect(createHash("md5").update(planHandoverSql).digest("hex")).toBe("663457a463998e19219fea2048f816f7")
    expect(createHash("sha256").update(planHandoverSql).digest("hex")).toBe(
      "b969d1e9c79b1393d5591ca3c7f08729d7c9b540d219ee1625bc21182d50b595",
    )
    expect(planHandoverSql).toContain("acceptance.plan_tier")
    expect(planHandoverSql).not.toContain("- 'plan'")
    expect(findMigration("20261203120000_customer_portal_setup_handover_plan_v1.sql")).toMatchObject({
      version: "20261203120000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const receiptDocumentSql = readFileSync(new URL("20261203180000_customer_portal_commercial_receipt_document_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(receiptDocumentSql)).toBe(8127)
    expect(createHash("md5").update(receiptDocumentSql).digest("hex")).toBe("a62be4f92f9192605bb42f52b835eaff")
    expect(createHash("sha256").update(receiptDocumentSql).digest("hex")).toBe(
      "061207f5d527603651360cfe3944f1d9cebff5fc0289a6a7e65fbd1039c2534b",
    )
    expect(receiptDocumentSql).toContain("planTier")
    expect(receiptDocumentSql).toContain("billToEmail")
    expect(receiptDocumentSql).toContain("customer_portal_commercial_receipts_v1")
    expect(findMigration("20261203180000_customer_portal_commercial_receipt_document_v1.sql")).toMatchObject({
      version: "20261203180000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const assistanceConsultationSql = readFileSync(
      new URL("20261203200000_commercial_setup_assistance_consultation_v1.sql", directory),
      "utf8",
    )
    expect(Buffer.byteLength(assistanceConsultationSql)).toBe(87794)
    expect(createHash("md5").update(assistanceConsultationSql).digest("hex")).toBe("2f47cf14485a58fd095f6ec963f9d391")
    expect(createHash("sha256").update(assistanceConsultationSql).digest("hex")).toBe(
      "335e76a26b0cf3836584deb1a35b354b3778bc53a29413ddc4d5b6688f5b36ad",
    )
    expect(assistanceConsultationSql).toContain("customer_portal_setup_assistance_command_v1")
    expect(assistanceConsultationSql).toContain("admin_commercial_setup_consultation_command_v1")
    expect(assistanceConsultationSql).toContain("admin_private.commercial_setup_admin_context_v1")
    expect(assistanceConsultationSql).toContain("admin_commercial_setup_assistance_v1")
    expect(assistanceConsultationSql).toContain("admin_commercial_setup_consultation_v1")
    expect(assistanceConsultationSql).toContain("Never returns internal_notes")
    expect(assistanceConsultationSql).not.toMatch(/arranged_at = arranged_at/)
    expect(findMigration("20261203200000_commercial_setup_assistance_consultation_v1.sql")).toMatchObject({
      version: "20261203200000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const preferenceReviewSql = readFileSync(
      new URL("20261204200000_commercial_setup_preference_review_v1.sql", directory),
      "utf8",
    )
    expect(Buffer.byteLength(preferenceReviewSql)).toBe(70349)
    expect(createHash("md5").update(preferenceReviewSql).digest("hex")).toBe("2c22570397e13de62fb4abae42607646")
    expect(createHash("sha256").update(preferenceReviewSql).digest("hex")).toBe(
      "9e24175fb6e217fb0388f224eac90042ba52ebfcbf497e6526de0cd34cbd3a31",
    )
    expect(preferenceReviewSql).toContain("customer_portal_setup_preference_review_command_v1")
    expect(preferenceReviewSql).toContain("admin_commercial_setup_preference_review_command_v1")
    expect(preferenceReviewSql).toContain("commercial_setup_configuration_readiness")
    expect(preferenceReviewSql).toContain("SETUP_PREFERENCES_READY")
    expect(preferenceReviewSql).toContain("'DRAFT'")
    expect(preferenceReviewSql).toContain("does not call Retell")
    expect(findMigration("20261204200000_commercial_setup_preference_review_v1.sql")).toMatchObject({
      version: "20261204200000",
      appliedToDev: true,
      containsDataChange: true,
      safeToReplay: false,
    })
    const operationalSql = readFileSync(
      new URL("20261205010000_telloya_operational_call_integration_v1.sql", directory),
      "utf8",
    )
    expect(Buffer.byteLength(operationalSql)).toBe(118328)
    expect(createHash("md5").update(operationalSql).digest("hex")).toBe("09c745ef871abf2f0c03ed31cbfd2cf8")
    expect(createHash("sha256").update(operationalSql).digest("hex")).toBe(
      "fb92ef19f1137f2d8688697504c0f047be6369e77a2b7924998463368b487d93",
    )
    expect(operationalSql).toContain("telloya_operational_ingest_event_v1")
    expect(operationalSql).toContain("admin_telloya_operations_v1")
    expect(operationalSql).toContain("TELLOYA_ENQUIRY_CAPTURED")
    expect(operationalSql).toContain("'DRAFT'")
    expect(operationalSql).toContain("telloya_enquiry_queue_mail_v1")
    expect(operationalSql).toContain("telloya_filter_captured_answers_v1")
    expect(operationalSql).toContain("telloya_operational_resolved_scope_v1")
    expect(operationalSql).toContain("telloya_operational_reconcile_missing_analysis_v1")
    expect(operationalSql).toContain("telloya_enquiry_list_pending_mail_v1")
    expect(operationalSql).toContain("telloya_lead_pii_locked_v1")
    expect(operationalSql).toContain("controlled_telephone_test")
    expect(operationalSql).not.toContain("pg_catalog.now() <= intent.window_ends_at")
    expect(operationalSql).not.toContain("sk_live")
    expect(findMigration("20261205010000_telloya_operational_call_integration_v1.sql")).toMatchObject({
      version: "20261205010000",
      appliedToDev: true,
      containsDataChange: true,
      safeToReplay: false,
    })
    expect(findMigration("20261201220000_customer_portal_telloya_workspace_reads_v1.sql")).toMatchObject({
      version: "20261201220000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261202200000_telloya_commercial_payment_confirmation_v1.sql")).toMatchObject({
      version: "20261202200000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const confirmationSql = readFileSync(new URL("20261202200000_telloya_commercial_payment_confirmation_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(confirmationSql)).toBe(42704)
    expect(createHash("md5").update(confirmationSql).digest("hex")).toBe("d580d81246bd9aeca5c63fd682435d34")
    expect(createHash("sha256").update(confirmationSql).digest("hex")).toBe("7f1c9739a2a33845107126623fab7c5c09bbe49e290f50cfdf9e3b76861a59b6")
    const workspaceSql = readFileSync(new URL("20261201220000_customer_portal_telloya_workspace_reads_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(workspaceSql)).toBe(62521)
    expect(createHash("md5").update(workspaceSql).digest("hex")).toBe("9a8ed8c382505db846372b9ed9586a67")
    expect(createHash("sha256").update(workspaceSql).digest("hex")).toBe("20c4cab24c737e7a651d17d85cdbea362e0b0feb65fdd2bd661b8edd7a6b1cd0")
    expect(findMigration("20261202180000_telloya_offer_commercial_eligibility_v1.sql")).toMatchObject({
      version: "20261202180000",
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const eligibilitySql = readFileSync(new URL("20261202180000_telloya_offer_commercial_eligibility_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(eligibilitySql)).toBe(25772)
    expect(createHash("md5").update(eligibilitySql).digest("hex")).toBe("61ca2f3c042ededd8bd0d43f19f6469d")
    expect(createHash("sha256").update(eligibilitySql).digest("hex")).toBe("8a22ab595b219044ce8ed740787a466c7f08330d510d62c316137791b0aa44b7")
    expect(eligibilitySql).toContain("Do not apply")
    expect(eligibilitySql).toContain("telloya_commercial_checkout_eligibility_v1")
    expect(eligibilitySql).toContain("admin_business_purchaser_readiness_v1")
    expect(findMigration("20261130150000_telloya_offer_immediate_dispatch_v1.sql")?.verification).toEqual({
      category: "Telloya offer immediate shared mail dispatch",
      probe: "public.dev_mail_dispatch_claim_telloya_offer_v1",
    })
    expect(findMigration("20261113120000_telloya_offer_mail_test_allowlist_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261113120000_telloya_offer_mail_test_allowlist_v1.sql")?.verification).toEqual({
      category: "Telloya offer mail test allowlist",
      probe: "public.telloya_offer_mail_test_recipient_provision_v1",
    })
    expect(findMigration("20261112223000_telloya_approve_send_offer_v1.sql")?.verification).toEqual({
      category: "Telloya approve send",
      probe: "public.telloya_prepare_offer_from_draft_v1",
    })
    const approveSendSql = readFileSync(new URL("20261112223000_telloya_approve_send_offer_v1.sql", directory), "utf8")
    expect(approveSendSql.length).toBe(45006)
    expect(createHash("md5").update(approveSendSql).digest("hex")).toBe("d8bdfefcb0bef55f8dcc8b62979e20bf")
    expect(createHash("sha256").update(approveSendSql).digest("hex")).toBe("f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea")
    expect(approveSendSql).toContain("TELLOYA_OFFER_COMPOSER_CONTRACT_V1")
    expect(approveSendSql).toContain("telloya_published_standard_v1")
    expect(approveSendSql).toContain("pg_advisory_xact_lock")
    expect(approveSendSql).toContain("draft_estimate")
    expect(approveSendSql).not.toMatch(/v_text := 'TELLOYA_OFFER_COMPOSER/)
    const allowlistSql = readFileSync(new URL("20261113120000_telloya_offer_mail_test_allowlist_v1.sql", directory), "utf8")
    expect(allowlistSql.length).toBe(70342)
    expect(createHash("md5").update(allowlistSql).digest("hex")).toBe("0ed68955835e7045e967f0f8882e3338")
    expect(createHash("sha256").update(allowlistSql).digest("hex")).toBe("107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5")
    expect(allowlistSql).toContain("telloya_offer_mail_test_recipients")
    expect(allowlistSql).toContain("test_recipient_not_allowed")
    expect(allowlistSql).toContain("owner_provision_required")
    expect(allowlistSql).toContain("telloya_offer_mail_test_recipient_provision_v1")
    expect(allowlistSql).toContain("telloya_offer_mail_test_owner_grants")
    expect(allowlistSql).toContain("bound_customer_id")
    expect(allowlistSql).toContain("bound_email_hash")
    expect(allowlistSql).toContain("dev_mail_dispatch_candidates_v1")
    expect(allowlistSql).toContain("TELLOYA_OFFER")
    expect(allowlistSql).toContain("communication_begin_provider_attempt_v1")
    expect(allowlistSql).toContain("telloya_offer_mail_provider_ready_v1")
    expect(allowlistSql).toContain("R2-FINAL")
    expect(allowlistSql).toContain("grant_customer_mismatch")
    expect(allowlistSql).toContain("grant_email_mismatch")
    expect((allowlistSql.match(/CREATE OR REPLACE FUNCTION public\.dev_mail_dispatch_candidates_v1/g) || []).length).toBe(1)
    expect(findMigration("20261112210000_telloya_offer_draft_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261112180000_telloya_sales_context_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261112120000_telloya_admin_journey_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261103230000_customer_commercial_payment_verification_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const onboardingSql = readFileSync(new URL("20261101180000_admin_commercial_onboarding_v1.sql", directory), "utf8")
    expect(onboardingSql.length).toBe(45724)
    expect(createHash("sha256").update(onboardingSql).digest("hex")).toBe("8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494")
    const invitedSql = readFileSync(new URL("20261101190000_customer_invited_mailbox_otp_v1.sql", directory), "utf8")
    expect(invitedSql.length).toBe(33172)
    expect(createHash("sha256").update(invitedSql).digest("hex")).toBe("807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67")
    expect(findMigration("20261101190000_customer_invited_mailbox_otp_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const productsSql = readFileSync(new URL("20261101200000_customer_portal_products_v1.sql", directory), "utf8")
    expect(productsSql.length).toBe(20248)
    expect(createHash("sha256").update(productsSql).digest("hex")).toBe("2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148")
    expect(findMigration("20261101200000_customer_portal_products_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const invitationSql = readFileSync(new URL("20261102110000_customer_invitation_dispatch_v1.sql", directory), "utf8")
    expect(invitationSql.length).toBe(53986)
    expect(createHash("sha256").update(invitationSql).digest("hex")).toBe("2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f")
    expect(findMigration("20261102110000_customer_invitation_dispatch_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: true,
      safeToReplay: false,
    })
    const onboardingStatusSql = readFileSync(new URL("20261103120000_customer_portal_onboarding_status_v1.sql", directory), "utf8")
    expect(onboardingStatusSql.length).toBe(16642)
    expect(createHash("sha256").update(onboardingStatusSql).digest("hex")).toBe("52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd")
    expect(findMigration("20261103120000_customer_portal_onboarding_status_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const offerSql = readFileSync(new URL("20261103140000_customer_commercial_offer_acceptance_v1.sql", directory), "utf8")
    expect(offerSql.length).toBe(60883)
    expect(createHash("sha256").update(offerSql).digest("hex")).toBe("8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76")
    expect(findMigration("20261103140000_customer_commercial_offer_acceptance_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const validationSql = readFileSync(new URL("20261103200518_telloya_enquiry_phase_05a_02_validation.sql", directory), "utf8")
    expect(validationSql.length).toBe(10317)
    expect(createHash("md5").update(validationSql).digest("hex")).toBe("ce8975868e0727760bb283a99b2f5dc9")
    expect(createHash("sha256").update(validationSql).digest("hex")).toBe("d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab")
    expect(findMigration("20261103200518_telloya_enquiry_phase_05a_02_validation.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const preparationSql = readFileSync(new URL("20261103213000_customer_commercial_payment_preparation_v1.sql", directory), "utf8")
    expect(preparationSql.length).toBe(44920)
    expect(createHash("md5").update(preparationSql).digest("hex")).toBe("8db49c31c5d8b41e93e3768017120137")
    expect(createHash("sha256").update(preparationSql).digest("hex")).toBe("8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d")
    expect(findMigration("20261103213000_customer_commercial_payment_preparation_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const verificationSql = readFileSync(new URL("20261103230000_customer_commercial_payment_verification_v1.sql", directory), "utf8")
    expect(verificationSql.length).toBe(12838)
    expect(createHash("md5").update(verificationSql).digest("hex")).toBe("de03ef27a623a72ae3e4015a33782406")
    expect(createHash("sha256").update(verificationSql).digest("hex")).toBe("9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a")
    const settlementSql = readFileSync(new URL("20261104190000_customer_commercial_payment_settlement_v1.sql", directory), "utf8")
    expect(settlementSql.length).toBe(71495)
    expect(createHash("md5").update(settlementSql).digest("hex")).toBe("f09048135272dbc84b7ff1c794f18361")
    expect(createHash("sha256").update(settlementSql).digest("hex")).toBe("950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1")
    expect(findMigration("20261104190000_customer_commercial_payment_settlement_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const setupHandoverSql = readFileSync(new URL("20261104220000_customer_commercial_setup_handover_v1.sql", directory), "utf8")
    expect(setupHandoverSql.length).toBe(25436)
    expect(createHash("md5").update(setupHandoverSql).digest("hex")).toBe("690e88917f0166f376d3e8189b60b427")
    expect(createHash("sha256").update(setupHandoverSql).digest("hex")).toBe("dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3")
    expect(setupHandoverSql).toContain("Do not apply 20261104220000 to DEV")
    expect(setupHandoverSql).toContain("Do not apply 20261104220000 to Production")
    expect(setupHandoverSql).not.toMatch(/\bINSERT INTO\b|\bUPDATE\b|\bDELETE FROM\b/)
    expect(findMigration("20261104220000_customer_commercial_setup_handover_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const beginSetupSql = readFileSync(new URL("20261105130000_admin_commercial_begin_setup_v1.sql", directory), "utf8")
    expect(beginSetupSql).toContain("Do not apply 20261105130000 to DEV")
    expect(beginSetupSql).toContain("Do not apply 20261105130000 to Production")
    expect(beginSetupSql).toContain("03A-03-03-02-02")
    expect(beginSetupSql).not.toMatch(/\bretell\b|\bResend\b|stripe\.com/i)
    expect(beginSetupSql).toContain("REVOKE ALL ON FUNCTION public.admin_commercial_begin_setup_v1(text, uuid, uuid, integer, jsonb)")
    expect(beginSetupSql).toContain("GRANT EXECUTE ON FUNCTION public.admin_commercial_begin_setup_v1(text, uuid, uuid, integer, jsonb)")
    expect(beginSetupSql).not.toContain("TO anon")
    expect(beginSetupSql).not.toContain("TO authenticated")
    expect(findMigration("20261105130000_admin_commercial_begin_setup_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const voiceSql = readFileSync(new URL("20261105120000_telloya_voice_persistence_v1.sql", directory), "utf8")
    expect(voiceSql.length).toBe(29033)
    expect(createHash("md5").update(voiceSql).digest("hex")).toBe("e786c89df769c12f71d8815011a5c1b5")
    expect(createHash("sha256").update(voiceSql).digest("hex")).toBe("e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3")
    expect(voiceSql).toContain("This file is not applied to hosted DEV or Production.")
    expect(findMigration("20261105120000_telloya_voice_persistence_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(offerSql).toContain("REVOKE ALL ON FUNCTION public.customer_portal_commercial_offer_v1(text, text)")
    expect(offerSql).toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_offer_v1(text, text) TO service_role;")
    expect(offerSql).not.toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_offer_v1(text, text) TO anon")
    expect(offerSql).not.toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) TO authenticated")
    expect(onboardingStatusSql).toContain("REVOKE ALL ON FUNCTION public.customer_portal_onboarding_status_v1(text)")
    expect(onboardingStatusSql).toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_onboarding_status_v1(text) TO service_role;")
    expect(onboardingStatusSql).not.toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_onboarding_status_v1(text) TO anon")
    expect(onboardingStatusSql).not.toContain("GRANT EXECUTE ON FUNCTION public.customer_portal_onboarding_status_v1(text) TO authenticated")
    const paymentSql = readFileSync(new URL("20261030200000_guided_payment_request_after_acceptance_v1.sql", directory), "utf8")
    expect(createHash("sha256").update(paymentSql).digest("hex")).toBe("32195da0c20f665e87cfeaa9f5e2b9600341f2c02502c140c403cf9ec2d40ca5")
    expect(paymentSql).toContain("SECURITY DEFINER")
    expect(paymentSql).toContain("SET search_path = ''")
    expect(paymentSql).toContain("REVOKE ALL ON FUNCTION public.dev_mail_dispatch_claim_request_v1(uuid, text)")
    expect(paymentSql).toContain("GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_request_v1(uuid, text)\n  TO service_role;")
    expect(paymentSql).not.toContain("p_communication")
    expect(paymentSql).not.toContain("customer_action_claim_guided_payment_email_v1")
    expect(paymentSql).not.toContain("dev_mail_dispatch_activation")
    expect(paymentSql).not.toContain("GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_request_v1(uuid, text)\n  TO anon")
    expect(paymentSql).not.toContain("PR-26-GHNLB9")
    expect(paymentSql).not.toContain("PR-26-MEVY5P")
    const packDispatchSql = readFileSync(new URL("20261031120000_guided_pack_ready_dispatch_v1.sql", directory), "utf8")
    expect(packDispatchSql).toContain("CREATE FUNCTION public.dev_mail_dispatch_claim_pack_v1(")
    expect(packDispatchSql).toContain("REVOKE ALL ON FUNCTION public.dev_mail_dispatch_claim_pack_v1(uuid, text)")
    expect(packDispatchSql).toContain("GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_pack_v1(uuid, text)\n  TO service_role;")
    expect(packDispatchSql).toContain("CREATE FUNCTION public.dev_mail_dispatch_claim_pack_retry_v1(")
    expect(packDispatchSql).toContain("CREATE FUNCTION public.dev_mail_pack_retry_recovery_v1()")
    expect(packDispatchSql).toContain("IF n = 0 THEN")
    expect(packDispatchSql.indexOf("IF n = 0 THEN")).toBeLessThan(packDispatchSql.indexOf("net.http_get"))
    expect(packDispatchSql).not.toContain("dev_mail_dispatch_claim_recent_v1")
    expect(packDispatchSql).not.toContain("dev_mail_dispatch_claim_completion_v1")
    expect(packDispatchSql).not.toContain("dev_mail_dispatch_claim_notice_v1")
    expect(packDispatchSql).not.toContain("dev_mail_dispatch_claim_case_retry_v1")
    expect(packDispatchSql).not.toContain("dev_mail_dispatch_activation")
    expect(packDispatchSql).not.toContain("DEV_MAIL_DISPATCH_WORKER_ENABLED")
    expect(packDispatchSql).not.toContain("PR-26-MEVY5P")
    expect(packDispatchSql).not.toContain("7907f187-ee65-4353-9931-60ade0fefed6")
    expect(findMigration("20261031120000_guided_pack_ready_dispatch_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261031140000_guided_customer_outcome_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const subjectSql = readFileSync(new URL("20261031150000_customer_case_reference_subjects_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(subjectSql)).toBe(29230)
    expect(createHash("sha256").update(subjectSql).digest("hex")).toBe("a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1")
    expect(findMigration("20261031150000_customer_case_reference_subjects_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261030120000_guided_pack_stage_sync_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261030130000_guided_assessment_pack_basis_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261030200000_guided_payment_request_after_acceptance_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261030200000_guided_payment_request_after_acceptance_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261030120000_guided_pack_stage_sync_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261030130000_guided_assessment_pack_basis_v1.sql")?.safeToReplay).toBe(false)
    const basisSql = readFileSync(new URL("20261030130000_guided_assessment_pack_basis_v1.sql", directory), "utf8")
    expect(basisSql).not.toContain("PR-26-GHNLB9")
    expect(basisSql).not.toContain("advance_guided_pack_ready_v1")
    expect(basisSql).not.toContain("advance_guided_pack_on_publish_v1")
    expect(basisSql).not.toContain("case_prepared_packs_guided_ready")
    expect(basisSql).not.toContain("admin_case_assessment_command_v1")
    expect(findMigration("20261031160000_customer_portal_idle_timeout_v1.sql")?.containsDataChange).toBe(true)
    expect(findMigration("20261031160000_customer_portal_idle_timeout_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration(appliedMigrationHead.filename)?.containsDataChange).toBe(false)
    expect(findMigration("20261101200000_customer_portal_products_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration(appliedMigrationHead.filename)?.safeToReplay).toBe(false)
    expect(findMigration("20261024233701_admin_reconcile_accepted_service_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261025020000_guided_payment_request_email_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261025140000_guided_fulfilment_handover_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261025160000_guided_fulfilment_closure_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261024190832_quote_offer_email_snapshot_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261031160000_customer_portal_idle_timeout_v1.sql")?.containsDataChange).toBe(true)
    expect(findMigration("20261024085235_admin_recent_signin_30m_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261023144943_customer_multi_item_evidence_v1.sql")?.appliedToDev).toBe(true)
    const grossSql = readFileSync(new URL("20261021214813_gross_customer_price_v1.sql", directory), "utf8")
    expect(Buffer.byteLength(grossSql)).toBe(13652)
    expect(createHash("sha256").update(grossSql).digest("hex")).toBe("6f3f3d6131ac3cfe15e4e71e19ef0b301477737c812ec33f350752d9b04dde29")
    expect(findMigration("20261021214813_gross_customer_price_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261021214813_gross_customer_price_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261021155147_communication_access_preliminary_evidence_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261021155147_communication_access_preliminary_evidence_v1.sql")?.safeToReplay).toBe(false)
    const evidenceSql = readFileSync(new URL("20261021155147_communication_access_preliminary_evidence_v1.sql", directory), "utf8")
    expect(evidenceSql.length).toBe(14558)
    expect(createHash("sha256").update(evidenceSql).digest("hex")).toBe("59b3a4aad059be2c488f51c0f9276f602993f70b0f8c36c9d387ed5f0573dbf9")
    expect(findMigration("20261021132018_dev_send_email_claim_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261021132018_dev_send_email_claim_v1.sql")?.safeToReplay).toBe(false)
    expect(findMigration("20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261020120000_admin_journey_e2e_02_managed_stage_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261020120000_admin_journey_e2e_02_managed_stage_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261019235000_admin_journey_12a_close_billing_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261019235000_admin_journey_12a_close_billing_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261019183000_admin_journey_10b_record_outcome_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261019183000_admin_journey_10b_record_outcome_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261015153000_payment_lane_isolation_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261015153000_payment_lane_isolation_v1.sql")?.containsDataChange).toBe(false)
    expect(findMigration("20261015140000_commercial_eligibility_gate_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261015140000_commercial_eligibility_gate_v1.sql")?.containsDataChange).toBe(true)
    expect(findMigration("20261014234000_paid_service_acceptance_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261015013000_paid_service_acceptance_gate_v1.sql")?.appliedToDev).toBe(true)
    expect(findMigration("20261015013000_paid_service_acceptance_gate_v1.sql")?.containsDataChange).toBe(false)
  })

  it("keeps every applied migration ahead of every pending one", () => {
    const lastApplied = migrationChain.findLastIndex(entry => entry.appliedToDev)
    expect(migrationChain.slice(0, lastApplied + 1).every(entry => entry.appliedToDev)).toBe(true)
    expect(migrationChain.slice(lastApplied + 1).every(entry => !entry.appliedToDev)).toBe(true)
  })

  it("gives every migration a logical step and a verification probe", () => {
    for (const entry of migrationChain) {
      expect(entry.step.length).toBeGreaterThan(0)
      expect(entry.verification.category.length).toBeGreaterThan(0)
      expect(entry.verification.probe).toMatch(/^(public|admin_private)\.[a-z0-9_]+$/)
    }
  })

  it("records which migrations change data as well as schema", () => {
    const withData = migrationChain.filter(entry => entry.containsDataChange).map(entry => entry.version)
    expect(withData).toEqual([
      "20260917080553",
      "20260917160740",
      "20260918083220",
      "20260929210000",
      "20260929221604",
      "20260929233953",
      "20260930164529",
      "20260930180050",
      "20260930222821",
      "20261014234000",
      "20261015140000",
      "20261017145801",
      "20261017210826",
      "20261022124813",
      "20261022172455",
      "20261031160000",
      "20261102110000",
      "20261112120000",
      "20261112223000",
      "20261201120000",
      "20261204200000",
      "20261205010000",
      "20261208180000",
      "20261220210000",
      "20261221180000",
      "20261223200000",
      "20261223210000",
      "20261224180000",
      "20261226010000",
      "20261231230000",
    ])
  })

  it("names the foundation migrations that later work cannot be reordered around", () => {
    const foundation = migrationChain.filter(entry => entry.kind === "foundation").map(entry => logicalName(entry.filename))
    expect(foundation).toEqual([
      "core_data_foundation_v1",
      "relaunch_guard_data_foundation_v1",
      "single_admin_auth_v1",
      "admin_evidence_foundation_v1",
      "jobs_outbox_operational_health_v1",
    ])
  })

  it("splits the chain at a checkpoint so an upgrade can be rehearsed", () => {
    const through = chainThrough("20260929183214")
    const after = chainAfter("20260929183214")
    expect(through.at(-1)?.filename).toBe("20260929183214_jobs_outbox_operational_health_v1.sql")
    expect(after[0].filename).toBe("20260929210000_communications_outgoing_mail_v1.sql")
    expect(through.length + after.length).toBe(migrationChain.length)
  })

  it("refuses to split at a version it does not know", () => {
    expect(() => chainThrough("19990101000000")).toThrow(/unknown migration version/)
    expect(findMigration("19990101000000_invented.sql")).toBeNull()
  })
})
