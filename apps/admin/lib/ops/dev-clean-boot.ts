/**
 * OPS-DEV-R1 — reproducible clean DEV boot plan (source-only).
 *
 * Never connects to hosted Supabase. Never resets profilerelaunch-dev.
 * Never writes passwords, Stripe objects, email, or Production.
 */

import { createHash } from "node:crypto"
import { logicalName, migrationVersion, validateMigrationHistory, type HistoryReport } from "../recovery/history"
import {
  appliedMigrationHead,
  migrationChain,
  pendingMigrations,
  type MigrationEntry,
} from "../recovery/manifest"
import { repositoryMigrationFilenames } from "../recovery/harness"

/** Hosted DEV project that this tooling is allowed to *describe*. Apply stays closed. */
export const DEV_ALLOWED_PROJECT_REF = "rmzozuiamjcclvtgutgd"
export const PROD_FORBIDDEN_PROJECT_REF = "cxwwekdzkkjjbiyofrov"
export const ADMIN_BOOTSTRAP_EMAIL = "admin@profilerelaunch.com"
export const VERIFIED_LIVE_LEDGER_COUNT = 127
export const VERIFIED_LIVE_LEDGER_HEAD = "20261128140000"

/**
 * Live `schema_migrations` omits these three foundation files (issue #190).
 * A disposable rebuild still applies them from source. Hosted reset must not
 * invent extra ledger rows without ChatGPT reconciliation.
 */
export const LIVE_LEDGER_OMITTED_FOUNDATION: readonly string[] = [
  "20260915120000_core_data_foundation_v1.sql",
  "20260915193000_case_intake_transaction_v1.sql",
  "20260916000000_relaunch_guard_data_foundation_v1.sql",
]

/** Hosted approved Telloya SA fingerprint recorded by OPS-DEV-R1. Body is not in this package. */
export const HOSTED_TELLOYA_AGREEMENT = {
  versionRef: "TELLOYA-REVIEW-2026-11-28-B",
  contentHash: "3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4",
} as const

export const CLEAN_BOOT_CATALOGUE = {
  sellerVat: "NOT_VAT_REGISTERED",
  currency: "GBP",
  cadence: "MONTH",
  taxBehaviour: "NOT_APPLICABLE",
  plans: [
    { tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120 },
    { tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300 },
    { tier: "PRO", label: "Pro", amountMinor: 12000, includedMinutes: 500 },
  ],
  guardLocationMinor: 999,
  overagePerMinuteMinor: 25,
  locationCap: 1,
} as const

export const DISPOSABLE_AGREEMENT_VERSION_REF = "TELLOYA-OPS-DEV-R1-DISPOSABLE"
export const DISPOSABLE_AGREEMENT_TITLE = "Telloya disposable clean-boot agreement"
export const DISPOSABLE_AGREEMENT_BODY =
  "DISPOSABLE OPS-DEV-R1 AGREEMENT. Not a customer contract. Not the hosted TELLOYA-REVIEW-2026-11-28-B body. Do not copy this hash onto hosted DEV."
export const DISPOSABLE_AGREEMENT_CANCELLATION =
  "This disposable fixture ends with the disposable database. It is not a customer cancellation term."
export const DISPOSABLE_AGREEMENT_CONFIRMATIONS = [
  { key: "business_authority", label: "I can accept this offer for the business." },
] as const

export type CleanBootTarget = "disposable" | "hosted-dev" | "production" | "unknown"

export type CleanBootMode = "dry-run" | "apply"

export function classifyTarget(input: {
  target?: string
  projectRef?: string
}): { target: CleanBootTarget; allowed: boolean; reason: string } {
  const targetRaw = (input.target ?? "disposable").trim().toLowerCase()
  const projectRef = (input.projectRef ?? "").trim()
  if (targetRaw === "production" || projectRef === PROD_FORBIDDEN_PROJECT_REF) {
    return { target: "production", allowed: false, reason: "Production is forbidden for OPS-DEV-R1." }
  }
  if (targetRaw === "hosted-dev") {
    if (projectRef && projectRef !== DEV_ALLOWED_PROJECT_REF) {
      return { target: "unknown", allowed: false, reason: "Hosted target is not the approved DEV project ref." }
    }
    return {
      target: "hosted-dev",
      allowed: true,
      reason: "Hosted DEV may be described. Apply, reset, and remote db reset stay closed.",
    }
  }
  if (targetRaw === "disposable" || targetRaw === "pglite") {
    return { target: "disposable", allowed: true, reason: "Disposable PGlite is the only apply target." }
  }
  return { target: "unknown", allowed: false, reason: "Unknown target. Use disposable or hosted-dev." }
}

