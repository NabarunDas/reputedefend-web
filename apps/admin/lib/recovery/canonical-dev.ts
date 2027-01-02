/**
 * Authoritative current-state record for Telloya DEV, independently verified
 * through Vercel and Supabase on 2026-12-25. Historical production evidence is
 * preserved separately and was not re-queried in that review.
 *
 * Do not migrate, rename, delete, restore or otherwise modify either hosted
 * Supabase project from this module. Do not add the extra DEV-only
 * infrastructure ledger entry to the production migration chain.
 */

export const CANONICAL_DEV = {
  projectName: "profilerelaunch-clean-dev",
  projectRef: "zxrpyhqjlkkyjphctiam",
  verifiedOn: "2026-12-25",
  vercelDevelopPreviewApps: [
    "telloya-marketing",
    "profilerelaunch-admin",
    "profilerelaunch-customer",
  ],
} as const

export const LEGACY_DEV = {
  projectName: "profilerelaunch-dev",
  projectRef: "rmzozuiamjcclvtgutgd",
  note: "Legacy DEV project. Not the current target of the three develop Preview applications.",
} as const

/** Hosted schema_migrations row that is not a repository migration file. */
export const DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY = {
  version: "20261223232003",
  name: "dev_only_mail_scheduler_extensions",
  inRepositoryMigrationChain: false,
  statements: [
    "create extension if not exists pg_cron with schema pg_catalog;",
    "create extension if not exists pg_net with schema extensions;",
  ],
  purpose:
    "DEV-only infrastructure provenance: enable pg_cron and pg_net so the reviewed five-minute mail recovery job can run. Not in supabase/migrations. Not part of the production migration chain.",
} as const

export const USAGE_SECONDS_METERING = {
  version: "20261226010000",
  filename: "20261226010000_telloya_usage_seconds_metering_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const RECOVERY_EMAIL_ORIGIN = {
  version: "20261226180000",
  filename: "20261226180000_profilerelaunch_recovery_email_origin_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const MANAGED_QUOTE_OFFER_SNAPSHOT = {
  version: "20261226200000",
  filename: "20261226200000_managed_quote_offer_email_snapshot_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const AUTHORIZATION_REQUEST_DRAFT = {
  version: "20261226220000",
  filename: "20261226220000_authorization_request_draft_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const PACK_DRAFT_ACTIVATION_GATE = {
  version: "20261226230000",
  filename: "20261226230000_pack_draft_activation_gate_v1.sql",
} as const

/** Applied to canonical DEV. Do not replay. Do not apply to Production. */
export const CUSTOMER_PORTAL_GOOGLE_ACCESS = {
  version: "20261227120000",
  filename: "20261227120000_customer_portal_google_access_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const PROFILERELAUNCH_EXPERIENCE = {
  version: "20261227140000",
  filename: "20261227140000_profilerelaunch_experience_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const INTAKE_PRESERVE_CUSTOMER_IDENTITY = {
  version: "20261227160000",
  filename: "20261227160000_intake_preserve_customer_identity_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const CUSTOMER_PORTAL_MESSAGE_ACTION_STATUS = {
  version: "20261228120000",
  filename: "20261228120000_customer_portal_message_action_status_v1.sql",
} as const

/** Applied once to canonical DEV. Do not replay. Do not apply to Production. */
export const CUSTOMER_PORTAL_EVIDENCE_MESSAGE_STATUS = {
  version: "20261228140000",
  filename: "20261228140000_customer_portal_evidence_message_status_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const PUBLIC_TABLE_PRIVILEGE_HARDENING = {
  version: "20261230120000",
  filename: "20261230120000_public_table_privilege_hardening_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const TELLOYA_ENQUIRY_REVIEW_HISTORICAL_ACCESS = {
  version: "20261231120000",
  filename: "20261231120000_telloya_enquiry_review_historical_access_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const TELLOYA_CUSTOMER_EMAIL_COPY_DRAFT = {
  version: "20261231230000",
  filename: "20261231230000_telloya_customer_email_copy_draft_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const SEQUENCE_FUNCTION_PRIVILEGE_HARDENING = {
  version: "20270101180000",
  filename: "20270101180000_sequence_function_privilege_hardening_v1.sql",
} as const

