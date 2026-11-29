/**
 * OPS-DEV-R2 — manual bootstrap of profilerelaunch-clean-dev.
 *
 * Never targets profilerelaunch-dev or Production. Never embeds secrets.
 * Default is dry-run. Hosted apply is a printed official CLI command only.
 */

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { telloyaR907ProposedConfirmations } from "../commercial/telloya-r9-07-review-agreement"
import { inventorySourceMigrations } from "./dev-clean-boot"
import { CLEAN_BOOT_CATALOGUE, HOSTED_TELLOYA_AGREEMENT, PROD_FORBIDDEN_PROJECT_REF } from "./dev-clean-boot"
import { migrationChain } from "../recovery/manifest"
import { repositoryMigrationFilenames } from "../recovery/harness"
import {
  CLEAN_DEV_PROJECT_REF,
  ROLLBACK_DEV_PROJECT_REF,
  SECRET_CLEAN_DEV_DB_URL,
  databaseUrlLooksSafe,
} from "./dev-clean-r2-url"

export {
  CLEAN_DEV_PROJECT_REF,
  CLEAN_DEV_DIRECT_HOST,
  CLEAN_DEV_POOLER_HOST,
  CLEAN_DEV_POOLER_USER,
  ROLLBACK_DEV_PROJECT_REF,
  SECRET_CLEAN_DEV_DB_URL,
  databaseUrlLooksSafe,
  parseCleanDevDatabaseUrl,
} from "./dev-clean-r2-url"

export const CLEAN_DEV_PROJECT_NAME = "profilerelaunch-clean-dev"
export const CANONICAL_MIGRATION_COUNT = 130
export const CANONICAL_LEDGER_HEAD = "20261128140000"
export const PINNED_SUPABASE_CLI = "2.119.0"
export const APPROVED_TELLOYA_TITLE = "Telloya — Paid Service Agreement"
export const APPROVED_TELLOYA_BODY_SHA256 = "9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26"
export const APPROVED_TELLOYA_BODY_BYTES = 9986
export const APPROVED_TELLOYA_CANCELLATION_SHA256 = "b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1"
export const APPROVED_TELLOYA_CANCELLATION_CHARS = 888
export const APPROVED_TELLOYA_AGREEMENT_ID = "34a60592-d948-4f11-9f11-731ff93bf5ef"
export const GITHUB_ENVIRONMENT = "ops-dev-r2-clean-dev"
export const SECRET_SUPABASE_ACCESS_TOKEN = "CLEAN_DEV_SUPABASE_ACCESS_TOKEN"
export const SHARED_PRICE_SEEDS = [
  { serviceCode: "GUIDED_RELAUNCH", displayName: "Guided Relaunch", amountMinor: 9900 },
  { serviceCode: "GUIDED_REVIEW", displayName: "Guided Review", amountMinor: 5900 },
  { serviceCode: "MANAGED_RELAUNCH", displayName: "Managed Relaunch", amountMinor: 29900 },
  { serviceCode: "MANAGED_REVIEW", displayName: "Managed Review", amountMinor: 14900 },
  { serviceCode: "RELAUNCH_GUARD", displayName: "Relaunch Guard", amountMinor: 999 },
] as const
export const SHARED_AGREEMENT_VERSIONS = [
  { versionId: "PS-2026-10-14.2", contentHash: "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4", kind: "omnibus" },
  { versionId: "PS-2026-10-22.GR", contentHash: "705a8fe4aa51242ed3d01102a920a2ca22391fa4aa6f60e2c449d14b437f8eb3", kind: "owner" },
  { versionId: "PS-2026-10-22.GV", contentHash: "56334ee14bb3c31b4144e339738cefbd28039c5a163785cc9aa7c9f8b85bbbe9", kind: "owner" },
  { versionId: "PS-2026-10-22.MR", contentHash: "725e0d769943852cef1ffe9dc12a0282bdd6c9ac7a7b2ef4c0fa16cbf637a269", kind: "owner" },
  { versionId: "PS-2026-10-22.MV", contentHash: "62a1ee6fbd1cc196103c1ae281592ed857c84df4e13a5158aa7334794ebbc784", kind: "owner" },
  { versionId: "PS-2026-10-22.GD", contentHash: "51da445b47ea6f2cc4671b3192c068c78ce81548a7f36a38e6ccc92607905f23", kind: "owner" },
] as const

const bodyPath = new URL("../../../../docs/ops/TELLOYA-REVIEW-2026-11-28-B.body.txt", import.meta.url)
const cancellationPath = new URL("../../../../docs/ops/TELLOYA-REVIEW-2026-11-28-B.cancellation.txt", import.meta.url)

export function sha256Utf8(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

/** PostgreSQL `jsonb::text` spacing for the locked composite hash. */
export function postgresJsonbText(value: unknown): string {
  return JSON.stringify(value).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/},{/g, '}, {')
}