export function resolveMode(input: { apply?: boolean; dryRun?: boolean; target: CleanBootTarget }): {
  mode: CleanBootMode
  allowed: boolean
  reason: string
} {
  const applyRequested = input.apply === true && input.dryRun !== true
  if (!applyRequested) {
    return { mode: "dry-run", allowed: true, reason: "Dry-run is the default. No database is changed." }
  }
  if (input.target !== "disposable") {
    return {
      mode: "apply",
      allowed: false,
      reason: "Apply is refused outside a disposable database. Hosted DEV stays the rollback snapshot.",
    }
  }
  return { mode: "apply", allowed: true, reason: "Apply is limited to an in-process disposable database." }
}

export type MigrationInventoryRow = {
  version: string
  filename: string
  kind: MigrationEntry["kind"]
  appliedToDev: boolean
  containsDataChange: boolean
  safeToReplay: false
  onRepositoryDisk: boolean
  inVerifiedLiveLedger: boolean
}

export type MigrationInventory = {
  repositoryFileCount: number
  manifestCount: number
  appliedToDevCount: number
  pendingCount: number
  verifiedLiveLedgerCount: number
  verifiedLiveLedgerHead: string
  repositoryHead: string
  pendingFilenames: string[]
  omittedFromLiveLedger: string[]
  missingFromDisk: string[]
  extraOnDisk: string[]
  rows: MigrationInventoryRow[]
  reproducibleFromSource: boolean
}

export function inventorySourceMigrations(diskFilenames: readonly string[] = repositoryMigrationFilenames()): MigrationInventory {
  const disk = new Set(diskFilenames)
  const omitted = new Set(LIVE_LEDGER_OMITTED_FOUNDATION)
  const rows: MigrationInventoryRow[] = migrationChain.map(entry => ({
    version: entry.version,
    filename: entry.filename,
    kind: entry.kind,
    appliedToDev: entry.appliedToDev,
    containsDataChange: entry.containsDataChange,
    safeToReplay: false,
    onRepositoryDisk: disk.has(entry.filename),
    inVerifiedLiveLedger: entry.appliedToDev && !omitted.has(entry.filename),
  }))
  const missingFromDisk = rows.filter(row => !row.onRepositoryDisk).map(row => row.filename)
  const extraOnDisk = diskFilenames.filter(name => !migrationChain.some(entry => entry.filename === name))
  const pending = pendingMigrations()
  const appliedToDevCount = rows.filter(row => row.appliedToDev).length
  const verifiedLiveLedgerCount = rows.filter(row => row.inVerifiedLiveLedger).length
  return {
    repositoryFileCount: diskFilenames.length,
    manifestCount: rows.length,
    appliedToDevCount,
    pendingCount: pending.length,
    verifiedLiveLedgerCount,
    verifiedLiveLedgerHead: VERIFIED_LIVE_LEDGER_HEAD,
    repositoryHead: appliedMigrationHead.version,
    pendingFilenames: pending.map(entry => entry.filename),
    omittedFromLiveLedger: [...LIVE_LEDGER_OMITTED_FOUNDATION],
    missingFromDisk,
    extraOnDisk,
    rows,
    reproducibleFromSource:
      missingFromDisk.length === 0
      && extraOnDisk.length === 0
      && pending.length === 0
      && verifiedLiveLedgerCount === VERIFIED_LIVE_LEDGER_COUNT
      && appliedMigrationHead.version === VERIFIED_LIVE_LEDGER_HEAD,
  }
}

export type AdminBootstrapPlan = {
  email: string
  requiresExistingAuthUser: true
  copiesPassword: false
  inventsVerification: false
  steps: string[]
  sqlPreview: string
}

