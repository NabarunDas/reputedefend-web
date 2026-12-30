/**
 * Production release candidate derived from the Batch 2B reconciliation
 * manifest. It never connects to hosted Supabase, never applies SQL to
 * Production or either DEV project, never inserts schema_migrations rows on
 * a hosted ledger, and never authorises a merge to main.
 *
 * The only executor is `rehearseProductionCandidate()`, which constructs an
 * in-memory PGlite database internally. Callers cannot supply a project ref
 * or a MigrationExecutor.
 */

import { createHash } from "node:crypto"
import { PGlite } from "@electric-sql/pglite"
import {
  CANONICAL_DEV,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import { applyChain, applySql, migrationSql, preparePlatform } from "./harness"
import { logicalName } from "./history"
import type { MigrationEntry } from "./manifest"
import {
  classifiedBy,
  classifiedCanonicalMigrations,
  mayApplyProductionMigrations,
  missingFromProduction,
  PRODUCTION_DEV_ONLY_VERSIONS,
  PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS,
  PRODUCTION_PINNED_CHECKSUMS,
  PRODUCTION_PREREQUISITE_RESTATEMENTS,
  PRODUCTION_PREFLIGHT,
  alreadyOnProduction,
  type ClassifiedCanonicalMigration,
} from "./production-manifest"
import {
  assertCountryMatch,
  COUNTRY_MATCH_PROBE_SQL,
  overlayFixtureSql,
  PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE,
  type CountryMatchProbe,
} from "./production-overlay-fixture"
import {
  isReviewedRequiredDml,
  PRODUCTION_CANDIDATE_REVIEWED_DML,
} from "./production-candidate-dml"
import {
  offerMailAllowlistProductionSql,
  receptionistReapprovalProductionSql,
} from "./production-candidate-sql"

/** develop SHA this candidate was prepared against. Not an apply authorisation. */
export const PRODUCTION_CANDIDATE_BASE_DEVELOP_SHA = "aa0466d5e9ae40321d80eeb2e68a91ad864de561"

/** Label only. Not an apply target callers can pass in. */
export const DISPOSABLE_REHEARSAL_EXECUTOR = "pglite-in-memory"

/** Existing inactive restore project. Not an approved Step 22B target. */
export const UNAPPROVED_RESTORE_PROJECT_REF = "mguynvowyhupycznwbyd"

/** Permanently deleted previous Restore-22B project. Keep in evidence; never retarget. */
export const DELETED_RESTORE_PROJECT_REF = "wuruhkqptsrovzjrygkq"

export const FORBIDDEN_CANDIDATE_PROJECT_REFS = [
  VERIFIED_PRODUCTION.projectRef,
  CANONICAL_DEV.projectRef,
  LEGACY_DEV.projectRef,
  UNAPPROVED_RESTORE_PROJECT_REF,
  DELETED_RESTORE_PROJECT_REF,
] as const

/**
 * DEV outgoing-mail pack retry dispatcher. Depends on excluded
 * `20261029010000` helpers. Production outgoing mail is READY_DISABLED, so
 * this is not a Production launch object.
 */
export const PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS = ["20261031120000"] as const

export const PRODUCTION_CANDIDATE_COMPLETENESS = {
  overlayHostedByteIdentityVerified: PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.hostedByteIdentityVerified,
  overlayStructuralFixturePinned: true,
  hostedApplyAuthorised: false,
  hostedRestoreTargetApproved: false,
  protectedRehearsalNonEmptyDataValidated: false,
  withheldReleaseDependencies: [
    {
      version: "20261031120000",
      functionality: "DEV outgoing-mail pack retry dispatcher",
      dependsOn: ["20261029010000"],
      productionStatus:
        "READY_DISABLED — Production outgoing mail is not a launch object. Do not restatement-apply the DEV dispatcher.",
    },
  ],
} as const

/**
 * Recovered business-schema files whose original versions sit before the
 * preserved overlay. Restate after the four commercial restatements.
 */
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
  | "apply_restated_sql"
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
  renderedSqlSha256: string | null
  authorisedToApply: false
  reason: string
}

