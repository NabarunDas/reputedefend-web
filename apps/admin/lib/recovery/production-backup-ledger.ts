/**
 * Production backup and restore ledger policy.
 *
 * Current Step 22B recovery points are the independently verified 42-row
 * overlay baseline. Repository HEAD and AWS ApprovedMigrationHead are not
 * that identity. Historical 41-row canonical backups remain valid archives
 * but are not current restore points.
 */

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { VERIFIED_PRODUCTION } from "./canonical-dev"
import { expectedProductionRemote } from "./production-manifest"

const pinUrl = new URL("./production-baseline-ledger.json", import.meta.url)

export const PRODUCTION_BASELINE_LEDGER_DIGEST =
  "4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
export const HISTORICAL_CANONICAL_LEDGER_DIGEST =
  "0cda43e307616842bef9d2301fa2e9d893f3c2e55015ae27bbd2aa82ffff84d9"
export const PRODUCTION_BASELINE_LEDGER_ROW_COUNT = 42
export const PRODUCTION_OVERLAY_HEAD = `${VERIFIED_PRODUCTION.latestMigration.version}|${VERIFIED_PRODUCTION.latestMigration.name}`
export const PRODUCTION_PREVIOUS_CANONICAL_HEAD =
  `${VERIFIED_PRODUCTION.previousCanonicalMigration.version}|${VERIFIED_PRODUCTION.previousCanonicalMigration.name}`

export type ProductionLedgerPolicy =
  | "current_overlay_baseline"
  | "historical_canonical_head"
  | "approved_candidate"
  | "incomplete_historical_manifest"
  | "rejected"

export type LedgerRow = { version: string; name: string }

export type LedgerClassification = {
  policy: ProductionLedgerPolicy
  digest: string
  rowCount: number
  head: string
  currentRestoreEligible: boolean
  migrationAligned: boolean
  reasons: string[]
}

export function ledgerIdentity(rows: readonly LedgerRow[]): string {
  return createHash("sha256")
    .update(rows.map(row => `${row.version}|${row.name}`).join("\n"), "utf8")
    .digest("hex")
}

export function parseLedgerLines(text: string): LedgerRow[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const match = /^([0-9]{14})\|([A-Za-z0-9_-]+)$/.exec(line)
      if (!match) throw new Error(`unexpected ledger line: ${line}`)
      return { version: match[1], name: match[2] }
    })
}

export function pinnedProductionBaselineLedger(): LedgerRow[] {
  const pin = JSON.parse(readFileSync(pinUrl, "utf8")) as {
    digest: string
    ledger: LedgerRow[]
  }
  if (pin.digest !== PRODUCTION_BASELINE_LEDGER_DIGEST) {
    throw new Error("pinned Production baseline JSON digest constant mismatch")
  }
  const rows = pin.ledger
  if (ledgerIdentity(rows) !== PRODUCTION_BASELINE_LEDGER_DIGEST) {
    throw new Error("pinned Production baseline JSON identity mismatch")
  }
  if (ledgerIdentity(expectedProductionRemote()) !== PRODUCTION_BASELINE_LEDGER_DIGEST) {
    throw new Error("expectedProductionRemote identity drifted from the pinned baseline")
  }
  return rows
}

export function classifyProductionLedger(
  rows: readonly LedgerRow[],
  options: { candidateRows?: readonly LedgerRow[] } = {},
): LedgerClassification {
  const digest = ledgerIdentity(rows)
  const head = rows.length === 0 ? "" : `${rows.at(-1)!.version}|${rows.at(-1)!.name}`
  const reasons: string[] = []

  if (digest === PRODUCTION_BASELINE_LEDGER_DIGEST && rows.length === PRODUCTION_BASELINE_LEDGER_ROW_COUNT) {
    return {
      policy: "current_overlay_baseline",
      digest,
      rowCount: rows.length,
      head,
      currentRestoreEligible: true,
      migrationAligned: true,
      reasons: ["Matches the independently verified 42-row Production overlay baseline."],
    }
  }

  if (digest === HISTORICAL_CANONICAL_LEDGER_DIGEST && rows.length === 41) {
    return {
      policy: "historical_canonical_head",
      digest,
      rowCount: rows.length,
      head,
      currentRestoreEligible: false,
      migrationAligned: false,
      reasons: [
        "Historical 41-row canonical ledger ending 20261014170000. Valid archive, not a current Step 22B recovery point.",
      ],
    }
  }

  const candidateRows = options.candidateRows
  if (candidateRows && digest === ledgerIdentity(candidateRows) && rows.length === candidateRows.length) {
    return {
      policy: "approved_candidate",
      digest,
      rowCount: rows.length,
      head,
      currentRestoreEligible: false,
      migrationAligned: false,
      reasons: [
        "Matches the Production release candidate resulting ledger. That is a future apply identity, not the current restore baseline.",
      ],
    }
  }

  if (rows.some(row => row.version === VERIFIED_PRODUCTION.latestMigration.version)
    && rows.at(-1)?.name !== VERIFIED_PRODUCTION.latestMigration.name) {
    reasons.push("Overlay version is present with the wrong name.")
  } else if (!rows.some(row => row.version === VERIFIED_PRODUCTION.latestMigration.version)) {
    reasons.push("Overlay 20261017114946 is missing.")
  } else if (rows.filter(row => row.version.startsWith("202610171149")).length > 1) {
    reasons.push("Extra overlay-adjacent ledger rows are present.")
  } else {
    reasons.push("Ordered ledger identity does not match the approved Production baseline.")
  }

  return {
    policy: "rejected",
    digest,
    rowCount: rows.length,
    head,
    currentRestoreEligible: false,
    migrationAligned: false,
    reasons,
  }
}

