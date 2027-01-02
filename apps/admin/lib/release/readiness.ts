/**
 * Step 24A production release-readiness model.
 *
 * One row per thing that has to be true before ProfileRelaunch Admin can be
 * used in production, and one row per capability that must stay switched off
 * until its own gate is deliberately opened. The table in
 * `docs/admin/production-cutover-readiness.md` is checked against this module,
 * so the prose cannot claim a readiness the model does not record.
 *
 * Two rules keep this honest. A row is `READY` only when something in the
 * repository proves it; anything that lives in an external account is
 * `ACTION_REQUIRED` with the account named, because no repository check can
 * observe a Vercel setting, a DNS record or a Supabase project option. And no
 * row carries a value: `evidence` names files and behaviours, never secrets.
 */

import type { CapabilityId } from "./gates"
import {
  CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT,
  CANONICAL_DEV_MAIL_SCHEDULE_REQUIREMENT,
} from "../recovery/canonical-dev"

export type ReadinessStatus =
  /** Proven in this repository and needs nothing further. */
  | "READY"
  /** The code is complete and correct, and the capability is intentionally off. */
  | "READY_DISABLED"
  /** Something must be done, usually in an external account, before cutover. */
  | "ACTION_REQUIRED"
  /** Cannot proceed until a named prerequisite or decision is resolved. */
  | "BLOCKED"
  /** Deliberately postponed to a later step, with the step named. */
  | "DEFERRED"

export type ReleaseArea =
  | "Admin application"
  | "Vercel"
  | "Supabase"
  | "AWS evidence"
  | "Email — Supabase Auth OTP"
  | "Email — outgoing transactional"
  | "Email — inbound"
  | "Stripe"
  | "Guard"
  | "Google"
  | "Privacy"
  | "Environment isolation"
  | "Security review"
  | "UX review"

export type ReadinessItem = {
  /** Stable identifier. Quoted in the release record. */
  id: string
  area: ReleaseArea
  /** What must be true. */
  requirement: string
  status: ReadinessStatus
  /**
   * Why the status is what it is. Repository evidence names files; external
   * evidence names the account and what would have to be observed there.
   * Never a secret, never a value.
   */
  evidence: string
  /** Work that would have to happen in this repository. Null when none. */
  codeAction: string | null
  /** Work that has to happen in an external account. Null when none. */
  externalAction: string | null
  /** True when a signed-in Admin cannot work in production until this holds. */
  requiredBeforeAdminProductionAccess: boolean
  /** Capabilities whose activation this item gates. Empty when it gates none. */
  requiredBeforeActivationOf: CapabilityId[]
  /** How an operator confirms it, in a way that produces evidence. */
  verification: string
  /** What must stop, and what the safe response is, if verification fails. */
  stopCondition: string
}

const stopAndReclose =
  "Stop the activation, return the gate to its previous value, redeploy, and confirm the capability reads disabled in Settings before investigating. Preserve the audit trail and any provider event already received."

