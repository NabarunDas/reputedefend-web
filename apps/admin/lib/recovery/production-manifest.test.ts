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
  PRODUCTION_HISTORY_ENVIRONMENT,
  validateMigrationHistory,
} from "./history"
import { migrationChain, pendingMigrations } from "./manifest"
import {
  PRODUCTION_AUTOMATION_SAFEGUARDS,
  PRODUCTION_BACKUP_REQUIREMENTS,
  PRODUCTION_DEV_ONLY_VERSIONS,
  PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS,
  PRODUCTION_HAZARDS,
  PRODUCTION_POST_MIGRATION_CHECKS,
  PRODUCTION_PREFLIGHT,
  PRODUCTION_RECOVERY_STRATEGY,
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

describe("verified Production ledger", () => {
  it("records ProfileRelaunch-prod at 42 rows with the production-specific overlay", () => {
    expect(VERIFIED_PRODUCTION.projectName).toBe("ProfileRelaunch-prod")
    expect(VERIFIED_PRODUCTION.projectRef).toBe("cxwwekdzkkjjbiyofrov")
    expect(VERIFIED_PRODUCTION.recordedMigrationCount).toBe(42)
    expect(VERIFIED_PRODUCTION.canonicalVersionCount).toBe(41)
    expect(VERIFIED_PRODUCTION.latestMigration).toEqual(PRODUCTION_SPECIFIC_LEDGER_ENTRY)
    expect(VERIFIED_PRODUCTION.previousCanonicalMigration.version).toBe("20261014170000")
    expect(VERIFIED_PRODUCTION.targetCanonicalDevHead).toBe("20261228140000")
    expect(VERIFIED_PRODUCTION.independentlyQueriedThisReview).toBe(true)
    expect(HISTORICAL_PRODUCTION_HEAD.independentlyQueriedThisReview).toBe(true)
    expect(PRODUCTION_SPECIFIC_LEDGER_ENTRY.inRepositoryMigrationChain).toBe(false)
    expect(migrationChain.some(entry => entry.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version)).toBe(false)
    expect(migrationChain.some(entry => entry.version === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)).toBe(false)
  })

  it("accounts for every canonical version exactly once", () => {
    expect(alreadyOnProduction()).toHaveLength(41)
    expect(alreadyOnProduction().at(-1)?.version).toBe("20261014170000")
    expect(missingFromProduction()).toHaveLength(158)
    expect(classifiedCanonicalMigrations()).toHaveLength(199)
    expect(pendingMigrations()).toEqual([])
    const classified = classifiedCanonicalMigrations()
    expect(classified.filter(entry => entry.classification === "already_on_production")).toHaveLength(41)
    expect(classifiedBy("environment_specific").map(entry => entry.version)).toEqual([...PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS])
    expect(classifiedBy("dev_only").map(entry => entry.version)).toEqual([...PRODUCTION_DEV_ONLY_VERSIONS])
    expect(classified.every(entry => entry.authorisedToApply === false)).toBe(true)
    const missing = classified.filter(entry => entry.classification !== "already_on_production")
    expect(missing).toHaveLength(158)
    expect(
      missing.filter(entry =>
        entry.classification === "dev_only"
        || entry.classification === "environment_specific"
        || entry.classification === "manual_review"
        || entry.classification === "production_applicable"
      ),
    ).toHaveLength(158)
    const counts = productionClassificationCounts()
    expect(counts.already_on_production).toBe(41)
    expect(counts.environment_specific).toBe(1)
    expect(counts.dev_only).toBe(14)
    expect(counts.already_on_production + counts.environment_specific + counts.dev_only + counts.manual_review + counts.production_applicable).toBe(199)
    expect(PRODUCTION_NON_REPOSITORY_LEDGER.map(entry => entry.classification)).toEqual([
      "production_specific_preserved",
      "excluded_dev_infrastructure",
    ])
    expect(PRODUCTION_NON_REPOSITORY_LEDGER.every(entry => entry.authorisedToApply === false)).toBe(true)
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
