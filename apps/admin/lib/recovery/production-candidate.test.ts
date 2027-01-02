import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  CANONICAL_DEV,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import { migrationSql } from "./harness"
import { logicalName } from "./history"
import { migrationChain } from "./manifest"
import {
  PRODUCTION_PINNED_CHECKSUMS,
  PRODUCTION_PREREQUISITE_RESTATEMENTS,
  alreadyOnProduction,
  classifiedBy,
  expectedProductionRemote,
  mayApplyProductionMigrations,
} from "./production-manifest"
import {
  DELETED_RESTORE_PROJECT_REF,
  FORBIDDEN_CANDIDATE_PROJECT_REFS,
  PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA,
  PRODUCTION_CANDIDATE_COMPLETENESS,
  PRODUCTION_RESTATED_SQL_SHA256,
  PRODUCTION_RECOVERED_RESTATEMENTS,
  UNAPPROVED_RESTORE_PROJECT_REF,
  candidateCounts,
  candidateSql,
  expectedCandidateRemote,
  mayApplyProductionCandidate,
  productionCandidateApplySteps,
  productionCandidateDigest,
  productionCandidateSteps,
  productionCandidateWithheldSteps,
  rehearseProductionCandidate,
} from "./production-candidate"
import { PRODUCTION_CANDIDATE_REVIEWED_DML as DML } from "./production-candidate-dml"

