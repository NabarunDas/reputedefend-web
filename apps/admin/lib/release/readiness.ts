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
      "The contract is derived from the code that reads each variable and environment.test.ts fails if the two disagree. Whether a given name is set in Vercel is an external fact this repository cannot read.",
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
    requirement:
      "Automatic DEV customer-mail recovery is not a GitHub Actions schedule. The database function checks for eligible queued mail and returns without an HTTP call when the count is zero. pg_cron and pg_net are not enabled by this change. Queued communications present at apply time are held in admin_private.dev_mail_legacy_hold and are not claimed automatically. Newly generated eligible DEV mail uses the same pipeline as Production without a per-session activation row. Payment confirmations stay on the DEV payment-event worker. Production mail is unchanged.",
    status: "BLOCKED",
    evidence:
      "assessDevMailSchedule returns github_schedule_refused when the workflow contains a cron, and database_recovery when it does not. The workflow in this branch has workflow_dispatch only. supabase/dev-only/dev_mail_dispatch_schedule.sql is not a migration. public.dev_mail_dispatch_recovery_v1 returns wake not_needed when the eligible count is zero, before it looks for pg_net. Guided pack retries have a separate file, supabase/dev-only/dev_mail_pack_retry_schedule.sql, and a read-only preflight, supabase/dev-only/dev_mail_pack_retry_preflight.sql. The pack file does not schedule dev-mail-dispatch-recovery.",
    codeAction:
      "Keep the GitHub workflow free of a schedule key. Do not grant the recovery function a path that calls Resend when the eligible count is zero.",
    externalAction:
      "After review, enable pg_cron and pg_net on the DEV project only, store the preview URL and worker secret in Supabase Vault, and apply supabase/dev-only/dev_mail_dispatch_schedule.sql. Confirm held rows remain in admin_private.dev_mail_legacy_hold. Set the develop Preview DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED to true only after the five-minute recovery job is installed. Leave the worker gate and that name absent on Production. Do not add a five-minute GitHub schedule. For Guided pack retries, run supabase/dev-only/dev_mail_pack_retry_preflight.sql and then supabase/dev-only/dev_mail_pack_retry_schedule.sql. Store dev_mail_pack_retry_url and reuse the existing dev_mail_dispatch_bearer and dev_mail_dispatch_bypass names. Do not put secret values in the file. That schedule does not reschedule dev-mail-dispatch-recovery. An optional emergency pause remains available through public.admin_dev_mail_emergency_pause_v1.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Call dev_mail_dispatch_recovery_v1 on an empty queue and confirm wake is not_needed. Confirm the GitHub workflow has no cron key. Confirm the activation table is empty until the inventory has been read. The pack preflight shows whether 20261031120000, the three Vault names, and the single pack cron are present, and whether PR-26-MEVY5P matches the pack retry shape.",
    stopCondition:
      "If a GitHub workflow on main gains a mail-dispatch cron, remove that schedule. If recovery calls the preview while the eligible count is zero, disable the database job and leave DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED unset. Do not process mail queued before the activation time while correcting it.",
  },

  // ----------------------------------------------------------------- Supabase
  {
    id: "supabase.applied-head",
    area: "Supabase",
    requirement:
      "Observed DEV ledger head is 20261224180000 telloya_e2e_remediation_v1. The verified DEV ledger contains 181 entries and ends at 20261224180000. The repository migration head is 20261225240000. The repository applied-file head is 20261224180000. pendingMigrations() contains 20261224200000_telloya_service_lifecycle_v1.sql, 20261225120000_telloya_managed_routing_admit_v1.sql, 20261225140000_telloya_managed_routing_settlement_v1.sql, 20261225160000_telloya_managed_routing_admission_bind_v1.sql, 20261225180000_telloya_managed_routing_provider_verify_v1.sql, 20261225200000_telloya_managed_routing_journey_v1.sql, 20261225220000_telloya_managed_routing_progress_v1.sql, 20261225240000_telloya_managed_activation_journey_v1.sql, which is not applied on DEV. Do not apply 20261224200000 to DEV or Production. 20261224180000 was applied once to DEV and must not be replayed. Do not apply 20261224180000 to Production. Historical pending note: 20261214000000_telloya_setup_handover_projection_v1.sql, 20261214120000_commercial_subscription_lifecycle_reads_v1.sql, 20261218230000_telloya_managed_business_number_v1.sql, 20261219180000_telloya_enquiry_connection_preference_v1.sql, 20261220120000_telloya_offer_email_managed_number_v1.sql, 20261220180000_telloya_prepare_offer_managed_number_v1.sql, 20261220190000_telloya_offer_mail_managed_number_v1.sql, 20261220200000_customer_offer_eligibility_managed_number_v1.sql, 20261220210000_telloya_connection_agreement_v1.sql, 20261221120000_telloya_issued_offer_revision_v1.sql, 20261221140000_telloya_payment_prepare_managed_number_v1.sql, 20261221180000_telloya_post_payment_setup_v1.sql, 20261222120000_telloya_setup_defect_remediation_v1.sql, 20261222180000_telloya_mbn_provisioning_progress_v1.sql, 20261222210000_telloya_dev_test_number_release_v1.sql, 20261223120000_telloya_setup_activation_readiness_v1.sql, 20261223140000_telloya_customer_journey_polish_v1.sql, and 20261223180000_telloya_receptionist_reapproval_v1.sql, 20261223200000_telloya_operational_e2e_v1.sql, 20261223210000_telloya_activation_lifecycle_v1.sql, 20261224120000_telloya_operational_inbound_caller_v1.sql, 20261224180000_telloya_e2e_remediation_v1.sql, which are not applied on DEV. Do not apply 20261214000000 to DEV or Production. It does not release an answering number, mark forwarding as verified, or turn answering on. 20261213210000 was applied once to DEV and must not be replayed. Do not apply 20261213210000 to Production. It does not activate a customer or turn answering on. 20261213000000 was applied once to DEV and must not be replayed. Do not apply it to Production. It does not release a number, mark forwarding as verified, or turn answering on. A provider name is not proof that a service can be connected. 20261212230000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261212150000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261211210000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261211160000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261210140000, 20261210120000, 20261209160000 and 20261209140000 were applied once to DEV and must not be replayed. Do not apply them to Production. Earlier notes that called 20261211160000 source-only describe the status before this ledger read. The previous verified DEV ledger contained 153 entries and ended at 20261210140000. The previous verified DEV ledger contained 149 entries and ended at 20261208210000. The previous verified DEV ledger contained 148 entries and ended at 20261208180000. The previous verified DEV ledger contained 147 entries and ended at 20261208150000. The previous verified DEV ledger contained 146 entries and ended at 20261208120000. The previous verified DEV ledger contained 145 entries and ended at 20261207180000. The previous verified DEV ledger contained 144 entries and ended at 20261207120000. The previous verified DEV ledger contained 143 entries and ended at 20261207010000. The previous verified DEV ledger contained 142 entries and ended at 20261205010000. The previous verified DEV ledger contained 141 entries and ended at 20261204200000. The previous verified DEV ledger contained 140 entries and ended at 20261203200000. The previous verified DEV ledger contained 139 entries and ended at 20261203180000. The previous verified DEV ledger contained 138 entries and ended at 20261203120000. The previous verified DEV ledger contained 137 entries and ended at 20261203010000. The previous verified DEV ledger contained 136 entries and ended at 20261202200000. The verified DEV ledger previously contained 134 entries and ended at 20261201220000. Draft TELLOYA_OFFER V2 catalogue row exists and delivered V1 snapshots remain sendable. The verified DEV ledger previously contained 131 entries and ended at 20261130140000. The verified DEV ledger previously contained 127 entries and ended at 20261128140000. The verified DEV ledger previously contained 124 entries and ended at 20261113120000. The verified DEV ledger previously contained 123 entries and ended at 20261112223000. The verified DEV ledger previously contained 122 entries and ended at 20261112210000. The verified DEV ledger previously contained 121 entries and ended at 20261112180000. The verified DEV ledger previously contained 120 entries and ended at 20261112120000. The verified DEV ledger previously contained 119 entries and ended at 20261111130000. The verified DEV ledger previously contained 118 entries and ended at 20261110170000. The verified DEV ledger previously contained 117 entries and ended at 20261107120000. The verified DEV ledger previously contained 116 entries and ended at 20261107110000. The verified DEV ledger previously contained 115 entries and ended at 20261106200000. The verified DEV ledger previously contained 114 entries and ended at 20261106140000. The verified DEV ledger previously contained 112 entries and ended at 20261106003939. The verified DEV ledger previously contained 105 entries and ended at 20261105120000. Telloya voice persistence was applied once to DEV only with the canonical version and the original 29,033-character SQL. Its MD5 is e786c89df769c12f71d8815011a5c1b5. Its SHA-256 is e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3. GitHub SQL blob SHA is 03afff8e2a0edf9e965bb8add3ab50b650d5fa73. Schema and function changes only. containsDataChange is false. It creates no commercial, enquiry, or customer rows. No commercial subscription or Telloya entitlement was created. Telloya feature flags remain false. Do not replay 20261105120000 or apply it to Production. The verified DEV ledger previously contained 104 entries and ended at 20261104220000. Commercial setup handover was applied once to DEV only with the canonical version and the original 25,436-character SQL. Its MD5 is 690e88917f0166f376d3e8189b60b427. Its SHA-256 is dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3. GitHub SQL blob SHA is 639b5c553348537db401e46c15fa7af7bb6d95a3. Schema and function changes only. containsDataChange is false. Public Admin and Customer handover RPCs are service-role-only. Existing customer_portal_products_v1 permissions were preserved. Invalid Admin and customer sessions were rejected. No settlement, entitlement or provisioning data was created. service_provisions_live_closed remains enforced. Commercial feature flags remain OFF. Do not replay 20261104220000 or apply it to Production. The verified DEV ledger previously contained 103 entries and ended at 20261104190000. Commercial payment settlement was applied once to DEV only with the canonical version and the original 71,495-character SQL. Its MD5 is f09048135272dbc84b7ff1c794f18361. Its SHA-256 is 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1. Schema and function changes only. containsDataChange is false. Service-role-only settlement RPC permissions were verified. Ordinary payment-evidence inserts remain blocked. Invalid invoice claims and untrusted settlement payloads were rejected. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. Do not replay 20261104190000 or apply it to Production. The verified DEV ledger previously contained 102 entries and ended at 20261103230000. Commercial payment verification was applied once to DEV only with the canonical version and the original 12,838-character SQL. Its MD5 is de03ef27a623a72ae3e4015a33782406. Its SHA-256 is 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a. Schema and function changes only. containsDataChange is false. The new public verification functions are restricted to service_role. Invalid provider references are rejected. The commercial payment-evidence blocking trigger remains intact. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The Checkout session constraint supports legitimate Stripe test and live ids. Do not replay 20261103230000 or apply it to Production. The verified DEV ledger previously contained 101 entries and ended at 20261103213000. Commercial payment preparation was applied once to DEV only with the canonical version and the original 44,920-character SQL. Its MD5 is 8db49c31c5d8b41e93e3768017120137. Its SHA-256 is 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d. Schema and function changes only. containsDataChange is false. Payment-preparation functions and permissions were verified. Invalid-session and unknown-operation checks passed. No customer or payment records were created. Commercial feature flags remain OFF. Do not replay 20261103213000 or apply it to Production. The verified DEV ledger previously contained 100 entries and ended at 20261103200518. The Telloya validation migration was applied once to DEV only with the canonical version and the original 10,317-character SQL. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. containsDataChange is false. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. Do not replay 20261103200518 or apply it to Production. The verified DEV ledger previously contained 99 entries and ended at 20261103140000. The commercial offer migration was applied once to DEV only with the canonical version and the original 60,883-character SQL; schema and function changes only, containsDataChange false. public.customer_portal_commercial_offer_v1(text, text) and public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) permit service-role execution only. RLS is enabled. An invalid session is rejected. No plan, agreement, subscription, payment, or acceptance was created. Customer commercial offer read and accept flags remain off. Do not replay 20261103140000 or apply it to Production. The verified DEV ledger previously contained 98 entries and ended at 20261103120000. The verified DEV ledger previously contained 97 entries and ended at 20261102200000. The Telloya migration was applied once to DEV only with canonical version and original 14,815-character SQL; schema and function changes only, containsDataChange false, service-role-only public enquiry RPC execution, no enquiry or mail created. Do not replay 20261102200000 or apply it to Production. The prior invitation migration 20261102110000 is already applied and the prior DEV ledger contained 96 entries. The verified DEV ledger previously contained 95 entries and ended at 20261101200000. 20261101200000 customer_portal_products_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101200000. Do not apply 20261101200000 to Production. The products statement is schema only, so containsDataChange is false. It created no customer, subscription, entitlement, provision, allocation or invitation rows. public.customer_portal_products_v1(text) is service-role-only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. The repository file is 20,248 characters and its SHA-256 is 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148. 20261101190000 customer_invited_mailbox_otp_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101190000. Do not apply 20261101190000 to Production. The invited mailbox statement is schema only, so containsDataChange is false. Existing contact verifications remain 4, all ADMIN_RECORDED. New MAILBOX_OTP records are 0. Invitations are 0. Commercial subscriptions are 0. The five new public invited OTP functions customer_portal_begin_invited_login_v1, customer_portal_confirm_invited_otp_sent_v1, customer_portal_begin_invited_resend_v1, customer_portal_attempt_invited_otp_v1 and customer_portal_finish_invited_otp_v1 are service-role-only. The repository file is 33,172 characters and its SHA-256 is 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67. 20261101180000 admin_commercial_onboarding_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101180000. The onboarding statement is schema only, so containsDataChange is false. It created no customer, invitation, subscription, or payment rows. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. The repository file is 45,724 characters and its SHA-256 is 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494. 20261101170000 commercial_foundation_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101170000. The commercial foundation statement is schema only, so containsDataChange is false. It created no customer, subscription, entitlement, or payment rows. All 15 commercial tables exist and have RLS enabled. The repository file is 51,901 characters and its SHA-256 is 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb. 20261031160000 customer_portal_idle_timeout_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031160000. The idle-timeout statement initialises existing session rows with last_activity_at = authenticated_at. That UPDATE is DML outside a function body, so containsDataChange is true. It does not change customer, case, payment, message, or quotation rows. The repository file is 7,609 bytes and its SHA-256 is bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f. 20261031150000 customer_case_reference_subjects_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031150000. The case-reference file does not rewrite stored communications, quotations, receipts or catalogue rows. The repository file is 29,230 bytes and its SHA-256 is a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1. 20261031120000 guided_pack_ready_dispatch_v1 and 20261031140000 guided_customer_outcome_v1 are already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031120000 or 20261031140000. The pack-ready file does not send mail or change stored case rows by itself. The outcome file does not send mail, close a case, change a payment, or edit a stored outcome. 20261030120000 guided_pack_stage_sync_v1, 20261030130000 guided_assessment_pack_basis_v1 and 20261030200000 guided_payment_request_after_acceptance_v1 are already applied on DEV and must not be replayed or applied to Production. Do not replay 20261030200000. The action-session queue function does not insert an action, queue an email, or mark a payment by itself. Shared develop mail dispatch 20261029010000 remains applied on DEV and appears once. The repository file is 35,478 characters and its SHA-256 is db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56. The reviewer aligned generated ledger version 20261029150239 to canonical 20261029010000 after verifying the 35,478-character source. Do not replay it. It remains unapplied to Production. Develop mail dispatch 20261029000000 remains applied on DEV and appears once. The repository file is 20,338 characters and its SHA-256 is 9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a. The reviewer aligned generated ledger version 20261029150125 to canonical 20261029000000 after verifying the 20,338-character source. Do not replay it. It remains unapplied to Production. The hour-24 name 20261028240000 is not a migration and was not applied. Neither statement inserts an activation row, enables pg_cron or pg_net, or sends mail. Context function volatility 20261028223000 remains applied on DEV and appears once. The repository file is 1,698 characters and its SHA-256 is d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c. The reviewer aligned generated ledger version 20261028200606 to canonical 20261028223000 after verifying the 1,698-character source. Do not replay it. It remains unapplied to Production. It changes only the volatility of public.admin_guided_pack_mail_context_v1(text, uuid, uuid), public.admin_guided_completion_context_v1(text, uuid) and public.admin_managed_notice_context_v1(text, text, uuid, uuid) to VOLATILE, restates their service_role-only grants, and runs NOTIFY pgrst, 'reload schema'. Draft document role 20261028200000 remains applied on DEV and appears once. The repository file SHA-256 is 75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368. The reviewer aligned generated ledger version 20261028185030 to canonical 20261028200000 after verifying the 23,704-character source. Do not replay it. It remains unapplied to Production. Guided pack publication 20261028160000 remains applied on DEV and appears once. The repository file SHA-256 is ce08c89bb8a5388bf75c1edb2c33979eca396ea5d92665cf0f799ef9d858ef83. The reviewer aligned generated ledger version 20261028161444 to canonical 20261028160000 after verifying the 30,023-character source. Do not replay it. It remains unapplied to Production. Guided post-payment handover 20261028120000 remains applied on DEV and appears once. The repository file SHA-256 is 01f1e7c1a91d5414177da91a8f109e5dd24062ad1d2a863a5b5395b58b01baa4. Do not replay it. It remains unapplied to Production. Billing documents 20261027120000 remains applied on DEV and appears once. The repository file SHA-256 is bb3ff59154e28d73208529557f67cdce144a4cf1b017257198c8be4301ab52e0. Do not replay it. It remains unapplied to Production. Guided payment request 20261025020000, Guided fulfilment handover 20261025140000, Guided fulfilment closure 20261025160000, Managed success verification 20261025163000, checkout presentation 20261026140000, checkout refresh 20261026170000, DEV payment event worker 20261026180000 and payment receipt delivery 20261026190000 are already in the DEV ledger and must not be replayed. Compare the source SHA-256 of 20261026180000 and 20261026190000 with the DEV schema_migrations statements before applying anything further. Step 7 SQL was applied once to DEV only without modifying case records, generating payment links or charging cards; source filename aligned without replay. The quote email validation was updated on DEV only without modifying the offered quotation, generating an email, or changing Production; source filename aligned without SQL replay. Step 6 quote readiness 20261023221028 and DEV mail recent-login 20261023221042 applied once to DEV only; source filename versions aligned without SQL replay. The seven already-applied versions 20261016175917, 20261017111446, 20261017113702, 20261017145801, 20261017210826, 20261017215625 and 20261019163645 were recovered from applied source and recorded without replay. 20261015230000 remains the previous repository file. Step 10B 20261019183000 admin_journey_10b_record_outcome_v1 was applied to DEV only, with the Supabase-generated ledger version aligned to canonical 20261019183000 after verifying the exact SQL and grants. Step 12A 20261019235000 admin_journey_12a_close_billing_v1 was applied to DEV only, with its canonical ledger version aligned after exact SQL and privilege verification. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. It was not applied to Production. Production applied head and AWS ApprovedMigrationHead remain 20261014170000 evidence_content_sha256_v1 after the verified SEC-03 backup 20261014T153911Z and reviewed CloudFormation update. A genuine scheduled SEC-08 new-head backup 20261014T213909Z subsequently passed completed-marker, manifest, source/migration-head alignment and streamed S3 archive SHA-256 validation. CodeBuild project, IAM role and ENABLED three-hour Scheduler identities were preserved. PAY-ENV-04 20261015230000 dev_stripe_one_shot_v1 was reviewed in PR #203 and applied to DEV only on 16 October 2026; Supabase generated version 20261015231210 was aligned in the DEV ledger to canonical 20261015230000. The new claim RPC is service_role-only and no queued events were processed. Production and AWS ApprovedMigrationHead remain at SEC-08. DEV-MAIL-01 dev_send_email_claim_v1 was applied to DEV only. The Supabase runner recorded version 20261021132018 and the repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. Applying that chain to Production later does not enable Production mail, the scheduled worker, or the develop send route. Repository migration 20261021155147 communication_access_preliminary_evidence_v1 was applied to DEV only. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. Repository migration 20261021214813 gross_customer_price_v1 was applied to DEV. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. ADMIN-SEC-REAUTH-30 migration 20261024085235 admin_recent_signin_30m_v1 was applied once to DEV only. The source filename matches the Supabase-assigned ledger version, without replaying SQL. It remains unapplied to Production. Repository migrations 20261029000000 dev_mail_dispatch_v1 and 20261029010000 dev_mail_shared_dispatch_v1 were applied once to DEV on 29 October 2026 from merged commit dadb136dc1340ec7232cc99a7f40d2d2508f105a. Temporary ledger versions 20261029150125 and 20261029150239 were aligned to those canonical versions after comparing stored SQL length, name and SHA-256. The stored SQL was not replayed. Both remain unapplied to Production. Do not process a queued pack-ready email from this change. Repository file 20261101180000 admin_commercial_onboarding_v1 was applied once to DEV from merged commit 63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f. Do not replay 20261101180000. Do not apply 20261101180000 to Production. Repository file 20261101190000 customer_invited_mailbox_otp_v1 was applied once to DEV from merged commit 4c251f9de7c73b8bd8334ddfd3a1c14da7cef982. Do not replay 20261101190000. Do not apply 20261101190000 to Production. Repository file 20261101200000 customer_portal_products_v1 was applied once to DEV from merged commit bc0e60e5d37d7800cbbccd06e922e27ed75d328e. Do not replay 20261101200000. Do not apply 20261101200000 to Production. 20261102110000 customer_invitation_dispatch_v1 is already applied on DEV and must not be replayed. Do not replay 20261102110000. Do not apply 20261102110000 to Production. That invitation file is already applied on DEV. The file inserts one communication template catalogue row and updates that row to APPROVED. That INSERT and that UPDATE are DML outside a function body, so containsDataChange is true. The catalogue change is not a customer, payment, subscription, invitation, communication, or session record. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is 2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f. Exactly one APPROVED CUSTOMER_PORTAL_INVITATION template exists. Invitations are 0. Commercial subscriptions are 0. Product entitlements are 0. public.admin_customer_invitation_command_v1, public.admin_customer_invitation_view_v1 and public.dev_mail_dispatch_claim_invitation_v1 are service-role-only. It was applied once from merged commit ae7d7e29a1fb879356b4e9974eb59978ced620c2. Telloya marketing and enquiry pull request 398 stays separate and any later migration must be reconciled against 20261102110000 before merge. 20261103120000 customer_portal_onboarding_status_v1 is already applied on DEV and must not be replayed. Do not replay 20261103120000. Do not apply 20261103120000 to Production. public.customer_portal_onboarding_status_v1(text) is service-role-only. The onboarding progress statement is schema only, so containsDataChange is false. It creates no customer, subscription, entitlement, provision, payment or invitation rows. The repository file is 16,642 characters and its SHA-256 is 52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd. 20261105120000 telloya_voice_persistence_v1 is already applied on DEV and must not be replayed. Do not replay 20261105120000. Do not apply 20261105120000 to Production. pendingMigrations() contains source-only 20261203010000_customer_setup_questionnaire_v1.sql. The repository migration head is 20261203010000. Do not replay applied 20261201220000. Do not apply 20261201220000 to Production. 20261201220000_customer_portal_telloya_workspace_reads_v1.sql (62521 bytes. MD5 9a8ed8c382505db846372b9ed9586a67. SHA-256 20c4cab24c737e7a651d17d85cdbea362e0b0feb65fdd2bd661b8edd7a6b1cd0) was applied once to DEV. appliedToDev true. containsDataChange false. Schema and functions only. Do not replay. 20261201120000_telloya_offer_premium_email_v2.sql (62271 characters. MD5 6a14fa5d79d0210636167dfc3750d506. SHA-256 d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94) was applied once to DEV. containsDataChange is true because the file inserts one DRAFT TELLOYA_OFFER catalogue row bound to TELLOYA_OFFER_COMPOSER_CONTRACT_V2 outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication or session record. Draft V2 exists; delivered V1 snapshots remain sendable. Do not approve the draft, enable mail, resend historical offers, replay, or apply 20261201120000 to Production. 20261130150000_telloya_offer_immediate_dispatch_v1.sql (23366 characters. MD5 69e2a6fd687fff34d7374f87c63933ab. SHA-256 f0248fee7bfd6d394a6191d7a1332ec279520ce183e392dccef9f780fefe1590) was applied once to DEV. containsDataChange is false. Schema and functions only. Do not replay 20261130150000 or apply it to Production. 20261130140000 telloya_r9_15_offer_after_demo_v1 was applied once to DEV and must not be replayed. Do not apply 20261130140000 to Production. The repository file is 113503 characters. MD5 781e0ac50b311cffde9102f303bf9d68. SHA-256 b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664. containsDataChange is false. The repository migration head is 20261203010000. 20261128120000 commercial_recurring_billing_v1 was applied once to DEV and must not be replayed. Do not apply 20261128120000 to Production. The repository file is 83,349 characters. MD5 9021cb911a092f9ef24621d4ebcc26f3. SHA-256 837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4. containsDataChange is false. Schema and functions only. Renewal settle, payment-failure recording, subscription lifecycle apply and cancellation-request RPC are service-role-only. Initial settle stays initial-only. 20261128130000 telloya_inbound_admission_usage_ingest_v1 was applied once to DEV and must not be replayed. Do not apply 20261128130000 to Production. The repository file is 24,317 characters. MD5 d5c3a40884fbdde9fdef4dcbd4d03d74. SHA-256 1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29. containsDataChange is false. public.commercial_usage_ingest_inbound_admission_v1 is service-role-only. admin_private.commercial_usage_ingest_diagnostics has RLS enabled with no public/anon/authenticated/service_role direct SELECT. Zero diagnostics. Webhook remains unmounted. TELLOYA_USAGE_EVENTS_ENABLED and TELLOYA_INBOUND_ADMISSION_ENABLED stay off. 20261128140000 telloya_commercial_checkout_country_eligibility_v1 was applied once to DEV and must not be replayed. Do not apply 20261128140000 to Production. The repository file is 13,612 characters. MD5 b5b677b24e5ba1d63787ef143a46d40d. SHA-256 73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96. containsDataChange is false. admin_private.telloya_commercial_checkout_eligibility_v1 is private and not executable by service_role. public.customer_portal_commercial_payment_prepare_v1 remains service-role-only. Complete unchanged. Zero APPROVED TELLOYA plans, zero APPROVED TELLOYA agreements, zero voice subscriptions, zero mail-control rows and zero usage admissions. 20261113120000 telloya_offer_mail_test_allowlist_v1 was applied once to DEV and must not be replayed. Do not apply 20261113120000 to Production. The repository file is 70,342 characters. MD5 0ed68955835e7045e967f0f8882e3338. SHA-256 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5. containsDataChange is false. Allowlist and owner-grant tables have RLS enabled with grants revoked from anon, authenticated and service_role. Provision and related RPCs are service-role-only. Zero owner grants, zero allowlist recipients, zero enabled mail-control rows, zero commercial subscriptions and TELLOYA_OFFER remains DRAFT. Automatic send remains not operationally enabled. Do not edit or replay the applied SQL. 20261112223000 telloya_approve_send_offer_v1 was applied once to DEV and must not be replayed. Do not apply 20261112223000 to Production. The repository file is 45,006 characters. MD5 d8bdfefcb0bef55f8dcc8b62979e20bf. SHA-256 f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea. containsDataChange is true. admin_private.telloya_approve_send_receipts has RLS enabled. public.telloya_offer_preview_v1, public.telloya_prepare_offer_from_draft_v1, public.telloya_offer_mail_v1 and public.telloya_offer_admin_v1 are service-role-only. TELLOYA_OFFER template v1 remains DRAFT at record_version 2 with the composer-contract body. Zero approved template versions, zero approval receipts, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112210000 telloya_offer_draft_v1 was applied once to DEV and must not be replayed. Do not apply 20261112210000 to Production. The repository file is 17,672 characters. MD5 199dbfa368261693ed869a134a5fc664. SHA-256 e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55. containsDataChange is false. public.telloya_offer_draft_v1 and public.telloya_offer_draft_command_v1 are service-role-only. Zero draft rows, zero draft audit events, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112180000 telloya_sales_context_v1 was applied once to DEV and must not be replayed. Do not apply 20261112180000 to Production. The repository file is 18,615 characters. MD5 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb. containsDataChange is false. public.telloya_sales_context_command_v1 is service-role-only. Zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112120000 telloya_admin_journey_v1 was applied once to DEV and must not be replayed. Do not apply 20261112120000 to Production. The repository file is 79,175 characters. containsDataChange is true because the file inserts one DRAFT TELLOYA_OFFER communication template catalogue row outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication or session record. The template stays DRAFT. The mail-control table has 0 rows. Zero demonstration rows, zero commercial subscriptions, zero amendments and zero Telloya offer emails were created. TELLOYA_ADMIN_JOURNEY_ENABLED remains off. Do not edit or replay the applied SQL. 20261111130000 telloya_marketing_enquiry_retention_v1 was applied once to DEV and must not be replayed. Do not apply 20261111130000 to Production. The hosted schema_migrations statement for 20261111130000 is 10,710 characters and the repository file is 10,712 characters. The two-byte difference is the dollar sign and closing quote at the end of the reason check, around character 1075. The installed telloya_marketing_enquiry_holds_reason_check is the correct expression. Do not edit or replay the applied SQL. 20261110170000 telloya_enquiry_receptionist_questions_v1 was applied once to DEV and must not be replayed. Do not apply 20261110170000 to Production. 20261107120000 telloya_inbound_admission_reservation_v1 was applied once to DEV and must not be replayed. Do not apply 20261107120000 to Production. The migration is registered once. The stored SQL matches the committed source. Two private tables have RLS enabled. Three public functions are service-role only. Three triggers were added. Admission records are zero. Retell live routing stays disabled. TELLOYA_INBOUND_ADMISSION_ENABLED and TELLOYA_USAGE_EVENTS_ENABLED stay off. 20261107110000 telloya_subscription_usage_ledger_v1 was applied once to DEV and must not be replayed. Do not apply 20261107110000 to Production. No usage events, reservations or legal holds were created. 20261106200000 admin_commercial_initiate_agent_test_call_v1 was applied once to DEV and must not be replayed. Do not apply 20261106200000 to Production. Zero test attempts were created. The controlled test-call flag remains off. 20261106120000 admin_commercial_verify_agent_test_call_v1 and 20261106140000 telloya_standard_location_cap_v1 are already applied on DEV and must not be replayed. Do not apply 20261106120000 or 20261106140000 to Production. 20261105130000 admin_commercial_begin_setup_v1, 20261105144256 admin_commercial_confirm_preferences_v1, 20261105172055 admin_commercial_confirm_ai_configuration_v1, 20261105180000 telloya_tier_catalogue_v1, 20261105190000 telloya_guard_addon_v1, 20261105200000 admin_commercial_record_number_allocation_v1 and 20261106003939 admin_commercial_record_forwarding_instructions_v1 are already applied on DEV and must not be replayed. Do not replay 20261105130000. Do not replay 20261105144256. Do not replay 20261105172055. Do not replay 20261105180000. Do not replay 20261105190000. Do not replay 20261105200000. Do not replay 20261106003939. Do not apply 20261105130000 to Production. Do not apply 20261105144256 to Production. Do not apply 20261105172055 to Production. Do not apply 20261105180000 to Production. Do not apply 20261105190000 to Production. Do not apply 20261105200000 to Production. Do not apply 20261106003939 to Production. 20261104220000 customer_commercial_setup_handover_v1 is already applied on DEV and must not be replayed. Do not replay 20261104220000. Do not apply 20261104220000 to Production. 20261104190000 customer_commercial_payment_settlement_v1 is already applied on DEV and must not be replayed. Do not replay 20261104190000. Do not apply 20261104190000 to Production. 20261103230000 customer_commercial_payment_verification_v1 is already applied on DEV and must not be replayed. Do not replay 20261103230000. Do not apply 20261103230000 to Production. 20261103213000 customer_commercial_payment_preparation_v1 is already applied on DEV and must not be replayed. Do not replay 20261103213000. Do not apply 20261103213000 to Production. 20261103200518 telloya_enquiry_phase_05a_02_validation is already applied on DEV and must not be replayed. Do not replay 20261103200518. Do not apply 20261103200518 to Production. The repository file is 10,317 characters. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. containsDataChange is false. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. 20261103140000 customer_commercial_offer_acceptance_v1 is already applied on DEV and must not be replayed. Do not replay 20261103140000. Do not apply 20261103140000 to Production. It does not approve a plan or an agreement, collect a payment, grant an entitlement, or activate a service. The repository file is 60,883 characters and its SHA-256 is 8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76.",    status: "READY",    evidence:
      "On 2026-10-10 SEC-02 was applied from merged commit 2be435047769e5e7ff0108f657f7f55c34c7e682 to profilerelaunch-dev, and the Supabase-generated migration history version was aligned to canonical 20261010200000 customer_action_otp_limits_v1. Live verification confirmed five SECURITY DEFINER functions, empty search_path, service_role-only EXECUTE, private RLS, no direct customer or service_role challenge-column access, and generic rejection of invalid tokens. Five existing customer actions remained and no OTP challenge was active. The canonical chain starts at 20260915120000. appliedToDev true for that migration. On 2026-10-13 DEV applied supabase/migrations/20261013153000_public_request_rate_limit_v1.sql (admin_private.public_rate_limit_buckets, public.consume_public_rate_limit_v1()) from the reviewed PR #176 SQL; the auto-generated ledger version was aligned to canonical. Live checks confirmed the 8/10-minute rate limit, 8 allowed + 8 limited in 16 parallel calls, service_role execution, RLS with no direct grants, and 24-hour / 32-row retention with no active client deletion. Auth-user, case and action counts were unchanged. PROD applied SEC-02 and SEC-03 on 13 October 2026. Both migration versions reconciled to canonical; all five OTP functions retain service_role-only EXECUTE, and SEC-03 RPC permissions, RLS, retention index and live concurrency were checked. SEC-03 scheduled backup 20261014T153911Z and SEC-08 scheduled backup 20261014T213909Z both passed S3 archive/checksum and manifest checks. On 2026-10-14 the reviewer applied supabase/migrations/20261014170000_evidence_content_sha256_v1.sql to profilerelaunch-dev (rmzozuiamjcclvtgutgd) as canonical 20261014170000 evidence_content_sha256_v1. The apply mutated no data rows. DEV still has 4 uploaded evidence versions, 2 customer-visible, and 0 trusted hashes. appliedToDev true. Production project cxwwekdzkkjjbiyofrov applied canonical SEC-08 on 2026-10-14 in an atomic transaction; 0 evidence versions existed. AWS ApprovedMigrationHead was updated to 20261014170000 by reviewed change set with CodeBuild, IAM role and Scheduler identities preserved and schedule ENABLED. Genuine scheduled new-head backup 20261014T213909Z passed S3 completed-marker, matching manifest and streamed archive SHA-256 verification. Older scheduled backups had DB_CONNECTIVITY_RETRIES_EXHAUSTED, followed by successful scheduled builds. On 2026-10-15 DEV alone received COM-13A 20261014234000, COM-13B 20261015013000, COM-14A 20261015140000 and PAY-ENV-01 20261015153000; all four remote versions were reconciled to canonical source versions. COM-14A introduced six RLS deny-all commercial tables, three eligibility triggers and a seller NOT_VAT_REGISTERED fact but zero approved countries, customer binding orders or solicitor approvals. Rolled-back transactional assertions proved a verified UK purchasing business may use the UK treatment and an Irish business owning a UK Google listing does not inherit it. PAY-ENV-01 added an RLS-protected private payment lane, eight livemode isolation triggers and retired the off-session Managed collection RPC. Both directions of mismatched Stripe event/payment preparation were tested in rollback-only DEV transactions. No lane row was seeded, no provider/receipt/invoice rows persisted and no Stripe network call was made. PROD/AWS remain at SEC-08. The exact-hash paid-service catalogue is SOLICITOR_REVIEW, operative false, with no approval or paid acceptance records. DEV has three pre-existing unrecorded initial foundation versions, tracked for investigation in GitHub issue #190 without replaying their SQL. As of 16 October 2026 DEV legal agreement PS-2026-10-14.2 has one authenticated solicitor approval record and is operative (Production remains separate). PAY-ENV-04 was installed in DEV only with the reviewed service_role-only claim RPC, 4 queued test-mode Stripe events unprocessed, and no payment obligations/receipts/ledger rows. The DEV one-shot feature flag remains absent. On 19 October 2026 the observed DEV ledger continued past the repository applied-file mark 20261015230000 through 20261016175917, 20261017111446, 20261017113702, 20261017145801, 20261017210826, 20261017215625 and 20261019163645 admin_journey_05_assessment_dev_v1. DEV-HISTORY-01 recorded those seven statements in supabase/migrations without replaying them. Step 10B 20261019183000 is applied to DEV only. 20261019235000 admin_journey_12a_close_billing_v1 is applied to DEV only, not Production. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. COM-GROSS-01 20261021214813 gross_customer_price_v1 was applied to DEV. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. On 28 October 2026 the reviewer applied supabase/migrations/20261028223000_admin_pack_mail_context_volatile_v1.sql to profilerelaunch-dev (rmzozuiamjcclvtgutgd) and aligned generated ledger version 20261028200606 to canonical 20261028223000 after verifying the 1,698-character source SHA-256 d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c. The apply changed no case or pack rows. On 29 October 2026 the reviewer applied supabase/migrations/20261029000000_dev_mail_dispatch_v1.sql and supabase/migrations/20261029010000_dev_mail_shared_dispatch_v1.sql once to profilerelaunch-dev (rmzozuiamjcclvtgutgd) from merged commit dadb136dc1340ec7232cc99a7f40d2d2508f105a. Temporary ledger versions 20261029150125 and 20261029150239 were aligned to canonical 20261029000000 and 20261029010000 after comparing stored SQL length, name and SHA-256. The SQL was not replayed. Activation remained empty, pg_cron and pg_net stayed absent, and no customer mail was sent. Case, communication, job and pack counts were unchanged. On 31 October 2026 the reviewer confirmed the DEV ledger on profilerelaunch-dev (rmzozuiamjcclvtgutgd) contained 90 entries and ended at canonical 20261031150000 customer_case_reference_subjects_v1, after 20261031140000 guided_customer_outcome_v1. The case-reference statement was already installed and then recorded without replaying SQL. Its SHA-256 is a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1. The verified DEV ledger contained 91 entries and ended at canonical 20261031160000 customer_portal_idle_timeout_v1. That statement was applied once and must not be replayed. Its SHA-256 is bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f. The verified DEV ledger previously contained 92 entries and ended at canonical 20261101170000 commercial_foundation_v1. That statement was applied once and must not be replayed. It is one statement of 51,901 characters. containsDataChange is false. It created no customer, subscription, entitlement, or payment rows. All 15 commercial tables exist and have RLS enabled. Its SHA-256 is 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb. The verified DEV ledger previously contained 93 entries and ended at canonical 20261101180000 admin_commercial_onboarding_v1. That statement was applied once from merged commit 63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f and must not be replayed. It is one statement of 45,724 characters. containsDataChange is false. It created no customer, invitation, subscription, or payment rows. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. Its SHA-256 is 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494. The verified DEV ledger previously contained 94 entries and ended at canonical 20261101190000 customer_invited_mailbox_otp_v1. That statement was applied once from merged commit 4c251f9de7c73b8bd8334ddfd3a1c14da7cef982 and must not be replayed. It is one statement of 33,172 characters. containsDataChange is false. Existing contact verifications remain 4, all ADMIN_RECORDED. New MAILBOX_OTP records are 0. Invitations are 0. Commercial subscriptions are 0. The five new public invited OTP functions customer_portal_begin_invited_login_v1, customer_portal_confirm_invited_otp_sent_v1, customer_portal_begin_invited_resend_v1, customer_portal_attempt_invited_otp_v1 and customer_portal_finish_invited_otp_v1 are service-role-only. Its SHA-256 is 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67. The verified DEV ledger previously contained 95 entries and ended at canonical 20261101200000 customer_portal_products_v1. That statement was applied once from merged commit bc0e60e5d37d7800cbbccd06e922e27ed75d328e and must not be replayed. It is one statement of 20,248 characters. containsDataChange is false. It created no customer, subscription, entitlement, provision, allocation or invitation rows. public.customer_portal_products_v1(text) is executable by service_role only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. Its SHA-256 is 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148. The verified DEV ledger previously contained 96 entries and ended at canonical 20261102110000 customer_invitation_dispatch_v1. That statement was applied once from merged commit ae7d7e29a1fb879356b4e9974eb59978ced620c2 and must not be replayed. It is one statement of 53,986 characters. containsDataChange is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED CUSTOMER_PORTAL_INVITATION template exists. Invitations are 0. Commercial subscriptions are 0. Product entitlements are 0. public.admin_customer_invitation_command_v1, public.admin_customer_invitation_view_v1 and public.dev_mail_dispatch_claim_invitation_v1 are executable by service_role only. Anonymous and authenticated roles have no execute permission. The repository file SHA-256 is 2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f. The DEV ledger previously contained 97 entries and ended at canonical 20261102200000 telloya_enquiry_infrastructure_v1. That statement was applied once and must not be replayed. The DEV ledger previously contained 98 entries and ended at canonical 20261103120000 customer_portal_onboarding_status_v1. That statement was applied once and must not be replayed. It is one statement of 16,642 characters. containsDataChange is false. It created no customer, subscription, entitlement, provision, payment or invitation rows. public.customer_portal_onboarding_status_v1(text) is service-role-only. Its SHA-256 is 52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd. The DEV ledger previously contained 99 entries and ended at canonical 20261103140000 customer_commercial_offer_acceptance_v1. That statement was applied once and must not be replayed. It is one statement of 60,883 characters. containsDataChange is false. It created no plan, agreement, subscription, payment, or acceptance. public.customer_portal_commercial_offer_v1(text, text) and public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) are service-role-only. Its SHA-256 is 8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76. The DEV ledger previously contained 100 entries and ended at canonical 20261103200518 telloya_enquiry_phase_05a_02_validation. The DEV ledger previously contained 101 entries and ended at canonical 20261103213000 customer_commercial_payment_preparation_v1. The DEV ledger previously contained 102 entries and ended at canonical 20261103230000 customer_commercial_payment_verification_v1. The DEV ledger previously contained 103 entries and ended at canonical 20261104190000 customer_commercial_payment_settlement_v1. The DEV ledger previously contained 104 entries and ended at canonical 20261104220000. The DEV ledger previously contained 105 entries and ended at canonical 20261105120000 telloya_voice_persistence_v1. The DEV ledger previously contained 112 entries and ended at canonical 20261106003939 admin_commercial_record_forwarding_instructions_v1. The DEV ledger previously contained 114 entries and ended at canonical 20261106140000 telloya_standard_location_cap_v1. The DEV ledger previously contained 115 entries and ended at canonical 20261106200000 admin_commercial_initiate_agent_test_call_v1. The DEV ledger previously contained 116 entries and ended at canonical 20261107110000 telloya_subscription_usage_ledger_v1. The DEV ledger previously contained 117 entries and ended at canonical 20261107120000 telloya_inbound_admission_reservation_v1. The DEV ledger previously contained 118 entries and ended at canonical 20261110170000. The DEV ledger previously contained 119 entries and ended at canonical 20261111130000. The hosted schema_migrations statement is 10,710 characters and the repository file is 10,712 characters. The two-byte difference is the dollar sign and closing quote at the end of the reason check, around character 1075. The installed telloya_marketing_enquiry_holds_reason_check is correct. Do not edit or replay the applied SQL. The DEV ledger previously contained 120 entries and ended at canonical 20261112120000. The repository file is 79,175 characters. containsDataChange is true. Exactly one TELLOYA_OFFER template exists and it is DRAFT. The mail-control table has 0 rows. Zero demonstration rows, zero commercial subscriptions, zero amendments and zero Telloya offer emails were created. Four new admin_private tables have RLS enabled. Six new public telloya_*_v1 functions are service-role-only. TELLOYA_ADMIN_JOURNEY_ENABLED remains off. Do not edit or replay the applied SQL. The DEV ledger previously contained 121 entries and ended at canonical 20261112180000. The repository file is 18,615 characters. MD5 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb. containsDataChange is false. public.telloya_sales_context_command_v1 is service-role-only. Zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 122 entries and ended at canonical 20261112210000. The repository file is 17,672 characters. MD5 199dbfa368261693ed869a134a5fc664. SHA-256 e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55. containsDataChange is false. public.telloya_offer_draft_v1 and public.telloya_offer_draft_command_v1 are service-role-only. Zero draft rows, zero draft audit events, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 123 entries and ended at canonical 20261112223000. The repository file is 45,006 characters. MD5 d8bdfefcb0bef55f8dcc8b62979e20bf. SHA-256 f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea. containsDataChange is true. admin_private.telloya_approve_send_receipts has RLS enabled. public.telloya_offer_preview_v1, public.telloya_prepare_offer_from_draft_v1, public.telloya_offer_mail_v1 and public.telloya_offer_admin_v1 are service-role-only. TELLOYA_OFFER template v1 remains DRAFT at record_version 2 with the composer-contract body. Zero approved template versions, zero approval receipts, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. The DEV ledger previously contained 124 entries and ended at canonical 20261113120000. The repository file is 70,342 characters. MD5 0ed68955835e7045e967f0f8882e3338. SHA-256 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5. containsDataChange is false. Allowlist and owner-grant tables have RLS enabled with grants revoked from anon, authenticated and service_role. Provision and related RPCs are service-role-only. Zero owner grants, zero allowlist recipients, zero enabled mail-control rows, zero commercial subscriptions and TELLOYA_OFFER remains DRAFT. Automatic send remains not operationally enabled. Do not edit or replay the applied SQL. The DEV ledger now contains 134 entries and ends at canonical 20261201220000. The DEV ledger previously contained 133 entries and ended at canonical 20261201120000. 20261201120000 telloya_offer_premium_email_v2 was applied once to DEV and must not be replayed. Do not apply 20261201120000 to Production. Draft V2 exists; delivered V1 snapshots remain sendable. 20261130150000 telloya_offer_immediate_dispatch_v1 was applied once to DEV and must not be replayed. Do not apply 20261130150000 to Production. 20261130140000 telloya_r9_15_offer_after_demo_v1 was applied once to DEV and must not be replayed. Do not apply 20261130140000 to Production. 20261128120000 commercial_recurring_billing_v1, 20261128130000 telloya_inbound_admission_usage_ingest_v1 and 20261128140000 telloya_commercial_checkout_country_eligibility_v1 were applied once to DEV on 2026-11-28 (ADMIN-TY-R9-06) and must not be replayed. Do not apply them to Production. pendingMigrations() contains source-only 20261203010000_customer_setup_questionnaire_v1.sql. Repository file checksums for applied tips are unchanged. Production was not modified. The previous applied SQL telloya_enquiry_receptionist_questions_v1 remains applied. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. Optional receptionistQuestions and requestIntent are accepted. No new table was created. No enquiry row was created. Production was not modified. The migration is registered once. The stored SQL matches the committed source. Two private tables have RLS enabled. Three public functions are service-role only. Three triggers were added. Admission records are zero. Retell live routing stays disabled. TELLOYA_INBOUND_ADMISSION_ENABLED and TELLOYA_USAGE_EVENTS_ENABLED stay off. 20261106200000 was applied once and must not be replayed. containsDataChange is false. safeToReplay is false. Zero test attempts were created. The controlled test-call flag remains off. 20261106120000 admin_commercial_verify_agent_test_call_v1 and 20261106140000 telloya_standard_location_cap_v1 were applied once and must not be replayed. containsDataChange is false. safeToReplay is false. No catalogue row was seeded and no operational flag was enabled. The seven commercial statements were applied once and must not be replayed. containsDataChange is false. safeToReplay is false. No catalogue row, agreement, Stripe object, or feature flag was changed. The handover statement was applied once and must not be replayed. It is one statement of 25,436 characters. containsDataChange is false. Its MD5 is 690e88917f0166f376d3e8189b60b427. Its SHA-256 is dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3. GitHub SQL blob SHA is 639b5c553348537db401e46c15fa7af7bb6d95a3. Public Admin and Customer handover RPCs are service-role-only. Existing customer_portal_products_v1 permissions were preserved. Invalid Admin and customer sessions were rejected. No settlement, entitlement or provisioning data was created. service_provisions_live_closed remains enforced. Commercial feature flags remain OFF. The settlement statement was applied once and must not be replayed. It is one statement of 71,495 characters. containsDataChange is false. Its MD5 is f09048135272dbc84b7ff1c794f18361. Its SHA-256 is 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1. Service-role-only settlement RPC permissions were verified. Ordinary payment-evidence inserts remain blocked. Invalid invoice claims and untrusted settlement payloads were rejected. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The verification statement was applied once and must not be replayed. It is one statement of 12,838 characters. containsDataChange is false. Its MD5 is de03ef27a623a72ae3e4015a33782406. Its SHA-256 is 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a. The new public verification functions are restricted to service_role. Invalid provider references are rejected. The commercial payment-evidence blocking trigger remains intact. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The Checkout session constraint supports legitimate Stripe test and live ids. The payment-preparation statement was applied once and must not be replayed. It is one statement of 44,920 characters. containsDataChange is false. Its MD5 is 8db49c31c5d8b41e93e3768017120137. Its SHA-256 is 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d. Payment-preparation functions and permissions were verified. Invalid-session and unknown-operation checks passed. No customer or payment records were created. Commercial feature flags remain OFF. The Telloya validation statement was applied once and must not be replayed. It is one statement of 10,317 characters. containsDataChange is false. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. Production was not modified. Production and AWS ApprovedMigrationHead remain 20261014170000.",
    codeAction: null,
    externalAction:
      "Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay applied DEV or Production migrations, including DEV-only COM-13A/COM-13B/COM-14A/PAY-ENV-01/PAY-ENV-04 and the seven DEV-HISTORY-01 statements. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not apply those seven statements to Production. Do not replay DEV-applied 20261019235000, 20261020120000, 20261020150000 or 20261020210000. Do not replay DEV-applied 20261020210000 or apply it to Production. Do not replay DEV-applied 20261021214813 or apply it to Production. Both approved-head scheduled backups were accepted, including genuine new-head SEC-08 archive 20261014T213909Z. Preserve the ENABLED three-hour AWS backup schedule and keep customer and paid-service feature gates disabled. Do not replay DEV-applied 20261031120000 or 20261031140000 or apply them to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production.",
    requiredBeforeAdminProductionAccess: true,
    requiredBeforeActivationOf: [],
    verification:
      "Compare current DEV head against canonical 20261224180000 (181 applied; pendingMigrations() contains 20261224200000_telloya_service_lifecycle_v1.sql, 20261225120000_telloya_managed_routing_admit_v1.sql, 20261225140000_telloya_managed_routing_settlement_v1.sql, 20261225160000_telloya_managed_routing_admission_bind_v1.sql, 20261225180000_telloya_managed_routing_provider_verify_v1.sql, 20261225200000_telloya_managed_routing_journey_v1.sql, 20261225220000_telloya_managed_routing_progress_v1.sql, 20261225240000_telloya_managed_activation_journey_v1.sql. Repository migration head is 20261225240000. Historical pending note: 20261214000000_telloya_setup_handover_projection_v1.sql, 20261214120000_commercial_subscription_lifecycle_reads_v1.sql, 20261218230000_telloya_managed_business_number_v1.sql, 20261219180000_telloya_enquiry_connection_preference_v1.sql, 20261220120000_telloya_offer_email_managed_number_v1.sql, 20261220180000_telloya_prepare_offer_managed_number_v1.sql, 20261220190000_telloya_offer_mail_managed_number_v1.sql, 20261220200000_customer_offer_eligibility_managed_number_v1.sql, 20261220210000_telloya_connection_agreement_v1.sql, 20261221120000_telloya_issued_offer_revision_v1.sql, 20261221140000_telloya_payment_prepare_managed_number_v1.sql, 20261221180000_telloya_post_payment_setup_v1.sql, 20261222120000_telloya_setup_defect_remediation_v1.sql, 20261222180000_telloya_mbn_provisioning_progress_v1.sql, 20261222210000_telloya_dev_test_number_release_v1.sql, 20261223120000_telloya_setup_activation_readiness_v1.sql, 20261223140000_telloya_customer_journey_polish_v1.sql, and 20261223180000_telloya_receptionist_reapproval_v1.sql, 20261223200000_telloya_operational_e2e_v1.sql, 20261223210000_telloya_activation_lifecycle_v1.sql, 20261224120000_telloya_operational_inbound_caller_v1.sql, 20261224180000_telloya_e2e_remediation_v1.sql. Repository migration head is 20261223180000. 20261213210000 was applied once to DEV and must not be replayed. Do not apply 20261213210000 to Production. 20261213000000 was applied once to DEV and must not be replayed. Do not apply 20261213000000 to Production. 20261212230000 was applied once to DEV and must not be replayed. Do not apply 20261212230000 to Production. 20261212150000 was applied once to DEV and must not be replayed. Do not apply 20261212150000 to Production. 20261211210000 was applied once to DEV and must not be replayed. Do not apply 20261211210000 to Production. 20261211160000 was applied once to DEV and must not be replayed. Do not apply 20261211160000 to Production. 20261210140000 was applied once to DEV and must not be replayed. Do not apply 20261210140000 to Production. 20261210120000 was applied once to DEV and must not be replayed. Do not apply 20261210120000 to Production. 20261209160000 was applied once to DEV and must not be replayed. Do not apply 20261209160000 to Production. 20261209140000 was applied once to DEV and must not be replayed. Do not apply 20261209140000 to Production. 20261208210000 was applied once to DEV and must not be replayed. Do not apply 20261208210000 to Production. 20261208180000 was applied once to DEV and must not be replayed. Do not apply 20261208180000 to Production. 20261208150000 was applied once to DEV and must not be replayed. Do not apply 20261208150000 to Production. 20261208120000 was applied once to DEV and must not be replayed. Do not apply 20261208120000 to Production. 20261207180000 was applied once to DEV and must not be replayed. Do not apply 20261207180000 to Production. 20261207120000 was applied once to DEV and must not be replayed. Do not apply 20261207120000 to Production. 20261207010000 was applied once to DEV and must not be replayed. Do not apply 20261207010000 to Production. 20261205010000 was applied once to DEV and must not be replayed. Do not apply 20261205010000 to Production. 20261202180000 and 20261202200000 were applied once to DEV and must not be replayed. Do not apply 20261202180000 or 20261202200000 to Production. 20261201120000 was applied once to DEV and must not be replayed. Do not apply 20261201120000 to Production. Draft V2 exists; delivered V1 snapshots remain sendable. 20261130150000 was applied once to DEV and must not be replayed. Do not apply 20261130150000 to Production.) and Production head against authorised historical baseline 20261014170000. Historical DEV milestones including 20261110170000 remain provenance only and are not the active DEV gate. Do not replay DEV-applied 20261110170000 or apply it to Production. Do not apply 20261110170000 to Production. Do not replay DEV-applied 20261107120000 or apply it to Production. Do not apply 20261107120000 to Production. Admission records are zero. Retell live routing stays disabled. Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay DEV-applied 20261103140000 or apply it to Production. Do not apply 20261103140000 to Production. Do not replay DEV-applied 20261103120000 or apply it to Production. Do not apply 20261103120000 to Production. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031140000 or 20261031120000 or apply them to Production. Do not replay DEV-applied 20261030200000. Do not replay DEV-applied 20261030130000 or 20261030120000 or apply them to Production. Do not replay DEV-applied 20261029010000 or apply it to Production. Do not replay DEV-applied 20261029000000 or apply it to Production. Do not replay DEV-applied 20261028223000 or apply it to Production. Do not replay DEV-applied 20261028200000 or apply it to Production. Do not replay DEV-applied 20261021214813 or apply it to Production. Do not replay the seven DEV-HISTORY-01 statements and do not apply them to Production. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. Verify COM-13A/COM-13B/COM-14A/PAY-ENV-01/PAY-ENV-04 each appears once in DEV only, and SEC-08 appears once in both migration ledgers, with service_role-only digest RPC grants. Track the separate DEV foundation-ledger provenance gap in issue #190. Confirm AWS ApprovedMigrationHead equals the PRODUCTION head 20261014170000, Scheduler remains ENABLED, and scheduled SEC-08 backup 20261014T213909Z passed completed-marker, manifest, migration-head and archive SHA-256 checks.",
    stopCondition:
      "If current DEV head differs from canonical 20261224180000 or Production head differs from authorised historical baseline 20261014170000 unexpectedly, stop and investigate. Do not treat historical DEV milestones such as 20261110170000 as the active DEV gate; Do not replay DEV-applied 20261110170000 or apply it to Production. Do not apply 20261110170000 to Production. Do not replay DEV-applied 20261107120000 or apply it to Production. Do not apply 20261107120000 to Production. Do not replay DEV-applied 20261106200000 or apply it to Production. Do not apply 20261106200000 to Production. Do not replay DEV-applied 20261106120000 or apply it to Production. Do not apply 20261106120000 to Production. Do not replay DEV-applied 20261106140000 or apply it to Production. Do not apply 20261106140000 to Production. Do not replay DEV-applied 20261104220000 or apply it to Production. Do not apply 20261104220000 to Production. Do not replay DEV-applied 20261105120000 or apply it to Production. Do not apply 20261105120000 to Production. Do not replay DEV-applied 20261105130000 or apply it to Production. Do not replay DEV-applied 20261105144256 or apply it to Production. Do not replay DEV-applied 20261105172055 or apply it to Production. Do not replay DEV-applied 20261105180000 or apply it to Production. Do not replay DEV-applied 20261105190000 or apply it to Production. Do not replay DEV-applied 20261105200000 or apply it to Production. Do not replay DEV-applied 20261106003939 or apply it to Production. Do not replay DEV-applied 20261104190000 or apply it to Production. Do not apply 20261104190000 to Production. Do not replay DEV-applied 20261103230000 or apply it to Production. Do not apply 20261103230000 to Production. Do not replay DEV-applied 20261103213000 or apply it to Production. Do not apply 20261103213000 to Production. Do not replay DEV-applied 20261103200518 or apply it to Production. Do not apply 20261103200518 to Production. Do not replay DEV-applied 20261103140000 or apply it to Production. Do not apply 20261103140000 to Production. Do not replay DEV-applied 20261103120000 or apply it to Production. Do not apply 20261103120000 to Production. Do not replay DEV-applied 20261102110000 or apply it to Production. Do not apply 20261102110000 to Production. Do not replay DEV-applied 20261101200000 or apply it to Production. Do not apply 20261101200000 to Production. Do not replay DEV-applied 20261101190000 or apply it to Production. Do not apply 20261101190000 to Production. Do not replay DEV-applied 20261101180000 or apply it to Production. Do not replay DEV-applied 20261101170000 or apply it to Production. Do not replay DEV-applied 20261031160000 or apply it to Production. Do not replay DEV-applied 20261031150000 or apply it to Production. Do not replay DEV-applied 20261031120000 or 20261031140000 or apply them to Production. Do not replay DEV-applied 20261025020000, 20261025140000 or 20261025160000. Do not replay DEV-applied 20261025163000, 20261026140000 or 20261026170000. Do not replay DEV-applied 20261026180000 or 20261026190000. Compare their source SHA-256 with the DEV schema_migrations statements before applying anything further. Do not replay DEV-applied 20261027120000. Do not replay DEV-applied 20261028120000 or apply it to Production. Do not replay DEV-applied 20261028160000 or apply it to Production. Do not replay DEV-applied 20261028200000 or apply it to Production. Do not replay DEV-applied 20261028223000 or apply it to Production. Do not replay DEV-applied 20261029000000 or apply it to Production. Do not replay DEV-applied 20261030200000. Do not replay DEV-applied 20261030130000 or 20261030120000 or apply them to Production. Do not replay DEV-applied 20261029010000 or apply it to Production. DEV has a separately tracked three-foundation-entry provenance gap. Never replay an applied migration, including the seven DEV-HISTORY-01 statements, and do not apply those statements to Production. Do not replay DEV-applied 20261019235000. Do not replay DEV-applied 20261020210000 or apply it to Production. Do not replay DEV-applied 20261021132018. Do not replay DEV-applied 20261021155147. Do not replay DEV-applied 20261021214813 or apply it to Production. Stop the release if the AWS backup head drifts from PRODUCTION 20261014170000, the schedule is disabled, or the next required scheduled backup archive or checksum fails. PAY-ENV-04 is applied in DEV only; no queued Stripe event was processed and the one-shot feature flag remains OFF.",
  },
  {
    id: "supabase.migration-ledger-discrepancy",
    area: "Supabase",
    requirement:
      "Strategy A was chosen and production was built from the canonical repository chain, so the historical DEV ledger discrepancy is not inherited by production.",
    status: "READY",
    evidence:
      "Strategy A was chosen and executed on 2026-10-04. Production was created from empty from the canonical supabase/migrations chain, so its ledger contains all three foundation migrations normally. The new default-privilege hardening migration is forward-only and does not change that historical fact. apps/admin/lib/recovery/history.ts continues to report the historical profilerelaunch-dev discrepancy honestly; it is not inherited by production.",
    codeAction:
      "Track the three missing early DEV history entries in issue #190; verify provenance before any repair. Do not replay foundation migrations or edit Production history merely to make DEV and Production match.",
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
    status: "DEFERRED",
    evidence:
      "Step 22A is complete. The launch objectives are approved at RPO <=4 hours and core-service RTO <=4 hours. .github/workflows/prod-db-backup.yml plus infra/aws/prod-db-backup.yaml implement the source-controlled three-hour logical-backup path with seven-day S3 retention. Step 22B, the rehearsal against a real restored project, has not yet been performed.",
    codeAction:
      "Deploy the source-controlled backup stack, configure the GitHub secret/variables, and obtain one accepted live backup before the restore rehearsal.",
    externalAction:
      "In AWS, deploy infra/aws/prod-db-backup.yaml. In GitHub, set PROD_SUPABASE_DB_URL and the three AWS_DB_BACKUP_* variables, manually run Production database backup, then execute Step 22B against a throwaway Supabase project.",
    requiredBeforeAdminProductionAccess: false,
    requiredBeforeActivationOf: [],
    verification:
      "Step 22B produces its own evidence. Until it does, the release record carries Step 22B as outstanding and final production sign-off is withheld.",
    stopCondition:
      "Admin code readiness can complete with Step 22B outstanding. Final production sign-off cannot. Do not record sign-off as achieved by noting that the rehearsal is planned.",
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
      "Sign-in calls Supabase Auth with SUPABASE_PUBLISHABLE_KEY; delivery is performed by the Supabase project's own mail configuration. It is unrelated to RESEND_API_KEY, COMMUNICATIONS_SEND_ENABLED and the job worker, none of which take part in sign-in.",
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
      "On a production deployment, communicationsSendEnabled() requires all six of VERCEL_ENV=production, COMMUNICATIONS_SEND_ENABLED=true, JOB_WORKER_ENABLED=true, provider mode production, a Resend key, a parseable sender, and a worker cadence of 300 seconds or less. gates.test.ts proves credentials alone do not open it. The develop DEV preview is a separate lane and does not change these Production settings.",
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
      "communicationsInboundEnabled() requires its own flag, independent of outgoing mail, and inboundMailDomain() refuses the apex profilerelaunch.com so inbound MX cannot be pointed at the mailbox domain.",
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
      "stripeWebhookSecret() requires at least 16 characters and lib/payments/webhook.test.ts proves an unsigned or replayed event is rejected, so the code is ready for a registration that does not yet exist. Whether the account and the endpoint exist can only be seen in the Stripe dashboard.",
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
