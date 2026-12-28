/**
 * Compares three independent views of the migration chain: the files in the
 * repository, the manifest of what has been applied, and remote migration
 * history supplied by an operator.
 *
 * This module reports. It never connects to a database, never applies a
 * migration and never repairs history. It fails closed: when remote history is
 * missing or unreadable the result is `blocked`, never `clean`, because an
 * unverified chain is not a verified one.
 *
 * Canonical DEV (`zxrpyhqjlkkyjphctiam`) may contain exactly one extra hosted
 * row that is not a repository migration: `20261223232003`
 * `dev_only_mail_scheduler_extensions`. That row is recognised only when the
 * caller identifies that project. It is not a generic unknown-remote exception.
 *
 * Production (`cxwwekdzkkjjbiyofrov`) may contain exactly one extra hosted row
 * that is not a repository migration: `20261017114946`
 * `get_help_legacy_country_match_prod_v1`. That row is recognised only when the
 * caller identifies Production. It must not be replayed, copied into
 * `supabase/migrations`, or granted on DEV. A 42-row Production transcription
 * still fails this DEV-chain validator (`applied_not_in_remote`); use
 * `validateProductionBaseline` for the Production ledger. This validator never
 * authorises a Production apply, including a complete DEV ledger plus that
 * overlay. Legacy DEV, local rehearsals, unknown environments, wrong versions
 * or names, duplicates, and replay attempts remain fail-closed.
 */

import { identifiesProductionProjectRef } from "../../../../lib/isolation/resources"
import {
  CANONICAL_DEV,
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  LEGACY_DEV,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
} from "./canonical-dev"
import { manifestFilenames, migrationChain } from "./manifest"

/** One row of `supabase migration list`, as transcribed by an operator. */
export type RemoteMigration = { version: string; name: string }

/**
 * Which hosted (or local) ledger a remote history transcription belongs to.
 * The DEV-only infrastructure row is recognised only for canonical DEV with
 * the exact project ref. Unknown or omitted environments stay fail-closed.
 */
export type HistoryEnvironmentKind = "canonical_dev" | "legacy_dev" | "production" | "local_rehearsal"

export type HistoryEnvironment = {
  kind: HistoryEnvironmentKind
  projectRef?: string
}

export const CANONICAL_DEV_HISTORY_ENVIRONMENT = {
  kind: "canonical_dev",
  projectRef: CANONICAL_DEV.projectRef,
} as const satisfies HistoryEnvironment

export const LEGACY_DEV_HISTORY_ENVIRONMENT = {
  kind: "legacy_dev",
  projectRef: LEGACY_DEV.projectRef,
} as const satisfies HistoryEnvironment

export const PRODUCTION_HISTORY_ENVIRONMENT = {
  kind: "production",
  projectRef: HISTORICAL_PRODUCTION_HEAD.projectRef,
} as const satisfies HistoryEnvironment

export const LOCAL_REHEARSAL_HISTORY_ENVIRONMENT = {
  kind: "local_rehearsal",
} as const satisfies HistoryEnvironment

const AUTHORISED_INFRASTRUCTURE: RemoteMigration = {
  version: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  name: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name,
}

const AUTHORISED_PRODUCTION_SPECIFIC: RemoteMigration = {
  version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
  name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
}

export function isAuthorisedCanonicalDevInfrastructureEntry(row: RemoteMigration): boolean {
  return row.version === AUTHORISED_INFRASTRUCTURE.version && row.name === AUTHORISED_INFRASTRUCTURE.name
}

export function environmentAllowsCanonicalDevInfrastructure(environment: HistoryEnvironment | undefined): boolean {
  return environment?.kind === "canonical_dev" && environment.projectRef === CANONICAL_DEV.projectRef
}

function recognisedCanonicalDevInfrastructure(
  row: RemoteMigration,
  environment: HistoryEnvironment | undefined,
  alreadyRecognised: boolean,
): boolean {
  return (
    !alreadyRecognised
    && environmentAllowsCanonicalDevInfrastructure(environment)
    && isAuthorisedCanonicalDevInfrastructureEntry(row)
  )
}