/**
 * Applied once to canonical DEV. Never replay. Do not apply to Production.
 * Does not enable MONITORING_PERSISTENCE_ENABLED.
 */
export const MONITORING_PRESERVE_CUSTOMER_IDENTITY = {
  version: "20270101200000",
  filename: "20270101200000_monitoring_preserve_customer_identity_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT = {
  version: "20270102120000",
  filename: "20270102120000_customer_evidence_begin_receipt_current_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT = {
  version: "20270102140000",
  filename: "20270102140000_customer_payment_retry_authority_current_v1.sql",
} as const

/** Applied once to canonical DEV. Never replay. Do not apply to Production. */
export const CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT = {
  version: "20270102160000",
  filename: "20270102160000_customer_guard_subscription_authority_current_v1.sql",
} as const

export const CANONICAL_DEV_LEDGER = {
  hostedEntryCount: 208,
  repositoryCanonicalVersionCount: 207,
  appliedCanonicalVersionCount: 207,
  latestAppliedVersion: CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version,
  latestCanonicalVersion: CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version,
  latestRepositoryVersion: CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version,
  extraInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  pendingVersions: [] as const,
  independentlyAppliedCanonicalVersions: [
    "20261224200000",
    "20261225120000",
    "20261225140000",
    "20261225160000",
    "20261225180000",
    "20261225200000",
    "20261225220000",
    "20261225240000",
    USAGE_SECONDS_METERING.version,
    RECOVERY_EMAIL_ORIGIN.version,
    MANAGED_QUOTE_OFFER_SNAPSHOT.version,
    AUTHORIZATION_REQUEST_DRAFT.version,
    PACK_DRAFT_ACTIVATION_GATE.version,
    CUSTOMER_PORTAL_GOOGLE_ACCESS.version,
    PROFILERELAUNCH_EXPERIENCE.version,
    INTAKE_PRESERVE_CUSTOMER_IDENTITY.version,
    CUSTOMER_PORTAL_MESSAGE_ACTION_STATUS.version,
    CUSTOMER_PORTAL_EVIDENCE_MESSAGE_STATUS.version,
    PUBLIC_TABLE_PRIVILEGE_HARDENING.version,
    TELLOYA_ENQUIRY_REVIEW_HISTORICAL_ACCESS.version,
    TELLOYA_CUSTOMER_EMAIL_COPY_DRAFT.version,
    SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.version,
    MONITORING_PRESERVE_CUSTOMER_IDENTITY.version,
    CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.version,
    CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.version,
    CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version,
  ],
} as const

/**
 * Independently verified payment-retry current-authority overlay apply on
 * canonical DEV. Never replay. Do not apply to Production. Hosted function
 * body equality and invalid-input reads only, not live Stripe or hosted E2E.
 */
export const CANONICAL_DEV_PAYMENT_RETRY_APPLY_EVIDENCE = {
  verifiedOn: "2027-01-02",
  overlay: CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.filename,
  hostedEntryCount: 207,
  appliedCanonicalVersionCount: 206,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  connectorRecordedVersion: "20270102103934",
  canonicalVersion: CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.version,
  alignedWithoutSqlReplay: true,
  mergedBytes: 42171,
  mergedSha256: "0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc",
  mergedMd5: "f32386e11a43fadb9784887439685446",
  gitBlob: "9b78ba7701791cb5a754613a5197cb504dd21ba8",
  publicRoutineCount: 3,
  privateRoutineCount: 2,
  emptySearchPath: true,
  publicSecurityDefinerServiceRoleExecuteOnly: true,
  privateInvokerNoExecute: true,
  invalidInputPublicNullResults: 3,
  invalidInputHelperUnavailable: true,
  paymentCommandReceipts: 11,
  providerOperations: 14,
  attempts: 1,
  fingerprintsUnchanged: true,
  securityAdvisoryDidNotMentionRoutines: true,
  stripeOrProviderCalls: false,
  liveAuthenticatedReplay: false,
  customerDataModified: false,
  productionAccessOrWrite: false,
  hostedE2e: false,
  neverReplay: true,
  productionUnchanged: true,
  remainingRpcScopeReview: "ACTION_REQUIRED",
  remainingProviderInhibitionReview: "ACTION_REQUIRED",
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8304968176",
} as const

