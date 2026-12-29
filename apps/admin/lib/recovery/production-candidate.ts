/**
 * Production release candidate derived from the Batch 2B reconciliation
 * manifest. It never connects to hosted Supabase, never applies SQL to
 * Production or either DEV project, never inserts schema_migrations rows on
 * a hosted ledger, and never authorises a merge to main.
 */

import { createHash } from "node:crypto"
import {
  CANONICAL_DEV,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import { applyChain, applySql, migrationSql, preparePlatform, type MigrationExecutor } from "./harness"
import { logicalName } from "./history"
import type { MigrationEntry } from "./manifest"
import {
  classifiedBy,
  classifiedCanonicalMigrations,
  mayApplyProductionMigrations,
  missingFromProduction,
  PRODUCTION_DEV_ONLY_VERSIONS,
  PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS,
  PRODUCTION_INTAKE_CONFLICT_VERSIONS,
  PRODUCTION_PINNED_CHECKSUMS,
  PRODUCTION_PREREQUISITE_RESTATEMENTS,
  PRODUCTION_PREFLIGHT,
  alreadyOnProduction,
  type ClassifiedCanonicalMigration,
} from "./production-manifest"

/** develop SHA this candidate was prepared against. Not an apply authorisation. */
export const PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA = "aa0466d5e9ae40321d80eeb2e68a91ad864de561"

/** The only project ref this package will apply SQL against. */
export const DISPOSABLE_REHEARSAL_PROJECT_REF = "pglite-production-baseline"

/** Existing inactive restore project. Not an approved Step 22B target. */
export const UNAPPROVED_RESTORE_PROJECT_REF = "mguynvowyhupycznwbyd"

export const FORBIDDEN_CANDIDATE_PROJECT_REFS = [
  VERIFIED_PRODUCTION.projectRef,
  CANONICAL_DEV.projectRef,
  LEGACY_DEV.projectRef,
  UNAPPROVED_RESTORE_PROJECT_REF,
] as const

/**
 * Recovered business-schema files whose original versions sit before the
 * preserved overlay. Restate after the four commercial restatements.
 */
/**
 * Batch 2B classified these as production_applicable (additive, no DML) but
 * they install DEV mail dispatchers that call excluded 20261029010000 helpers
 * or create DEV-only job triggers. Withheld after SQL review. Not authorised
 * to apply on Production.
 */
export const PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS = [
  "20261031120000",
  "20261223180000",
] as const

export const PRODUCTION_RECOVERED_RESTATEMENTS = [
  {
    sourceVersion: "20261016175917",
    sourceFilename: "20261016175917_admin_journey_02_dev_intake_review_screening_v1.sql",
    sha256: PRODUCTION_PINNED_CHECKSUMS["20261016175917"],
    reservedReplacementVersion: "20261017120400",
    reservedReplacementName: "admin_journey_02_intake_review_screening_prod_v1",
  },
  {
    sourceVersion: "20261017111446",
    sourceFilename: "20261017111446_admin_journey_03b_evidence_draft_wording_dev_v1.sql",
    sha256: PRODUCTION_PINNED_CHECKSUMS["20261017111446"],
    reservedReplacementVersion: "20261017120500",
    reservedReplacementName: "admin_journey_03b_evidence_draft_wording_prod_v1",
  },
] as const

export type CandidateAction =
  | "preserve_overlay"
  | "restate_after_overlay"
  | "apply_original_sql"
  | "withhold"
  | "exclude"

export type CandidateStep = {
  sourceVersion: string
  sourceFilename: string | null
  reservedVersion: string | null
  reservedName: string | null
  action: CandidateAction
  classification: ClassifiedCanonicalMigration["classification"] | "production_specific_preserved" | "excluded_dev_infrastructure"
  sha256: string | null
  authorisedToApply: false
  reason: string
}

const RECOVERED_RESTATEMENT_BY_SOURCE = new Map(
  PRODUCTION_RECOVERED_RESTATEMENTS.map(item => [item.sourceVersion, item]),
)

function sha256Of(filename: string): string {
  return createHash("sha256").update(migrationSql(filename), "utf8").digest("hex")
}

function classified(version: string): ClassifiedCanonicalMigration {
  const entry = classifiedCanonicalMigrations().find(item => item.version === version)
  if (!entry) throw new Error(`missing classified migration ${version}`)
  return entry
}

function restatementStep(
  source: ClassifiedCanonicalMigration,
  reservedVersion: string,
  reservedName: string,
  sha256: string,
): CandidateStep {
  return {
    sourceVersion: source.version,
    sourceFilename: source.filename,
    reservedVersion,
    reservedName,
    action: "restate_after_overlay",
    classification: source.classification,
    sha256,
    authorisedToApply: false,
    reason: source.reason,
  }
}

function applyOriginalStep(source: ClassifiedCanonicalMigration): CandidateStep {
  return {
    sourceVersion: source.version,
    sourceFilename: source.filename,
    reservedVersion: source.version,
    reservedName: logicalName(source.filename),
    action: "apply_original_sql",
    classification: source.classification,
    sha256: sha256Of(source.filename),
    authorisedToApply: false,
    reason: source.reason,
  }
}

function withholdStep(source: ClassifiedCanonicalMigration, reason: string): CandidateStep {
  return {
    sourceVersion: source.version,
    sourceFilename: source.filename,
    reservedVersion: null,
    reservedName: null,
    action: source.classification === "dev_only" || source.classification === "environment_specific"
      ? "exclude"
      : "withhold",
    classification: source.classification,
    sha256: sha256Of(source.filename),
    authorisedToApply: false,
    reason,
  }
}

function isCandidateDevDependent(version: string): boolean {
  return PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS.includes(
    version as typeof PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS[number],
  )
}

function isReviewedRequiredDml(entry: ClassifiedCanonicalMigration): boolean {
  return entry.classification === "manual_review"
    && !PRODUCTION_INTAKE_CONFLICT_VERSIONS.includes(entry.version as typeof PRODUCTION_INTAKE_CONFLICT_VERSIONS[number])
    && !isCandidateDevDependent(entry.version)
}

/**
 * Ordered Production apply plan. Overlay is preserved, not replayed.
 * Restatements keep the pinned source SQL under reserved versions after
 * `20261017114946`. Nothing here is authorised to apply on a hosted project.
 */
export function productionCandidateSteps(): CandidateStep[] {
  const overlay: CandidateStep = {
    sourceVersion: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    sourceFilename: null,
    reservedVersion: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    reservedName: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    action: "preserve_overlay",
    classification: "production_specific_preserved",
    sha256: null,
    authorisedToApply: false,
    reason: PRODUCTION_SPECIFIC_LEDGER_ENTRY.purpose,
  }

  const excludedInfra: CandidateStep = {
    sourceVersion: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
    sourceFilename: null,
    reservedVersion: null,
    reservedName: null,
    action: "exclude",
    classification: "excluded_dev_infrastructure",
    sha256: null,
    authorisedToApply: false,
    reason: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.purpose,
  }

  const restatements = [
    ...PRODUCTION_PREREQUISITE_RESTATEMENTS.map(item => {
      const source = classified(item.sourceVersion)
      return restatementStep(source, item.reservedReplacementVersion, item.reservedReplacementName, item.sha256)
    }),
    ...PRODUCTION_RECOVERED_RESTATEMENTS.map(item => {
      const source = classified(item.sourceVersion)
      return restatementStep(source, item.reservedReplacementVersion, item.reservedReplacementName, item.sha256)
    }),
  ]

  const applyOriginal = classifiedCanonicalMigrations()
    .filter(entry =>
      (entry.classification === "recovered_business_schema" && entry.replacement === "apply_original_sql")
      || (entry.classification === "production_applicable" && !isCandidateDevDependent(entry.version))
      || isReviewedRequiredDml(entry),
    )
    .map(entry => {
      const step = applyOriginalStep(entry)
      if (entry.version === "20261113120000") {
        return {
          ...step,
          reason: "Reviewed DROP TABLE IF EXISTS: those DEV test-mail tables are absent on Production, so the drops are a no-op. Remaining SQL creates empty RLS-protected allowlist tables that later Telloya offer-mail functions declare as types. Zero addresses are seeded. Still not authorised to apply on hosted Production.",
        }
      }
      if (entry.classification !== "manual_review") return step
      return {
        ...step,
        reason: "Reviewed required DML: catalogue or configuration, not a customer or DEV test row. Still not authorised to apply on hosted Production.",
      }
    })

  const withheld = classifiedCanonicalMigrations()
    .filter(entry =>
      entry.classification === "environment_specific"
      || entry.classification === "dev_only"
      || PRODUCTION_INTAKE_CONFLICT_VERSIONS.includes(entry.version as typeof PRODUCTION_INTAKE_CONFLICT_VERSIONS[number])
      || isCandidateDevDependent(entry.version),
    )
    .map(entry => {
      if (PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS.includes(entry.version as typeof PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS[number])) {
        return withholdStep(entry, "DEV country-match. Production already has 20261017114946. Do not apply.")
      }
      if (PRODUCTION_DEV_ONLY_VERSIONS.includes(entry.version as typeof PRODUCTION_DEV_ONLY_VERSIONS[number])) {
        return withholdStep(entry, "DEV-only worker, mail/payment claim, or test-number infrastructure.")
      }
      if (isCandidateDevDependent(entry.version)) {
        return withholdStep(
          entry,
          entry.version === "20261223180000"
            ? "Receptionist reapproval ALTERs excluded DEV test-number table commercial_test_number_releases. Needs a Production restatement that omits that table. Do not apply the original file."
            : "DEV mail dispatcher. Depends on excluded 20261029010000 helpers or installs a DEV-only jobs trigger. Do not apply to Production.",
        )
      }
      return withholdStep(entry, "CREATE OR REPLACE of public.create_case_intake_v1. A Production restatement must keep public._intake_country_key comparisons from the overlay.")
    })

  return [overlay, ...restatements, ...applyOriginal, ...withheld, excludedInfra]
}

export function productionCandidateApplySteps(): CandidateStep[] {
  return productionCandidateSteps().filter(step =>
    step.action === "restate_after_overlay" || step.action === "apply_original_sql",
  )
}

export function productionCandidateWithheldSteps(): CandidateStep[] {
  return productionCandidateSteps().filter(step => step.action === "withhold" || step.action === "exclude")
}

export function expectedCandidateRemote(): { version: string; name: string }[] {
  return [
    ...alreadyOnProduction().map(entry => ({ version: entry.version, name: logicalName(entry.filename) })),
    { version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version, name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name },
    ...productionCandidateApplySteps().map(step => ({
      version: step.reservedVersion!,
      name: step.reservedName!,
    })),
  ]
}

export function productionCandidateDigest(): string {
  const material = productionCandidateApplySteps()
    .map(step => `${step.reservedVersion}:${step.sourceVersion}:${step.sha256}`)
    .join("\n")
  return createHash("sha256").update(material, "utf8").digest("hex")
}

export function assertDisposableRehearsalTarget(projectRef: string): void {
  if (FORBIDDEN_CANDIDATE_PROJECT_REFS.includes(projectRef as typeof FORBIDDEN_CANDIDATE_PROJECT_REFS[number])) {
    throw new Error(`refusing Production candidate SQL against hosted or unapproved project ${projectRef}`)
  }
  if (projectRef !== DISPOSABLE_REHEARSAL_PROJECT_REF) {
    throw new Error(`refusing Production candidate SQL against unapproved rehearsal target ${projectRef}`)
  }
}

/**
 * Hosted Production apply stays closed. Disposable PGlite rehearsal is the
 * only allowed executor, and only against DISPOSABLE_REHEARSAL_PROJECT_REF.
 */
export function mayApplyProductionCandidate(target: { projectRef: string }): boolean {
  if (PRODUCTION_PREFLIGHT.authorisedToApply) return false
  if (mayApplyProductionMigrations({ status: "clean", compared: 0, findings: [] })) return false
  return target.projectRef === DISPOSABLE_REHEARSAL_PROJECT_REF
}

export type CandidateRehearsalResult = {
  baselineHead: string | null
  applied: { version: string; filename: string; durationMs: number }[]
  withheld: string[]
  excluded: string[]
  totalMs: number
}

function sourceEntry(step: CandidateStep): MigrationEntry {
  const filename = step.sourceFilename
  if (!filename) throw new Error(`candidate step ${step.sourceVersion} has no source file`)
  const entry = missingFromProduction().find(item => item.filename === filename)
    ?? alreadyOnProduction().find(item => item.filename === filename)
  if (!entry) throw new Error(`missing source migration ${filename}`)
  return entry
}

/**
 * Applies the candidate to an in-process database that already looks like the
 * Production canonical prefix. Refuses hosted project refs.
 */
export async function applyProductionCandidate(
  db: MigrationExecutor,
  target: { projectRef: string },
): Promise<CandidateRehearsalResult> {
  assertDisposableRehearsalTarget(target.projectRef)
  if (!mayApplyProductionCandidate(target)) {
    throw new Error("Production candidate apply is not authorised")
  }
  const started = Date.now()
  const baseline = await applyChain(db, { through: VERIFIED_PRODUCTION.previousCanonicalMigration.version })
  const applied: CandidateRehearsalResult["applied"] = []
  for (const step of productionCandidateApplySteps()) {
    const entry = sourceEntry(step)
    if (step.sha256) {
      const actual = sha256Of(entry.filename)
      if (actual !== step.sha256) {
        throw new Error(`checksum mismatch for ${entry.filename}: expected ${step.sha256}, got ${actual}`)
      }
    }
    const durationMs = await applySql(db, migrationSql(entry.filename), `candidate ${step.reservedVersion} from ${entry.filename}`)
    applied.push({ version: step.reservedVersion!, filename: entry.filename, durationMs })
  }
  return {
    baselineHead: baseline.head,
    applied,
    withheld: productionCandidateWithheldSteps().filter(step => step.action === "withhold").map(step => step.sourceVersion),
    excluded: productionCandidateWithheldSteps().filter(step => step.action === "exclude").map(step => step.sourceVersion),
    totalMs: Date.now() - started,
  }
}

export async function prepareProductionBaselineRehearsal(db: MigrationExecutor): Promise<void> {
  await preparePlatform(db)
}

export function candidateCounts() {
  const steps = productionCandidateSteps()
  const apply = productionCandidateApplySteps()
  return {
    overlayPreserved: steps.filter(step => step.action === "preserve_overlay").length,
    restated: apply.filter(step => step.action === "restate_after_overlay").length,
    originalSql: apply.filter(step => step.action === "apply_original_sql").length,
    apply: apply.length,
    withheld: productionCandidateWithheldSteps().filter(step => step.action === "withhold").length,
    excluded: productionCandidateWithheldSteps().filter(step => step.action === "exclude").length,
    expectedLedgerRows: expectedCandidateRemote().length,
    missingFromProduction: missingFromProduction().length,
    recoveredBusinessSchema: classifiedBy("recovered_business_schema").length,
  }
}
