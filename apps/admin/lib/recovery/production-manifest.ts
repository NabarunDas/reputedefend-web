/**
 * Batch 2B Production migration reconciliation.
 *
 * Classifies the 205 canonical repository migrations against the independently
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
  | "prerequisite_restatement"
  | "recovered_business_schema"
  | "manual_review"
  | "production_applicable"

export type ProductionReplacementKind = "none" | "restate_after_overlay" | "apply_original_sql" | "skip"

export type ProductionDisposition = {
  classification: ProductionClassification
  blockedByLedgerOrder: boolean
  dependsOn: readonly string[]
  replacement: ProductionReplacementKind
  reservedReplacementVersion: string | null
}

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
  blockedByLedgerOrder: boolean
  dependsOn: readonly string[]
  replacement: ProductionReplacementKind
  reservedReplacementVersion: string | null
  authorisedToApply: false
  reason: string
}

/**
 * Canonical versions required on Production whose timestamps sit between
 * `20261014170000` and the preserved overlay `20261017114946`. Supabase will
 * not apply the original version numbers because Production latest is already
 * later. Restate after the overlay. Do not skip the required objects.
 */
export const PRODUCTION_PREREQUISITE_VERSIONS = [
  "20261014234000",
  "20261015013000",
  "20261015140000",
  "20261015153000",
] as const

export const PRODUCTION_PREREQUISITE_RESTATEMENTS = [
  {
    sourceVersion: "20261014234000",
    sourceFilename: "20261014234000_paid_service_acceptance_v1.sql",
    sha256: "ed84be1e49691de8bb9ef5b09a74f020ce0005ef2db11aac0aa56c240cb0f357",
    reservedReplacementVersion: "20261017120000",
    reservedReplacementName: "paid_service_acceptance_prod_v1",
    dependsOn: [] as const,
    requiredDml: "INSERT INTO public.paid_service_agreement_catalogue for PS-2026-10-14.2 as SOLICITOR_REVIEW, operative false. Keep that catalogue row; it is required functionality, not DEV test data.",
  },
  {
    sourceVersion: "20261015013000",
    sourceFilename: "20261015013000_paid_service_acceptance_gate_v1.sql",
    sha256: "07574cbafe371bfedeb1a3ab0f7a21f16773a0a52febc8d97ca8cfc31ac36b19",
    reservedReplacementVersion: "20261017120100",
    reservedReplacementName: "paid_service_acceptance_gate_prod_v1",
    dependsOn: ["20261014234000"] as const,
    requiredDml: null,
  },
  {
    sourceVersion: "20261015140000",
    sourceFilename: "20261015140000_commercial_eligibility_gate_v1.sql",
    sha256: "a14121f741b2c1dbd5f0e980a401c3f33419fcd77f269f4e8b6eb2c60d2e95d1",
    reservedReplacementVersion: "20261017120200",
    reservedReplacementName: "commercial_eligibility_gate_prod_v1",
    dependsOn: ["20261014234000"] as const,
    requiredDml: "INSERT INTO public.seller_vat_position for the not-VAT-registered seller fact. Keep it; it is company configuration, not DEV test data.",
  },
  {
    sourceVersion: "20261015153000",
    sourceFilename: "20261015153000_payment_lane_isolation_v1.sql",
    sha256: "9bbd0fd9eee9cc3502a85cad3bdcd948023a621a09010108d15ad057bdc3e6d1",
    reservedReplacementVersion: "20261017120300",
    reservedReplacementName: "payment_lane_isolation_prod_v1",
    dependsOn: ["20261014234000", "20261015013000", "20261015140000"] as const,
    requiredDml: null,
  },
] as const

/**
 * Recovered DEV-HISTORY-01 files that create production business objects.
 * Classified from SQL (tables and functions), not from `_dev_` filenames.
 */
export const PRODUCTION_RECOVERED_BUSINESS_SCHEMA_VERSIONS = [
  "20261016175917",
  "20261017111446",
  "20261017215625",
  "20261019163645",
] as const