/**
 * Independently verified invalid-session sweep. Precise record only.
 * Not Gate B sign-off.
 */
export const CANONICAL_DEV_INVALID_SESSION_SWEEP_EVIDENCE = {
  verifiedOn: "2027-01-02",
  probes: 111,
  stable: 111,
  customerPortalFunctions: 37,
  nullResults: 54,
  exactUnauthorized: 6,
  otherResponses: 0,
  earlierDistinctProbes: 51,
  status: "STABLE",
  gateBSignOff: false,
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8305440351",
} as const

/**
 * Independently verified Guard current-authority overlay apply on canonical
 * DEV. Never replay. Do not apply to Production. Hosted function body
 * equality and invalid-input reads only, not live Stripe or hosted E2E.
 * Remaining G-B-09 RPC-scope and provider-inhibition review stays
 * ACTION_REQUIRED. Not Gate B sign-off.
 */
export const CANONICAL_DEV_GUARD_SUBSCRIPTION_AUTHORITY_APPLY_EVIDENCE = {
  verifiedOn: "2027-01-02",
  overlay: CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.filename,
  hostedEntryCount: 208,
  appliedCanonicalVersionCount: 207,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  connectorRecordedVersion: "20270102131412",
  canonicalVersion: CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version,
  alignedWithoutSqlReplay: true,
  mergedBytes: 63165,
  mergedSha256: "4ee5b306bd482ef45407096285c143f96f03a957d78bfe9a1bdd9f3006d21e42",
  mergedMd5: "79314a05fe268ff3cd2dc24556370922",
  gitBlob: "6a310a466135b2436b717be6038c5da0b1d8eb1f",
  publicRoutineCount: 4,
  privateRoutineCount: 3,
  emptySearchPath: true,
  publicSecurityDefinerServiceRoleExecuteOnly: true,
  privateInvokerNoExecute: true,
  noPublicAnonAuthenticatedExecute: true,
  invalidInputPortalNull: true,
  invalidInputOtpGuardUnavailable: true,
  invalidInputOtpActionUnavailable: true,
  invalidInputScheduleRecordInvalid: true,
  invalidInputHelperUnavailable: true,
  noProviderFields: true,
  commandReceipts: 11,
  providerOperations: 14,
  guardSubscriptions: 0,
  guardPriceOffers: 0,
  guardRecurringConsents: 0,
  paymentAttempts: 1,
  fingerprintsUnchanged: true,
  securityAdvisoryDidNotMentionRoutines: true,
  stripeOrProviderCalls: false,
  liveAuthenticatedReplay: false,
  customerDataModified: false,
  productionAccessOrWrite: false,
  hostedE2e: false,
  neverReplay: true,
  productionUnchanged: true,
  remainingRpcScopeReview: "ACTION_REQUIRED",
  remainingProviderInhibitionReview: "ACTION_REQUIRED",
  gateBSignOff: false,
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8307686466",
} as const

/**
 * Independently verified evidence-upload begin-receipt overlay apply on
 * canonical DEV. Never replay. Do not apply to Production. Helper-level
 * state-check verification, not live authenticated HTTP replay.
 */
export const CANONICAL_DEV_EVIDENCE_RECEIPT_APPLY_EVIDENCE = {
  verifiedOn: "2027-01-02",
  overlay: CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.filename,
  hostedEntryCount: 206,
  appliedCanonicalVersionCount: 205,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  connectorRecordedVersion: "20270102010325",
  canonicalVersion: CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.version,
  alignedWithoutSqlReplay: true,
  mergedBytes: 27874,
  mergedSha256: "2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33",
  mergedMd5: "2116e905dd63095ebeffaa9d8b43464d",
  helperBodyCharacters: 5528,
  helperBodyMd5: "0f0f17b12e3cda3805d608a45fd72ca8",
  beginV1BodyCharacters: 6332,
  beginV1BodyMd5: "f2e7287c12ecbeff7546de89c652d0ee",
  beginV2BodyCharacters: 6630,
  beginV2BodyMd5: "fcc93dddcb4f62a1d25c48d8a29c43d1",
  portalBeginV1BodyCharacters: 6270,
  portalBeginV1BodyMd5: "ca9468fc10bf7cf6954b290c6ccc442e",
  staleHistoricalReceiptsEvaluated: 4,
  staleHistoricalReceiptsRefused: 4,
  staleHistoricalReceiptsSucceeded: 0,
  storageAuthorityReturned: 0,
  helperLevelStateCheckOnly: true,
  liveAuthenticatedHttpReplay: false,
  receiptsFingerprintUnchanged: true,
  versionsFingerprintUnchanged: true,
  documentsFingerprintUnchanged: true,
  requestsFingerprintUnchanged: true,
  documentEventsFingerprintUnchanged: true,
  neverReplay: true,
  productionUnchanged: true,
  remainingRpcScopeReview: "ACTION_REQUIRED",
  remainingProviderInhibitionReview: "ACTION_REQUIRED",
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8295337112",
} as const