function isDevOnlyInfrastructureCandidate(version: string, name: string): boolean {
  return version === AUTHORISED_INFRASTRUCTURE.version || name === AUTHORISED_INFRASTRUCTURE.name
}

export function isAuthorisedProductionSpecificEntry(row: RemoteMigration): boolean {
  return row.version === AUTHORISED_PRODUCTION_SPECIFIC.version && row.name === AUTHORISED_PRODUCTION_SPECIFIC.name
}

export function environmentAllowsProductionSpecific(environment: HistoryEnvironment | undefined): boolean {
  return environment?.kind === "production" && environment.projectRef === HISTORICAL_PRODUCTION_HEAD.projectRef
}

function recognisedProductionSpecific(
  row: RemoteMigration,
  environment: HistoryEnvironment | undefined,
  alreadyRecognised: boolean,
): boolean {
  return (
    !alreadyRecognised
    && environmentAllowsProductionSpecific(environment)
    && isAuthorisedProductionSpecificEntry(row)
  )
}

function isProductionSpecificCandidate(version: string, name: string): boolean {
  return version === AUTHORISED_PRODUCTION_SPECIFIC.version || name === AUTHORISED_PRODUCTION_SPECIFIC.name
}

export type HistoryFindingCode =
  | "remote_history_unavailable"
  | "remote_history_malformed"
  | "applied_file_missing"
  | "repo_file_unmanifested"
  | "applied_not_in_remote"
  | "remote_not_in_repo"
  | "duplicate_logical_migration"
  | "version_drift"
  | "applied_migration_renamed"
  | "order_divergence"
  | "replay_of_applied_migration"
  | "foundation_treated_as_new"
  | "production_apply_not_authorised"

export type HistoryFinding = {
  code: HistoryFindingCode
  detail: string
  version: string | null
  name: string | null
}

export type HistoryStatus = "clean" | "diverged" | "blocked"

export type HistoryReport = {
  status: HistoryStatus
  /** Number of manifest entries the validator was able to compare. */
  compared: number
  findings: readonly HistoryFinding[]
  /** Environment the transcription was labelled as. Production never authorises apply. */
  environmentKind: HistoryEnvironmentKind | null
}

export type HistoryInput = {
  /** Migration filenames present in `supabase/migrations/`. */
  repoFilenames: readonly string[]
  /** Remote history, or null when it could not be collected. */
  remote: readonly RemoteMigration[] | null
  /** Migrations an operator proposes to apply next. */
  candidates?: readonly string[]
  /**
   * Hosted project this remote history was transcribed from. Omit for a
   * local rehearsal of the repository chain. The DEV-only infrastructure
   * exception is granted only when this identifies canonical DEV
   * (`zxrpyhqjlkkyjphctiam`) exactly. The Production-specific country-match
   * exception is granted only when this identifies Production
   * (`cxwwekdzkkjjbiyofrov`) exactly.
   */
  environment?: HistoryEnvironment
}

/** `20261001175315_google_integration_readiness_v1.sql` -> `google_integration_readiness_v1`. */
export function logicalName(filename: string): string {
  return filename.replace(/^\d+_/, "").replace(/\.sql$/, "")
}

/** `20261001175315_google_integration_readiness_v1.sql` -> `20261001175315`. */
export function migrationVersion(filename: string): string {
  return filename.replace(/_.*$/, "").replace(/\.sql$/, "")
}

function finding(code: HistoryFindingCode, detail: string, version: string | null, name: string | null): HistoryFinding {
  return { code, detail, version, name }
}

function identifiesProductionTarget(environment: HistoryEnvironment | undefined): boolean {
  if (!environment) return false
  return environment.kind === "production" || identifiesProductionProjectRef(environment.projectRef)
}