/**
 * True DEV workers and test infrastructure. Not production business schema.
 */
export const PRODUCTION_DEV_ONLY_VERSIONS = [
  "20261015230000",
  "20261021132018",
  "20261023221042",
  "20261026180000",
  "20261026190000",
  "20261029000000",
  "20261029010000",
  "20261222210000",
] as const

/**
 * Explicit SQL object dependencies. Not inferred from containsDataChange.
 */
export const PRODUCTION_SQL_DEPENDENCIES = [
  {
    version: "20261015013000",
    requires: ["20261014234000"],
    objects: ["public.paid_service_acceptances", "public.paid_service_agreement_catalogue"],
  },
  {
    version: "20261015153000",
    requires: [],
    objects: ["admin_private.payment_provider_lane"],
  },
  {
    version: "20261019163645",
    requires: [],
    objects: ["public.case_assessments", "public.admin_case_assessment_command_v1"],
  },
  {
    version: "20261024233701",
    requires: ["20261019163645"],
    objects: ["public.case_assessments"],
  },
  {
    version: "20261030130000",
    requires: ["20261019163645"],
    objects: ["public.case_assessments"],
  },
] as const

export const PRODUCTION_PINNED_CHECKSUMS = {
  "20261014234000": "ed84be1e49691de8bb9ef5b09a74f020ce0005ef2db11aac0aa56c240cb0f357",
  "20261015013000": "07574cbafe371bfedeb1a3ab0f7a21f16773a0a52febc8d97ca8cfc31ac36b19",
  "20261015140000": "a14121f741b2c1dbd5f0e980a401c3f33419fcd77f269f4e8b6eb2c60d2e95d1",
  "20261015153000": "9bbd0fd9eee9cc3502a85cad3bdcd948023a621a09010108d15ad057bdc3e6d1",
  "20261016175917": "147c2475b5ed2b596191b5c7d8c9b124995dc056da9b5a528639c70a943c7382",
  "20261017111446": "a35e909f07ad535b5a5a46fe9278d85f99883ca51a3ed89df798f0d734c6b444",
  "20261017113702": "1bba4beca6371a30e3bae5e07e1fed5d8c55fd02fdd34ae4eb949af5d84ca1f3",
  "20261017215625": "498937cfdf285e21d510269640eedf4e0851e15449c41b81e7816d0310e5f689",
  "20261019163645": "59cf85ef08606b940c2387a84b6bb8ba0a823769f605096b7bb7b055c7618c7c",
  "20261024233701": "9a3e66b3c5637ce5cad4f9baa5e2f560c59d0edd70dee2bdf930fcf824f88a3a",
  "20261030130000": "52a683ec10ee90607bd2c27a5c6c954704ace404a2c9610071a26788530327cd",
} as const

/**
 * Future Production apply order. None of these steps is authorised in this change.
 */
