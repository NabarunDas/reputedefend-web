import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED } from "../jobs/payment-events"
import {
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import {
  environmentAllowsProductionSpecific,
  isAuthorisedProductionSpecificEntry,
  logicalName,
  mayApplyMigrations,
  PRODUCTION_HISTORY_ENVIRONMENT,
  validateMigrationHistory,
} from "./history"
import { migrationChain, pendingMigrations } from "./manifest"
import {
  PRODUCTION_AUTOMATION_SAFEGUARDS,
  PRODUCTION_BACKUP_REQUIREMENTS,
  PRODUCTION_DEPENDENCY_ORDER,
  PRODUCTION_DEV_ONLY_VERSIONS,
  PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS,
  PRODUCTION_HAZARDS,
  PRODUCTION_PINNED_CHECKSUMS,
  PRODUCTION_POST_MIGRATION_CHECKS,
  PRODUCTION_PREFLIGHT,
  PRODUCTION_PREREQUISITE_RESTATEMENTS,
  PRODUCTION_PREREQUISITE_VERSIONS,
  PRODUCTION_RECOVERED_BUSINESS_SCHEMA_VERSIONS,
  PRODUCTION_RECOVERY_STRATEGY,
  PRODUCTION_SQL_DEPENDENCIES,
  alreadyOnProduction,
  classifiedBy,
  classifiedCanonicalMigrations,
  expectedProductionRemote,
  productionClassificationCounts,
  PRODUCTION_NON_REPOSITORY_LEDGER,
  mayApplyProductionMigrations,
  missingFromProduction,
  validateProductionBaseline,
} from "./production-manifest"

const migrationsRoot = new URL("../../../../supabase/migrations/", import.meta.url)

describe("verified Production ledger", () => {
  it("records ProfileRelaunch-prod at 42 rows with the production-specific overlay", () => {
    expect(VERIFIED_PRODUCTION.projectName).toBe("ProfileRelaunch-prod")
    expect(VERIFIED_PRODUCTION.projectRef).toBe("cxwwekdzkkjjbiyofrov")
    expect(VERIFIED_PRODUCTION.recordedMigrationCount).toBe(42)
    expect(VERIFIED_PRODUCTION.canonicalVersionCount).toBe(41)
    expect(VERIFIED_PRODUCTION.latestMigration).toEqual(PRODUCTION_SPECIFIC_LEDGER_ENTRY)
    expect(VERIFIED_PRODUCTION.previousCanonicalMigration.version).toBe("20261014170000")
    expect(VERIFIED_PRODUCTION.targetCanonicalDevHead).toBe("20261230120000")
    expect(VERIFIED_PRODUCTION.independentlyQueriedThisReview).toBe(true)
    expect(HISTORICAL_PRODUCTION_HEAD.independentlyQueriedThisReview).toBe(true)
    expect(PRODUCTION_SPECIFIC_LEDGER_ENTRY.inRepositoryMigrationChain).toBe(false)
    expect(migrationChain.some(entry => entry.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version)).toBe(false)
    expect(migrationChain.some(entry => entry.version === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)).toBe(false)
  })

  it("accounts for every canonical version exactly once", () => {
    expect(alreadyOnProduction()).toHaveLength(41)
    expect(alreadyOnProduction().at(-1)?.version).toBe("20261014170000")
    expect(missingFromProduction()).toHaveLength(166)
    expect(classifiedCanonicalMigrations()).toHaveLength(207)
    expect(pendingMigrations().map(entry => entry.version)).toEqual(["20270102160000"])
    const classified = classifiedCanonicalMigrations()
    expect(classified.filter(entry => entry.classification === "already_on_production")).toHaveLength(41)
    expect(classifiedBy("environment_specific").map(entry => entry.version)).toEqual([...PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS])
    expect(classifiedBy("prerequisite_restatement").map(entry => entry.version)).toEqual([...PRODUCTION_PREREQUISITE_VERSIONS])
    expect(classifiedBy("recovered_business_schema").map(entry => entry.version)).toEqual([...PRODUCTION_RECOVERED_BUSINESS_SCHEMA_VERSIONS])
    expect(classifiedBy("dev_only").map(entry => entry.version)).toEqual([...PRODUCTION_DEV_ONLY_VERSIONS])
    expect(classified.every(entry => entry.authorisedToApply === false)).toBe(true)
    const missing = classified.filter(entry => entry.classification !== "already_on_production")
    expect(missing).toHaveLength(166)
    expect(
      missing.filter(entry =>
        entry.classification === "dev_only"
        || entry.classification === "environment_specific"
        || entry.classification === "prerequisite_restatement"
        || entry.classification === "recovered_business_schema"
        || entry.classification === "manual_review"
        || entry.classification === "production_applicable"
      ),
    ).toHaveLength(166)
    const counts = productionClassificationCounts()
    expect(counts.already_on_production).toBe(41)
    expect(counts.environment_specific).toBe(1)
    expect(counts.prerequisite_restatement).toBe(4)
    expect(counts.recovered_business_schema).toBe(4)
    expect(counts.dev_only).toBe(8)
    expect(
      counts.already_on_production
      + counts.environment_specific
      + counts.prerequisite_restatement
      + counts.recovered_business_schema
      + counts.dev_only
      + counts.manual_review
      + counts.production_applicable,
    ).toBe(207)
    expect(PRODUCTION_NON_REPOSITORY_LEDGER.map(entry => entry.classification)).toEqual([
      "production_specific_preserved",
      "excluded_dev_infrastructure",
    ])
    expect(PRODUCTION_NON_REPOSITORY_LEDGER.every(entry => entry.authorisedToApply === false)).toBe(true)
    const historicalReview = classified.find(entry => entry.version === "20261231120000")
    expect(historicalReview?.classification).toBe("production_applicable")
    const sequenceHardening = classified.find(entry => entry.version === "20270101180000")
    expect(sequenceHardening?.classification).toBe("production_applicable")
    expect(sequenceHardening?.containsDataChange).toBe(false)
    expect(sequenceHardening?.authorisedToApply).toBe(false)
    const monitoringIdentity = classified.find(entry => entry.version === "20270101200000")
    expect(monitoringIdentity?.classification).toBe("production_applicable")
    expect(monitoringIdentity?.containsDataChange).toBe(false)
    expect(monitoringIdentity?.authorisedToApply).toBe(false)
    expect(monitoringIdentity?.filename).toBe("20270101200000_monitoring_preserve_customer_identity_v1.sql")
    const evidenceReceipt = classified.find(entry => entry.version === "20270102120000")
    expect(evidenceReceipt?.classification).toBe("production_applicable")
    expect(evidenceReceipt?.containsDataChange).toBe(false)
    expect(evidenceReceipt?.authorisedToApply).toBe(false)
    expect(evidenceReceipt?.filename).toBe("20270102120000_customer_evidence_begin_receipt_current_v1.sql")
    const paymentRetry = classified.find(entry => entry.version === "20270102140000")
    expect(paymentRetry?.classification).toBe("production_applicable")
    expect(paymentRetry?.containsDataChange).toBe(false)
    expect(paymentRetry?.authorisedToApply).toBe(false)
    expect(paymentRetry?.filename).toBe("20270102140000_customer_payment_retry_authority_current_v1.sql")
    const guardAuthority = classified.find(entry => entry.version === "20270102160000")
    expect(guardAuthority?.classification).toBe("production_applicable")
    expect(guardAuthority?.containsDataChange).toBe(false)
    expect(guardAuthority?.authorisedToApply).toBe(false)
    expect(guardAuthority?.filename).toBe("20270102160000_customer_guard_subscription_authority_current_v1.sql")
    expect(historicalReview?.authorisedToApply).toBe(false)
    const copyDraft = classified.find(entry => entry.version === "20261231230000")
    expect(copyDraft?.classification).toBe("manual_review")
    expect(copyDraft?.containsDataChange).toBe(true)
    expect(copyDraft?.authorisedToApply).toBe(false)
    expect(copyDraft?.reason).toContain("Unreviewed DML")
  })

  it("does not treat the DEV country-match file as production-applicable", () => {
    const country = classifiedCanonicalMigrations().find(entry => entry.version === "20261017113702")
    expect(country?.classification).toBe("environment_specific")
    expect(country?.filename).toBe("20261017113702_get_help_legacy_country_match_dev_v1.sql")
  })

  it("keeps later intake replacement on manual review because Production already has country-match", () => {
    const intake = classifiedCanonicalMigrations().find(entry => entry.version === "20261227160000")
    expect(intake?.classification).toBe("manual_review")
    expect(intake?.reason).toContain("create_case_intake_v1")
  })

  it("reconciles the four overlay-blocked commercial prerequisites instead of skipping them", () => {
    const classified = classifiedCanonicalMigrations()
    for (const restatement of PRODUCTION_PREREQUISITE_RESTATEMENTS) {
      const entry = classified.find(item => item.version === restatement.sourceVersion)
      expect(entry?.classification).toBe("prerequisite_restatement")
      expect(entry?.blockedByLedgerOrder).toBe(true)
      expect(entry?.replacement).toBe("restate_after_overlay")
      expect(entry?.reservedReplacementVersion).toBe(restatement.reservedReplacementVersion)
      expect(entry?.authorisedToApply).toBe(false)
      expect(entry?.reason).toContain("Restate after the overlay")
      expect(restatement.reservedReplacementVersion > PRODUCTION_SPECIFIC_LEDGER_ENTRY.version).toBe(true)
    }
    const com13a = classified.find(entry => entry.version === "20261014234000")
    expect(com13a?.containsDataChange).toBe(true)
    expect(com13a?.classification).not.toBe("manual_review")
    expect(com13a?.classification).not.toBe("dev_only")
    const gate = classified.find(entry => entry.version === "20261015013000")
    expect(gate?.dependsOn).toEqual(["20261014234000"])
    expect(PRODUCTION_DEPENDENCY_ORDER[1]).toContain("20261014234000")
    expect(PRODUCTION_DEPENDENCY_ORDER[2]).toContain("20261015013000")
    expect(PRODUCTION_DEPENDENCY_ORDER[3]).toContain("20261015140000")
    expect(PRODUCTION_DEPENDENCY_ORDER[4]).toContain("20261015153000")
  })

  it("reclassifies recovered business-function SQL from object dependencies, not filenames", () => {
    const assessment = classifiedCanonicalMigrations().find(entry => entry.version === "20261019163645")
    expect(assessment?.filename).toContain("_dev_")
    expect(assessment?.classification).toBe("recovered_business_schema")
    expect(assessment?.replacement).toBe("apply_original_sql")
    expect(assessment?.blockedByLedgerOrder).toBe(false)
    expect(assessment?.containsDataChange).toBe(false)
    expect(assessment?.reason).toContain("public.case_assessments")

    const guided = classifiedCanonicalMigrations().find(entry => entry.version === "20261030130000")
    expect(guided?.classification).toBe("production_applicable")
    expect(guided?.dependsOn).toEqual(["20261019163645"])
    expect(guided?.reason).toContain("public.case_assessments")

    const reconcile = classifiedCanonicalMigrations().find(entry => entry.version === "20261024233701")
    expect(reconcile?.dependsOn).toEqual(["20261019163645"])

    const journey02 = classifiedCanonicalMigrations().find(entry => entry.version === "20261016175917")
    expect(journey02?.classification).toBe("recovered_business_schema")
    expect(journey02?.blockedByLedgerOrder).toBe(true)
    expect(journey02?.replacement).toBe("restate_after_overlay")

    expect(PRODUCTION_DEV_ONLY_VERSIONS).not.toContain("20261019163645")
    expect(PRODUCTION_SQL_DEPENDENCIES.find(item => item.version === "20261030130000")?.objects).toEqual(["public.case_assessments"])
  })

  it("pins SHA-256 checksums of the prerequisite and dependent SQL files", () => {
    for (const [version, sha256] of Object.entries(PRODUCTION_PINNED_CHECKSUMS)) {
      const entry = migrationChain.find(item => item.version === version)
      expect(entry, version).toBeDefined()
      const sql = readFileSync(new URL(entry!.filename, migrationsRoot))
      expect(createHash("sha256").update(sql).digest("hex")).toBe(sha256)
    }
    for (const restatement of PRODUCTION_PREREQUISITE_RESTATEMENTS) {
      expect(PRODUCTION_PINNED_CHECKSUMS[restatement.sourceVersion]).toBe(restatement.sha256)
    }
  })
})

describe("Production baseline validator", () => {
  it("accepts the independently verified 42-row transcription and still refuses to apply", () => {
    const remote = expectedProductionRemote()
    expect(remote).toHaveLength(42)
    expect(remote.at(-1)).toEqual({
      version: "20261017114946",
      name: "get_help_legacy_country_match_prod_v1",
    })
    expect(remote.at(-2)).toEqual({
      version: "20261014170000",
      name: "evidence_content_sha256_v1",
    })
    const result = validateProductionBaseline({
      remote,
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
    })
    expect(result.status).toBe("clean")
    expect(mayApplyProductionMigrations(result)).toBe(false)
  })

  it("rejects the DEV-only infrastructure row and any apply candidate", () => {
    const remote = [
      ...expectedProductionRemote(),
      { version: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version, name: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name },
    ]
    const result = validateProductionBaseline({
      remote,
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
      candidates: ["20261017113702_get_help_legacy_country_match_dev_v1.sql"],
    })
    expect(result.status).toBe("diverged")
    expect(result.findings.map(finding => finding.code)).toEqual(expect.arrayContaining([
      "row_count_mismatch",
      "forbidden_dev_infrastructure",
      "unexpected_remote_version",
      "apply_not_authorised",
    ]))
    expect(mayApplyProductionMigrations(result)).toBe(false)
  })

  it("does not grant Production validation to canonical DEV", () => {
    const result = validateProductionBaseline({
      remote: expectedProductionRemote(),
      environment: { kind: "canonical_dev", projectRef: "zxrpyhqjlkkyjphctiam" },
    })
    expect(result.status).toBe("blocked")
    expect(result.findings[0]?.code).toBe("wrong_environment")
  })
})

describe("history validator Production-specific exception", () => {
  it("recognises the Production overlay only on Production and refuses a replay candidate", () => {
    expect(environmentAllowsProductionSpecific(PRODUCTION_HISTORY_ENVIRONMENT)).toBe(true)
    expect(isAuthorisedProductionSpecificEntry({
      version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
      name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    })).toBe(true)
    const fullDevRemote = migrationChain.map(entry => ({
      version: entry.version,
      name: logicalName(entry.filename),
    }))
    const withOverlay = [
      ...fullDevRemote,
      { version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version, name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name },
    ]
    const production = validateMigrationHistory({
      repoFilenames: migrationChain.map(entry => entry.filename),
      remote: withOverlay,
      environment: PRODUCTION_HISTORY_ENVIRONMENT,
    })
    expect(production.findings.some(finding =>
      finding.code === "remote_not_in_repo"
      && finding.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version
    )).toBe(false)
    expect(production.findings.some(finding => finding.code === "production_apply_not_authorised")).toBe(true)
    expect(production.status).toBe("diverged")
    expect(mayApplyMigrations(production)).toBe(false)

    const onDev = validateMigrationHistory({
      repoFilenames: migrationChain.map(entry => entry.filename),
      remote: withOverlay,
      environment: { kind: "canonical_dev", projectRef: "zxrpyhqjlkkyjphctiam" },
    })
    expect(onDev.findings.some(finding =>
      finding.code === "remote_not_in_repo"
      && finding.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version
    )).toBe(true)

    const replay = validateMigrationHistory({
      repoFilenames: migrationChain.map(entry => entry.filename),
      remote: fullDevRemote,
      candidates: [`${PRODUCTION_SPECIFIC_LEDGER_ENTRY.version}_${PRODUCTION_SPECIFIC_LEDGER_ENTRY.name}.sql`],
    })
    expect(replay.findings.some(finding => finding.code === "replay_of_applied_migration")).toBe(true)
  })
})

describe("Batch 2B safeguards", () => {
  it("keeps billing, payment scheduling, outbound email, and other automation disabled", () => {
    expect(PRODUCTION_AUTOMATION_SAFEGUARDS).toEqual({
      billingDisabled: true,
      paymentSchedulingDisabled: true,
      outboundEmailDisabled: true,
      otherAutomationDisabled: true,
      thisChangeAppliesMigrations: false,
      thisChangeChangesProductionEnv: false,
      thisChangeActivatesServices: false,
      thisChangeMergesToMain: false,
    })
    expect(PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED).toBe(false)
    expect(PRODUCTION_PREFLIGHT.authorisedToApply).toBe(false)
    expect(PRODUCTION_BACKUP_REQUIREMENTS.currentAwsHeadOmitsProductionSpecificRow).toBe(true)
    expect(PRODUCTION_RECOVERY_STRATEGY.preserveProductionSpecificRow).toBe("20261017114946")
    expect(PRODUCTION_RECOVERY_STRATEGY.excludeDevInfrastructure).toBe("20261223232003")
    expect(PRODUCTION_POST_MIGRATION_CHECKS.length).toBeGreaterThanOrEqual(6)
    expect(PRODUCTION_HAZARDS.map(hazard => hazard.kind).sort()).toEqual([
      "destructive_operation",
      "environment_specific_data",
      "migration_conflict",
      "ordering_dependency",
    ])
  })
})