/** SHA-256 of the exact SQL `candidateSql()` applies for restated steps. */
export const PRODUCTION_RESTATED_SQL_SHA256 = {
  "20261113120000": "ee2afd50287556cf3ca3f490db4d6ebe19b4cec0250753347c19af81426b585d",
  "20261223180000": "dbf62ad980447c0958ea0b3b1471af58a51505fd91d2e509bf2f1704f5616bec",
} as const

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
    renderedSqlSha256: sha256,
    authorisedToApply: false,
    reason: source.reason,
  }
}

function applyOriginalStep(source: ClassifiedCanonicalMigration, reason?: string): CandidateStep {
  return {
    sourceVersion: source.version,
    sourceFilename: source.filename,
    reservedVersion: source.version,
    reservedName: logicalName(source.filename),
    action: "apply_original_sql",
    classification: source.classification,
    sha256: sha256Of(source.filename),
    renderedSqlSha256: sha256Of(source.filename),
    authorisedToApply: false,
    reason: reason ?? source.reason,
  }
}

function renderedSqlFor(source: ClassifiedCanonicalMigration): string {
  const sourceSql = migrationSql(source.filename)
  if (source.version === "20261113120000") return offerMailAllowlistProductionSql(sourceSql)
  if (source.version === "20261223180000") return receptionistReapprovalProductionSql(sourceSql)
  throw new Error(`no restatement transform for ${source.version}`)
}

function applyRestatedStep(source: ClassifiedCanonicalMigration, reason: string): CandidateStep {
  const sourceSha = sha256Of(source.filename)
  const renderedSha = createHash("sha256").update(renderedSqlFor(source), "utf8").digest("hex")
  const pinned = PRODUCTION_RESTATED_SQL_SHA256[source.version as keyof typeof PRODUCTION_RESTATED_SQL_SHA256]
  if (!pinned || pinned !== renderedSha) {
    throw new Error(`rendered SQL checksum mismatch for ${source.version}: expected ${pinned}, got ${renderedSha}`)
  }
  return {
    sourceVersion: source.version,
    sourceFilename: source.filename,
    reservedVersion: source.version,
    reservedName: logicalName(source.filename),
    action: "apply_restated_sql",
    classification: source.classification,
    sha256: sourceSha,
    renderedSqlSha256: renderedSha,
    authorisedToApply: false,
    reason,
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
    renderedSqlSha256: sha256Of(source.filename),
    authorisedToApply: false,
    reason,
  }
}

function isCandidateDevDependent(version: string): boolean {
  return PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS.includes(
    version as typeof PRODUCTION_CANDIDATE_DEV_DEPENDENT_VERSIONS[number],
  )
}

function reviewedDmlStep(entry: ClassifiedCanonicalMigration): CandidateStep | null {
  if (entry.classification !== "manual_review") return null
  const digest = sha256Of(entry.filename)
  if (!isReviewedRequiredDml(entry.version, digest)) return null
  const pinned = PRODUCTION_CANDIDATE_REVIEWED_DML[entry.version as keyof typeof PRODUCTION_CANDIDATE_REVIEWED_DML]
  return applyOriginalStep(entry, `Reviewed required DML (${pinned.rationale}) Still not authorised on hosted Production.`)
}

/**
 * Ordered Production apply plan. Overlay is preserved, not replayed onto
 * Production. The structural fixture is used only inside in-memory PGlite.
 * Nothing here is authorised to apply on a hosted project.
 */
