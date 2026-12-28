/**
 * Batch 2B Production migration reconciliation.
 *
 * Classifies the 199 canonical repository migrations against the independently
 * verified Production ledger. It never connects to Production, never applies a
 * migration, never changes environment variables, and never authorises an apply.
 */

import {
  DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY,
  HISTORICAL_PRODUCTION_HEAD,
  PRODUCTION_SPECIFIC_LEDGER_ENTRY,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import { chainThrough, migrationChain, type MigrationEntry } from "./manifest"
import type { HistoryEnvironment, RemoteMigration } from "./history"
import { logicalName, migrationVersion } from "./history"

export type ProductionClassification =
  | "already_on_production"
  | "production_specific_preserved"
  | "excluded_dev_infrastructure"
  | "environment_specific"
  | "dev_only"
  | "manual_review"
  | "production_applicable"

export type ProductionHazardKind =
  | "ordering_dependency"
  | "destructive_operation"
  | "environment_specific_data"
  | "migration_conflict"

export type ProductionHazard = {
  kind: ProductionHazardKind
  versions: readonly string[]
  detail: string
}

export type ClassifiedCanonicalMigration = {
  version: string
  filename: string
  classification: ProductionClassification
  containsDataChange: boolean
  authorisedToApply: false
  reason: string
}

/**
 * Recovered DEV-HISTORY-01 statements, DEV workers, and DEV mail/payment
 * infrastructure. These must not be applied to Production.
 */
export const PRODUCTION_DEV_ONLY_VERSIONS = [
  "20261015230000",
  "20261016175917",
  "20261017111446",
  "20261017145801",
  "20261017210826",
  "20261017215625",
  "20261019163645",
  "20261021132018",
  "20261023221042",
  "20261026180000",
  "20261026190000",
  "20261029000000",
  "20261029010000",
  "20261222210000",
] as const

/** DEV statement whose Production equivalent is already applied. */
export const PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS = ["20261017113702"] as const

/**
 * CREATE OR REPLACE of public.create_case_intake_v1. Production already has
 * the country-match overlay; a later intake replacement must keep that logic.
 */
export const PRODUCTION_INTAKE_CONFLICT_VERSIONS = ["20261227160000"] as const

/** Top-level DROP TABLE in the migration file, not only inside a function. */
export const PRODUCTION_DESTRUCTIVE_VERSIONS = ["20261113120000"] as const

export const PRODUCTION_AUTOMATION_SAFEGUARDS = {
  billingDisabled: true,
  paymentSchedulingDisabled: true,
  outboundEmailDisabled: true,
  otherAutomationDisabled: true,
  thisChangeAppliesMigrations: false,
  thisChangeChangesProductionEnv: false,
  thisChangeActivatesServices: false,
  thisChangeMergesToMain: false,
} as const

export const PRODUCTION_BACKUP_REQUIREMENTS = {
  approvedRecoveryObjectivesApply: true,
  currentAwsApprovedMigrationHead: VERIFIED_PRODUCTION.awsApprovedMigrationHead,
  currentAwsHeadOmitsProductionSpecificRow: true,
  beforeAnyFutureApply:
    "Take a new Production backup that records 42 schema_migrations rows, latest 20261017114946 get_help_legacy_country_match_prod_v1, and previous canonical 20261014170000. Do not apply any missing migration until that backup has passed completed-marker, manifest, and archive checksum checks.",
} as const

export const PRODUCTION_RECOVERY_STRATEGY = {
  restoreFromLastVerifiedBackup: true,
  doNotReplayAppliedMigrations: true,
  doNotInsertSchemaMigrationRows: true,
  preserveProductionSpecificRow: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
  excludeDevInfrastructure: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
  reValidateBaselineAfterRestore: true,
} as const

export const PRODUCTION_POST_MIGRATION_CHECKS = [
  "Production schema_migrations row count is 42.",
  "Latest version is 20261017114946 get_help_legacy_country_match_prod_v1.",
  "Previous canonical version is 20261014170000 evidence_content_sha256_v1.",
  "20261223232003 is absent.",
  "PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED is false and no Production payment cron exists.",
  "Production outbound mail remains disabled: COMMUNICATIONS_SEND_ENABLED unset, no Production mail cron.",
  "Billing and other automation flags remain off.",
  "pendingMigrations() in the repository remains empty.",
] as const

const DEV_ONLY = new Set<string>(PRODUCTION_DEV_ONLY_VERSIONS)
const ENVIRONMENT_SPECIFIC = new Set<string>(PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS)
const INTAKE_CONFLICT = new Set<string>(PRODUCTION_INTAKE_CONFLICT_VERSIONS)
const DESTRUCTIVE = new Set<string>(PRODUCTION_DESTRUCTIVE_VERSIONS)

export function productionCanonicalHead(): MigrationEntry {
  const head = migrationChain.find(entry => entry.version === HISTORICAL_PRODUCTION_HEAD.version)
  if (!head) throw new Error(`missing canonical Production head ${HISTORICAL_PRODUCTION_HEAD.version}`)
  return head
}

export function alreadyOnProduction(): MigrationEntry[] {
  return chainThrough(HISTORICAL_PRODUCTION_HEAD.version)
}

export function missingFromProduction(): MigrationEntry[] {
  return migrationChain.filter(entry => entry.version > HISTORICAL_PRODUCTION_HEAD.version)
}

function reasonFor(entry: MigrationEntry, classification: ProductionClassification): string {
  switch (classification) {
    case "already_on_production":
      return "Present on independently verified Production as a canonical repository version."
    case "environment_specific":
      return "DEV country-match statement. Production already has 20261017114946 get_help_legacy_country_match_prod_v1."
    case "dev_only":
      return "DEV-only worker, recovered DEV-HISTORY-01 statement, or DEV test infrastructure. Do not apply to Production."
    case "manual_review":
      if (INTAKE_CONFLICT.has(entry.version)) {
        return "Replaces public.create_case_intake_v1. Production already has a country-match overlay that this statement must preserve."
      }
      if (DESTRUCTIVE.has(entry.version)) {
        return "Contains a top-level DROP TABLE. Requires a reviewed Production restatement."
      }
      if (entry.containsDataChange) {
        return "Contains DML outside a function body. Requires a reviewed Production restatement; do not replay DEV data."
      }
      return "Requires a reviewed Production restatement."
    case "production_applicable":
      return "Additive schema that Production does not yet have. Not authorised to apply in Batch 2B."
    default:
      return "Unclassified."
  }
}

export function classifyCanonicalMigration(entry: MigrationEntry): ClassifiedCanonicalMigration {
  let classification: ProductionClassification
  if (entry.version <= HISTORICAL_PRODUCTION_HEAD.version) classification = "already_on_production"
  else if (ENVIRONMENT_SPECIFIC.has(entry.version)) classification = "environment_specific"
  else if (DEV_ONLY.has(entry.version)) classification = "dev_only"
  else if (INTAKE_CONFLICT.has(entry.version) || DESTRUCTIVE.has(entry.version) || entry.containsDataChange) {
    classification = "manual_review"
  } else classification = "production_applicable"

  return {
    version: entry.version,
    filename: entry.filename,
    classification,
    containsDataChange: entry.containsDataChange,
    authorisedToApply: false,
    reason: reasonFor(entry, classification),
  }
}

export function classifiedCanonicalMigrations(): ClassifiedCanonicalMigration[] {
  return migrationChain.map(classifyCanonicalMigration)
}

export function classifiedBy(classification: ProductionClassification): ClassifiedCanonicalMigration[] {
  return classifiedCanonicalMigrations().filter(entry => entry.classification === classification)
}

export function productionClassificationCounts(): Record<ProductionClassification, number> {
  const counts: Record<ProductionClassification, number> = {
    already_on_production: 0,
    production_specific_preserved: 0,
    excluded_dev_infrastructure: 0,
    environment_specific: 0,
    dev_only: 0,
    manual_review: 0,
    production_applicable: 0,
  }
  for (const entry of classifiedCanonicalMigrations()) {
    counts[entry.classification] += 1
  }
  return counts
}

export const PRODUCTION_NON_REPOSITORY_LEDGER = [
  {
    classification: "production_specific_preserved" as const,
    version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
    authorisedToApply: false as const,
    reason: PRODUCTION_SPECIFIC_LEDGER_ENTRY.purpose,
  },
  {
    classification: "excluded_dev_infrastructure" as const,
    version: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version,
    name: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name,
    authorisedToApply: false as const,
    reason: DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.purpose,
  },
] as const

export const PRODUCTION_HAZARDS: readonly ProductionHazard[] = [
  {
    kind: "ordering_dependency",
    versions: [HISTORICAL_PRODUCTION_HEAD.version, PRODUCTION_SPECIFIC_LEDGER_ENTRY.version],
    detail:
      "Production applied 41 canonical versions through 20261014170000, then 20261017114946. Any future apply must start after that preserved overlay and must not insert versions between those two rows.",
  },
  {
    kind: "migration_conflict",
    versions: ["20261017113702", "20261227160000"],
    detail:
      "Do not apply the DEV country-match file. A later CREATE OR REPLACE of public.create_case_intake_v1 (20261227160000) must keep public._intake_country_key comparisons already present on Production.",
  },
  {
    kind: "destructive_operation",
    versions: [...PRODUCTION_DESTRUCTIVE_VERSIONS],
    detail:
      "20261113120000 drops telloya offer-mail test tables if they exist. Production does not have those DEV tables; the file still needs a reviewed restatement before any apply.",
  },
  {
    kind: "environment_specific_data",
    versions: [PRODUCTION_SPECIFIC_LEDGER_ENTRY.version],
    detail:
      "The Production country-match statement does not rewrite stored location.country values. Do not run a DEV data backfill against Production to 'align' country text.",
  },
]

export const PRODUCTION_PREFLIGHT = {
  expectedProjectRef: VERIFIED_PRODUCTION.projectRef,
  expectedRowCount: VERIFIED_PRODUCTION.recordedMigrationCount,
  expectedLatest: {
    version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name,
  },
  expectedPreviousCanonical: {
    version: HISTORICAL_PRODUCTION_HEAD.version,
    name: HISTORICAL_PRODUCTION_HEAD.name,
  },
  forbiddenVersions: [DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version],
  authorisedToApply: false as const,
  automation: PRODUCTION_AUTOMATION_SAFEGUARDS,
} as const

export type ProductionBaselineFindingCode =
  | "wrong_environment"
  | "remote_history_unavailable"
  | "remote_history_malformed"
  | "row_count_mismatch"
  | "canonical_prefix_mismatch"
  | "missing_production_specific"
  | "unexpected_production_specific"
  | "forbidden_dev_infrastructure"
  | "unexpected_remote_version"
  | "apply_not_authorised"

export type ProductionBaselineFinding = {
  code: ProductionBaselineFindingCode
  detail: string
  version: string | null
}

export type ProductionBaselineReport = {
  status: "clean" | "diverged" | "blocked"
  compared: number
  findings: readonly ProductionBaselineFinding[]
}

function finding(
  code: ProductionBaselineFindingCode,
  detail: string,
  version: string | null = null,
): ProductionBaselineFinding {
  return { code, detail, version }
}

function validRemoteRow(row: unknown): row is RemoteMigration {
  if (typeof row !== "object" || row === null) return false
  const candidate = row as Partial<RemoteMigration>
  return /^\d{14}$/.test(candidate.version ?? "") && typeof candidate.name === "string" && candidate.name.length > 0
}

export function expectedProductionRemote(): RemoteMigration[] {
  return [
    ...alreadyOnProduction().map(entry => ({ version: entry.version, name: logicalName(entry.filename) })),
    { version: PRODUCTION_SPECIFIC_LEDGER_ENTRY.version, name: PRODUCTION_SPECIFIC_LEDGER_ENTRY.name },
  ]
}

/**
 * Validates a Production schema_migrations transcription against the Batch 2B
 * baseline. Clean does not authorise applying missing migrations.
 */
export function validateProductionBaseline(input: {
  remote: readonly RemoteMigration[] | null
  environment?: HistoryEnvironment
  candidates?: readonly string[]
}): ProductionBaselineReport {
  const findings: ProductionBaselineFinding[] = []
  if (input.environment?.kind !== "production" || input.environment.projectRef !== VERIFIED_PRODUCTION.projectRef) {
    findings.push(finding(
      "wrong_environment",
      "Production baseline validation is granted only for ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov)",
    ))
    return { status: "blocked", compared: 0, findings }
  }
  if (input.remote === null) {
    findings.push(finding("remote_history_unavailable", "Production remote history was not supplied"))
    return { status: "blocked", compared: 0, findings }
  }
  if (input.remote.some(row => !validRemoteRow(row))) {
    findings.push(finding("remote_history_malformed", "Production remote history has a malformed row"))
    return { status: "blocked", compared: 0, findings }
  }

  const expected = expectedProductionRemote()
  if (input.remote.length !== expected.length) {
    findings.push(finding(
      "row_count_mismatch",
      `Production records ${input.remote.length} migrations; the verified baseline is ${expected.length}`,
    ))
  }

  const canonical = alreadyOnProduction()
  for (const [index, entry] of canonical.entries()) {
    const row = input.remote[index]
    const name = logicalName(entry.filename)
    if (!row || row.version !== entry.version || row.name !== name) {
      findings.push(finding(
        "canonical_prefix_mismatch",
        `Production row ${index + 1} must be ${entry.version} ${name}`,
        entry.version,
      ))
    }
  }

  const last = input.remote[canonical.length]
  if (
    !last
    || last.version !== PRODUCTION_SPECIFIC_LEDGER_ENTRY.version
    || last.name !== PRODUCTION_SPECIFIC_LEDGER_ENTRY.name
  ) {
    findings.push(finding(
      "missing_production_specific",
      `Production latest must be ${PRODUCTION_SPECIFIC_LEDGER_ENTRY.version} ${PRODUCTION_SPECIFIC_LEDGER_ENTRY.name}`,
      PRODUCTION_SPECIFIC_LEDGER_ENTRY.version,
    ))
  }

  for (const row of input.remote) {
    if (row.version === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.version
      || row.name === DEV_ONLY_INFRASTRUCTURE_LEDGER_ENTRY.name) {
      findings.push(finding(
        "forbidden_dev_infrastructure",
        "DEV-only infrastructure 20261223232003 must not appear on Production",
        row.version,
      ))
    }
    const expectedVersions = new Set(expected.map(item => item.version))
    if (!expectedVersions.has(row.version)) {
      if (row.version === PRODUCTION_SPECIFIC_LEDGER_ENTRY.version) {
        if (row.name !== PRODUCTION_SPECIFIC_LEDGER_ENTRY.name) {
          findings.push(finding(
            "unexpected_production_specific",
            `Production version ${row.version} is recorded as ${row.name}`,
            row.version,
          ))
        }
      } else {
        findings.push(finding(
          "unexpected_remote_version",
          `Production contains ${row.version} ${row.name}, which is outside the verified baseline`,
          row.version,
        ))
      }
    }
  }

  for (const candidate of input.candidates ?? []) {
    findings.push(finding(
      "apply_not_authorised",
      `${candidate} is not authorised to apply in Batch 2B`,
      migrationVersion(candidate),
    ))
  }

  return {
    status: findings.length === 0 ? "clean" : findings.some(item => item.code === "wrong_environment" || item.code === "remote_history_unavailable" || item.code === "remote_history_malformed") ? "blocked" : "diverged",
    compared: Math.min(input.remote.length, expected.length),
    findings,
  }
}

export function mayApplyProductionMigrations(_report: ProductionBaselineReport): boolean {
  return false
}