export type BackupManifest = {
  backup_format?: unknown
  backup_id?: unknown
  source_project_ref?: unknown
  database_migration_head?: unknown
  migration_aligned?: unknown
  ledger_digest?: unknown
  ledger_policy?: unknown
  ledger_row_count?: unknown
  overlay_version?: unknown
  previous_canonical?: unknown
  files?: unknown
}

export function validateBackupManifest(
  manifest: BackupManifest,
  options: {
    backupId?: string
    sourceProjectRef?: string
    archiveChecksum?: { expected: string; actual: string }
    completedMarker?: BackupManifest | null
  } = {},
): { ok: boolean; classification: LedgerClassification | null; errors: string[] } {
  const errors: string[] = []
  if (manifest.backup_format !== "profilerelaunch-logical-v1") {
    errors.push("backup_format is not profilerelaunch-logical-v1")
  }
  if (options.backupId && manifest.backup_id !== options.backupId) {
    errors.push("backup_id does not match the requested archive")
  }
  const expectedSource = options.sourceProjectRef ?? VERIFIED_PRODUCTION.projectRef
  if (manifest.source_project_ref !== expectedSource) {
    errors.push(`source_project_ref is not ${expectedSource}`)
  }
  if (options.archiveChecksum && options.archiveChecksum.expected !== options.archiveChecksum.actual) {
    errors.push("archive SHA-256 does not match the sidecar checksum")
  }
  if (options.completedMarker && JSON.stringify(options.completedMarker) !== JSON.stringify(manifest)) {
    errors.push("completed marker does not match the backup manifest")
  }
  const files = Array.isArray(manifest.files) ? manifest.files : []
  const required = ["roles.sql", "schema.sql", "data.sql", "history_schema.sql", "history_data.sql"]
  for (const file of required) {
    if (!files.includes(file)) errors.push(`manifest files list is missing ${file}`)
  }

  if (typeof manifest.ledger_digest !== "string" || typeof manifest.ledger_policy !== "string") {
    const classification: LedgerClassification = {
      policy: "incomplete_historical_manifest",
      digest: "",
      rowCount: 0,
      head: typeof manifest.database_migration_head === "string" ? manifest.database_migration_head : "",
      currentRestoreEligible: false,
      migrationAligned: false,
      reasons: [
        "Manifest lacks ledger_digest/ledger_policy. Historical archives remain identifiable but are not current Step 22B recovery points.",
      ],
    }
    if (manifest.migration_aligned === true) {
      errors.push("historical migration_aligned=true is not current overlay restore eligibility")
    }
    return { ok: false, classification, errors: [...errors, ...classification.reasons] }
  }

  const overlayOk = manifest.overlay_version === VERIFIED_PRODUCTION.latestMigration.version
    && manifest.previous_canonical === VERIFIED_PRODUCTION.previousCanonicalMigration.version
    && manifest.ledger_row_count === PRODUCTION_BASELINE_LEDGER_ROW_COUNT
    && manifest.ledger_digest === PRODUCTION_BASELINE_LEDGER_DIGEST
    && manifest.ledger_policy === "current_overlay_baseline"
    && manifest.migration_aligned === true
    && manifest.database_migration_head === PRODUCTION_OVERLAY_HEAD

  if (!overlayOk) {
    errors.push("manifest is not the current 42-row overlay restore identity")
  }

  const classification: LedgerClassification = overlayOk
    ? {
        policy: "current_overlay_baseline",
        digest: PRODUCTION_BASELINE_LEDGER_DIGEST,
        rowCount: PRODUCTION_BASELINE_LEDGER_ROW_COUNT,
        head: PRODUCTION_OVERLAY_HEAD,
        currentRestoreEligible: true,
        migrationAligned: true,
        reasons: ["Manifest matches the approved Production overlay baseline."],
      }
    : {
        policy: typeof manifest.ledger_policy === "string"
          ? (manifest.ledger_policy as ProductionLedgerPolicy)
          : "rejected",
        digest: String(manifest.ledger_digest),
        rowCount: Number(manifest.ledger_row_count ?? 0),
        head: String(manifest.database_migration_head ?? ""),
        currentRestoreEligible: false,
        migrationAligned: false,
        reasons: errors.slice(),
      }

  return { ok: errors.length === 0 && overlayOk, classification, errors }
}

export const AWS_APPROVED_MIGRATION_HEAD_OPERATOR_PLAN = {
  liveRecordedHead: VERIFIED_PRODUCTION.awsApprovedMigrationHead,
  templateDefault: "20261004223358_data_api_default_privileges_hardening_v1",
  proposedParameter: "20261017114946_get_help_legacy_country_match_prod_v1",
  deployFromThisChange: false,
  instruction:
    "After a fresh Production backup whose ledger_policy is current_overlay_baseline, an operator may update the CloudFormation ApprovedMigrationHead parameter to 20261017114946_get_help_legacy_country_match_prod_v1. This package does not deploy that change.",
} as const