export function productionCandidateSteps(): CandidateStep[] {
  const overlay: CandidateStep = {
    sourceVersion: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    sourceFilename: null,
    reservedVersion: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    reservedName: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    action: "preserve_overlay",
    classification: "production_specific_preserved",
    sha256: PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sha256,
    renderedSqlSha256: PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sha256,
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
    renderedSqlSha256: null,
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

  const applyOriginal: CandidateStep[] = []
  const withheld: CandidateStep[] = []

  for (const entry of classifiedCanonicalMigrations()) {
    if (entry.classification === "already_on_production") continue
    if (PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS.includes(entry.version as typeof PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS[number])) {
      withheld.push(withholdStep(entry, "DEV country-match. Production already has 20261017114946. Do not apply."))
      continue
    }
    if (PRODUCTION_DEV_ONLY_VERSIONS.includes(entry.version as typeof PRODUCTION_DEV_ONLY_VERSIONS[number])) {
      withheld.push(withholdStep(entry, "DEV-only worker, mail/payment claim, or test-number infrastructure."))
      continue
    }
    if (isCandidateDevDependent(entry.version)) {
      withheld.push(withholdStep(
        entry,
        "DEV mail dispatcher. Depends on excluded 20261029010000 helpers. Production outgoing mail is READY_DISABLED. Do not apply to Production.",
      ))
      continue
    }
    if (entry.version === "20261113120000") {
      applyOriginal.push(applyRestatedStep(
        entry,
        "Non-destructive restatement: CREATE TABLE IF NOT EXISTS for empty RLS-protected offer-mail allowlist tables. DROP TABLE removed. Zero addresses are seeded. Still not authorised on hosted Production.",
      ))
      continue
    }
    if (entry.version === "20261223180000") {
      applyOriginal.push(applyRestatedStep(
        entry,
        "Production restatement of receptionist reapproval. Omits admin_private.commercial_test_number_releases. Cycle SQL treats that relation as empty. Still not authorised on hosted Production.",
      ))
      continue
    }
    if (entry.version === "20261227160000") {
      applyOriginal.push(applyOriginalStep(
        entry,
        "Intake replacement already compares public._intake_country_key. Applied after the overlay structural fixture so country-match is preserved. Still not authorised on hosted Production.",
      ))
      continue
    }
    const dml = reviewedDmlStep(entry)
    if (dml) {
      applyOriginal.push(dml)
      continue
    }
    if (entry.classification === "manual_review") {
      withheld.push(withholdStep(
        entry,
        "Unknown or unreviewed manual_review SQL. Withheld until an explicit version/checksum allowlist entry exists.",
      ))
      continue
    }
    if (
      (entry.classification === "recovered_business_schema" && entry.replacement === "apply_original_sql")
      || entry.classification === "production_applicable"
    ) {
      applyOriginal.push(applyOriginalStep(entry))
      continue
    }
    if (entry.classification === "prerequisite_restatement" || entry.classification === "recovered_business_schema") {
      continue
    }
    withheld.push(withholdStep(entry, `Unhandled classification ${entry.classification}. Fail closed.`))
  }

  return [overlay, ...restatements, ...applyOriginal, ...withheld, excludedInfra]
}

export function productionCandidateApplySteps(): CandidateStep[] {
  return productionCandidateSteps().filter(step =>
    step.action === "restate_after_overlay"
    || step.action === "apply_original_sql"
    || step.action === "apply_restated_sql",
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
    .map(step => `${step.reservedVersion}:${step.sourceVersion}:${step.action}:${step.sha256}:${step.renderedSqlSha256}`)
    .join("\n")
  return createHash("sha256").update(material, "utf8").digest("hex")
}

export function mayApplyProductionCandidate(): boolean {
  return false
}

function sourceEntry(step: CandidateStep): MigrationEntry {
  const filename = step.sourceFilename
  if (!filename) throw new Error(`candidate step ${step.sourceVersion} has no source file`)
  const entry = missingFromProduction().find(item => item.filename === filename)
    ?? alreadyOnProduction().find(item => item.filename === filename)
  if (!entry) throw new Error(`missing source migration ${filename}`)
  return entry
}

export function candidateSql(step: CandidateStep): string {
  const filename = step.sourceFilename
  if (!filename) throw new Error(`candidate step ${step.sourceVersion} has no source file`)
  const source = migrationSql(filename)
  if (step.sha256) {
    const actual = sha256Of(filename)
    if (actual !== step.sha256) {
      throw new Error(`checksum mismatch for ${filename}: expected ${step.sha256}, got ${actual}`)
    }
  }
  let rendered = source
  if (step.action === "apply_restated_sql") {
    if (step.sourceVersion === "20261113120000") rendered = offerMailAllowlistProductionSql(source)
    else if (step.sourceVersion === "20261223180000") rendered = receptionistReapprovalProductionSql(source)
    else throw new Error(`no restatement transform for ${step.sourceVersion}`)
  }
  if (step.renderedSqlSha256) {
    const actualRendered = createHash("sha256").update(rendered, "utf8").digest("hex")
    if (actualRendered !== step.renderedSqlSha256) {
      throw new Error(`rendered SQL checksum mismatch for ${filename}: expected ${step.renderedSqlSha256}, got ${actualRendered}`)
    }
  }
  return rendered
}

export type CandidateRehearsalResult = {
  executor: typeof DISPOSABLE_REHEARSAL_EXECUTOR
  baselineHead: string | null
  overlayFixtureApplied: true
  overlayHostedByteIdentityVerified: false
  countryMatchBefore: CountryMatchProbe
  countryMatchAfter: CountryMatchProbe
  applied: { version: string; filename: string; action: CandidateAction; durationMs: number }[]
  withheld: string[]
  excluded: string[]
  totalMs: number
}

async function probeCountryMatch(db: PGlite): Promise<CountryMatchProbe> {
  const row = (await db.query<CountryMatchProbe>(COUNTRY_MATCH_PROBE_SQL)).rows[0]
  if (!row) throw new Error("country-match probe returned no row")
  return row
}

/**
 * Constructs a disposable in-memory PGlite database, rebuilds the Production
 * canonical prefix, applies the published overlay structural fixture, then
 * the ordered candidate. Refuses to accept a caller-supplied executor or
 * project ref.
 */
export async function rehearseProductionCandidate(): Promise<{
  db: PGlite
  result: CandidateRehearsalResult
}> {
  if (PRODUCTION_PREFLIGHT.authorisedToApply) {
    throw new Error("Production candidate apply is not authorised")
  }
  if (mayApplyProductionMigrations({ status: "clean", compared: 0, findings: [] })) {
    throw new Error("Production candidate apply is not authorised")
  }
  if (mayApplyProductionCandidate()) {
    throw new Error("Production candidate apply is not authorised")
  }
  if (!PRODUCTION_CANDIDATE_COMPLETENESS.hostedApplyAuthorised) {
    // Rehearsal is the only permitted path; hosted apply stays closed.
  }

  const db = new PGlite()
  const started = Date.now()
  await preparePlatform(db)
  const baseline = await applyChain(db, { through: VERIFIED_PRODUCTION.previousCanonicalMigration.version })
  await applySql(db, overlayFixtureSql(), "production overlay structural fixture")
  const countryMatchBefore = await probeCountryMatch(db)
  assertCountryMatch(countryMatchBefore, "before candidate")

  const applied: CandidateRehearsalResult["applied"] = []
  for (const step of productionCandidateApplySteps()) {
    const entry = sourceEntry(step)
    const durationMs = await applySql(
      db,
      candidateSql(step),
      `candidate ${step.reservedVersion} from ${entry.filename} (${step.action})`,
    )
    applied.push({
      version: step.reservedVersion!,
      filename: entry.filename,
      action: step.action,
      durationMs,
    })
  }

  const countryMatchAfter = await probeCountryMatch(db)
  assertCountryMatch(countryMatchAfter, "after candidate")

  return {
    db,
    result: {
      executor: DISPOSABLE_REHEARSAL_EXECUTOR,
      baselineHead: baseline.head,
      overlayFixtureApplied: true,
      overlayHostedByteIdentityVerified: false,
      countryMatchBefore,
      countryMatchAfter,
      applied,
      withheld: productionCandidateWithheldSteps().filter(step => step.action === "withhold").map(step => step.sourceVersion),
      excluded: productionCandidateWithheldSteps().filter(step => step.action === "exclude").map(step => step.sourceVersion),
      totalMs: Date.now() - started,
    },
  }
}

export function candidateCounts() {
  const steps = productionCandidateSteps()
  const apply = productionCandidateApplySteps()
  return {
    overlayPreserved: steps.filter(step => step.action === "preserve_overlay").length,
    restated: apply.filter(step => step.action === "restate_after_overlay" || step.action === "apply_restated_sql").length,
    originalSql: apply.filter(step => step.action === "apply_original_sql").length,
    apply: apply.length,
    withheld: productionCandidateWithheldSteps().filter(step => step.action === "withhold").length,
    excluded: productionCandidateWithheldSteps().filter(step => step.action === "exclude").length,
    expectedLedgerRows: expectedCandidateRemote().length,
    missingFromProduction: missingFromProduction().length,
    recoveredBusinessSchema: classifiedBy("recovered_business_schema").length,
  }
}