function historyReport(
  status: HistoryStatus,
  compared: number,
  findings: readonly HistoryFinding[],
  environment: HistoryEnvironment | undefined,
): HistoryReport {
  const environmentKind = environment?.kind ?? null
  if (!identifiesProductionTarget(environment)) {
    return { status, compared, findings, environmentKind }
  }
  const productionFinding = finding(
    "production_apply_not_authorised",
    "validateMigrationHistory never authorises a Production apply, including a complete DEV ledger plus the Production overlay, and including a Production project ref labelled canonical_dev, preview, or anything else. Use validateProductionBaseline. mayApplyProductionMigrations remains false.",
    null,
    null,
  )
  const nextFindings = findings.some(item => item.code === "production_apply_not_authorised")
    ? findings
    : [...findings, productionFinding]
  return {
    status: status === "blocked" ? "blocked" : "diverged",
    compared,
    findings: nextFindings,
    environmentKind,
  }
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    seen.add(value)
  }
  return [...repeated]
}

function validRemoteRow(row: unknown): row is RemoteMigration {
  if (typeof row !== "object" || row === null) return false
  const candidate = row as Partial<RemoteMigration>
  return /^\d{14}$/.test(candidate.version ?? "") && typeof candidate.name === "string" && candidate.name.length > 0
}