export function planAdminBootstrap(existingAuthUserId: string | null): AdminBootstrapPlan | { ok: false; reason: string } {
  if (!existingAuthUserId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existingAuthUserId)) {
    return {
      ok: false,
      reason: "Admin bootstrap needs the UUID of a pre-existing auth.users row. Do not invent a password or a verified identity.",
    }
  }
  return {
    email: ADMIN_BOOTSTRAP_EMAIL,
    requiresExistingAuthUser: true,
    copiesPassword: false,
    inventsVerification: false,
    steps: [
      "Confirm auth.users already contains the owner Admin account with email admin@profilerelaunch.com and a real email_confirmed_at from Auth, not from SQL.",
      "Link public.admin_identity.auth_user_id to that UUID and set enabled=true.",
      "Do not insert auth.users passwords, hashes, or fake email_confirmed_at on hosted DEV.",
      "OTP challenge_hash stays null until a genuine Admin sign-in.",
    ],
    sqlPreview: [
      "-- Preview only. Hosted apply is closed.",
      "UPDATE public.admin_identity",
      `SET auth_user_id = '${existingAuthUserId}'::uuid, enabled = true`,
      "WHERE singleton",
      "  AND EXISTS (",
      "    SELECT 1 FROM auth.users u",
      `    WHERE u.id = '${existingAuthUserId}'::uuid`,
      `      AND lower(u.email) = '${ADMIN_BOOTSTRAP_EMAIL}'`,
      "      AND u.email_confirmed_at IS NOT NULL",
      "      AND u.deleted_at IS NULL",
      "  );",
    ].join("\n"),
  }
}

export const FORBIDDEN_HOSTED_OPERATIONS = [
  "supabase db reset --remote",
  "DISABLE TRIGGER",
  "session_replication_role = replica",
  "DROP protected history",
  "TRUNCATE customer/enquiry/case/quote/payment tables on hosted DEV",
] as const

export type CleanBootPlan = {
  mode: CleanBootMode
  target: CleanBootTarget
  allowed: boolean
  reasons: string[]
  inventory: MigrationInventory
  keepCurrentDevAsRollback: true
  preferredCutover: "new isolated DEV branch or project, then Preview remapping after checks"
  hostedReset: "closed"
}

export function buildCleanBootPlan(input: {
  target?: string
  projectRef?: string
  apply?: boolean
  dryRun?: boolean
}): CleanBootPlan {
  const classified = classifyTarget(input)
  const mode = resolveMode({ apply: input.apply, dryRun: input.dryRun, target: classified.target })
  const inventory = inventorySourceMigrations()
  const reasons = [classified.reason, mode.reason]
  if (!inventory.reproducibleFromSource) {
    reasons.push("Source inventory is not a complete 127-entry live ledger match. Stop before any hosted cutover.")
  }
  reasons.push("Current profilerelaunch-dev is the rollback snapshot until a new isolated environment passes checks.")
  return {
    mode: mode.mode,
    target: classified.target,
    allowed: classified.allowed && mode.allowed && (mode.mode === "dry-run" || classified.target === "disposable"),
    reasons,
    inventory,
    keepCurrentDevAsRollback: true,
    preferredCutover: "new isolated DEV branch or project, then Preview remapping after checks",
    hostedReset: "closed",
  }
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

export function remoteHistoryFromInventory(inventory: MigrationInventory) {
  return inventory.rows
    .filter(row => row.inVerifiedLiveLedger)
    .map(row => ({ version: row.version, name: logicalName(row.filename) }))
}

export function expectedRemoteVersions(inventory: MigrationInventory): string[] {
  return remoteHistoryFromInventory(inventory).map(row => row.version)
}

/**
 * Reconcile source against the operator-verified 127-row live ledger.
 * The three omitted foundation files stay in source and in `appliedToDev`,
 * so the validator reports them as applied-not-in-remote. That is issue #190,
 * not a green light to rewrite hosted `schema_migrations`.
 */
export function reconcileVerifiedLiveLedger(
  inventory: MigrationInventory = inventorySourceMigrations(),
): HistoryReport {
  return validateMigrationHistory({
    repoFilenames: repositoryMigrationFilenames(),
    remote: remoteHistoryFromInventory(inventory),
  })
}

export function renderInventoryLines(inventory: MigrationInventory): string[] {
  return inventory.rows.map(row =>
    [
      row.version,
      row.inVerifiedLiveLedger ? "live" : "source-only",
      row.filename,
    ].join("\t"),
  )
}

export { migrationVersion }