describe("Production release candidate", () => {
  it("is pinned to the develop SHA this package was prepared against", () => {
    expect(PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA).toBe("cf6353d3a54b714b2e33de456fe4452b1a068632")
    expect(VERIFIED_PRODUCTION.recordedMigrationCount).toBe(42)
    expect(VERIFIED_PRODUCTION.latestMigration.version).toBe("20261017114946")
    expect(VERIFIED_PRODUCTION.previousCanonicalMigration.version).toBe("20261014170000")
    expect(PRODUCTION_CANDIDATE_COMPLETENESS.overlayHostedByteIdentityVerified).toBe(false)
    expect(PRODUCTION_CANDIDATE_COMPLETENESS.hostedApplyAuthorised).toBe(false)
    expect(PRODUCTION_CANDIDATE_COMPLETENESS.hostedRestoreTargetApproved).toBe(false)
    expect(PRODUCTION_CANDIDATE_COMPLETENESS.protectedRehearsalNonEmptyDataValidated).toBe(false)
  })

  it("preserves the overlay and excludes DEV-only infrastructure", () => {
    const steps = productionCandidateSteps()
    expect(steps[0]).toMatchObject({
      action: "preserve_overlay",
      sourceVersion: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
      authorisedToApply: false,
    })
    expect(steps.some(step => step.sourceVersion === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version && step.action === "exclude")).toBe(true)
    expect(productionCandidateApplySteps().some(step => step.sourceVersion === "20261017113702")).toBe(false)
    expect(productionCandidateApplySteps().some(step => step.sourceVersion === "20261223232003")).toBe(false)
  })

  it("restates overlay-blocked prerequisites and recovered schema after the overlay", () => {
    const apply = productionCandidateApplySteps()
    const reserved = apply.filter(step => step.action === "restate_after_overlay").map(step => step.reservedVersion)
    expect(reserved).toEqual([
      "20261017120000",
      "20261017120100",
      "20261017120200",
      "20261017120300",
      "20261017120400",
      "20261017120500",
    ])
    for (const version of reserved) {
      expect(version! > PRODUCTION_SPECIFIC_LEDGER_ENTRY.version).toBe(true)
      expect(migrationChain.some(entry => entry.version === version)).toBe(false)
    }
    expect(PRODUCTION_PREREQUISITE_RESTATEMENTS.map(item => item.reservedReplacementVersion)).toEqual(reserved.slice(0, 4))
    expect(PRODUCTION_RECOVERED_RESTATEMENTS.map(item => item.reservedReplacementVersion)).toEqual(reserved.slice(4))
  })

  it("keeps pinned source checksums for every restatement", () => {
    for (const item of [...PRODUCTION_PREREQUISITE_RESTATEMENTS, ...PRODUCTION_RECOVERED_RESTATEMENTS]) {
      const sql = migrationSql(item.sourceFilename)
      expect(createHash("sha256").update(sql, "utf8").digest("hex")).toBe(item.sha256)
      expect(PRODUCTION_PINNED_CHECKSUMS[item.sourceVersion as keyof typeof PRODUCTION_PINNED_CHECKSUMS]).toBe(item.sha256)
    }
  })

  it("checksum-pins reviewed DML and withholds unknown manual_review", () => {
    for (const [version, entry] of Object.entries(DML)) {
      const sql = migrationSql(entry.filename)
      expect(createHash("sha256").update(sql, "utf8").digest("hex")).toBe(entry.sha256)
      expect(productionCandidateApplySteps().some(step => step.sourceVersion === version && step.action === "apply_original_sql")).toBe(true)
    }
    const allowlisted = new Set(Object.keys(DML))
    for (const entry of classifiedBy("manual_review")) {
      const apply = productionCandidateApplySteps().find(step => step.sourceVersion === entry.version)
      if (allowlisted.has(entry.version)) {
        expect(apply?.action).toBe("apply_original_sql")
        continue
      }
      if (entry.version === "20261113120000" || entry.version === "20261223180000") {
        expect(apply?.action).toBe("apply_restated_sql")
        continue
      }
      if (entry.version === "20261227160000") {
        expect(apply?.action).toBe("apply_original_sql")
        expect(apply?.reason).toContain("_intake_country_key")
        continue
      }
      expect(apply).toBeUndefined()
      expect(productionCandidateWithheldSteps().some(step => step.sourceVersion === entry.version)).toBe(true)
    }
  })

  it("puts overlay-preserving intake and restated receptionist SQL on the apply path", () => {
    const applyVersions = new Set(productionCandidateApplySteps().map(step => step.sourceVersion))
    expect(applyVersions.has("20261113120000")).toBe(true)
    expect(applyVersions.has("20261227160000")).toBe(true)
    expect(applyVersions.has("20261223180000")).toBe(true)
    expect(applyVersions.has("20261017113702")).toBe(false)
    expect(applyVersions.has("20261022172455")).toBe(true)
    expect(applyVersions.has("20261031120000")).toBe(false)
    expect(applyVersions.has("20261222210000")).toBe(false)
    const offerMail = productionCandidateApplySteps().find(step => step.sourceVersion === "20261113120000")!
    const receptionist = productionCandidateApplySteps().find(step => step.sourceVersion === "20261223180000")!
    expect(candidateSql(offerMail)).not.toMatch(/DROP TABLE IF EXISTS/)
    expect(candidateSql(receptionist).includes("commercial_test_number_releases")).toBe(false)
    expect(createHash("sha256").update(candidateSql(offerMail), "utf8").digest("hex")).toBe(PRODUCTION_RESTATED_SQL_SHA256["20261113120000"])
    expect(createHash("sha256").update(candidateSql(receptionist), "utf8").digest("hex")).toBe(PRODUCTION_RESTATED_SQL_SHA256["20261223180000"])
    expect(offerMail.renderedSqlSha256).toBe(PRODUCTION_RESTATED_SQL_SHA256["20261113120000"])
    expect(receptionist.renderedSqlSha256).toBe(PRODUCTION_RESTATED_SQL_SHA256["20261223180000"])
    expect(offerMail.sha256).not.toBe(offerMail.renderedSqlSha256)
    expect(receptionist.sha256).not.toBe(receptionist.renderedSqlSha256)
    expect(candidateSql(productionCandidateApplySteps().find(step => step.sourceVersion === "20261227160000")!)).toContain("public._intake_country_key")
    for (const step of productionCandidateApplySteps()) {
      expect(step.authorisedToApply).toBe(false)
    }
    const withheld = productionCandidateWithheldSteps()
    expect(withheld.find(step => step.sourceVersion === "20261031120000")?.action).toBe("withhold")
    expect(PRODUCTION_CANDIDATE_COMPLETENESS.withheldReleaseDependencies[0]?.version).toBe("20261031120000")
  })

  it("accounts for every missing canonical version exactly once", () => {
    const apply = productionCandidateApplySteps()
    const held = productionCandidateWithheldSteps()
    const sources = [...apply, ...held].map(step => step.sourceVersion).filter(version => /^\d{14}$/.test(version) && version !== DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)
    expect(new Set(sources).size).toBe(sources.length)
    expect(sources).toHaveLength(165)
    const counts = candidateCounts()
    expect(counts).toEqual({
      overlayPreserved: 1,
      restated: 8,
      originalSql: 146,
      apply: 154,
      withheld: 2,
      excluded: 10,
      expectedLedgerRows: 196,
      missingFromProduction: 165,
      recoveredBusinessSchema: 4,
    })
    expect(counts.apply + counts.withheld + counts.excluded - 1).toBe(165)
    expect(productionCandidateWithheldSteps().filter(step => step.action === "withhold").map(step => step.sourceVersion)).toEqual([
      "20261031120000",
      "20261231230000",
    ])
    expect(expectedProductionRemote()).toHaveLength(42)
    expect(alreadyOnProduction()).toHaveLength(41)
  })

  it("orders apply steps so restatements precede recovered assessment SQL", () => {
    const apply = productionCandidateApplySteps()
    const assessment = apply.findIndex(step => step.sourceVersion === "20261019163645")
    const guided = apply.findIndex(step => step.sourceVersion === "20261030130000")
    const restatedLast = apply.findIndex(step => step.reservedVersion === "20261017120500")
    expect(assessment).toBeGreaterThan(restatedLast)
    expect(guided).toBeGreaterThan(assessment)
    expect(apply[assessment]?.action).toBe("apply_original_sql")
  })

  it("builds an expected ledger that keeps the overlay and never lists DEV infrastructure", () => {
    const remote = expectedCandidateRemote()
    expect(remote.slice(0, 42)).toEqual(expectedProductionRemote())
    expect(remote[41]).toEqual({
      version: "20261017114946",
      name: "get_help_legacy_country_match_prod_v1",
    })
    expect(remote[42]).toEqual({
      version: "20261017120000",
      name: "paid_service_acceptance_prod_v1",
    })
    expect(remote.some(row => row.version === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)).toBe(false)
    expect(remote.some(row => row.version === "20261017113702")).toBe(false)
    expect(remote.map(row => row.version)).toEqual([...remote.map(row => row.version)].sort())
    expect(logicalName("20261019163645_admin_journey_05_assessment_dev_v1.sql")).toBe("admin_journey_05_assessment_dev_v1")
  })

  it("pins a digest of the ordered apply path", () => {
    expect(productionCandidateDigest()).toBe("7b97f13e45fc43d041f8342436d77fe8e022d3075be76927bcdf10d83eba7e1f")
  })

  it("records the pinned candidate and unexecuted Step 22B runbook", () => {
    const candidateDoc = readFileSync(new URL("../../../../docs/admin/production-release-candidate.md", import.meta.url), "utf8")
    const runbook = readFileSync(new URL("../../../../docs/admin/step-22b-recovery-rehearsal.md", import.meta.url), "utf8")
    expect(candidateDoc).toContain(PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA)
    expect(candidateDoc).toContain(productionCandidateDigest())
    expect(candidateDoc).toContain("Authorised to apply on hosted Production | No")
    expect(runbook).toContain("DEFERRED")
    expect(runbook).toContain("mguynvowyhupycznwbyd")
    expect(runbook).toContain("approved or proven-safe Step 22B target")
    expect(runbook).toContain("Do not apply the Production release candidate")
    expect(runbook).toContain("docs/admin/step-22b-execution-plan.md")
    expect(runbook).toContain("20261230T013339Z")
    expect(runbook).toContain("20261230T063910Z")
    expect(runbook).toContain("20261230T033845Z")
    expect(runbook).toContain("Scheduled backup acceptance: PASS")
    expect(runbook).toContain("10778")
    expect(runbook).toContain("no 4h breach")
    expect(runbook).toContain("wuruhkqptsrovzjrygkq")
    expect(runbook).toContain("mwslcylayvqjiwdldwos")
    expect(runbook).toContain("ProfileRelaunch-Recovery")
    expect(runbook).toContain("Do not restore from this runbook")
    expect(runbook).toContain("step-22b-preflight.sh")
    expect(runbook).toContain("Preflight is not a restore")
  })

  it("records executed isolated restore on the Step 22B plan and refuses the inactive restore project", () => {
    const plan = readFileSync(new URL("../../../../docs/admin/step-22b-execution-plan.md", import.meta.url), "utf8")
    expect(plan).toContain("ISOLATED LOGICAL RESTORE AND ARCHIVE-BOUND ACL REVIEW EXECUTED")
    expect(plan).toContain("Not a recovered-state PASS")
    expect(plan).toContain("Do not restore")
    expect(plan).toContain("20261230T013339Z")
    expect(plan).toContain("20261230T063910Z")
    expect(plan).toContain("20261230T033845Z")
    expect(plan).toContain("Scheduled backup acceptance: PASS")
    expect(plan).toContain("4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2")
    expect(plan).toContain("10778")
    expect(plan).toContain("No 4h RPO breach")
    expect(plan).toContain("Recorded separately")
    expect(plan).toMatch(/remain\s+outstanding/)
    expect(plan).toContain("does **not** change")
    expect(plan).toContain("those live pins")
    expect(plan).toContain("multiple")
    expect(plan).toContain("schema_migrations")
    expect(plan).toContain("COPY blocks")
    expect(plan).toContain("Do not reactivate")
    expect(plan).toContain("mguynvowyhupycznwbyd")
    expect(plan).toContain("ProfileRelaunch-Restore-22B")
    expect(plan).toContain("inventory-only")
    expect(plan).toContain("Do not create the organisation or project in this preparation")
    expect(plan).toContain("dedicated recovery-only")
    expect(plan).toContain("Do not place the restore project in the DEV organisation solely because")
    expect(plan).toContain("Database restoration")
    expect(plan).toContain("Evidence inventory")
    expect(plan).toContain("No full Step 22B recovered-state PASS from inventory")
    expect(plan).toContain("never")
    expect(plan).toMatch(/BLOCKED[\s\S]*full RTO PASS/)
    expect(plan).toContain("wuruhkqptsrovzjrygkq")
    expect(plan).toContain("mwslcylayvqjiwdldwos")
    expect(plan).toContain("PINNED_RESTORE_PROJECT_REF")
    expect(plan).toContain("ProfileRelaunch-Recovery")
    expect(plan).toContain("APPROVED_RESTORE_PROJECT_REF")
    expect(plan).toContain("not** a sufficient control")
    expect(plan).toContain('EXPECTED_TARGET_PROJECT_REF`; it remains `""`')
    expect(plan).toContain("CloudShell preflight")
    expect(plan).toContain("step-22b-preflight.sh")
    expect(plan).toContain("STEP22B_REHEARSAL_T0")
    expect(plan).toContain("inspect-backup-sql.py")
    expect(plan).toContain("PASS")
    expect(plan).toContain("BLOCKED")
    expect(plan).toContain("One copy-paste CloudShell command")
    expect(plan).toContain("latest independently verified eligible")
    expect(plan).toContain("Do **not** provision a throwaway evidence bucket or a `PutObject` role")
    expect(plan).toContain("reference incident time")
    expect(plan).toContain("No byte clone now")
    expect(plan).toContain("Dedicated recovery org, **Free** plan, owner-only")
    expect(plan).toContain("$0 / month** public list")
    expect(plan).toContain("$25 / month** public list org fee")
    expect(plan).toContain("$599 / month")
    expect(plan).toContain("**Not required** for this rehearsal")
    expect(plan).toContain("MCP `get_cost` still required on the new org id")
    expect(plan).toContain("all object versions and delete markers")
    expect(plan).toContain("eu-west-2")
    expect(plan).toContain("PGSSLMODE=verify-full")
    expect(plan).toContain("STEP22B_SUPABASE_CA_FILE")
    expect(plan).toContain("iam:root")
    expect(plan).toContain("ProfileRelaunchStep22BRecoveryExecution")
  })

  it("fails closed for hosted projects and does not accept a caller-supplied executor", () => {
    expect(FORBIDDEN_CANDIDATE_PROJECT_REFS).toEqual([
      VERIFIED_PRODUCTION.projectRef,
      CANONICAL_DEV.projectRef,
      LEGACY_DEV.projectRef,
      UNAPPROVED_RESTORE_PROJECT_REF,
      DELETED_RESTORE_PROJECT_REF,
    ])
    expect(mayApplyProductionCandidate()).toBe(false)
    expect(mayApplyProductionMigrations({ status: "clean", compared: 42, findings: [] })).toBe(false)
    expect(rehearseProductionCandidate.length).toBe(0)
    const source = readFileSync(new URL("./production-candidate.ts", import.meta.url), "utf8")
    expect(source).not.toMatch(/export async function applyProductionCandidate/)
    expect(source).not.toMatch(/projectRef:/)
    expect(source).not.toMatch(/SUPABASE_DB_URL|postgres:\/\//)
    expect(source).toContain("new PGlite()")
    expect(source).not.toContain("dataDir")
  })
})
