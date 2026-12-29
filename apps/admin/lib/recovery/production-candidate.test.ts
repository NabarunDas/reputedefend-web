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
  expectedProductionRemote,
  mayApplyProductionMigrations,
} from "./production-manifest"
import {
  DISPOSABLE_REHEARSAL_PROJECT_REF,
  FORBIDDEN_CANDIDATE_PROJECT_REFS,
  PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA,
  PRODUCTION_RECOVERED_RESTATEMENTS,
  UNAPPROVED_RESTORE_PROJECT_REF,
  assertDisposableRehearsalTarget,
  candidateCounts,
  expectedCandidateRemote,
  mayApplyProductionCandidate,
  productionCandidateApplySteps,
  productionCandidateDigest,
  productionCandidateSteps,
  productionCandidateWithheldSteps,
} from "./production-candidate"

describe("Production release candidate", () => {
  it("is pinned to the develop SHA this package was prepared against", () => {
    expect(PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA).toBe("aa0466d5e9ae40321d80eeb2e68a91ad864de561")
    expect(VERIFIED_PRODUCTION.recordedMigrationCount).toBe(42)
    expect(VERIFIED_PRODUCTION.latestMigration.version).toBe("20261017114946")
    expect(VERIFIED_PRODUCTION.previousCanonicalMigration.version).toBe("20261014170000")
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

  it("does not put intake replacement, DEV dispatch or DEV country-match on the apply path", () => {
    const applyVersions = new Set(productionCandidateApplySteps().map(step => step.sourceVersion))
    expect(applyVersions.has("20261113120000")).toBe(true)
    expect(applyVersions.has("20261227160000")).toBe(false)
    expect(applyVersions.has("20261017113702")).toBe(false)
    expect(applyVersions.has("20261022172455")).toBe(true)
    expect(applyVersions.has("20261031120000")).toBe(false)
    expect(applyVersions.has("20261223180000")).toBe(false)
    expect(applyVersions.has("20261222210000")).toBe(false)
    for (const step of productionCandidateApplySteps()) {
      expect(step.authorisedToApply).toBe(false)
      expect(step.action === "restate_after_overlay" || step.action === "apply_original_sql").toBe(true)
    }
    const withheld = productionCandidateWithheldSteps()
    expect(withheld.find(step => step.sourceVersion === "20261031120000")?.action).toBe("withhold")
    expect(withheld.find(step => step.sourceVersion === "20261223180000")?.reason).toContain("commercial_test_number_releases")
    expect(withheld.find(step => step.sourceVersion === "20261227160000")?.reason).toContain("_intake_country_key")
  })

  it("accounts for every missing canonical version exactly once", () => {
    const apply = productionCandidateApplySteps()
    const held = productionCandidateWithheldSteps()
    const sources = [...apply, ...held].map(step => step.sourceVersion).filter(version => /^\d{14}$/.test(version) && version !== DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version)
    expect(new Set(sources).size).toBe(sources.length)
    expect(sources).toHaveLength(158)
    const counts = candidateCounts()
    expect(counts).toEqual({
      overlayPreserved: 1,
      restated: 6,
      originalSql: 140,
      apply: 146,
      withheld: 3,
      excluded: 10,
      expectedLedgerRows: 188,
      missingFromProduction: 158,
      recoveredBusinessSchema: 4,
    })
    expect(counts.apply + counts.withheld + counts.excluded - 1).toBe(158)
    expect(productionCandidateWithheldSteps().filter(step => step.action === "withhold").map(step => step.sourceVersion).sort()).toEqual([
      "20261031120000",
      "20261223180000",
      "20261227160000",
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
    expect(productionCandidateDigest()).toBe("2bf20f7838f9786e7ba658728c0b79fc105f0a7e3e8cf0e6eeb9db8dc3136b54")
  })

  it("records the pinned candidate and unexecuted Step 22B runbook", () => {
    const candidateDoc = readFileSync(new URL("../../../../docs/admin/production-release-candidate.md", import.meta.url), "utf8")
    const runbook = readFileSync(new URL("../../../../docs/admin/step-22b-recovery-rehearsal.md", import.meta.url), "utf8")
    expect(candidateDoc).toContain(PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA)
    expect(candidateDoc).toContain("2bf20f7838f9786e7ba658728c0b79fc105f0a7e3e8cf0e6eeb9db8dc3136b54")
    expect(candidateDoc).toContain("Authorised to apply on hosted Production | No")
    expect(runbook).toContain("DEFERRED")
    expect(runbook).toContain("mguynvowyhupycznwbyd")
    expect(runbook).toContain("approved or proven-safe Step 22B target")
    expect(runbook).toContain("Do not apply the Production release candidate")
  })

  it("fails closed for Production, both DEV projects, and the inactive restore project", () => {
    expect(FORBIDDEN_CANDIDATE_PROJECT_REFS).toEqual([
      VERIFIED_PRODUCTION.projectRef,
      CANONICAL_DEV.projectRef,
      LEGACY_DEV.projectRef,
      UNAPPROVED_RESTORE_PROJECT_REF,
    ])
    for (const projectRef of FORBIDDEN_CANDIDATE_PROJECT_REFS) {
      expect(mayApplyProductionCandidate({ projectRef })).toBe(false)
      expect(() => assertDisposableRehearsalTarget(projectRef)).toThrow(/refusing Production candidate SQL/)
    }
    expect(mayApplyProductionCandidate({ projectRef: "staging-unknown" })).toBe(false)
    expect(() => assertDisposableRehearsalTarget("staging-unknown")).toThrow(/unapproved rehearsal target/)
    expect(mayApplyProductionCandidate({ projectRef: DISPOSABLE_REHEARSAL_PROJECT_REF })).toBe(true)
    expect(mayApplyProductionMigrations({ status: "clean", compared: 42, findings: [] })).toBe(false)
  })
})