export function loadApprovedTelloyaPackage(): {
  versionRef: typeof HOSTED_TELLOYA_AGREEMENT.versionRef
  title: typeof APPROVED_TELLOYA_TITLE
  body: string
  cancellation: string
  confirmations: typeof telloyaR907ProposedConfirmations
  bodySha256: string
  cancellationSha256: string
  contentHash: string
} {
  const body = readFileSync(bodyPath, "utf8")
  const cancellation = readFileSync(cancellationPath, "utf8")
  const confirmations = telloyaR907ProposedConfirmations
  const contentHash = sha256Utf8(
    [
      "TELLOYA",
      HOSTED_TELLOYA_AGREEMENT.versionRef,
      APPROVED_TELLOYA_TITLE,
      body,
      cancellation,
      postgresJsonbText(confirmations),
    ].join("\n"),
  )
  return {
    versionRef: HOSTED_TELLOYA_AGREEMENT.versionRef,
    title: APPROVED_TELLOYA_TITLE,
    body,
    cancellation,
    confirmations,
    bodySha256: sha256Utf8(body),
    cancellationSha256: sha256Utf8(cancellation),
    contentHash,
  }
}

export function assertApprovedTelloyaPackage(pack = loadApprovedTelloyaPackage()): string[] {
  const failures: string[] = []
  if (Buffer.byteLength(pack.body, "utf8") !== APPROVED_TELLOYA_BODY_BYTES) {
    failures.push(`body bytes ${Buffer.byteLength(pack.body, "utf8")} !== ${APPROVED_TELLOYA_BODY_BYTES}`)
  }
  if (pack.bodySha256 !== APPROVED_TELLOYA_BODY_SHA256) failures.push("body SHA-256 mismatch")
  if (pack.cancellation.length !== APPROVED_TELLOYA_CANCELLATION_CHARS) {
    failures.push(`cancellation chars ${pack.cancellation.length} !== ${APPROVED_TELLOYA_CANCELLATION_CHARS}`)
  }
  if (pack.cancellationSha256 !== APPROVED_TELLOYA_CANCELLATION_SHA256) failures.push("cancellation SHA-256 mismatch")
  if (pack.contentHash !== HOSTED_TELLOYA_AGREEMENT.contentHash) failures.push("composite content_hash mismatch")
  if (pack.body.includes("TELLOYA-OPS-DEV-R1-DISPOSABLE")) failures.push("synthetic disposable body is forbidden")
  if (pack.body.includes("REVIEW CANDIDATE — NOT APPROVED")) failures.push("R9-07 review marker is forbidden")
  return failures
}

export type R2Target = "clean-dev" | "rollback-dev" | "production" | "disposable" | "unknown"

export function classifyR2Target(input: { target?: string; projectRef?: string }): {
  target: R2Target
  allowed: boolean
  reason: string
} {
  const projectRef = (input.projectRef ?? "").trim()
  const targetRaw = (input.target ?? "").trim().toLowerCase()
  if (projectRef === PROD_FORBIDDEN_PROJECT_REF || targetRaw === "production") {
    return { target: "production", allowed: false, reason: "Production is forbidden for OPS-DEV-R2." }
  }
  if (projectRef === ROLLBACK_DEV_PROJECT_REF || targetRaw === "hosted-dev" || targetRaw === "rollback-dev") {
    return {
      target: "rollback-dev",
      allowed: false,
      reason: "profilerelaunch-dev is the rollback snapshot and must stay untouched.",
    }
  }
  if (targetRaw === "disposable" || targetRaw === "pglite") {
    return { target: "disposable", allowed: true, reason: "Disposable PGlite may apply the 130-file chain and approved configuration." }
  }
  if (projectRef === CLEAN_DEV_PROJECT_REF || targetRaw === "clean-dev") {
    return {
      target: "clean-dev",
      allowed: true,
      reason: "profilerelaunch-clean-dev may be described. Hosted apply stays closed unless the operator authorises the printed CLI.",
    }
  }
  return { target: "unknown", allowed: false, reason: "Unknown target. Use clean-dev, disposable, or an explicit project ref." }
}

/**
 * Pinned CLI 2.119.0 `db push` help lists --project-ref, --linked and --db-url.
 * OPS-DEV-R2 uses validated --db-url only. Do not mix --project-ref or --linked
 * with --db-url (mixed targeting).
 */
export function buildOfficialPushCommand(input: { apply: boolean }): string[] {
  return [
    "supabase",
    "db",
    "push",
    "--include-all",
    "--skip-vault",
    ...(input.apply ? [] : ["--dry-run"]),
    `--db-url=$${SECRET_CLEAN_DEV_DB_URL}`,
    "--yes",
  ]
}

export function canonicalMigrationVersions(): string[] {
  return repositoryMigrationFilenames().map(name => name.slice(0, 14))
}