/**
 * Independently verified monitoring identity overlay apply on canonical DEV.
 * Never replay. Do not apply to Production. Does not enable
 * MONITORING_PERSISTENCE_ENABLED.
 */
export const CANONICAL_DEV_MONITORING_IDENTITY_APPLY_EVIDENCE = {
  verifiedOn: "2027-01-02",
  overlay: MONITORING_PRESERVE_CUSTOMER_IDENTITY.filename,
  hostedEntryCount: 205,
  appliedCanonicalVersionCount: 204,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  connectorRecordedVersion: "20270102000741",
  canonicalVersion: MONITORING_PRESERVE_CUSTOMER_IDENTITY.version,
  alignedWithoutSqlReplay: true,
  mergedBytes: 15669,
  mergedSha256: "9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8",
  mergedMd5: "6d1adf8bc9a08d969de8e75a0135a959",
  hostedFunctionBodyCharacters: 10474,
  hostedFunctionBodyMd5: "59251d878f2838db8ab92b5414788176",
  customersFingerprintUnchanged: true,
  communicationsFingerprintUnchanged: true,
  monitoringRequestsFingerprintUnchanged: true,
  neverReplay: true,
  productionUnchanged: true,
  remainingRpcScopeReview: "ACTION_REQUIRED",
  remainingProviderInhibitionReview: "ACTION_REQUIRED",
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8294326487",
} as const

/**
 * Independently verified G-B-09 overlay apply on canonical DEV. Never replay.
 * Do not apply to Production. Remaining RPC scope and provider-inhibition
 * review stay ACTION_REQUIRED.
 */
export const CANONICAL_DEV_G_B09_SEQUENCE_HARDENING_APPLY_EVIDENCE = {
  verifiedOn: "2027-01-01",
  overlay: SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.filename,
  hostedEntryCount: 204,
  appliedCanonicalVersionCount: 203,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  connectorRecordedVersion: "20270101174016",
  canonicalVersion: SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.version,
  alignedWithoutSqlReplay: true,
  lowPrivilegeSequenceAccess: 0,
  leftoverPostgresSequenceDefaults: 0,
  privatePublicExecute: 0,
  nonemptySecurityDefinerSearchPaths: 0,
  explicitPrivateServiceRoleExecuteGrants: 10,
  supabaseAdminPublicSequenceDefaultsUnchanged: true,
  neverReplay: true,
  productionUnchanged: true,
  remainingRpcScopeReview: "ACTION_REQUIRED",
  remainingProviderInhibitionReview: "ACTION_REQUIRED",
  evidenceUrl: "https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8287017639",
} as const

/**
 * Independently verified G-B15 apply on canonical DEV. Do not replay the
 * overlay. Production leftovers remain until an authorised apply.
 */
export const CANONICAL_DEV_G_B15_APPLY_EVIDENCE = {
  verifiedOn: "2026-12-31",
  overlay: PUBLIC_TABLE_PRIVILEGE_HARDENING.filename,
  hostedEntryCount: 201,
  appliedCanonicalVersionCount: 200,
  existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  applicationTableCount: 149,
  rlsEnabledOnAllApplicationTables: true,
  dataApiRoles: ["anon", "authenticated", "service_role"] as const,
  effectiveUnnecessaryPrivileges: 0,
  serviceRoleDmlUnchanged: true,
  neverReplay: true,
  productionUnchanged: true,
} as const