export const PRODUCTION_DEPENDENCY_ORDER = [
  "Confirm schema_migrations latest is 20261017114946 get_help_legacy_country_match_prod_v1. Do not replay it.",
  "Restate 20261014234000 as reserved 20261017120000 paid_service_acceptance_prod_v1, keeping the SOLICITOR_REVIEW catalogue insert.",
  "Restate 20261015013000 as reserved 20261017120100 paid_service_acceptance_gate_prod_v1.",
  "Restate 20261015140000 as reserved 20261017120200 commercial_eligibility_gate_prod_v1, keeping the seller_vat_position insert.",
  "Restate 20261015153000 as reserved 20261017120300 payment_lane_isolation_prod_v1.",
  "Do not apply 20261017113702. The overlay already supplies country-match.",
  "Restate ledger-blocked recovered business schema 20261016175917 and 20261017111446 after the overlay if those functions are required.",
  "Apply original 20261019163645 (creates public.case_assessments) before 20261024233701 or 20261030130000.",
  "Apply 20261024233701 and 20261030130000 only after public.case_assessments exists.",
  "Never add 20261223232003.",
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
  "pendingMigrations() contains 20270102160000. Hosted ledger is 207 / 206 applied. 20270102160000_customer_guard_subscription_authority_current_v1.sql is source-only. Do not apply without owner approval. Do not apply it to Production. 20270102140000_customer_payment_retry_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102140000. Do not apply it to Production. 20270102120000_customer_evidence_begin_receipt_current_v1.sql is applied once to canonical DEV. Never replay 20270102120000. Do not apply it to Production. 20270101200000_monitoring_preserve_customer_identity_v1.sql is applied once to canonical DEV. Never replay 20270101200000. Do not apply it to Production. 20270101180000_sequence_function_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20270101180000. Do not apply it to Production. 20261231230000_telloya_customer_email_copy_draft_v1.sql is applied once to canonical DEV. Never replay it. Do not apply it to Production. 20261231120000_telloya_enquiry_review_historical_access_v1.sql is applied once to canonical DEV. Never replay it. Do not apply it to Production. 20261230120000_public_table_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay it. Do not apply it to Production.",
] as const

const DEV_ONLY = new Set<string>(PRODUCTION_DEV_ONLY_VERSIONS)
const ENVIRONMENT_SPECIFIC = new Set<string>(PRODUCTION_ENVIRONMENT_SPECIFIC_VERSIONS)
const INTAKE_CONFLICT = new Set<string>(PRODUCTION_INTAKE_CONFLICT_VERSIONS)
const DESTRUCTIVE = new Set<string>(PRODUCTION_DESTRUCTIVE_VERSIONS)
const PREREQUISITE = new Set<string>(PRODUCTION_PREREQUISITE_VERSIONS)
const RECOVERED_BUSINESS = new Set<string>(PRODUCTION_RECOVERED_BUSINESS_SCHEMA_VERSIONS)
const DEPENDENCY_BY_VERSION = new Map<string, readonly string[]>(
  PRODUCTION_SQL_DEPENDENCIES.map(item => [item.version, [...item.requires]]),
)
const RESTATEMENT_BY_SOURCE = new Map<string, string>(
  PRODUCTION_PREREQUISITE_RESTATEMENTS.map(item => [item.sourceVersion, item.reservedReplacementVersion]),
)

function blockedByLedgerOrder(version: string): boolean {
  return version > HISTORICAL_PRODUCTION_HEAD.version && version < PRODUCTION_SPECIFIC_LEDGER_ENTRY.version
}

function dependsOn(version: string): readonly string[] {
  return DEPENDENCY_BY_VERSION.get(version) ?? []
}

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
    case "prerequisite_restatement":
      return "Required Production functionality whose original version is earlier than the preserved overlay 20261017114946. Restate after the overlay. Do not skip it because containsDataChange is true or because the timestamp sits between the canonical head and the overlay."
    case "recovered_business_schema":
      if (entry.version === "20261019163645") {
        return "Recovered SQL creates public.case_assessments. 20261030130000 and 20261024233701 depend on that table. Filename contains _dev_ but the objects are production business schema. Original version is after the overlay, so apply the pinned original SQL, not a skip."
      }
      if (blockedByLedgerOrder(entry.version)) {
        return "Recovered DEV-HISTORY-01 SQL creates production business functions. Original version is earlier than the overlay, so restate after 20261017114946. Classification is from SQL objects, not the _dev_ filename."
      }
      return "Recovered DEV-HISTORY-01 SQL creates production business functions. Classification is from SQL objects, not the _dev_ filename. Original version is after the overlay."
    case "dev_only":
      return "DEV worker, DEV mail/payment claim, or DEV test-number infrastructure. Do not apply to Production."
    case "manual_review":
      if (INTAKE_CONFLICT.has(entry.version)) {
        return "Replaces public.create_case_intake_v1. Production already has a country-match overlay that this statement must preserve."
      }
      if (DESTRUCTIVE.has(entry.version)) {
        return "Contains a top-level DROP TABLE. Requires a reviewed Production restatement."
      }
      if (entry.containsDataChange) {
        return "Unreviewed DML outside a function body. Named required DML (paid-service catalogue, seller VAT position) is classified as prerequisite_restatement instead of skipped."
      }
      return "Requires a reviewed Production restatement."
    case "production_applicable":
      if (dependsOn(entry.version).includes("20261019163645")) {
        return "Additive schema that Production does not yet have. SQL depends on public.case_assessments from 20261019163645. Not authorised to apply in Batch 2B."
      }
      return "Additive schema that Production does not yet have. Not authorised to apply in Batch 2B."
    default:
      return "Unclassified."
  }
}

