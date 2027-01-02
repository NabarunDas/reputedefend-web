import { readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { assessDevMailSchedule, observeDevMailWorkflow } from "../jobs/dev-mail-schedule"
import { item, adminAccessBlockers, activationBlockers } from "../release/readiness"
import {
  CANONICAL_DEV_HISTORY_ENVIRONMENT,
  logicalName,
  mayApplyMigrations,
  validateMigrationHistory,
} from "./history"
import {
  appliedMigrationHead,
  findMigration,
  manifestFilenames,
  migrationChain,
  migrationHead,
  pendingMigrations,
} from "./manifest"
import {
  CANONICAL_DEV,
  CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT,
  CANONICAL_DEV_LEDGER,
  CANONICAL_DEV_MAIL_SCHEDULER,
  CANONICAL_DEV_MAIL_SCHEDULE_REQUIREMENT,
  CANONICAL_DEV_TURNSTILE,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  hostedDevMailScheduleReady,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
  USAGE_SECONDS_METERING,
  RECOVERY_EMAIL_ORIGIN,
  MANAGED_QUOTE_OFFER_SNAPSHOT,
  CUSTOMER_PORTAL_EVIDENCE_MESSAGE_STATUS,
  PUBLIC_TABLE_PRIVILEGE_HARDENING,
  TELLOYA_ENQUIRY_REVIEW_HISTORICAL_ACCESS,
  TELLOYA_CUSTOMER_EMAIL_COPY_DRAFT,
  SEQUENCE_FUNCTION_PRIVILEGE_HARDENING,
  MONITORING_PRESERVE_CUSTOMER_IDENTITY,
  CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT,
  CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT,
  CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT,
  CANONICAL_DEV_PAYMENT_RETRY_APPLY_EVIDENCE,
  CANONICAL_DEV_INVALID_SESSION_SWEEP_EVIDENCE,
  CANONICAL_DEV_GUARD_SUBSCRIPTION_AUTHORITY_APPLY_EVIDENCE,
  CANONICAL_DEV_EVIDENCE_RECEIPT_APPLY_EVIDENCE,
  CANONICAL_DEV_MONITORING_IDENTITY_APPLY_EVIDENCE,
  CANONICAL_DEV_G_B09_SEQUENCE_HARDENING_APPLY_EVIDENCE,
  CANONICAL_DEV_G_B15_APPLY_EVIDENCE,
  CANONICAL_DEV_USAGE_SECONDS_EVIDENCE,
} from "./canonical-dev"

const repositoryFilenames = readdirSync(new URL("../../../../supabase/migrations/", import.meta.url))
  .filter(name => name.endsWith(".sql"))
  .sort()

describe("canonical DEV identification", () => {
  it("names profilerelaunch-clean-dev as the active target of the three develop Preview apps", () => {
    expect(CANONICAL_DEV.projectName).toBe("profilerelaunch-clean-dev")
    expect(CANONICAL_DEV.projectRef).toBe("zxrpyhqjlkkyjphctiam")
    expect([...CANONICAL_DEV.vercelDevelopPreviewApps]).toEqual([
      "telloya-marketing",
      "profilerelaunch-admin",
      "profilerelaunch-customer",
    ])
    expect(LEGACY_DEV.projectRef).toBe("rmzozuiamjcclvtgutgd")
    expect(LEGACY_DEV.note).toContain("Not the current target")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain(CANONICAL_DEV.projectRef)
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain(LEGACY_DEV.projectRef)
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("legacy DEV project")
  })
})

describe("canonical DEV ledger reconciliation", () => {
  it("accounts for every repository migration version and keeps the extra hosted entry out of the chain", () => {
    expect(repositoryFilenames).toHaveLength(CANONICAL_DEV_LEDGER.repositoryCanonicalVersionCount)
    expect(migrationChain).toHaveLength(CANONICAL_DEV_LEDGER.repositoryCanonicalVersionCount)
    expect(migrationChain.map(entry => entry.filename)).toEqual(repositoryFilenames)
    expect(migrationChain.filter(entry => entry.appliedToDev)).toHaveLength(CANONICAL_DEV_LEDGER.appliedCanonicalVersionCount)
    expect(pendingMigrations().map(entry => entry.version)).toEqual([...CANONICAL_DEV_LEDGER.pendingVersions])
    expect(appliedMigrationHead.version).toBe(CANONICAL_DEV_LEDGER.latestAppliedVersion)
    expect(migrationHead.version).toBe(CANONICAL_DEV_LEDGER.latestCanonicalVersion)
    expect(migrationHead.version).toBe(CANONICAL_DEV_LEDGER.latestRepositoryVersion)
    expect(migrationHead.appliedToDev).toBe(true)
    expect(appliedMigrationHead.appliedToDev).toBe(true)
    expect(CANONICAL_DEV_LEDGER.hostedEntryCount).toBe(
      CANONICAL_DEV_LEDGER.appliedCanonicalVersionCount + 1,
    )
    expect(DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.inRepositoryMigrationChain).toBe(false)
    expect(findMigration(`${DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version}_dev_only_mail_scheduler_extensions.sql`)).toBeNull()
    expect(migrationChain.some(entry => entry.version === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)).toBe(false)
    const canonicalRemote = [
      ...migrationChain.filter(entry => entry.appliedToDev).map(entry => ({ version: entry.version, name: logicalName(entry.filename) })),
      { version: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version, name: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name },
    ].sort((left, right) => left.version.localeCompare(right.version))
    const canonicalHistory = validateMigrationHistory({
      repoFilenames: manifestFilenames(),
      remote: canonicalRemote,
      environment: CANONICAL_DEV_HISTORY_ENVIRONMENT,
    })
    expect(canonicalRemote).toHaveLength(208)
    expect(canonicalHistory.status).toBe("clean")
    expect(mayApplyMigrations(canonicalHistory)).toBe(true)
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("pendingMigrations() is empty")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261228140000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261227160000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261227140000_profilerelaunch_experience_v1.sql and")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("appliedMigrationHead is 20270102160000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("hosted canonical DEV ledger has 203 entries")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261227160000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261227140000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261227120000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261226200000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261226180000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261226010000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).not.toContain("pendingMigrations() contains 20261224200000")
    expect(USAGE_SECONDS_METERING.version).toBe("20261226010000")
    expect(CANONICAL_DEV_LEDGER.pendingVersions).toEqual([])
    expect(CANONICAL_DEV_LEDGER.hostedEntryCount).toBe(208)
    expect(CANONICAL_DEV_LEDGER.appliedCanonicalVersionCount).toBe(207)
    expect(CANONICAL_DEV_LEDGER.repositoryCanonicalVersionCount).toBe(207)
    expect(CANONICAL_DEV_LEDGER.latestAppliedVersion).toBe("20270102160000")
    expect(CANONICAL_DEV_LEDGER.latestRepositoryVersion).toBe("20270102160000")
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(USAGE_SECONDS_METERING.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(RECOVERY_EMAIL_ORIGIN.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(MANAGED_QUOTE_OFFER_SNAPSHOT.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(CUSTOMER_PORTAL_EVIDENCE_MESSAGE_STATUS.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(PUBLIC_TABLE_PRIVILEGE_HARDENING.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(TELLOYA_ENQUIRY_REVIEW_HISTORICAL_ACCESS.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(TELLOYA_CUSTOMER_EMAIL_COPY_DRAFT.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(MONITORING_PRESERVE_CUSTOMER_IDENTITY.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.version)
    expect(CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions).toContain(CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version)
    expect(MONITORING_PRESERVE_CUSTOMER_IDENTITY.version).toBe("20270101200000")
    expect(findMigration(MONITORING_PRESERVE_CUSTOMER_IDENTITY.filename)?.appliedToDev).toBe(true)
    expect(CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.version).toBe("20270102120000")
    expect(findMigration(CUSTOMER_EVIDENCE_BEGIN_RECEIPT_CURRENT.filename)?.appliedToDev).toBe(true)
    expect(CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.version).toBe("20270102140000")
    expect(findMigration(CUSTOMER_PAYMENT_RETRY_AUTHORITY_CURRENT.filename)?.appliedToDev).toBe(true)
    expect(CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.version).toBe("20270102160000")
    expect(findMigration(CUSTOMER_GUARD_SUBSCRIPTION_AUTHORITY_CURRENT.filename)?.appliedToDev).toBe(true)
    expect(CANONICAL_DEV_INVALID_SESSION_SWEEP_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_GUARD_SUBSCRIPTION_AUTHORITY_APPLY_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Production MONITORING_PERSISTENCE_ENABLED is UNVERIFIED")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20270102160000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20270102140000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("111/111 STABLE")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("not Gate B sign-off")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20270102120000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20270101200000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261231120000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Never replay 20261230120000")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("All 149 application tables retain RLS")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Effective unnecessary TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges are zero")
    expect(CANONICAL_DEV_PAYMENT_RETRY_APPLY_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_EVIDENCE_RECEIPT_APPLY_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_MONITORING_IDENTITY_APPLY_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_G_B09_SEQUENCE_HARDENING_APPLY_EVIDENCE).toEqual({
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
    })
    expect(CANONICAL_DEV_G_B15_APPLY_EVIDENCE).toEqual({
      verifiedOn: "2026-12-31",
      overlay: PUBLIC_TABLE_PRIVILEGE_HARDENING.filename,
      hostedEntryCount: 201,
      appliedCanonicalVersionCount: 200,
      existingDevOnlyInfrastructureEntry: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
      applicationTableCount: 149,
      rlsEnabledOnAllApplicationTables: true,
      dataApiRoles: ["anon", "authenticated", "service_role"],
      effectiveUnnecessaryPrivileges: 0,
      serviceRoleDmlUnchanged: true,
      neverReplay: true,
      productionUnchanged: true,
    })
    for (const version of CANONICAL_DEV_LEDGER.independentlyAppliedCanonicalVersions) {
      expect(findMigration(migrationChain.find(entry => entry.version === version)!.filename)?.appliedToDev).toBe(true)
    }
  })

  it("records the extra hosted ledger entry as DEV-only infrastructure provenance", () => {
    expect(DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY).toEqual({
      version: "20261223232003",
      name: "dev_only_mail_scheduler_extensions",
      inRepositoryMigrationChain: false,
      statements: [
        "create extension if not exists pg_cron with schema pg_catalog;",
        "create extension if not exists pg_net with schema extensions;",
      ],
      purpose: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.purpose,
    })
    expect(DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.purpose).toContain("Not in supabase/migrations")
    expect(DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.purpose).toContain("Not part of the production migration chain")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("20261223232003")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Do not add that extra entry to the production migration chain")
  })

  it("keeps Production evidence separate from the canonical DEV ledger", () => {
    expect(HISTORICAL_PRODUCTION_HEAD.projectRef).toBe("cxwwekdzkkjjbiyofrov")
    expect(HISTORICAL_PRODUCTION_HEAD.version).toBe("20261014170000")
    expect(HISTORICAL_PRODUCTION_HEAD.name).toBe("evidence_content_sha256_v1")
    expect(HISTORICAL_PRODUCTION_HEAD.independentlyQueriedThisReview).toBe(true)
    expect(VERIFIED_PRODUCTION.recordedMigrationCount).toBe(42)
    expect(VERIFIED_PRODUCTION.latestMigration).toEqual(PRODUCTION_SPECIFIC_LEDGER_ENTRY)
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("Independently verified Production ProfileRelaunch-prod")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("42 migrations")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("20261017114946 get_help_legacy_country_match_prod_v1")
    expect(CANONICAL_DEV_APPLIED_HEAD_REQUIREMENT).toContain("This Batch 2B change does not apply Production migrations.")
    expect(item("supabase.applied-head")?.verification).toContain("42 rows")
    expect(item("supabase.applied-head")?.verification).toContain("20261017114946 get_help_legacy_country_match_prod_v1")
    expect(item("supabase.applied-head")?.stopCondition).toContain("authorised historical baseline 20261014170000")
    expect(item("supabase.applied-head")?.stopCondition).toContain("20261017114946")
    expect(item("supabase.applied-head")?.evidence).toContain("provenance, not the active gate")
    expect(item("supabase.applied-head")?.evidence).toContain("42 migrations")
  })
})

describe("canonical DEV usage seconds evidence", () => {
  it("records independently verified remaining-seconds calculations without inventing leftover seconds", () => {
    expect(CANONICAL_DEV_USAGE_SECONDS_EVIDENCE.verifiedOn).toBe("2026-12-25")
    expect([...CANONICAL_DEV_USAGE_SECONDS_EVIDENCE.observations]).toEqual([
      { surface: "ai_receptionist", usedSeconds: 100, remainingSeconds: 7100 },
      { surface: "ai_receptionist", usedSeconds: 181, remainingSeconds: 7019 },
      { surface: "managed_routing", usedSeconds: 15, remainingSeconds: 59985 },
    ])
    for (const observation of CANONICAL_DEV_USAGE_SECONDS_EVIDENCE.observations) {
      expect(observation.usedSeconds + observation.remainingSeconds).toBe(
        observation.surface === "managed_routing" ? 60000 : 7200,
      )
    }
  })
})

describe("canonical DEV mail scheduler", () => {
  it("records the independently verified hosted job without treating GitHub cron as the recovery path", () => {
    expect(hostedDevMailScheduleReady()).toBe(true)
    expect(CANONICAL_DEV_MAIL_SCHEDULER.jobName).toBe("dev-mail-dispatch-recovery")
    expect(CANONICAL_DEV_MAIL_SCHEDULER.schedule).toBe("*/5 * * * *")
    expect(CANONICAL_DEV_MAIL_SCHEDULER.status).toBe("Active")
    expect(CANONICAL_DEV_MAIL_SCHEDULER.pgCronEnabled).toBe(true)
    expect(CANONICAL_DEV_MAIL_SCHEDULER.pgNetEnabled).toBe(true)
    expect(CANONICAL_DEV_MAIL_SCHEDULER.caveat).toContain("does not prove delivery")
    expect(CANONICAL_DEV_MAIL_SCHEDULER.doNotRecreateOrReschedule).toBe(true)
    expect(item("email.dev-mail-schedule")?.status).toBe("READY")
    expect(item("email.dev-mail-schedule")?.requirement).toBe(CANONICAL_DEV_MAIL_SCHEDULE_REQUIREMENT)
    expect(item("email.dev-mail-schedule")?.requirement).toContain("not a GitHub Actions schedule")
    expect(item("email.dev-mail-schedule")?.evidence).toContain("not_needed")
    expect(item("email.dev-mail-schedule")?.evidence).toContain("assessDevMailSchedule()")
    expect(item("email.dev-mail-schedule")?.requiredBeforeActivationOf).toEqual([])
    expect(assessDevMailSchedule(observeDevMailWorkflow("on:\n  workflow_dispatch:\n", { defaultBranch: "main", onDefaultBranch: true }))).toEqual({
      scheduled: false,
      reason: "database_recovery",
    })
  })
})

describe("canonical DEV telephony and Turnstile are not implementation defects", () => {
  it("records routine DEV testing configuration separately from production release decisions", () => {
    expect(CANONICAL_DEV_TURNSTILE.widgetsConfiguredAndOwnerTested).toBe(true)
    expect(CANONICAL_DEV_TURNSTILE.afterTestDevelopPreviewFlags).toEqual({
      TELLOYA_TURNSTILE_ENABLED: false,
      ADMIN_TURNSTILE_ENABLED: false,
      CUSTOMER_TURNSTILE_ENABLED: false,
    })
    expect(CANONICAL_DEV_TURNSTILE.inboundAdmissionDevelopPreview.TELLOYA_INBOUND_ADMISSION_ENABLED).toBe(true)
    expect(CANONICAL_DEV_TURNSTILE.note).toContain("not outstanding implementation defects")
    expect(CANONICAL_DEV_TURNSTILE.note).toContain("separate release decisions")
  })
})

describe("production release controls stay fail-closed", () => {
  it("does not weaken Admin production access blockers or capability activation gates", () => {
    expect(adminAccessBlockers().map(entry => entry.id).sort()).toEqual([
      "email.auth-otp",
      "vercel.admin-project-and-domain",
      "vercel.environment-contract",
    ])
    expect(item("stripe.commercial-decisions")?.status).toBe("BLOCKED")
    expect(item("guard.operating-decisions")?.status).toBe("BLOCKED")
    expect(item("supabase.recovery-rehearsal")?.status).toBe("ACTION_REQUIRED")
    expect(activationBlockers("outgoing_mail").map(entry => entry.id)).not.toContain("email.dev-mail-schedule")
    expect(item("email.dev-mail-schedule")?.requiredBeforeAdminProductionAccess).toBe(false)
    expect(item("supabase.applied-head")?.stopCondition).toContain("Never replay an applied migration")
  })
})