/** Independently verified customer allowance remaining-seconds on canonical DEV after 20261226010000. */
export const CANONICAL_DEV_USAGE_SECONDS_EVIDENCE = {
  verifiedOn: "2026-12-25",
  observations: [
    { surface: "ai_receptionist", usedSeconds: 100, remainingSeconds: 7100 },
    { surface: "ai_receptionist", usedSeconds: 181, remainingSeconds: 7019 },
    { surface: "managed_routing", usedSeconds: 15, remainingSeconds: 59985 },
  ],
} as const

export const CANONICAL_DEV_MAIL_SCHEDULER = {
  jobName: "dev-mail-dispatch-recovery",
  schedule: "*/5 * * * *",
  status: "Active" as const,
  pgCronEnabled: true,
  pgNetEnabled: true,
  lastObservedSuccessfulRuns: "2026-12-25 19:55–20:15 UTC (five consecutive successes)",
  vercelDevelopPreview: {
    DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED: "true",
    COMMUNICATIONS_SEND_ENABLED: "true",
    JOB_PROVIDER_MODE: "production",
  },
  caveat:
    "Successful cron execution does not prove delivery of every queued email.",
  doNotRecreateOrReschedule: true,
} as const

export const CANONICAL_DEV_TURNSTILE = {
  widgetsConfiguredAndOwnerTested: true,
  afterTestDevelopPreviewFlags: {
    TELLOYA_TURNSTILE_ENABLED: false,
    ADMIN_TURNSTILE_ENABLED: false,
    CUSTOMER_TURNSTILE_ENABLED: false,
  },
  inboundAdmissionDevelopPreview: {
    TELLOYA_INBOUND_ADMISSION_ENABLED: true,
  },
  note: "DEV Turnstile flags returned to false after successful widget tests are intentional routine DEV testing configuration, not outstanding implementation defects. Production admission, Turnstile and provider settings remain separate release decisions.",
} as const

/**
 * Last canonical repository version known on Production, and the AWS
 * ApprovedMigrationHead. The independently verified Production ledger has one
 * extra production-specific row after this version; see VERIFIED_PRODUCTION.
 */
export const HISTORICAL_PRODUCTION_HEAD = {
  projectRef: "cxwwekdzkkjjbiyofrov",
  version: "20261014170000",
  name: "evidence_content_sha256_v1",
  independentlyQueriedThisReview: true,
} as const

/** Hosted schema_migrations row on Production that is not a repository file. */
export const PRODUCTION_SPECIFIC_LEDGER_ENTRY = {
  version: "20261017114946",
  name: "get_help_legacy_country_match_prod_v1",
  inRepositoryMigrationChain: false,
  purpose:
    "Production-only Get Help country-match statement. Preserve it. Do not replay it. Do not copy it into supabase/migrations. The DEV equivalent is 20261017113702_get_help_legacy_country_match_dev_v1, which must not be applied to Production.",
} as const

/**
 * Independently verified Production ledger on 2026-12-28. This module does not
 * connect to Production, apply migrations, or change environment variables.
 */
export const VERIFIED_PRODUCTION = {
  projectName: "ProfileRelaunch-prod",
  projectRef: "cxwwekdzkkjjbiyofrov",
  verifiedOn: "2026-12-28",
  recordedMigrationCount: 42,
  canonicalVersionCount: 41,
  latestMigration: PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  previousCanonicalMigration: HISTORICAL_PRODUCTION_HEAD,
  targetCanonicalDevHead: PUBLIC_TABLE_PRIVILEGE_HARDENING.version,
  awsApprovedMigrationHead: HISTORICAL_PRODUCTION_HEAD.version,
  independentlyQueriedThisReview: true,
} as const