function replacementFor(version: string, classification: ProductionClassification): ProductionDisposition {
  const ledgerBlocked = blockedByLedgerOrder(version)
  const required = dependsOn(version)
  if (classification === "prerequisite_restatement") {
    return {
      classification,
      blockedByLedgerOrder: true,
      dependsOn: required,
      replacement: "restate_after_overlay",
      reservedReplacementVersion: RESTATEMENT_BY_SOURCE.get(version) ?? null,
    }
  }
  if (classification === "recovered_business_schema") {
    return {
      classification,
      blockedByLedgerOrder: ledgerBlocked,
      dependsOn: required,
      replacement: ledgerBlocked ? "restate_after_overlay" : "apply_original_sql",
      reservedReplacementVersion: null,
    }
  }
  if (classification === "environment_specific" || classification === "dev_only") {
    return {
      classification,
      blockedByLedgerOrder: ledgerBlocked,
      dependsOn: required,
      replacement: "skip",
      reservedReplacementVersion: null,
    }
  }
  return {
    classification,
    blockedByLedgerOrder: ledgerBlocked,
    dependsOn: required,
    replacement: "none",
    reservedReplacementVersion: null,
  }
}

export function classifyCanonicalMigration(entry: MigrationEntry): ClassifiedCanonicalMigration {
  let classification: ProductionClassification
  if (entry.version <= HISTORICAL_PRODUCTION_HEAD.version) classification = "already_on_production"
  else if (ENVIRONMENT_SPECIFIC.has(entry.version)) classification = "environment_specific"
  else if (PREREQUISITE.has(entry.version)) classification = "prerequisite_restatement"
  else if (RECOVERED_BUSINESS.has(entry.version)) classification = "recovered_business_schema"
  else if (DEV_ONLY.has(entry.version)) classification = "dev_only"
  else if (INTAKE_CONFLICT.has(entry.version) || DESTRUCTIVE.has(entry.version)) classification = "manual_review"
  else if (entry.containsDataChange) classification = "manual_review"
  else classification = "production_applicable"

  const disposition = replacementFor(entry.version, classification)
  return {
    version: entry.version,
    filename: entry.filename,
    classification,
    containsDataChange: entry.containsDataChange,
    blockedByLedgerOrder: disposition.blockedByLedgerOrder,
    dependsOn: disposition.dependsOn,
    replacement: disposition.replacement,
    reservedReplacementVersion: disposition.reservedReplacementVersion,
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
    prerequisite_restatement: 0,
    recovered_business_schema: 0,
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
      "Production applied 41 canonical versions through 20261014170000, then 20261017114946. Preserve that overlay. Do not apply original 20261014234000, 20261015013000, 20261015140000 or 20261015153000 — those version numbers are earlier than the overlay — and do not skip them. Restate them after the overlay in that order as reserved 20261017120000–20261017120300. Then apply 20261019163645 before 20261024233701 or 20261030130000.",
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
      "20261113120000 drops telloya offer-mail test tables if they exist. Production does not have those DEV tables, so the drops are a no-op. The 29 December candidate applies the original file after that review because later offer-mail functions declare those table types. Batch 2B still does not authorise a hosted apply.",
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