export function assertCanonicalMigrationInventory(): string[] {
  const failures: string[] = []
  const files = repositoryMigrationFilenames()
  const versions = files.map(name => name.slice(0, 14))
  if (files.length !== CANONICAL_MIGRATION_COUNT) {
    failures.push(`source files ${files.length} !== ${CANONICAL_MIGRATION_COUNT}`)
  }
  if (migrationChain.length !== CANONICAL_MIGRATION_COUNT) {
    failures.push(`manifest ${migrationChain.length} !== ${CANONICAL_MIGRATION_COUNT}`)
  }
  if (versions[0] !== "20260915120000") failures.push("first version is not 20260915120000")
  if (versions.at(-1) !== CANONICAL_LEDGER_HEAD) failures.push(`head is not ${CANONICAL_LEDGER_HEAD}`)
  for (let i = 0; i < files.length; i += 1) {
    const expected = migrationChain[i]
    if (!expected) {
      failures.push(`extra file ${files[i]}`)
      break
    }
    if (expected.filename !== files[i] || expected.version !== versions[i]) {
      failures.push(`inventory mismatch at ${i}: ${files[i]}`)
      break
    }
    if (i > 0 && versions[i] <= versions[i - 1]) {
      failures.push(`versions are not strictly increasing at ${versions[i]}`)
      break
    }
  }
  return failures
}

export const HOSTED_RESTORE_PHASES = [
  {
    id: "migrations-dry-run",
    workflow: true,
    connects: "read-only preflight plus CLI dry-run",
    deliversApprovedCatalogue: false,
  },
  {
    id: "migrations-apply",
    workflow: true,
    connects: "CLI db push --db-url after a reviewed dry-run",
    deliversApprovedCatalogue: false,
  },
  {
    id: "admin-auth-bind",
    workflow: false,
    connects: "owner Auth confirmation then scripts/admin/bind-admin.sql",
    deliversApprovedCatalogue: false,
  },
  {
    id: "approved-config-restore",
    workflow: false,
    connects: "Authenticated Admin POST /api/operations/clean-dev-catalogue-restore after operator installs scripts/ops/ops-dev-r2-restore-rpc.sql; PGlite-proven library remains for disposable proof",
    deliversApprovedCatalogue: true,
  },
  {
    id: "hosted-verify-catalogue",
    workflow: false,
    connects: "read-only SQL after restore",
    deliversApprovedCatalogue: true,
  },
] as const

export function workflowDeliversApprovedCatalogue(): boolean {
  return HOSTED_RESTORE_PHASES.filter(phase => phase.workflow).every(phase => !phase.deliversApprovedCatalogue)
}

export type R2Plan = {
  allowed: boolean
  executeHosted: false
  target: R2Target
  reasons: string[]
  inventoryFiles: number
  expectedLedger: number
  command: string[]
  keepRollbackDevUntouched: true
}

export function buildR2Plan(input: {
  target?: string
  projectRef?: string
  apply?: boolean
  authorise?: string
  dbUrl?: string | null
}): R2Plan {
  const classified = classifyR2Target(input)
  const inventory = inventorySourceMigrations()
  const reasons = [classified.reason]
  const command = buildOfficialPushCommand({ apply: false })
  const inventoryFailures = assertCanonicalMigrationInventory()
  reasons.push(...inventoryFailures)
  if (command.includes(`--project-ref=${CLEAN_DEV_PROJECT_REF}`) || command.includes("--linked")) {
    reasons.push("Official command must not mix --project-ref or --linked with --db-url.")
  }
  if (input.apply && classified.target !== "disposable") {
    reasons.push("Hosted apply is not executed by this process. Print the official CLI and stop.")
  }
  if (classified.target === "clean-dev" && input.authorise && input.authorise !== CLEAN_DEV_PROJECT_REF) {
    reasons.push("Authorise value is not the clean DEV project ref.")
  }
  if (input.dbUrl) {
    const url = databaseUrlLooksSafe(input.dbUrl)
    if (!url.ok) reasons.push(url.reason)
  }
  const blocked = !classified.allowed || classified.target === "rollback-dev" || classified.target === "production"
  if (inventory.repositoryFileCount !== CANONICAL_MIGRATION_COUNT) {
    return {
      allowed: false,
      executeHosted: false,
      target: classified.target,
      reasons,
      inventoryFiles: inventory.repositoryFileCount,
      expectedLedger: CANONICAL_MIGRATION_COUNT,
      command,
      keepRollbackDevUntouched: true,
    }
  }
  return {
    allowed: !blocked && classified.target !== "unknown" && inventoryFailures.length === 0,
    executeHosted: false,
    target: classified.target,
    reasons,
    inventoryFiles: inventory.repositoryFileCount,
    expectedLedger: CANONICAL_MIGRATION_COUNT,
    command,
    keepRollbackDevUntouched: true,
  }
}

export const R2_FORBIDDEN = [
  "supabase db reset --remote",
  "supabase db push --remote=rmzozuiamjcclvtgutgd",
  "supabase db push --remote=cxwwekdzkkjjbiyofrov",
  "Dashboard apply_migration (new timestamps)",
  "DISABLE TRIGGER",
  "session_replication_role = replica",
  "TELLOYA-OPS-DEV-R1-DISPOSABLE as a customer contract",
] as const

export { CLEAN_BOOT_CATALOGUE, HOSTED_TELLOYA_AGREEMENT }