export const CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT =
  "Canonical active Telloya DEV is profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam), independently verified on 2026-12-31, with 20270102160000 independently applied on 2027-01-02. All three Vercel develop Preview applications (telloya-marketing, profilerelaunch-admin, profilerelaunch-customer) point to it. profilerelaunch-dev (rmzozuiamjcclvtgutgd) is a legacy DEV project and is not the current target. The repository migration chain has 207 versions and ends at 20270102160000. appliedMigrationHead is 20270102160000. pendingMigrations() is empty. Hosted ledger is 208 entries / 207 applied. 20270102160000_customer_guard_subscription_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102160000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 208 entries comprising 207 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102131412 and aligned that single ledger row to canonical 20270102160000 without SQL replay. Merged file 63,165 bytes, SHA-256 4ee5b306bd482ef45407096285c143f96f03a957d78bfe9a1bdd9f3006d21e42, MD5 79314a05fe268ff3cd2dc24556370922. Git blob 6a310a466135b2436b717be6038c5da0b1d8eb1f. Independent hosted verification: exact body equality to reviewed SQL for all seven routines (public customer_portal_guard_command_v1, customer_guard_subscription_command_v1, customer_action_command_v1, guard_record_price_schedule_v1; private customer_guard_cached_current_v1, customer_guard_subscription_apply_v1, accept_guard_price_change_v1). All postgres-owned, empty search_path; public four SECURITY DEFINER and service_role EXECUTE only; private three invoker/no service_role EXECUTE; all seven no PUBLIC/anon/authenticated EXECUTE. Five read-only null-argument calls: portal NULL, OTP Guard and OTP action unavailable, schedule record invalid, cached helper unavailable, no provider fields. Whole-row counts and aggregate fingerprints pre/post identical for command receipts (11), provider operations (14), Guard subscriptions (0), Guard price offers (0), Guard recurring consents (0), payment attempts (1). Security advisor output did not mention any of the seven functions. No real provider calls, production access/write, authenticated hosted replay or E2E. Full-chain synthetic positive/negative coverage is CI evidence, not live Stripe or complete Gate B sign-off. Independently recorded: 111/111 STABLE invalid-session probes across 37 customer_portal functions (54 NULL + 6 exact unauthorized, 0 other responses; together with 51 earlier distinct probes). This is a precise record, not Gate B sign-off. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8307686466. Independently recorded invalid-session sweep: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8305440351. 20270102140000_customer_payment_retry_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102140000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 207 entries comprising 206 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102103934 and aligned that single ledger row to canonical 20270102140000 without SQL replay. Merged file 42,171 bytes, SHA-256 0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc, MD5 f32386e11a43fadb9784887439685446. Git blob 9b78ba7701791cb5a754613a5197cb504dd21ba8. Independent hosted verification: exact body equality to reviewed migration for all five routines (the three public portal RPCs, private payment apply and private cached-authority helper). All have empty search_path; public three SECURITY DEFINER and service_role execute only (no anon/authenticated execute); private two invoker/no anon/authenticated/service_role execute. Invalid-input reads refused (three public null results, helper unavailable). Payment command receipts 11, provider operations 14, attempts 1: counts and whole-row aggregate fingerprints unchanged pre/post. Security advisory output did not mention any of the five routines. No Stripe/provider calls, live authenticated replay, customer data modifications or Production access/write. Full-chain synthetic regression coverage remains repository evidence, not hosted E2E. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8304968176. 20270102120000_customer_evidence_begin_receipt_current_v1.sql is applied once to canonical DEV. Never replay 20270102120000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 206 entries comprising 205 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102010325 and aligned that single ledger row to canonical 20270102120000 without SQL replay. Merged file 27,874 bytes, SHA-256 2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33, MD5 2116e905dd63095ebeffaa9d8b43464d. Hosted function bodies match merged SQL: helper 5,528 characters MD5 0f0f17b12e3cda3805d608a45fd72ca8; customer_evidence_begin_v1 6,332 characters MD5 f2e7287c12ecbeff7546de89c652d0ee; customer_evidence_begin_v2 6,630 characters MD5 fcc93dddcb4f62a1d25c48d8a29c43d1; customer_portal_evidence_begin_v1 6,270 characters MD5 ca9468fc10bf7cf6954b290c6ccc442e. All postgres-owned, empty search_path; public wrappers SECURITY DEFINER, service_role EXECUTE true, PUBLIC/anon/authenticated false; private helper SECURITY INVOKER and PUBLIC/anon/authenticated/service_role EXECUTE false. Independently evaluated the actual private current-authority helper on 4 historical stale successful begin receipts: 4/4 refused, 0 success, 0 storage authority returned. Helper-level state-check verification, not live authenticated HTTP replay. Pre/post full-row aggregate fingerprints identical for receipts (8), versions (6), documents (6), requests (4), document events (35). Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8295337112. 20270101200000_monitoring_preserve_customer_identity_v1.sql is applied once to canonical DEV. Never replay 20270101200000. Do not apply it to Production. This overlay does not enable MONITORING_PERSISTENCE_ENABLED. Production MONITORING_PERSISTENCE_ENABLED is UNVERIFIED (27 visible Vercel names; hidden Production entries possible; secrets not read). Do not enable monitoring persistence. Independently verified on 2027-01-02: hosted ledger 205 entries comprising 204 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102000741 and aligned that single ledger row to canonical 20270101200000 without SQL replay. Merged file 15,669 bytes, SHA-256 9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8, MD5 6d1adf8bc9a08d969de8e75a0135a959. Hosted function body 10,474 characters, MD5 59251d878f2838db8ab92b5414788176. 20270101180000_sequence_function_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20270101180000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 204 entries comprising 203 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270101174016 and aligned that single ledger row to canonical 20270101180000 without SQL replay. 20261231230000_telloya_customer_email_copy_draft_v1.sql is applied once to canonical DEV. Never replay 20261231230000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 203 entries comprising 202 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. All seven new catalogue templates from that file were later approved in DEV via the admin settings UI; 13 earlier catalogue rows were unchanged. 20261231120000_telloya_enquiry_review_historical_access_v1.sql is applied once to canonical DEV. Never replay 20261231120000. Do not apply it to Production. 20261230120000_public_table_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20261230120000. Do not apply it to Production. Independently verified on 2026-12-31: hosted ledger 202 entries comprising 201 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. All 149 application tables retain RLS. Effective unnecessary TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges are zero for anon, authenticated and service_role. Legitimate service_role SELECT/INSERT/UPDATE/DELETE permissions are unchanged. 20261228140000_customer_portal_evidence_message_status_v1.sql is applied once to canonical DEV. Never replay 20261228140000. Do not apply it to Production. Never replay 20261228120000. Do not apply it to Production. Never replay 20261227160000. Never replay 20261227140000. Never replay 20261227120000. 20261226220000 and 20261226230000 are recorded as applied to hosted canonical DEV. Do not replay them. Do not apply them to Production. Do not replay 20261226200000. Do not apply 20261226200000 to Production. Historical: the hosted canonical DEV ledger has 203 entries: 202 applied repository versions plus DEV-only infrastructure 20261223232003 dev_only_mail_scheduler_extensions. Do not add that extra entry to the production migration chain. Do not replay any applied file. Do not replay 20261226180000. Do not apply 20261226180000 to Production. Independently verified Production ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov) on 2026-12-28 records 42 migrations. Latest is production-specific 20261017114946 get_help_legacy_country_match_prod_v1, which is not in the repository chain and must be preserved. Previous canonical is the authorised historical baseline 20261014170000 evidence_content_sha256_v1. This Batch 2B change does not apply Production migrations."