export const readinessModel: readonly ReadinessItem[] = [
  // ---------------------------------------------------------------- Admin app
  {
    id: "admin.single-identity",
    area: "Admin application",
    requirement:
      "Exactly one Admin identity exists and the database refuses to delete, disable or rebind it. There is no second Owner, no staff hierarchy and no invitation flow.",
    status: "READY",
    evidence:
      "The singleton identity trigger and its refusals are exercised in lib/auth/database.test.ts and lib/settings/database.test.ts. No route, command or migration creates a second identity.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "After cutover, count rows in admin_identity. The expected value is 1, and that count is written into the release record.",
    stopCondition:
      "If the count is not 1, stop the cutover before any customer-facing capability is enabled. An unexpected identity is an access-control incident, not a configuration difference.",
  },
  {
    id: "admin.single-operator-continuity",
    area: "Admin application",
    requirement:
      "The consequence of a single Admin identity is recorded rather than engineered away: if that identity cannot sign in, nobody can operate the system.",
    status: "ACTION_REQUIRED",
    evidence:
      "A code fact, not a defect. Every protected surface calls requireStaff() against the one identity. Earlier Step 24 wording that expected a backup owner to be able to operate the system is superseded and has been corrected in the implementation plan.",
    codeAction:
      "None in Step 24A. A second identity would be a product and security change: roles, scoping and audit attribution all follow from it, and the current schema deliberately forbids it.",
    externalAction:
      "Owner decision. The recovery path today is access to the admin@profilerelaunch.com mailbox, so whoever can read that mailbox can obtain a session. Decide and record how that mailbox is protected and recovered.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Record in the release record who holds mailbox recovery for the Admin address and by what method, or record explicitly that the risk is accepted.",
    stopCondition:
      "If the Admin mailbox is lost, do not create a second identity under incident pressure. Recover the mailbox through the provider. A schema change made during an outage is the larger risk.",
  },
  {
    id: "admin.session-and-cookie",
    area: "Admin application",
    requirement:
      "Production serves the session as a host-only __Host-pr-admin cookie that is httpOnly, Secure, SameSite=strict and path-scoped to /, with only the SHA-256 hash stored server-side.",
    status: "READY",
    evidence:
      "Cookie naming switches on NODE_ENV=production in apps/admin/lib/auth/config.ts; lib/auth/session.test.ts and proxy.test.ts cover issuance, expiry and revocation.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Sign in on the production domain and read the Set-Cookie header. The name must be __Host-pr-admin, with no Domain attribute present.",
    stopCondition:
      "A Domain attribute, a missing Secure flag or the development cookie name means the deployment is not running as production. Revoke the session, stop, and fix the deployment before signing in again.",
  },
  {
    id: "admin.mutation-boundary",
    area: "Admin application",
    requirement:
      "Every mutation goes through a route handler that re-checks the session and a SECURITY DEFINER RPC that re-checks it again. No page relies on the proxy alone.",
    status: "READY",
    evidence:
      "lib/mutation-boundary.test.ts, lib/access.test.ts and lib/database-hardening.database.test.ts. The last of these calls Admin RPCs as anon and authenticated and proves they are refused.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "The non-mutating smoke pass requests every /api/* path without a session and expects 401 with no body beyond the standard refusal.",
    stopCondition:
      "Any 200 from an unauthenticated /api/* request stops the cutover immediately. Take the deployment out of the domain alias rather than attempting a live fix.",
  },
  {
    id: "admin.no-runtime-errors",
    area: "Admin application",
    requirement:
      "Every Admin page and command renders and answers without a runtime error on the production build.",
    status: "READY",
    evidence:
      "Step 23 exercised every page and command and fixed the ten defects it found; scripts/smoke-admin.mjs walks every route and every command against a real production server build.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Run the authenticated smoke pass in the production deployment, then read the deployment's runtime logs for the window and confirm no unhandled error was recorded.",
    stopCondition:
      "An unhandled error on a page that an operator needs is a launch blocker. Fix it forward in a reviewed change; do not disable the page to get through the cutover.",
  },

  // ------------------------------------------------------------------- Vercel
  {
    id: "vercel.admin-project-and-domain",
    area: "Vercel",
    requirement:
      "The Admin workspace is deployed as its own project served at admin.profilerelaunch.com, separate from the marketing project.",
    status: "ACTION_REQUIRED",
    evidence:
      "The repository provides the separate apps/admin workspace with its own build, start and smoke commands. Whether the Vercel project and domain exist can only be observed in the Vercel account, and this PR creates and mutates nothing there.",
    codeAction: null,
    externalAction:
      "In Vercel: confirm the Admin project exists, is building from this repository, and has admin.profilerelaunch.com assigned with a valid certificate.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Resolve admin.profilerelaunch.com, inspect the served certificate's subject and expiry, and confirm the deployment id shown in Vercel matches the one written into the release record.",
    stopCondition:
      "Do not proceed on an unverified domain or certificate. Until both are observed, keep the Admin URL unpublished and do not sign in from it.",
  },
  {
    id: "vercel.environment-contract",
    area: "Vercel",
    requirement:
      "Production environment variables match the contract in apps/admin/lib/release/environment.ts: everything marked PRESENT is set, and everything marked ABSENT is not.",
    status: "ACTION_REQUIRED",
    evidence:
      "The contract is derived from the code that reads each variable and environment.test.ts fails if the two disagree. Whether a given name is set in Vercel is an external fact this repository cannot read. Independent 1 January 2027 dashboard observation (names and presence only, decrypt=false, hiddenProductionEnvCount=0): TELLOYA_LAUNCHED is false; Admin ADMIN_AUTH_ENABLED is true but ADMIN_ORIGIN and CRON_SECRET are not listed; Turnstile names are not listed; Telloya marketing has no telloya.com custom-domain and no Production deployments. vercel.environment-contract stays ACTION_REQUIRED.",
    codeAction: null,
    externalAction:
      "In Vercel: compare the Production variable names against the contract. Check names and presence only. Do not copy values anywhere.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail", "guard_automation", "privacy_deletion", "google_api"],
    verification:
      "Record in the release record, per variable, whether presence matched the contract. Record presence only; never a value.",
    stopCondition:
      "If a variable marked ABSENT is present, treat it as a capability that may be live. Read Settings → system configuration before doing anything else, remove the variable, redeploy, and re-read.",
  },
  {
    id: "vercel.static-aws-credentials-absent",
    area: "Vercel",
    requirement:
      "No static AWS credential is configured in production. Evidence storage is reached by assuming a role through Vercel OIDC.",
    status: "READY_DISABLED",
    evidence:
      "evidenceAwsConfig() and inboundStorageConfig() both return null the moment AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY or AWS_SESSION_TOKEN is present, so a long-lived key disables storage instead of being used.",
    codeAction: null,
    externalAction:
      "In Vercel: confirm none of the three static credential names exists in the Production environment.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Request an evidence upload in the controlled-mutation pass. A presigned POST means role assumption worked; a null config means a static credential is set or the role is wrong.",
    stopCondition:
      "If a static credential is found, remove it and redeploy before any evidence upload is attempted, then have the key rotated in AWS by whoever owns it.",
  },
  {
    id: "vercel.cron-unchanged",
    area: "Vercel",
    requirement:
      "The scheduler stays at 0 4 * * *. The daily cadence is itself a safety property, because live mail requires a cadence of 300 seconds or less.",
    status: "READY",
    evidence:
      "MAX_LIVE_MAIL_CADENCE_SECONDS in apps/admin/lib/communications/gate.ts is 300 and the default cadence is 86400, so Production outgoing mail stays closed on the current schedule. The develop DEV preview can open the same queue without that cadence, and that lane leaves the scheduled worker disabled.",
    codeAction: null,
    externalAction:
      "None for Admin cutover. Changing the schedule is part of outgoing mail activation and must not be done ahead of it.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["outgoing_mail"],
    verification: "Read the schedule in the Vercel project and record it verbatim in the release record.",
    stopCondition:
      "If the schedule has changed without an activation decision, restore 0 4 * * * and check the outbox for anything the faster worker may already have attempted.",
  },
  {
    id: "email.dev-mail-schedule",
    area: "Email — outgoing transactional",
    requirement: CANONICAL_DEV_MAIL_SCHEDULE_REQUIREMENT,
    status: "READY",
    evidence:
      "Independent verification on 2026-12-25 confirmed pg_cron and pg_net enabled on canonical DEV profilerelaunch-clean-dev, with active cron.job dev-mail-dispatch-recovery on */5 * * * *. The last five recorded executions between 19:55 and 20:15 UTC succeeded. assessDevMailSchedule() still returns github_schedule_refused when a GitHub workflow contains a cron, and database_recovery when it does not: recovery stays in the database, not GitHub Actions. The workflow in this branch has workflow_dispatch only. supabase/dev-only/dev_mail_dispatch_schedule.sql is not a migration and must not be replayed or copied to Production. public.dev_mail_dispatch_recovery_v1() returns wake not_needed when the eligible count is zero, before it looks for pg_net. Successful cron execution does not prove delivery of every queued email. Guided pack retries have a separate file, supabase/dev-only/dev_mail_pack_retry_schedule.sql, and a read-only preflight, supabase/dev-only/dev_mail_pack_retry_preflight.sql. The pack file does not schedule dev-mail-dispatch-recovery. Production outgoing mail remains a separate READY_DISABLED/DEFERRED concern.",
    codeAction:
      "Keep the GitHub workflow free of a schedule key. Do not grant the recovery function a path that calls Resend when the eligible count is zero. Do not recreate or reschedule the installed DEV job.",
    externalAction:
      "Do not recreate or reschedule the canonical DEV job. Do not alter production email configuration. Leave the worker gate and DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED absent on Production. Do not add a five-minute GitHub schedule. An optional emergency pause remains available through public.admin_dev_mail_emergency_pause_v1().",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Confirm assessDevMailSchedule still reports database_recovery rather than a GitHub cron. Confirm canonical DEV job name, schedule and Active status against apps/admin/lib/recovery/canonical-dev.ts. Call public.dev_mail_dispatch_recovery_v1() on an empty queue and confirm wake is not_needed. A successful cron run is not proof that every queued email was delivered.",
    stopCondition:
      "If a GitHub workflow on main gains a mail-dispatch cron, remove that schedule. If the canonical DEV job is missing or inactive, stop and investigate; do not recreate it from this change. Do not treat a disabled production mail schedule as evidence about the DEV scheduler, and do not treat DEV scheduler health as production mail enablement. Do not process mail queued before the activation time while correcting it.",
  },

  // ----------------------------------------------------------------- Supabase
  {
    id: "supabase.applied-head",
    area: "Supabase",
    requirement: CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT,
    status: "READY",
    evidence:
      "Current verified state (2027-01-02): canonical DEV is profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam). Hosted ledger 208 entries, latest applied version 20270102160000. Repository chain 207 versions ending at 20270102160000. pendingMigrations() is empty. Hosted ledger is 208 / 207 applied. 20270102160000_customer_guard_subscription_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102160000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 208 = 207 applied canonical + DEV-only 20261223232003. Connector recorded 20270102131412 and aligned that single ledger row to canonical 20270102160000 without SQL replay. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8307686466. Independently recorded: 111/111 STABLE invalid-session probes across 37 customer_portal functions (54 NULL + 6 exact unauthorized, 0 other responses; together with 51 earlier distinct probes). This is a precise record, not Gate B sign-off. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8305440351. 20270102140000_customer_payment_retry_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102140000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 207 = 206 applied canonical + DEV-only 20261223232003. Connector recorded 20270102103934 and aligned that single ledger row to canonical 20270102140000 without SQL replay. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8304968176. 20270102120000_customer_evidence_begin_receipt_current_v1.sql is applied once to canonical DEV. Never replay 20270102120000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 206 = 205 applied canonical + DEV-only 20261223232003. Connector recorded 20270102010325 and aligned that single ledger row to canonical 20270102120000 without SQL replay. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8295337112. 20270101200000_monitoring_preserve_customer_identity_v1.sql is applied once to canonical DEV. Never replay 20270101200000. Do not apply it to Production. This overlay does not enable MONITORING_PERSISTENCE_ENABLED. Production MONITORING_PERSISTENCE_ENABLED is UNVERIFIED (27 visible Vercel names; hidden Production entries possible; secrets not read). Do not enable monitoring persistence. Independently verified on 2027-01-02: hosted ledger 205 = 204 applied canonical + DEV-only 20261223232003. Connector recorded 20270102000741 and aligned that single ledger row to canonical 20270101200000 without SQL replay. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8294326487. 20270101180000_sequence_function_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20270101180000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 204 = 203 applied canonical + DEV-only 20261223232003. Connector recorded 20270101174016 and aligned that single ledger row to canonical 20270101180000 without SQL replay. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8287017639. 20261231230000_telloya_customer_email_copy_draft_v1.sql is applied once to canonical DEV. Never replay 20261231230000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 203 = 202 applied canonical + DEV-only 20261223232003. All seven new catalogue templates from that file were later approved in DEV via the admin settings UI; 13 earlier catalogue rows were unchanged. 20261231120000_telloya_enquiry_review_historical_access_v1.sql is applied once to canonical DEV. Never replay 20261231120000. Do not apply it to Production. 20261230120000_public_table_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20261230120000. Do not apply it to Production. Independently verified: all 149 application tables retain RLS; effective unnecessary privileges are zero for anon, authenticated and service_role; legitimate service_role DML is unchanged. 20261228140000_customer_portal_evidence_message_status_v1.sql is applied once to canonical DEV. Never replay 20261228140000. Do not apply it to Production. 20261228120000_customer_portal_message_action_status_v1.sql is applied once to canonical DEV. Never replay 20261228120000. Do not apply it to Production. Never replay 20261227160000. Never replay 20261227140000. 20261227160000 was applied once; do not replay it. Do not apply it to Production. 20261226220000 and 20261226230000 are recorded as applied to hosted canonical DEV. Do not replay them. Do not apply them to Production. Do not replay 20261226200000. Extra hosted entry 20261223232003 dev_only_mail_scheduler_extensions is DEV-only infrastructure provenance (create extension if not exists pg_cron with schema pg_catalog; create extension if not exists pg_net with schema extensions). It is not in supabase/migrations and must not be added to the production chain. 20261226180000 was applied once; do not replay it. Do not apply it to Production. 20261226010000 was applied once; do not replay it. The eight files previously listed as pending (20261224200000 through 20261225240000) are applied; do not replay them. Independently verified remaining-seconds calculations: AI 100 used / 7,100 remaining; AI 181 used / 7,019 remaining; mobile routing 15 used / 59,985 remaining. Historical observations below describe earlier profilerelaunch-dev (rmzozuiamjcclvtgutgd) ledger heads and Production SEC-08 evidence; they are provenance, not the active gate. Independently verified Production ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov) on 2026-12-28 records 42 migrations. Latest is production-specific 20261017114946 get_help_legacy_country_match_prod_v1, which is not in the repository chain and must be preserved. Previous canonical is the authorised historical baseline 20261014170000 evidence_content_sha256_v1. AWS ApprovedMigrationHead remains 20261014170000 and therefore omits the production-specific row. This Batch 2B change does not apply Production migrations. The classification of the 160 missing canonical versions is in apps/admin/lib/recovery/production-manifest.ts and docs/admin/production-migration-reconciliation.md. On 2026-10-10 SEC-02 was applied from merged commit 2be435047769e5e7ff0108f657f7f55c34c7e682 to profilerelaunch-dev, and the Supabase-generated migration history version was aligned to canonical 20261010200000 customer_action_otp_limits_v1. Live verification confirmed five SECURITY DEFINER functions, empty search_path, service_role-only EXECUTE, private RLS, no direct customer or service_role challenge-column access, and generic rejection of invalid tokens. Five existing customer actions remained and no OTP challenge was active. The canonical chain starts at 20260915120000. appliedToDev true for that migration. On 2026-10-13 DEV applied supabase/migrations/20261013153000_public_request_rate_limit_v1.sql (admin_private.public_rate_limit_buckets, public.consume_public_rate_limit_v1()) from the reviewed PR #176 SQL; the auto-generated ledger version was aligned to canonical. Live checks confirmed the 8/10-minute rate limit, 8 allowed + 8 limited in 16 parallel calls, service_role execution, RLS with no direct grants, and 24-hour / 32-row retention with no active client deletion. Auth-user, case and action counts were unchanged. PROD applied SEC-02 and SEC-03 on 13 October 2026. Both migration versions reconciled to canonical; all five OTP functions retain service_role-only EXECUTE, and SEC-03 RPC permissions, RLS, retention index and live concurrency were checked. SEC-03 scheduled backup 20261014T153911Z and SEC-08 scheduled backup 20261014T213909Z both passed S3 archive/checksum and manifest checks. On 2026-10-14 the reviewer applied supabase/migrations/20261014170000_evidence_content_sha256_v1.sql to profilerelaunch-dev (rmzozuiamjcclvtgutgd) as canonical 20261014170000 evidence_content_sha256_v1. The apply mutated no data rows. DEV still has 4 uploaded evidence versions, 2 customer-visible, and 0 trusted hashes. appliedToDev true. Production project cxwwekdzkkjjbiyofrov applied canonical SEC-08 on 2026-10-14 in an atomic transaction; 0 evidence versions existed. AWS ApprovedMigrationHead was updated to 20261014170000 by reviewed change set with CodeBuild, IAM role and Scheduler identities preserved and schedule ENABLED. Genuine scheduled new-head backup 20261014T213909Z passed S3 completed-marker, matching manifest and streamed archive SHA-256 verification. Older scheduled backups had DB_CONNECTIVITY_RETRIES_EXHAUSTED, followed by successful scheduled builds. On 2026-10-15 DEV alone received COM-13A 20261014234000, COM-13B 20261015013000, COM-14A 20261015140000 and PAY-ENV-01 20261015153000; all four remote versions were reconciled to canonical source versions. COM-14A introduced six RLS deny-all commercial tables, three eligibility triggers and a seller NOT_VAT_REGISTERED fact but zero approved countries, customer binding orders or solicitor approvals. Rolled-back transactional assertions proved a verified UK purchasing business may use the UK treatment and an Irish business owning a UK Google listing does not inherit it. PAY-ENV-01 added an RLS-protected private payment lane, eight livemode isolation triggers and retired the off-session Managed collection RPC. Both directions of mismatched Stripe event/payment preparation were tested in rollback-only DEV transactions. No lane row was seeded, no provider/receipt/invoice rows persisted and no Stripe network call was made. PROD/AWS remain at SEC-08. The exact-hash paid-service catalogue is SOLICITOR_REVIEW, operative false, with no approval or paid acceptance records. Historical profilerelaunch-dev (rmzozuiamjcclvtgutgd) had three unrecorded initial foundation versions, tracked in GitHub issue #190. Current canonical DEV includes all 192 repository versions, including those three foundation files. Do not replay their SQL. As of 16 October 2026 DEV legal agreement PS-2026-10-14.2 has one authenticated solicitor approval record and is operative (Production remains separate). PAY-ENV-04 was installed in DEV only with the reviewed service_role-only claim RPC, 4 queued test-mode Stripe events unprocessed, and no payment obligations/receipts/ledger rows. The DEV one-shot feature flag remains absent. On 19 October 2026 the observed DEV ledger continued past the repository applied-file mark 20261015230000 through 20261016175917, 20261017111446, 20261017113702, 20261017145801, 20261017210826, 20261017215625 and 20261019163645 admin_journey_05_assessment_dev_v1. DEV-HISTORY-01 recorded those seven statements in supabase/migrations without replaying them. Step 10B 20261019183000 is applied to DEV only. 20261019235000 admin_journey_12a_close_billing_v1 is applied to DEV only, not Production. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. COM-GROSS-01 20261021214813 gross_customer_price_v1 was applied to DEV. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. On 28 October 2026 the reviewer applied supabase/migrations/20261028223000_admin_pack_mail_context_volatile_v1.sql to profilerelaunch-dev (rmzozuiamjcclvtgutgd) and aligned generated ledger version 20261028200606 to canonical 20261028223000 after verifying the 1,698-character source SHA-256 d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c. The apply changed no case or pack rows. On 29 October 2026 the reviewer applied supabase/migrations/20261029000000_dev_mail_dispatch_v1.sql and supabase/migrations/20261029010000_dev_mail_shared_dispatch_v1.sql once to profilerelaunch-dev (rmzozuiamjcclvtgutgd) from merged commit dadb136dc1340ec7232cc99a7f40d2d2508f105a. Temporary ledger versions 20261029150125 and 20261029150239 were aligned to canonical 20261029000000 and 20261029010000 after comparing stored SQL length, name and SHA-256. The SQL was not replayed. Activation remained empty, pg_cron and pg_net stayed absent, and no customer mail was sent. Case, communication, job and pack counts were unchanged. On 31 October 2026 the reviewer confirmed the DEV ledger on profilerelaunch-dev (rmzozuiamjcclvtgutgd) contained 90 entries and ended at canonical 20261031150000 customer_case_reference_subjects_v1, after 20261031140000 guided_customer_outcome_v1. The case-reference statement was already installed and then recorded without replaying SQL. Its SHA-256 is a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1. The verified DEV ledger contained 91 entries and ended at canonical 20261031160000 customer_portal_idle_timeout_v1. That statement was applied once and must not be replayed. Its SHA-256 is bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f. The verified DEV ledger previously contained 92 entries and ended at canonical 20261101170000 commercial_foundation_v1. That statement was applied once and must not be replayed. It is one statement of 51,901 characters. containsDataChange is false. It created no customer, subscription, entitlement, or payment rows. All 15 commercial tables exist and have RLS enabled. Its SHA-256 is 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb. The verified DEV ledger previously contained 93 entries and ended at canonical 20261101180000 admin_commercial_onboarding_v1. That statement was applied once from merged commit 63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f and must not be replayed. It is one statement of 45,724 characters. containsDataChange is false. It created no customer, invitation, subscription, or payment rows. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. Its SHA-256 is 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494. The verified DEV ledger previously contained 94 entries and ended at canonical 20261101190000 customer_invited_mailbox_otp_v1. That statement was applied once from merged commit 4c251f9de7c73b8bd8334ddfd3a1c14da7cef982 and must not be replayed. It is one statement of 33,172 characters. containsDataChange is false. Existing contact verifications remain 4, all ADMIN_RECORDED. New MAILBOX_OTP records are 0. Invitations are 0. Commercial subscriptions are 0. The five new public invited OTP functions customer_portal_begin_invited_login_v1, customer_portal_confirm_invited_otp_sent_v1, customer_portal_begin_invited_resend_v1, customer_portal_attempt_invited_otp_v1 and customer_portal_finish_invited_otp_v1 are service-role-only. Its SHA-256 is 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67. The verified DEV ledger previously contained 95 entries and ended at canonical 20261101200000 customer_portal_products_v1. That statement was applied once from merged commit bc0e60e5d37d7800cbbccd06e922e27ed75d328e and must not be replayed. It is one statement of 20,248 characters. containsDataChange is false. It created no customer, subscription, entitlement, provision, allocation or invitation rows. public.customer_portal_products_v1(text) is executable by service_role only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. Its SHA-256 is 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148. The verified DEV ledger previously contained 96 entries and ended at canonical 20261102110000 customer_invitation_dispatch_v1. That statement was applied once from merged commit ae7d7e29a1fb879356b4e9974eb59978ced620c2 and must not be replayed. It is one statement of 53,986 characters. containsDataChange is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED CUSTOMER_PORTAL_INVITATION template exists. Invitations are 0. Commercial subscriptions are 0. Product entitlements are 0. public.admin_customer_invitation_command_v1, public.admin_customer_invitation_view_v1 and public.dev_mail_dispatch_claim_invitation_v1 are executable by service_role only. Anonymous and authenticated roles have no execute permission. The repository file SHA-256 is 2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f. The DEV ledger previously contained 97 entries and ended at canonical 20261102200000 telloya_enquiry_infrastructure_v1. That statement was applied once and must not be replayed. The DEV ledger previously contained 98 entries and ended at canonical 20261103120000 customer_portal_onboarding_status_v1. That statement was applied once and must not be replayed. It is one statement of 16,642 characters. containsDataChange is false. It created no customer, subscription, entitlement, provision, payment or invitation rows. public.customer_portal_onboarding_status_v1(text) is service-role-only. Its SHA-256 is 52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd. The DEV ledger previously contained 99 entries and ended at canonical 20261103140000 customer_commercial_offer_acceptance_v1. That statement was applied once and must not be replayed. It is one statement of 60,883 characters. containsDataChange is false. It created no plan, agreement, subscription, payment, or acceptance. public.customer_portal_commercial_offer_v1(text, text) and public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) are service-role-only. Its SHA-256 is 8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76. The DEV ledger previously contained 100 entries and ended at canonical 20261103200518 telloya_enquiry_phase_05a_02_validation. The DEV ledger previously contained 101 entries and ended at canonical 20261103213000 customer_commercial_payment_preparation_v1. The DEV ledger previously contained 102 entries and ended at canonical 20261103230000 customer_commercial_payment_verification_v1. The DEV ledger previously contained 103 entries and ended at canonical 20261104190000 customer_commercial_payment_settlement_v1. The DEV ledger previously contained 104 entries and ended at canonical 20261104220000. The DEV ledger previously contained 105 entries and ended at canonical 20261105120000 telloya_voice_persistence_v1. The DEV ledger previously contained 112 entries and ended at canonical 20261106003939 admin_commercial_record_forwarding_instructions_v1. The DEV ledger previously contained 114 entries and ended at canonical 20261106140000 telloya_standard_location_cap_v1. The DEV ledger previously contained 115 entries and ended at canonical 20261106200000 admin_commercial_initiate_agent_test_call_v1. The DEV ledger previously contained 116 entries and ended at canonical 20261107110000 telloya_subscription_usage_ledger_v1. The DEV ledger previously contained 117 entries and ended at canonical 20261107120000 telloya_inbound_admission_reservation_v1. The DEV ledger previously contained 118 entries and ended at canonical 20261110170000. The DEV ledger previously contained 119 entries and ended at canonical 20261111130000. The hosted schema_migrations statement is 10,710 characters and the repository file is 10,712 characters. The two-byte difference is the dollar sign and closing quote at the end of the reason check, around character 1075. The installed telloya_marketing_enquiry_holds_reason_check is correct. Do not edit or replay the applied SQL. The DEV ledger previously contained 120 entries and ended at canonical 20261112120000. The repository file is 79,175 characters. containsDataChange is true. Exactly one TELLOYA_OFFER template exists and it is DRAFT. The mail-control table has 0 rows. Zero demonstration rows, zero commercial subscriptions, zero amendments and zero Telloya offer emails were created. Four new admin_private tables have RLS enabled. Six new public telloya_*_v1 functions are service-role-only. TELLOYA_ADMIN_JOURNEY_ENABLED remains off. Do not edit or replay the applied SQL. The DEV ledger previously contained 121 entries and ended at canonical 20261112180000. The repository file is 18,615 characters. MD5 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb. containsDataChange is false. public.telloya_sales_context_command_v1 is service-role-only. Zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 122 entries and ended at canonical 20261112210000. The repository file is 17,672 characters. MD5 199dbfa368261693ed869a134a5fc664. SHA-256 e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55. containsDataChange is false. public.telloya_offer_draft_v1 and public.telloya_offer_draft_command_v1 are service-role-only. Zero draft rows, zero draft audit events, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 123 entries and ended at canonical 20261112223000. The repository file is 45,006 characters. MD5 d8bdfefcb0bef55f8dcc8b62979e20bf. SHA-256 f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea. containsDataChange is true. admin_private.telloya_approve_send_receipts has RLS enabled. public.telloya_offer_preview_v1, public.telloya_prepare_offer_from_draft_v1, public.telloya_offer_mail_v1 and public.telloya_offer_admin_v1 are service-role-only. TELLOYA_OFFER template v1 remains DRAFT at record_version 2 with the composer-contract body. Zero approved template versions, zero approval receipts, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 124 entries and ended at canonical 20261113120000. The repository file is 70,342 characters. MD5 0ed68955835e7045e967f0f8882e3338. SHA-256 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5. containsDataChange is false. Allowlist and owner-grant tables have RLS enabled with grants revoked from anon, authenticated and service_role. Provision and related RPCs are service-role-only. Zero owner grants, zero allowlist recipients, zero enabled mail-control rows, zero commercial subscriptions and TELLOYA_OFFER remains DRAFT. Automatic send remains not operationally enabled. Do not edit or replay the applied SQL. The DEV ledger now contains 134 entries and ends at canonical 20261201220000. The DEV ledger previously contained 133 entries and ended at canonical 20261201120000. 20261201120000 telloya_offer_premium_email_v2 was applied once to DEV and must not be replayed. Do not apply 20261201120000 to Production. Draft V2 exists; delivered V1 snapshots remain sendable. 20261130150000 telloya_offer_immediate_dispatch_v1 was applied once to DEV and must not be replayed. Do not apply 20261130150000 to Production. 20261130140000 telloya_r9_15_offer_after_demo_v1 was applied once to DEV and must not be replayed. Do not apply 20261130140000 to Production. 20261128120000 commercial_recurring_billing_v1, 20261128130000 telloya_inbound_admission_usage_ingest_v1 and 20261128140000 telloya_commercial_checkout_country_eligibility_v1 were applied once to DEV on 2026-11-28 (ADMIN-TY-R9-06) and must not be replayed. Do not apply them to Production. pendingMigrations() contains source-only 20261203010000_customer_setup_questionnaire_v1.sql. Repository file checksums for applied tips are unchanged. Production was not modified. The previous applied SQL telloya_enquiry_receptionist_questions_v1 remains applied. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. Optional receptionistQuestions and requestIntent are accepted. No new table was created. No enquiry row was created. Production was not modified. The migration is registered once. The stored SQL matches the committed source. Two private tables have RLS enabled. Three public functions are service-role only. Three triggers were added. Admission records are zero. Retell live routing stays disabled. TELLOYA_INBOUND_ADMISSION_ENABLED and TELLOYA_USAGE_EVENTS_ENABLED stay off. 20261106200000 was applied once and must not be replayed. containsDataChange is false. safeToReplay is false. Zero test attempts were created. The controlled test-call flag remains off. 20261106120000 admin_commercial_verify_agent_test_call_v1 and 20261106140000 telloya_standard_location_cap_v1 were applied once and must not be replayed. containsDataChange is false. safeToReplay is false. No catalogue row was seeded and no operational flag was enabled. The seven commercial statements were applied once and must not be replayed. containsDataChange is false. safeToReplay is false. No catalogue row, agreement, Stripe object, or feature flag was changed. The handover statement was applied once and must not be replayed. It is one statement of 25,436 characters. containsDataChange is false. Its MD5 is 690e88917f0166f376d3e8189b60b427. Its SHA-256 is dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3. GitHub SQL blob SHA is 639b5c553348537db401e46c15fa7af7bb6d95a3. Public Admin and Customer handover RPCs are service-role-only. Existing customer_portal_products_v1 permissions were preserved. Invalid Admin and customer sessions were rejected. No settlement, entitlement or provisioning data was created. service_provisions_live_closed remains enforced. Commercial feature flags remain OFF. The settlement statement was applied once and must not be replayed. It is one statement of 71,495 characters. containsDataChange is false. Its MD5 is f09048135272dbc84b7ff1c794f18361. Its SHA-256 is 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1. Service-role-only settlement RPC permissions were verified. Ordinary payment-evidence inserts remain blocked. Invalid invoice claims and untrusted settlement payloads were rejected. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The verification statement was applied once and must not be replayed. It is one statement of 12,838 characters. containsDataChange is false. Its MD5 is de03ef27a623a72ae3e4015a33782406. Its SHA-256 is 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a. The new public verification functions are restricted to service_role. Invalid provider references are rejected. The commercial payment-evidence blocking trigger remains intact. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The Checkout session constraint supports legitimate Stripe test and live ids. The payment-preparation statement was applied once and must not be replayed. It is one statement of 44,920 characters. containsDataChange is false. Its MD5 is 8db49c31c5d8b41e93e3768017120137. Its SHA-256 is 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d. Payment-preparation functions and permissions were verified. Invalid-session and unknown-operation checks passed. No customer or payment records were created. Commercial feature flags remain OFF. The Telloya validation statement was applied once and must not be replayed. It is one statement of 10,317 characters. containsDataChange is false. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. Production was not modified. AWS ApprovedMigrationHead remains 20261014170000. Production latest is 20261017114946.",
    codeAction: null,
    externalAction:
      "Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay applied DEV or Production migrations, including DEV-only COM-13A/COM-13B/COM-14A/PAY-ENV-01/PAY-ENV-04 and the seven DEV-HISTORY-01 statements. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not apply those seven statements to Production. Do not replay DEV-applied 20261019235000, 20261020120000, 20261020150000 or 20261020210000. Do not replay DEV-applied 20261020210000 or apply it to Production. Do not replay DEV-applied 20261021214813 or apply it to Production. Both approved-head scheduled backups were accepted, including genuine new-head SEC-08 archive 20261014T213909Z. Preserve the ENABLED three-hour AWS backup schedule and keep customer and paid-service feature gates disabled. Do not replay DEV-applied 20261031120000 or 20261031140000 or apply them to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Compare current canonical DEV profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam) hosted head against 20270102160000. Confirm pendingMigrations() is empty and that 20270102160000 is applied once to hosted DEV. Never replay 20270102160000. Do not apply it to Production. Never replay 20270102140000. Do not apply it to Production. Never replay 20270102120000. Do not apply it to Production. Never replay 20270101200000. Do not apply it to Production. Production MONITORING_PERSISTENCE_ENABLED is UNVERIFIED; do not read secrets and do not enable it. Never replay 20270101180000. Do not apply it to Production. Never replay 20261231230000. Do not apply it to Production. Never replay 20261231120000. Do not apply it to Production. Never replay 20261230120000. Do not apply it to Production. Confirm hosted ledger 208 equals 207 applied repository versions plus 20261223232003. Independently verified: all 149 application tables retain RLS; effective unnecessary privileges are zero for anon, authenticated and service_role; legitimate service_role DML is unchanged. Never replay 20261228140000. Do not apply it to Production. Never replay 20261228120000. Do not apply it to Production. Never replay 20261227160000. Never replay 20261227140000. Never replay 20261227120000. 20261226220000 and 20261226230000 are recorded as applied. Do not replay them. Do not apply them to Production. Do not replay 20261226200000. Compare Production schema_migrations against 42 rows: 41 canonical through authorised historical baseline 20261014170000 plus 20261017114946 get_help_legacy_country_match_prod_v1. Confirm 20261223232003 is absent. Do not apply missing migrations in this change. Historical DEV milestones including 20261110170000 remain provenance only and are not the active DEV gate. Do not replay DEV-applied 20261110170000 or apply it to Production. Do not apply 20261110170000 to Production. Do not replay DEV-applied 20261107120000 or apply it to Production. Do not apply 20261107120000 to Production. Admission records are zero. Retell live routing stays disabled. Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay DEV-applied 20261103140000 or apply it to Production. Do not apply 20261103140000 to Production. Do not replay DEV-applied 20261103120000 or apply it to Production. Do not apply 20261103120000 to Production. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031140000 or 20261031120000 or apply them to Production. Do not replay DEV-applied 20261030200000. Do not replay DEV-applied 20261030130000 or 20261030120000 or apply them to Production. Do not replay DEV-applied 20261029010000 or apply it to Production. Do not replay DEV-applied 20261029000000 or apply it to Production. Do not replay DEV-applied 20261028223000 or apply it to Production. Do not replay DEV-applied 20261028200000 or apply it to Production. Do not replay DEV-applied 20261021214813 or apply it to Production. Do not replay the seven DEV-HISTORY-01 statements and do not apply them to Production. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. Verify COM-13A/COM-13B/COM-14A/PAY-ENV-01/PAY-ENV-04 each appears once in DEV only, and SEC-08 appears once in both migration ledgers, with service_role-only digest RPC grants. The historical profilerelaunch-dev three-foundation ledger gap is issue #190 provenance only and is not a current canonical DEV gap. Confirm AWS ApprovedMigrationHead equals the PRODUCTION head 20261014170000, Scheduler remains ENABLED, and scheduled SEC-08 backup 20261014T213909Z passed completed-marker, manifest, migration-head and archive SHA-256 checks.",
    stopCondition:
      "If current canonical DEV applied head differs from 20270102160000, pendingMigrations() is not empty, 20270102160000 is replayed, 20270102160000 is applied to Production, 20270102140000 is replayed, 20270102140000 is applied to Production, 20270102120000 is replayed, 20270102120000 is applied to Production, 20270101200000 is replayed, 20270101200000 is applied to Production, 20270101180000 is replayed, 20261231230000 is replayed, 20261231120000 is replayed, 20261230120000 is replayed, 20261228140000 is replayed, 20261228120000 is replayed, 20261227160000 is replayed, 20261227140000 is replayed, 20261227120000 is replayed, or Production ledger is not 42 rows ending at 20261017114946 get_help_legacy_country_match_prod_v1 with previous canonical authorised historical baseline 20261014170000, stop and investigate. Do not replay 20261226220000 or 20261226230000. Do not apply them to Production. Do not replay 20261226200000. Do not treat profilerelaunch-dev (rmzozuiamjcclvtgutgd) as the current develop Preview target. Do not treat historical DEV milestones such as 20261110170000 as the active DEV gate; Do not replay DEV-applied 20261110170000 or apply it to Production. Do not apply 20261110170000 to Production. Do not replay DEV-applied 20261107120000 or apply it to Production. Do not apply 20261107120000 to Production. Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay DEV-applied 20261103140000 or apply it to Production. Do not apply 20261103140000 to Production. Do not replay DEV-applied 20261103120000 or apply it to Production. Do not apply 20261103120000 to Production. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031120000 or 20261031140000 or apply them to Production. Do not replay DEV-applied 20261025020000, 20261025140000 or 20261025160000. Do not replay DEV-applied 20261025163000, 20261026140000 or 20261026170000. Do not replay DEV-applied 20261026180000 or 20261026190000. Compare their source SHA-256 with the DEV schema_migrations statements before applying anything further. Do not replay DEV-applied 20261027120000. Do not replay DEV-applied 20261028120000 or apply it to Production. Do not replay DEV-applied 20261028160000 or apply it to Production. Do not replay DEV-applied 20261028200000 or apply it to Production. Do not replay DEV-applied 20261028223000 or apply it to Production. Do not replay DEV-applied 20261029000000 or apply it to Production. Do not replay DEV-applied 20261030200000. Do not replay DEV-applied 20261030130000 or 20261030120000 or apply them to Production. Do not replay DEV-applied 20261029010000 or apply it to Production. The historical profilerelaunch-dev three-foundation-entry provenance gap is not present on current canonical DEV. Never replay an applied migration, including the seven DEV-HISTORY-01 statements, and do not apply those statements to Production. Do not replay DEV-applied 20261019235000. Do not replay DEV-applied 20261020210000 or apply it to Production. Do not replay DEV-applied 20261021132018. Do not replay DEV-applied 20261021155147. Do not replay DEV-applied 20261021214813 or apply it to Production. Stop the release if the AWS backup head drifts from PRODUCTION 20261014170000, the schedule is disabled, or the next required scheduled backup archive or checksum fails. PAY-ENV-04 is applied in DEV only; no queued Stripe event was processed and the one-shot feature flag remains OFF.",
  },
  {
    id: "supabase.migration-ledger-discrepancy",
    area: "Supabase",
    requirement:
      "Strategy A was chosen and production was built from the canonical repository chain, so the historical DEV ledger discrepancy is not inherited by production.",
    status: "READY",
    evidence:
      "Strategy A was chosen and executed on 2026-10-04. Production was created from empty from the canonical supabase/migrations chain, so its ledger contains all three foundation migrations normally. Current canonical DEV (zxrpyhqjlkkyjphctiam) also includes those three foundation files among its 192 repository versions. The three-entry ledger gap is a historical profilerelaunch-dev (rmzozuiamjcclvtgutgd) observation tracked in issue #190, not a current canonical DEV omission. The new default-privilege hardening migration is forward-only and does not change that historical fact. apps/admin/lib/recovery/history.ts continues to report the historical profilerelaunch-dev discrepancy honestly; it is not inherited by production.",
    codeAction:
      "Issue #190 records a historical profilerelaunch-dev ledger gap, not a current canonical DEV omission. Do not replay foundation migrations or edit Production history merely to make ledgers match.",
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Record the chosen strategy, who chose it and when, in the release record. A production cutover without that record is not signed off.",
    stopCondition:
      "Never replay, reapply, rename or fabricate a history row for the three foundation migrations. If the ledger cannot be reconciled, build production from the canonical chain instead of adopting the development database.",
  },
  {
    id: "supabase.legacy-objects",
    area: "Supabase",
    requirement:
      "Production inspection confirms public.set_case_public_ref and public.rls_auto_enable are absent; neither is created by the canonical chain.",
    status: "READY",
    evidence:
      "No file under supabase/migrations creates public.set_case_public_ref or public.rls_auto_enable. Strategy A production was built from that canonical chain, and direct production inspection on 2026-10-04 confirmed both objects are absent while the repository-managed cases_assign_public_ref path is present.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Record the inspection output, the decision and the reason in the release record. A clean production database built from the canonical chain will not contain either object, which closes the item by construction.",
    stopCondition:
      "If the inspection shows a dependent object, do not drop anything. A dependency means something in the live schema is not described by the repository, and that has to be understood before it is removed.",
  },
  {
    id: "supabase.rls-and-grants",
    area: "Supabase",
    requirement:
      "Every table carries row-level security, every function pins an empty search_path, and service_role is the only role that can execute an Admin RPC.",
    status: "READY",
    evidence:
      "lib/database-hardening.database.test.ts rebuilds the whole chain and calls Admin RPCs, an admin_private helper and a direct table read as anon and authenticated, proving each is refused.",
    codeAction: null,
    externalAction:
      "Run the Supabase database linter against production after the schema is in place and confirm no new error-level finding.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification: "Attach the linter result to the release record.",
    stopCondition:
      "An error-level finding on a table that holds personal data stops the cutover. Do not grant a role to work around it.",
  },
  {
    id: "supabase.leaked-password-protection",
    area: "Supabase",
    requirement:
      "Leaked-password protection is enabled on the Supabase project as a project-level hardening measure.",
    status: "READY",
    evidence:
      "Enabled on the production Supabase project on 2026-10-05. apps/admin/lib/release/external-evidence.ts records the observation from a fresh Supabase Security Advisor run: auth_leaked_password_protection is absent. The Admin application remains OTP-only and does not enable password login.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Observe the setting in the dashboard and record the date it was enabled. Do not record it as configured on the strength of this document.",
    stopCondition:
      "If it cannot be enabled, record the exception rather than leaving the item silently open. Do not weaken the OTP-only Admin application flow as a workaround.",
  },
  {
    id: "supabase.recovery-rehearsal",
    area: "Supabase",
    requirement:
      "A recovery rehearsal against a real restored project proves the database and its evidence objects can be recovered together.",
    status: "ACTION_REQUIRED",
    evidence:
      "Step 22A is complete. Issue #672 (30 Dec 2026) records isolated logical restore SUCCESS of backup 20261230T183912Z (SHA-256 f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1) from source 012d69ea to ProfileRelaunch-Restore-22B (mwslcylayvqjiwdldwos): 41s, RPO 524s, 102/102 RLS, 42-row overlay digest 4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2. Combined validate PASS for automatic checks, private invoker digest 177e7b3dde0d79a26d3d7382c59ff6cd and archive-bound default ACL fidelity (review_mode=verified_archive). scripts/recovery/restore-acl-archive-review.json remains the committed identity pin and is not auto-ingested PASS. docs/admin/step-22b-recovery-rehearsal.md and docs/admin/step-22b-operator-runbook.md record the evidence. Inventory PASS_REFERENCE_ONLY; evidence bytes NOT_VERIFIED; full-service RTO NOT_VERIFIED; Gate B G-B15 outstanding; cleanup not approved. GitHub-hosted restore stays disabled (EXPECTED_TARGET_PROJECT_REF empty). mguynvowyhupycznwbyd remains INACTIVE. Permanently deleted wuruhkqptsrovzjrygkq is refused. The in-memory PGlite Production candidate is not Step 22B.",
    codeAction:
      "Keep GitHub-hosted restore disabled. Do not restore again. scripts/recovery/step-22b-operator.sh validate and archive-review remain the read-only evidence commands.",
    externalAction:
      "In Supabase, do not delete recovery project mwslcylayvqjiwdldwos until the cleanup checklist is owner-approved. In AWS, do not change the backup runner, EventBridge or Production/DEV buckets. Observe remaining Vercel Production bindings and Stripe/Retell/Resend recovery isolation before cleanup.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Issue #672 plus docs/admin/step-22b-operator-runbook.md. Recovered-state PASS still requires evidence-byte recovery and full-service RTO. The 41-second database duration is not RTO.",
    stopCondition:
      "Admin code readiness can complete with Step 22B outstanding. Final production sign-off cannot. Do not record sign-off from a planned rehearsal or from database restore duration alone.",
  },

  // -------------------------------------------------------------- AWS evidence
  {
    id: "aws.evidence-role-and-bucket",
    area: "AWS evidence",
    requirement:
      "The evidence bucket exists, is private, and the Admin and Customer runtimes reach it through two separate assumed roles scoped to what each one needs.",
    status: "ACTION_REQUIRED",
    evidence:
      "AWS_EVIDENCE_ROLE_ARN and AWS_CUSTOMER_EVIDENCE_ROLE_ARN are read separately, and both the ARN and the bucket name are validated against their grammars before use. Whether the bucket and roles exist in AWS cannot be read from here, and this PR performs no AWS operation.",
    codeAction: null,
    externalAction:
      "In AWS: confirm the bucket exists with public access blocked, versioning and encryption as decided, and that the Vercel OIDC trust policy allows only the intended project.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "In the controlled-mutation pass, request one evidence upload against a record created for the purpose, confirm the presigned POST is returned and that the response carries no storage key.",
    stopCondition:
      "If role assumption fails, stop at evidence. The rest of Admin works without it, so there is no reason to loosen the trust policy under time pressure.",
  },
  {
    id: "aws.evidence-scan-boundary",
    area: "AWS evidence",
    requirement: "An uploaded file is reviewable only after a clean scan result is recorded.",
    status: "READY",
    evidence:
      "lib/evidence/database.test.ts and lib/evidence/command.test.ts prove a threatened or incomplete scan blocks acceptance and that a version belonging to another case conflicts without disclosing its key.",
    codeAction: null,
    externalAction:
      "Confirm the scanning service is enabled on the production bucket. A bucket with no scanner leaves every upload permanently unreviewable, which fails closed but is still broken.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification: "Upload one controlled file and confirm it becomes reviewable only after the scan result arrives.",
    stopCondition:
      "Never record a scan result by hand to unblock a review. An unscanned file that reads as clean is worse than one that cannot be reviewed.",
  },

  // ------------------------------------------------------- Email: Auth OTP
  {
    id: "email.auth-otp",
    area: "Email — Supabase Auth OTP",
    requirement:
      "Supabase Auth can deliver a one-time code to admin@profilerelaunch.com. This is the only email path Admin sign-in depends on, and it is not the transactional mail path.",
    status: "ACTION_REQUIRED",
    evidence:
      "Sign-in calls Supabase Auth with SUPABASE_PUBLISHABLE_KEY; delivery is performed by the Supabase project's own mail configuration. It is unrelated to RESEND_API_KEY, COMMUNICATIONS_SEND_ENABLED and the job worker, none of which take part in sign-in. Independent observation 2026-12-29 (issue #672): Production Auth Site URL was corrected to https://admin.profilerelaunch.com (G-B3). Redirect URLs remain empty. First-party OTP uses verifyOtp with no emailRedirectTo, so Redirect URLs are not a source-confirmed callback. Do not add Redirect URLs from this batch. OTP delivery to admin@profilerelaunch.com is still unobserved.",
    codeAction: null,
    externalAction:
      "In Supabase: confirm Auth email delivery is configured for the production project, with a sender the Admin mailbox will accept, and confirm the rate limit permits the expected sign-in frequency.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "One real sign-in to the production domain, performed by the operator, during the authenticated smoke pass. Do not automate an OTP send, and never from CI.",
    stopCondition:
      "If the code does not arrive, stop before enabling anything else. Check the Supabase Auth logs and the mailbox. Do not add a second identity or a password fallback to get in.",
  },
  {
    id: "email.otp-attempt-limits",
    area: "Email — Supabase Auth OTP",
    requirement:
      "Code verification is rate-limited and a code cannot be brute-forced or reused.",
    status: "READY",
    evidence:
      "lib/auth/database.test.ts proves the sixth verification attempt is refused, a resend inside 60 seconds is refused, and an expired or mismatched challenge is refused.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification: "Covered by the test suite. No live attempt is made against production.",
    stopCondition:
      "Not applicable at cutover. If the limits were ever relaxed, that would be a reviewed code change, not an operational one.",
  },

  // ------------------------------------------------- Email: outgoing transactional
  {
    id: "email.outgoing-disabled",
    area: "Email — outgoing transactional",
    requirement:
      "Outgoing transactional mail is off at cutover and cannot be turned on by a single setting.",
    status: "READY_DISABLED",
    evidence:
      "On a production deployment, communicationsSendEnabled() requires VERCEL_ENV=production, the Production Supabase project, the Production evidence bucket, COMMUNICATIONS_SEND_ENABLED=true, JOB_WORKER_ENABLED=true, provider mode production, a Resend key, a parseable sender, and a worker cadence of 300 seconds or less. gates.test.ts proves credentials alone do not open it. The develop DEV preview is a separate lane and does not change these Production settings.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["outgoing_mail"],
    verification:
      "Read Settings → system configuration on the production deployment. Outgoing communications must read Disabled.",
    stopCondition:
      "If it reads Enabled before activation was decided, assume mail may already have been sent. Read the outbox and communication_events first, then unset the gate. " + stopAndReclose,
  },
  {
    id: "email.outgoing-activation",
    area: "Email — outgoing transactional",
    requirement:
      "Activation of outgoing mail happens as its own phase, after a verified sending domain and a registered delivery webhook.",
    status: "DEFERRED",
    evidence:
      "The send path, the template lifecycle, the link-secret derivation and the delivery webhook are all implemented and tested against the recorded provider boundary. What is missing is external configuration and an Owner decision to send.",
    codeAction: null,
    externalAction:
      "In Resend: verify the sending domain and its DNS records, then register the delivery webhook against the production Admin domain. In Vercel: set the link secret, the webhook secret and the sender, change the schedule to meet the cadence ceiling, then set the enable flags.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["outgoing_mail"],
    verification:
      "Send one message to a mailbox the operator controls, confirm it arrives, and confirm the delivery webhook moved the communication to its delivered state. Never use a real customer address for this.",
    stopCondition:
      "If the webhook does not arrive, the message state will not advance and a retry may send a duplicate. Unset COMMUNICATIONS_SEND_ENABLED before investigating. " + stopAndReclose,
  },
  {
    id: "email.cadence-ceiling",
    area: "Email — outgoing transactional",
    requirement:
      "The worker cadence required for live mail is treated as a decision, not an incidental setting.",
    status: "ACTION_REQUIRED",
    evidence:
      "The 300-second ceiling means outgoing mail activation necessarily changes the schedule away from 0 4 * * *, which in turn changes how often every other scheduled handler runs.",
    codeAction: null,
    externalAction:
      "Owner decision: accept the faster schedule and its effect on Guard maintenance and job retries, or keep the daily schedule and leave outgoing mail off.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["outgoing_mail"],
    verification:
      "Record the decision and the schedule in the release record before the schedule is changed, not after.",
    stopCondition:
      "Do not change the schedule as a step in a mail activation checklist without the decision recorded. The schedule drives more than mail.",
  },

  // ------------------------------------------------------------ Email: inbound
  {
    id: "email.inbound-disabled",
    area: "Email — inbound",
    requirement:
      "Inbound mail ingestion is off at cutover, and the existing Google Workspace mailbox on profilerelaunch.com is untouched.",
    status: "READY_DISABLED",
    evidence:
      "communicationsInboundEnabled() requires the Production Supabase project, its own flag, independent of outgoing mail, and inboundMailDomain() refuses the apex profilerelaunch.com so inbound MX cannot be pointed at the mailbox domain. inboundStorageConfig() stays null until a pinned inbound identity exists.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["inbound_mail"],
    verification:
      "Settings → system configuration must read Not configured for inbound mail, and the inbound webhook must answer 503.",
    stopCondition:
      "If inbound reads configured before activation, check conversations for imported messages before changing anything, then unset the gate. " + stopAndReclose,
  },
  {
    id: "email.inbound-activation",
    area: "Email — inbound",
    requirement:
      "Inbound activation uses a dedicated subdomain and never changes the MX records of the root domain.",
    status: "DEFERRED",
    evidence:
      "Import is idempotent on the provider message id and an attachment is unavailable until its scan is clean; lib/conversations/receive.test.ts and lib/conversations/attachment.test.ts cover both.",
    codeAction: null,
    externalAction:
      "In DNS: add MX records for the inbound subdomain only. In Resend: enable receiving and register the inbound webhook. In Vercel: set the inbound domain, the owned addresses, the inbound webhook secret and the inbound bucket and role, then set the enable flag.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["inbound_mail"],
    verification:
      "Send one message from an address the operator controls to the inbound subdomain and confirm it appears as a conversation, then confirm a repeat of the same provider message id does not create a second one.",
    stopCondition:
      "If root-domain MX is modified at any point, stop and restore it. That record carries the Google Workspace mailbox, and losing it loses the address Admin sign-in codes are delivered to.",
  },

  // ------------------------------------------------------------------- Stripe
  {
    id: "stripe.code-readiness",
    area: "Stripe",
    requirement:
      "The payment code is complete and correct, independently of whether Stripe is ever switched on.",
    status: "READY_DISABLED",
    evidence:
      "Webhook signature verification, replay handling and exactly-once application are covered by lib/payments/webhook.test.ts and lib/payments/handlers.test.ts. invoice.paid is the authoritative paid-entitlement event and paid-through is monotonic.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments"],
    verification:
      "Settings → system configuration must read Disabled for the payment provider, and the Stripe webhook must answer 503.",
    stopCondition:
      "If the provider reads anything other than Disabled, check payments and payment_events for rows before changing the configuration. " + stopAndReclose,
  },
  {
    id: "stripe.payment-scheduler",
    area: "Stripe",
    requirement:
      "Production payment reconciliation uses a dedicated pg_cron scheduler with the http extension in schema extensions, separate Vault credentials, a configurable 300-second default cadence, and its own activation latch. The repository prepares that configuration for Batch 2 and does not install or activate it in Production. DEV is verified first on a 1800-second default cadence using the same design.",
    status: "DEFERRED",
    evidence:
      "apps/admin/lib/jobs/payment-schedule.ts shares cadence parsing, cron mapping, and heartbeat lateness for DEV and Production. Idle wake is pg_cron plus extensions.http, not GitHub Actions and not pg_net. supabase/dev-only holds source-only recovery and schedule SQL. Historical hold covers settlement, commercial invoice/subscription, and queued payment confirmations. Production reschedule requires an explicit approval row and PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED stays false. supabase/dev-only/production_payment_event_schedule.sql raises. apps/admin/vercel.json has no crons. Signed settlement webhooks still drain immediately through handleStripeWebhook and the DEV worker.",
    codeAction:
      "Do not add a Production GitHub or Vercel payment cron, do not apply supabase/dev-only SQL, do not set PAYMENT_EVENT_WORKER_ENABLED, and do not flip PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED in this change.",
    externalAction:
      "Batch 2, after DEV pg_cron install is accepted: apply the Production source-only SQL on Production only, store dedicated Vault credentials, set the 300-second cadence, then flip the schedule latch in a reviewed change.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments"],
    verification:
      "Confirm PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED is false, production_payment_event_reschedule_v1 returns unapproved, the Production payment route returns disabled/uninstalled, assessDevPaymentSchedule reports database_recovery, and DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS defaults to 1800 with late_after at twice the cadence.",
    stopCondition:
      "If a Production payment schedule is present in vercel.json, a GitHub workflow, or an applied Production cron job, remove it. Do not process Production payment events from this change. Immediate webhook processing must stay intact. Do not alter mail cron jobs.",
  },
  {
    id: "stripe.live-key-structurally-refused",
    area: "Stripe",
    requirement:
      "A live Stripe key cannot move money unless Production, stripe_live, the activation flag, an explicit Production database lane, the Production Supabase project, the Production evidence bucket and a webhook secret all agree, and Preview can never initialise that key.",
    status: "READY_DISABLED",
    evidence:
      "paymentLane() uses VERCEL_ENV, not NODE_ENV. Preview and local development accept only stripe_test with sk_test_ or rk_test_. Production accepts only stripe_live, and only when STRIPE_LIVE_ACTIVATION is enabled, the key is sk_live_ or rk_live_, and the Supabase project and evidence bucket match Production. A live key on Preview does not construct a Stripe client.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments"],
    verification: "Covered by gates.test.ts, which drives a synthetic live-shaped key and asserts payments stay off.",
    stopCondition:
      "If a live key is found in the environment, remove it and have it rolled in the Stripe dashboard. Treat its presence as a credential exposure regardless of whether the code used it.",
  },
  {
    id: "stripe.account-and-webhook",
    area: "Stripe",
    requirement:
      "A Stripe account exists with the webhook registered against the production Admin domain, before any provider mode is set.",
    status: "ACTION_REQUIRED",
    evidence:
      "stripeWebhookSecret() requires at least 16 characters and lib/payments/webhook.test.ts proves an unsigned or replayed event is rejected, so the code is ready for a registration that does not yet exist. Independent observation 2026-12-28: sandbox acct_1UGQgBBq7gpSHBmB has a test endpoint on https://dev-hooks.profilerelaunch.com/api/webhooks/stripe; live acct_1UGQfzBfWVcp5azv is still Activate Payments onboarding with no live webhook inventory. Owner deferred live onboarding until final production preparation. Production Admin webhook remains 503 disabled. No secret values recorded.",
    codeAction: null,
    externalAction:
      "In Stripe: create or confirm the account, register the webhook endpoint against the production Admin domain, and select the event types the handlers actually consume. This PR registers nothing and creates no Stripe object.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments"],
    verification:
      "Send one test event from the Stripe dashboard and confirm the Admin webhook accepts it and records it exactly once.",
    stopCondition:
      "Do not set a provider mode before the webhook is registered. Without it a payment can succeed at the provider and never be recorded here, which is the hardest state to reconcile afterwards.",
  },
  {
    id: "stripe.commercial-decisions",
    area: "Stripe",
    requirement:
      "Tax treatment, VAT registration and the legal terms shown at the point of payment are decided before any money moves.",
    status: "BLOCKED",
    evidence:
      "Catalogue prices seeded in Step 13 are explicitly tax-unconfirmed and imply no VAT registration. Nothing in the repository decides this and nothing should.",
    codeAction:
      "None until the decision exists. Tax behaviour is already explicit on a quote, so recording a decision is a data change rather than a schema change.",
    externalAction:
      "Owner decision, with accounting advice: VAT registration status, whether displayed prices include tax, and which terms apply at checkout.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments"],
    verification:
      "Record the decision and its source in the release record before the first payment, not after the first invoice is questioned.",
    stopCondition:
      "Do not take a payment against a price whose tax treatment is unconfirmed. Correcting tax on an issued invoice is materially harder than delaying the first charge.",
  },

  // -------------------------------------------------------------------- Guard
  {
    id: "guard.manual-operation-ready",
    area: "Guard",
    requirement:
      "Manual Guard can be operated at launch: an operator records an observation by hand, and that needs no provider, no automation flag and no Google API access.",
    status: "READY",
    evidence:
      "guard_check_observations.capture_method accepts only MANUAL. lib/guard/checks.database.test.ts and the checks pages cover recording an observation against an obligation from an approved schedule.",
    codeAction: null,
    externalAction:
      "Approve a Guard schedule version in Settings. Without one there are no obligations, which is correct behaviour rather than a fault.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "After cutover, approve a schedule and confirm the checks queue populates for the current Europe/London day.",
    stopCondition:
      "An empty queue with no approved schedule is expected. Do not set GUARD_CHECKS_ENABLED to populate it; that flag is scheduled generation, which is a different capability.",
  },
  {
    id: "guard.automation-disabled",
    area: "Guard",
    requirement:
      "Guard automation — scheduled obligation generation, alert maintenance and alert notification — stays off.",
    status: "READY_DISABLED",
    evidence:
      "All three flags are unset and lib/guard/gate.ts checks each independently; lib/guard/gate.test.ts and lib/guard/maintain-alerts.test.ts cover the refusals. Alert notification additionally depends on the outgoing mail gate, so it cannot send even if its own flag were set.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["guard_automation"],
    verification:
      "Settings → system configuration must read Disabled for Guard checks, Guard alerts and Guard alert notifications.",
    stopCondition:
      "If any reads Enabled, check guard_check_obligations and guard_alerts for rows created without an operator before unsetting it. " + stopAndReclose,
  },
  {
    id: "guard.operating-decisions",
    area: "Guard",
    requirement:
      "The clock windows, the first-response target and the number of locations one operator can actually check by hand each day are decided before Guard is sold.",
    status: "BLOCKED",
    evidence:
      "Step 17 recorded the exact production clock windows as an open Owner decision and Step 20 ships no approved service hours, response targets or retention policies. The system does not invent any of them.",
    codeAction: null,
    externalAction:
      "Owner decision: check windows, first-response target, Guard capacity per operator per day, and what happens when capacity is exceeded.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Approve the corresponding setting versions in Settings and record the version numbers in the release record.",
    stopCondition:
      "Do not take on Guard customers against an unapproved schedule. A monitoring promise with no clock behind it is a commitment the system cannot evidence.",
  },

  // ------------------------------------------------------------------- Google
  {
    id: "google.manual-workflow-supported",
    area: "Google",
    requirement:
      "The manual Google Business Profile workflow is fully supported at launch. API access is not required for it.",
    status: "READY",
    evidence:
      "resolveGoogleBusinessProfileProvider() in lib/google-business-profile/resolve.ts returns the manual adapter by two independent routes: the provider mode defaults to manual, and no production code supplies a live transport, so a complete configuration still falls back with live_transport_unavailable.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification: "Settings → system configuration reads Manual mode for Google.",
    stopCondition:
      "Not applicable. Missing Google API access is an external dependency and must not be recorded as an Admin application defect.",
  },
  {
    id: "google.api-inactive",
    area: "Google",
    requirement:
      "The Google Business Profile API stays inactive, and that cannot be changed by configuration alone.",
    status: "READY_DISABLED",
    evidence:
      "googleLiveStack is null, so googleConnectExecution() reports connection_not_implemented. A deployment with every Google variable set still cannot begin an OAuth flow, return an authorization URL or create a state row.",
    codeAction:
      "Activation requires a token exchange and a transport to be written and reviewed. Step 24A adds neither and changes neither the null stack nor any Google gate.",
    externalAction:
      "Google Business Profile API access is an approval from Google, obtained outside this repository. Its absence is not a defect.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["google_api"],
    verification:
      "gates.test.ts drives a fully populated synthetic Google configuration and asserts the connection remains unavailable.",
    stopCondition:
      "If an authorization URL is ever returned in production, a live stack has been shipped. Stop, and establish what was deployed before anything is connected.",
  },

  // ------------------------------------------------------------------ Privacy
  {
    id: "privacy.deletion-disabled",
    area: "Privacy",
    requirement:
      "Physical deletion stays off. A privacy request records the decision and deletes nothing.",
    status: "READY_DISABLED",
    evidence:
      "privacyDeletionEnabled() requires exactly \"true\". lib/settings/command.test.ts and the privacy page prove the page says deletion is unavailable rather than offering an action that would not run.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["privacy_deletion"],
    verification: "Settings → system configuration must read Disabled for privacy deletion.",
    stopCondition:
      "If it reads Enabled, check privacy dispositions for anything already actioned before unsetting it. Deletion is the one capability whose effect cannot be undone by closing the gate. " + stopAndReclose,
  },
  {
    id: "privacy.export-and-holds",
    area: "Privacy",
    requirement:
      "A subject access export works and a legal hold blocks deletion in the database, not only in the interface.",
    status: "READY",
    evidence:
      "lib/settings/database.test.ts proves the hold blocks deletion at the database level and that the preview separates retained from blocked categories. Export requires a sign-in from the last 30 minutes.",
    codeAction: null,
    externalAction:
      "Owner decision on retention periods per category. None is approved today, and the system invents none.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["privacy_deletion"],
    verification:
      "Run one export against a record created for the purpose during the controlled-mutation pass. Do not export a real customer.",
    stopCondition:
      "If an export contains a field it should not, stop and treat it as a disclosure issue rather than a formatting one.",
  },

  // ----------------------------------------------------- Environment isolation
  {
    id: "isolation.resource-identity",
    area: "Environment isolation",
    requirement:
      "DEV operations refuse Production project references, evidence buckets, evidence roles and Stripe live keys even when VERCEL_ENV, history kind or other labels claim canonical_dev, preview, development or are missing.",
    status: "READY",
    evidence:
      "lib/isolation/resources.ts classifies ownership from the resource, not the label. refuseDevOperation() is called by the DEV payment, Stripe one-shot and mail workers before they trust VERCEL_ENV. validateMigrationHistory injects production_apply_not_authorised when the project ref is cxwwekdzkkjjbiyofrov even if kind is canonical_dev. commercialProviderLane() returns null unless the Supabase URL is a known project for that lane. lib/isolation/resources.test.ts and apps/admin/lib/release/isolation.test.ts prove the refusals.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail"],
    verification:
      "Run the isolation suite. Confirm a canonical_dev label with Production project ref cannot mayApplyMigrations, and Preview plus Production SUPABASE_URL cannot open DEV workers, Retell, payments or evidence config.",
    stopCondition:
      "If a DEV-labelled operation accepts the Production project, evidence bucket or a live Stripe key, stop. Do not apply migrations, send mail, take payment or call Retell until the pin is restored.",
  },
  {
    id: "isolation.provider-boundaries",
    area: "Environment isolation",
    requirement:
      "Stripe, Resend, Retell, AWS storage, Supabase, webhooks and scheduled workers have distinct DEV and Production resource identities, and a single incorrect environment label cannot cross that boundary.",
    status: "READY",
    evidence:
      "ENVIRONMENT_RESOURCE_MATRIX in lib/isolation/resources.ts names each boundary, including all four Vercel apps. AWS evidence DEV and Production share account 337909767363; isolation is the exact role ARN and bucket pair, not the account ID. paymentDataLaneMatches() refuses a Production URL or live key on the local lane. inboundStorageConfig() stays null until a pinned inbound identity exists. jobWorkerConfig(), outgoing mail and inbound mail require the Production Supabase project, not VERCEL_ENV alone. GitHub DEV worker workflows remain workflow_dispatch. This batch does not execute Production SQL or activate live services.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail"],
    verification:
      "Read ENVIRONMENT_RESOURCE_MATRIX and the isolation tests. Confirm Production worker flags stay absent and DEV workers still refuse Production resources.",
    stopCondition:
      "If a Preview deployment can construct a live Stripe client, assume a Production evidence role, or sign a Production Retell webhook, stop and treat it as a cross-environment incident.",
  },
  {
    id: "isolation.environment-matrix",
    area: "Environment isolation",
    requirement:
      "An environment resource matrix records DEV versus Production ownership for Vercel apps, Supabase, AWS, Stripe, Resend, Retell, webhooks and workers, including credential-scope findings and outstanding infrastructure verification.",
    status: "READY",
    evidence:
      "lib/isolation/resources.ts holds ENVIRONMENT_RESOURCE_MATRIX, CREDENTIAL_SCOPE_FINDINGS and OUTSTANDING_INFRA_VERIFICATION. docs/admin/environment-resource-matrix.md is checked against those arrays. Duplicate evidence-bucket constants now re-export the isolation pins. Residual findings such as unpinned inbound buckets and Production-only Retell keys in Vercel remain listed, not silently accepted.",
    codeAction: null,
    externalAction: null,
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Diff the markdown matrix against ENVIRONMENT_RESOURCE_MATRIX on every test run. A new provider without a row fails the isolation tests.",
    stopCondition:
      "If a live provider is added without a matrix row, stop the cutover until the row exists and the DEV refusal tests cover it.",
  },
  {
    id: "isolation.infra-verification",
    area: "Environment isolation",
    requirement:
      "Independent review observes the hosted Vercel, Supabase, AWS, Stripe, Resend and Retell accounts and confirms the source pins, including negative cross-environment access tests that do not mutate Production.",
    status: "ACTION_REQUIRED",
    evidence:
      "Partial hosted observation is recorded in docs/admin/environment-isolation-verification.md (2026-12-28, updated 2026-12-30 from issue #672, independent 1 January 2027 preflight appended). Remaining Gate A items after PR #696 are in docs/admin/production-readiness-gates.md (G-A-01 source isolation PASS; G-A-02 hosted bindings and G-A-03 Resend identity ACTION_REQUIRED). Independent review plus operator CloudShell dumps confirmed AWS evidence isolation as PASS with residuals (not a live STS/object test), develop Preview SUPABASE_URL on canonical DEV, sandbox Stripe on dev-hooks, and Production Cron not installed. 29 Dec: G-B3 Production Auth Site URL is https://admin.profilerelaunch.com (Redirect URLs still empty); Retell Production workspace org_ac0HdsWQidq2UTNC is provisioned empty and unbound while DEV workspace org_uHC8IrjtrZ0Xk4Dl is unchanged; PR #679 merged at aa0466d5 with four Vercel Preview deployments READY; TELLOYA_LAUNCHED no longer chooses a Customer Portal host; Cloudflare profilerelaunch.com and telloya.com are Active Free, DNS-only, no Production Turnstile, Telloya custom domain absent. Observed 30 Dec (not a future guarantee): recovery mwslcylayvqjiwdldwos was not listed by the DEV MCP credential; readable develop-preview SUPABASE_URL values were canonical DEV; encrypted Production/generic-preview bindings were not independently verified. Independent 1 January 2027 read-only preflight recorded sandbox Stripe Hawthorn invoice paid GBP 4900 on acct_1UGQgBBq7gpSHBmB livemode=false, named Resend keys only, and Vercel custom-domain / Production env-contract gaps. Stripe live onboarding remains an explicit unresolved release blocker. Resend key-to-environment identity and Production credential ownership remain outstanding. Counts stay 12 PASS / 12 ACTION_REQUIRED / 4 BLOCKED. OUTSTANDING_INFRA_VERIFICATION lists the remaining checks. Issue #672 Gate A forbids marking this passed from code inspection alone. This change performs no Production SQL, no hosted configuration change, no credential rotation and no live-service activation.",
    codeAction:
      "Keep source fail-closed. Do not mark this item READY until an independent reviewer records the hosted observations.",
    externalAction:
      "Independent reviewer: in Vercel, Supabase, AWS, Stripe, Resend and Retell, confirm the matrix identities, least privilege, and that develop Preview cannot assume Production roles or emit live payment, mail or telephony events. Record names and presence only. Do not copy secret values.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail", "guard_automation", "privacy_deletion", "google_api"],
    verification:
      "Write the hosted observations into the release record against OUTSTANDING_INFRA_VERIFICATION. Do not tick them from this repository.",
    stopCondition:
      "If Preview can assume a Production evidence role, reach Production Supabase, or send live Stripe/Resend/Retell events, stop. Do not apply Production migrations or activate billing, mail, telephony or Guard.",
  },

  // ---------------------------------------------------------- Security review
  {
    id: "security.source-runtime-audit",
    area: "Security review",
    requirement:
      "Gate B of issue #672 — source, dependency, runtime and infrastructure security review — is completed by independent review with pass/fail evidence. Code inspection alone does not pass the gate.",
    status: "ACTION_REQUIRED",
    evidence:
      "Partial Gate B inventory is recorded in docs/admin/gate-b-security-audit.md (2026-12-28, hosted follow-up 2026-12-29, Step 22B closeout 2026-12-30, G-B15 source overlay 2026-12-30, remaining-items register 2026-12-31). Remaining Gate B items after PR #696 are in docs/admin/production-readiness-gates.md. Limited first-party SAST rules (not CodeQL), limited credential-shape scanning (not Gitleaks), maintained Semgrep 1.190.0 with a pinned wheel and fail-closed high/critical findings, Gitleaks committed-tree and history scans with redaction, production npm audit --omit=dev --audit-level=high, full-tree npm audit --audit-level=high covering dev/build (0 after version-scoped toolchain pins), Dependabot, and CI/CD workflow and job permission checks run in CI. Comprehensive SAST in CI is Semgrep (G-B-18 PASS); it is not CodeQL or GitHub code scanning. Those source checks are not hosted Gate B sign-off. Production npm audit --omit=dev is clean after version-scoped pins cross-spawn@7=7.1.2 and semver@7=7.8.6; 6.x semver consumers remain on patched 6.3.2. Toolchain pins: vite@8=8.3.8, js-yaml@4=4.3.3, parse5@8=8.1.1, typescript-eslint@8=8.73.0, minimatch@11=11.0.31. G-B3 Production Auth Site URL is now https://admin.profilerelaunch.com; Redirect URLs remain empty. Isolated restore and archive-bound ACL review are recorded on issue #672; do not restore again. G-B13 evidence-byte recovery and full-service RTO remain outstanding. G-B15 overlay 20261230120000_public_table_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay it. Hosted Production leftovers remain outstanding until an authorised apply. Independently verified on DEV: 149 application tables retain RLS; effective unnecessary privileges are zero for anon, authenticated and service_role; legitimate service_role DML is unchanged. Historical restore-acl-default-baseline.json is unchanged. Stripe live onboarding, Retell credential binding and AWS residuals remain open. Issue #672 states both gates need owner sign-off. Code inspection alone does not pass the gate; code inspection alone is not Gate B sign-off. This change performs no Production SQL, no hosted configuration change, no credential rotation and no live-service activation.",
    codeAction:
      "Keep this item ACTION_REQUIRED. Source pins and CI audit are not independent hosted sign-off. Live scans stay on isolated DEV or disposable rehearsal environments.",
    externalAction:
      "Independent reviewer: inventory supported runtimes, scan first-party code, lockfiles, CI and IaC, review auth/RLS/webhooks, and record findings with owners and deadlines. Use non-destructive checks on live infrastructure. No live charges, unsolicited mail/calls, or credential output.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail", "guard_automation", "privacy_deletion", "google_api"],
    verification:
      "Record Gate B evidence in the release record. Do not mark it passed because isolation tests are green.",
    stopCondition:
      "An unreviewed critical or high finding, or any attempt to pass Gate B from code inspection alone, stops production database changes and live activation.",
  },

  {
    id: "ux.journey-audit",
    area: "UX review",
    requirement:
      "Gate C — user journeys, UI consistency, accessibility, empty/error/loading states, desktop and mobile presentation, and functional completeness versus intended product behaviour — is completed by independent review with pass/fail evidence. Code inspection and this repository's remediations do not pass the gate.",
    status: "ACTION_REQUIRED",
    evidence:
      "docs/admin/gate-c-ux-audit.md records the 28–29 December 2026 source audit across ProfileRelaunch Admin, Customer Portal and Telloya marketing. Remaining Gate C items after PR #696 are in docs/admin/production-readiness-gates.md (G-C-01 source remediations PASS; signed-in walks, AT/device pass and owner sign-off ACTION_REQUIRED; public enquiry and legal publication BLOCKED). 1 January 2027: independently verified DEV apply of 20261231230000 is recorded (hosted 203 = 202 applied + DEV-only overlay; pending empty). Later the same day, independently verified DEV apply of 20270101180000 is recorded (hosted 204 = 203 applied + DEV-only overlay; pending empty). Never replay 20270101180000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270101200000 is recorded (hosted 205 = 204 applied + DEV-only overlay; pending empty). Never replay 20270101200000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102120000 is recorded (hosted 206 = 205 applied + DEV-only overlay). Never replay 20270102120000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102140000 is recorded (hosted 207 = 206 applied + DEV-only overlay; pending empty). Never replay 20270102140000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102160000 is recorded (hosted 208 = 207 applied + DEV-only overlay; pending empty). Never replay 20270102160000. Do not apply it to Production. Historical enquiry review on the ABC Plumbing DEV fixture is PASS; G-C-02 remains ACTION_REQUIRED / PARTIAL. Later the same day, pending UX copy consolidation (typed Setup Centre intro including unavailable≠draft, Telloya-only billing live-answering language, request-only cancellation, unauthorised additional minutes without inferring plan exclusion from a missing rate, enquiry late-callback guard) is source-only against existing Willowbrook VC-26-F6HQ9S pending and ABC suspended fixtures. A later hosted desktop keyboard walk on the same Willowbrook session recorded skip-to-content and product-switch PASS and an account-menu focus defect, with submitted questionnaire locked read-only; source follow-up for account-menu keyboard and submitted locked copy is in gate-c-ux-audit.md. This does not pass Gate C. Safe copy, navigation, CTA, gating, G-C-A9 CaseFlow-aligned Progress case, G-C-T4 honest Transcript status, and an isolated DEV Managed Review simulation landed after #676. The expanded remaining-journey rehearsal is designated on isolated fixture RV-26-MRVWQ2; QATEST, Harbour QA Two and Meadow stay preserved. Google simulation stays QATEST-only. Three historical unprocessed customer.subscription.created receipts were observed as Guard-family and were not replayed. Critical launch gates (public enquiry off, legal publication markers, Stripe live, live answering) stay fail-closed. Issue #697 marketing changes are not started from this register. Issue #672 Gate A hosted observation remains ACTION_REQUIRED on develop after #674 and #679. Gate B remains ACTION_REQUIRED on develop after #675. This change performs no Production SQL, no hosted configuration change, no credential rotation and no live-service activation. Code inspection alone is not Gate C sign-off. Source-only 2 January 2027 questionnaire expiry uses the last-saved-only fallback: a genuine questionnaire 401 fail-closes to /login?ended=security with no in-memory resume, popup retry, or unsaved-draft promise. Previously saved answers remain on the server. Unsaved edits are not kept. This is not a hosted PASS.",
    codeAction:
      "Keep this item ACTION_REQUIRED. Do not mark it READY from this PR. Remaining high items need owner decisions (enquiry enablement, legal publication) or signed-in browser acceptance. A verified film transcript is still absent; the control stays Transcript status.",
    externalAction:
      "Independent reviewer: walk Admin, Customer and Telloya journeys on develop Preview, confirm remediations, and record residual risk. Do not enable TELLOYA_ENQUIRY_ENABLED, TELLOYA_LAUNCHED, Stripe live or live answering from this review.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: ["stripe_payments", "outgoing_mail", "inbound_mail", "guard_automation", "privacy_deletion", "google_api"],
    verification:
      "Record Gate C evidence in the release record against docs/admin/gate-c-ux-audit.md. Do not mark it passed because unit tests are green.",
    stopCondition:
      "An unreviewed critical or high UX defect that misleads a customer into payment, live telephony or a dead CTA, or any attempt to pass Gate C from code inspection alone, stops production launch of the affected surface.",
  },
]

export function item(id: string): ReadinessItem | undefined {
  return readinessModel.find(entry => entry.id === id)
}

export function byArea(area: ReleaseArea): ReadinessItem[] {
  return readinessModel.filter(entry => entry.area === area)
}

/** Items that must hold before an operator signs in to production Admin. */
export function adminAccessBlockers(): ReadinessItem[] {
  return readinessModel.filter(
    entry => entry.requiredBeforeAdminProductionAccess && entry.status !== "READY" && entry.status !== "READY_DISABLED",
  )
}

/** Items that must hold before the named capability may be activated. */
export function activationBlockers(capabilityId: CapabilityId): ReadinessItem[] {
  return readinessModel.filter(
    entry =>
      entry.requiredBeforeActivationOf.includes(capabilityId)
      && entry.status !== "READY"
      && entry.status !== "READY_DISABLED",
  )
}

export function statusCounts(): Record<ReadinessStatus, number> {
  const counts: Record<ReadinessStatus, number> = {
    READY: 0,
    READY_DISABLED: 0,
    ACTION_REQUIRED: 0,
    BLOCKED: 0,
    DEFERRED: 0,
  }
  for (const entry of readinessModel) counts[entry.status] += 1
  return counts
}