export function validateMigrationHistory(input: HistoryInput): HistoryReport {
  const findings: HistoryFinding[] = []
  const manifestFiles = manifestFilenames()
  const repoFiles = [...input.repoFilenames].sort()

  for (const filename of manifestFiles) {
    if (!repoFiles.includes(filename)) {
      const version = migrationVersion(filename)
      const renamed = repoFiles.find(name => migrationVersion(name) === version)
      if (renamed) {
        findings.push(finding(
          "applied_migration_renamed",
          `applied migration ${filename} now appears in the repository as ${renamed}; an applied migration must never be renamed`,
          version,
          logicalName(filename),
        ))
      } else {
        findings.push(finding(
          "applied_file_missing",
          `applied migration ${filename} is absent from the repository`,
          version,
          logicalName(filename),
        ))
      }
    }
  }

  for (const filename of repoFiles) {
    if (manifestFiles.includes(filename)) continue
    if (manifestFiles.some(name => migrationVersion(name) === migrationVersion(filename))) continue
    findings.push(finding(
      "repo_file_unmanifested",
      `repository migration ${filename} is not described by the manifest`,
      migrationVersion(filename),
      logicalName(filename),
    ))
  }

  for (const name of duplicates(repoFiles.map(logicalName))) {
    findings.push(finding(
      "duplicate_logical_migration",
      `logical migration ${name} appears more than once in the repository`,
      null,
      name,
    ))
  }

  if (input.remote === null) {
    findings.push(finding(
      "remote_history_unavailable",
      "remote migration history was not supplied; the chain cannot be confirmed and no migration may be applied",
      null,
      null,
    ))
    return historyReport("blocked", 0, findings, input.environment)
  }

  const malformed = input.remote.filter(row => !validRemoteRow(row))
  if (malformed.length > 0) {
    findings.push(finding(
      "remote_history_malformed",
      `${malformed.length} remote history row(s) are not a 14-digit version with a name; the chain cannot be confirmed`,
      null,
      null,
    ))
    return historyReport("blocked", 0, findings, input.environment)
  }

  const remote = [...input.remote]
  for (const name of duplicates(remote.map(row => row.name))) {
    findings.push(finding(
      "duplicate_logical_migration",
      `logical migration ${name} is recorded more than once in remote history`,
      null,
      name,
    ))
  }

  for (const entry of migrationChain) {
    if (!entry.appliedToDev) continue
    const name = logicalName(entry.filename)
    const byVersion = remote.find(row => row.version === entry.version)
    const byName = remote.filter(row => row.name === name)
    if (!byVersion && byName.length === 0) {
      findings.push(finding(
        "applied_not_in_remote",
        `${entry.filename} is recorded as applied but is absent from remote history`,
        entry.version,
        name,
      ))
      continue
    }
    if (!byVersion && byName.length > 0) {
      findings.push(finding(
        "version_drift",
        `${name} is applied remotely as version ${byName.map(row => row.version).join(", ")} but the repository carries version ${entry.version}`,
        entry.version,
        name,
      ))
      continue
    }
    if (byVersion && byVersion.name !== name) {
      findings.push(finding(
        "applied_migration_renamed",
        `version ${entry.version} is recorded remotely as ${byVersion.name} but as ${name} in the repository`,
        entry.version,
        name,
      ))
    }
  }

  const appliedVersions = new Set(migrationChain.filter(entry => entry.appliedToDev).map(entry => entry.version))
  let recognisedInfrastructure = false
  let recognisedProductionOverlay = false
  for (const row of remote) {
    if (appliedVersions.has(row.version)) continue
    if (repoFiles.some(filename => logicalName(filename) === row.name)) continue
    if (recognisedCanonicalDevInfrastructure(row, input.environment, recognisedInfrastructure)) {
      recognisedInfrastructure = true
      continue
    }
    if (recognisedProductionSpecific(row, input.environment, recognisedProductionOverlay)) {
      recognisedProductionOverlay = true
      continue
    }
    findings.push(finding(
      "remote_not_in_repo",
      `remote history contains ${row.version} ${row.name}, which the repository does not provide`,
      row.version,
      row.name,
    ))
  }

  const expectedOrder = migrationChain.filter(entry => entry.appliedToDev && remote.some(row => row.version === entry.version)).map(entry => entry.version)
  const remoteOrder = remote.filter(row => appliedVersions.has(row.version)).map(row => row.version)
  if (expectedOrder.join(",") !== remoteOrder.join(",")) {
    findings.push(finding(
      "order_divergence",
      `remote history order ${remoteOrder.join(" ")} does not match the manifest order ${expectedOrder.join(" ")}`,
      null,
      null,
    ))
  }

  for (const candidate of input.candidates ?? []) {
    const version = migrationVersion(candidate)
    const name = logicalName(candidate)
    if (isDevOnlyInfrastructureCandidate(version, name)) {
      findings.push(finding(
        "replay_of_applied_migration",
        `${candidate} is DEV-only infrastructure provenance (${AUTHORISED_INFRASTRUCTURE.version} ${AUTHORISED_INFRASTRUCTURE.name}) and must not be replayed or added to any migration chain`,
        version,
        name,
      ))
    } else if (isProductionSpecificCandidate(version, name)) {
      findings.push(finding(
        "replay_of_applied_migration",
        `${candidate} is the Production-specific country-match statement (${AUTHORISED_PRODUCTION_SPECIFIC.version} ${AUTHORISED_PRODUCTION_SPECIFIC.name}) and must not be replayed or copied into supabase/migrations`,
        version,
        name,
      ))
    } else if (appliedVersions.has(version) || remote.some(row => row.version === version || row.name === name)) {
      findings.push(finding(
        "replay_of_applied_migration",
        `${candidate} is already applied; replaying it is never permitted`,
        version,
        name,
      ))
    }
    const entry = migrationChain.find(item => item.filename === candidate)
    if (entry?.kind === "foundation") {
      findings.push(finding(
        "foundation_treated_as_new",
        `${candidate} is a foundation migration and cannot be treated as a new additive change`,
        version,
        name,
      ))
    }
  }

  return historyReport(
    findings.length === 0 ? "clean" : "diverged",
    migrationChain.filter(entry => entry.appliedToDev).length,
    findings,
    input.environment,
  )
}

/** A chain may only be extended when validation is clean. Production is never authorised. */
export function mayApplyMigrations(report: HistoryReport): boolean {
  return (
    report.status === "clean"
    && report.environmentKind !== "production"
    && !report.findings.some(item => item.code === "production_apply_not_authorised")
  )
}