export const CANONICAL_DEV_MAIL_SCHEDULE_REQUIREMENT =
  "Automatic DEV customer-mail recovery is not a GitHub Actions schedule. The database function checks for eligible queued mail and returns without an HTTP call when the count is zero. Canonical DEV independently verified on 2026-12-25 has pg_cron and pg_net enabled, with active job dev-mail-dispatch-recovery on */5 * * * *. The last five recorded executions between 19:55 and 20:15 UTC on 25 December succeeded. Develop Preview records DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED=true, COMMUNICATIONS_SEND_ENABLED=true and JOB_PROVIDER_MODE=production. Successful cron execution does not prove delivery of every queued email. Queued communications present at apply time remain held in admin_private.dev_mail_legacy_hold. Newly generated eligible DEV mail uses the same pipeline as Production without a per-session activation row. Payment confirmations stay on the DEV payment-event worker. Production mail is unchanged and remains separately disabled."

export function hostedDevMailScheduleReady(): boolean {
  return (
    CANONICAL_DEV_MAIL_SCHEDULER.status === "Active"
    && CANONICAL_DEV_MAIL_SCHEDULER.pgCronEnabled
    && CANONICAL_DEV_MAIL_SCHEDULER.pgNetEnabled
    && CANONICAL_DEV_MAIL_SCHEDULER.jobName === "dev-mail-dispatch-recovery"
    && CANONICAL_DEV_MAIL_SCHEDULER.schedule === "*/5 * * * *"
  )
}
