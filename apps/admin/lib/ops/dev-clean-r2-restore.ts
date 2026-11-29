/**
 * OPS-DEV-R2 hosted approved-configuration restore plan.
 *
 * Migrations alone leave Telloya DRAFT/absent and shared agreements in
 * SOLICITOR_REVIEW. This module describes the operator-only restore after a
 * real Auth bind. Cursor never opens a hosted socket.
 */

import {
  APPROVED_TELLOYA_BODY_SHA256,
  CANONICAL_LEDGER_HEAD,
  CANONICAL_MIGRATION_COUNT,
  CLEAN_DEV_PROJECT_REF,
  HOSTED_TELLOYA_AGREEMENT,
  SHARED_AGREEMENT_VERSIONS,
  SHARED_PRICE_SEEDS,
  assertApprovedTelloyaPackage,
  loadApprovedTelloyaPackage,
} from "./dev-clean-r2"
import { evaluateHostedCatalogue, parseCleanDevDatabaseUrl } from "./dev-clean-r2-url"

export const RESTORE_MODULE = "apps/admin/lib/ops/dev-clean-approved-config.ts"
export const BIND_ADMIN_SQL = "scripts/admin/bind-admin.sql"
export const FORBIDDEN_DISPOSABLE_VERSION = "TELLOYA-OPS-DEV-R1-DISPOSABLE"

export type RestoreGateInput = {
  authoriseProjectRef?: string | null
  dbUrl?: string | null
  migrationRows?: number | null
  ledgerHead?: string | null
  adminBound?: boolean | null
  adminEmailConfirmed?: boolean | null
  apply?: boolean
}

export type RestorePlan = {
  allowed: boolean
  executeHosted: false
  reasons: string[]
  steps: string[]
  verify: string[]
  packageFailures: string[]
  telloyaVersionRef: string
  telloyaBodySha256: string
  telloyaContentHash: string
  sharedAgreementCount: number
  sharedPriceCount: number
  productCatalogueMustBe: "APPROVED"
}

export function buildHostedRestorePlan(input: RestoreGateInput = {}): RestorePlan {
  const pack = loadApprovedTelloyaPackage()
  const packageFailures = assertApprovedTelloyaPackage(pack)
  const reasons: string[] = []
  const steps = [
    "Confirm hosted ledger is 130 / 20261128140000 (migrations phase already green).",
    "Create admin@profilerelaunch.com in the NEW project Auth UI and complete real confirmation.",
    "Run scripts/admin/bind-admin.sql against zxrpyhqjlkkyjphctiam only.",
    "Sign in once with Admin OTP; do not invent email_confirmed_at.",
    "Apply scripts/ops/ops-dev-r2-restore-rpc.sql once on clean DEV (not a migration inventory change).",
    "On isolated clean-DEV Preview with ADMIN_CLEAN_DEV_CATALOGUE_RESTORE=true, sign in and POST /api/operations/clean-dev-catalogue-restore.",
    "RPC installs Telloya -B + plans and re-approves shared agreements with new-environment evidence (not copied old-DEV timestamps).",
    "Run catalogue verify SQL: content_hash 3594efd8…, body SHA 9e6df517…, 3 plans, 6 shared, 5 prices.",
  ]
  const verify = [
    "product_catalogue('TELLOYA') status = APPROVED",
    `commercial_agreement_versions.version_ref = ${HOSTED_TELLOYA_AGREEMENT.versionRef}`,
    `body SHA-256 = ${APPROVED_TELLOYA_BODY_SHA256}`,
    `content_hash = ${HOSTED_TELLOYA_AGREEMENT.contentHash} (hosted pgcrypto, not PGlite digest stub)`,
    "plan_versions TELLOYA APPROVED count = 3",
    `paid_service_agreement_catalogue APPROVED+operative = ${SHARED_AGREEMENT_VERSIONS.length}`,
    `price_versions APPROVED = ${SHARED_PRICE_SEEDS.length}`,
    "zero customers/enquiries/cases/quotes/subscriptions",
    "no TELLOYA-OPS-DEV-R1-DISPOSABLE row",
  ]

  if ((input.authoriseProjectRef ?? "").trim() !== CLEAN_DEV_PROJECT_REF) {
    reasons.push("authorise_project_ref must equal zxrpyhqjlkkyjphctiam.")
  }
  if (input.dbUrl !== undefined) {
    const url = parseCleanDevDatabaseUrl(input.dbUrl)
    if (!url.ok) reasons.push(url.reason)
  }
  if (input.migrationRows != null && input.migrationRows !== CANONICAL_MIGRATION_COUNT) {
    reasons.push(`hosted ledger rows ${input.migrationRows} !== ${CANONICAL_MIGRATION_COUNT}`)
  }
  if (input.ledgerHead != null && input.ledgerHead !== CANONICAL_LEDGER_HEAD) {
    reasons.push(`hosted ledger head ${input.ledgerHead} !== ${CANONICAL_LEDGER_HEAD}`)
  }
  if (input.adminBound === false) reasons.push("Admin identity is not bound. Run bind-admin.sql after real Auth confirmation.")
  if (input.adminEmailConfirmed === false) reasons.push("Auth email is not confirmed. Do not invent email_confirmed_at.")
  if (input.apply) reasons.push("Hosted restore apply is operator-owned. This process never executes it.")
  reasons.push(...packageFailures.map(item => `package: ${item}`))

  const urlGate = input.dbUrl === undefined || parseCleanDevDatabaseUrl(input.dbUrl).ok
  const gatesOk =
    (input.authoriseProjectRef ?? "").trim() === CLEAN_DEV_PROJECT_REF
    && packageFailures.length === 0
    && input.adminBound === true
    && input.adminEmailConfirmed === true
    && (input.migrationRows == null || input.migrationRows === CANONICAL_MIGRATION_COUNT)
    && (input.ledgerHead == null || input.ledgerHead === CANONICAL_LEDGER_HEAD)
    && urlGate

  return {
    allowed: gatesOk && !input.apply,
    executeHosted: false,
    reasons: reasons.length > 0 ? reasons : ["Restore plan is ready for the operator; Cursor will not open a socket."],
    steps,
    verify,
    packageFailures,
    telloyaVersionRef: pack.versionRef,
    telloyaBodySha256: pack.bodySha256,
    telloyaContentHash: pack.contentHash,
    sharedAgreementCount: SHARED_AGREEMENT_VERSIONS.length,
    sharedPriceCount: SHARED_PRICE_SEEDS.length,
    productCatalogueMustBe: "APPROVED",
  }
}

export function assertRestoreDoesNotUseDisposable(plan: RestorePlan): string[] {
  const failures: string[] = []
  if (plan.telloyaVersionRef === FORBIDDEN_DISPOSABLE_VERSION) failures.push("disposable version_ref is forbidden")
  if (plan.steps.some(step => step.includes(FORBIDDEN_DISPOSABLE_VERSION))) failures.push("steps mention disposable fixture")
  if (plan.productCatalogueMustBe !== "APPROVED") failures.push("product catalogue must be APPROVED")
  return failures
}

export function evaluateIncompleteCatalogueSnapshot(snapshot: {
  telloyaCatalogueStatus: string | null
  telloyaApproved: number
  telloyaPlans: number
  sharedApproved: number
  sharedPrices: number
  disposableAgreements: number
}): string[] {
  return evaluateHostedCatalogue({
    telloyaCatalogueStatus: snapshot.telloyaCatalogueStatus,
    telloyaContentHash: null,
    telloyaBodySha: null,
    telloyaPlans: snapshot.telloyaPlans,
    sharedApproved: snapshot.sharedApproved,
    sharedPrices: snapshot.sharedPrices,
    expectedContentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
    expectedBodySha: APPROVED_TELLOYA_BODY_SHA256,
  }).reasons.concat(
    snapshot.telloyaApproved !== 1 ? [`approved Telloya -B expected 1, got ${snapshot.telloyaApproved}`] : [],
    snapshot.disposableAgreements !== 0 ? [`disposable agreements expected 0, got ${snapshot.disposableAgreements}`] : [],
  )
}

export function migrationApplyGate(input: {
  phase: string
  applyMigrations: boolean
  confirmDryRunReviewed: boolean
  preflightOk: boolean
  dryRunCompleted: boolean
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (input.phase !== "apply") reasons.push("phase must be apply")
  if (!input.applyMigrations) reasons.push("apply_migrations must be true")
  if (!input.confirmDryRunReviewed) reasons.push("confirm_dry_run_reviewed must be true after reviewing dry-run output")
  if (!input.preflightOk) reasons.push("preflight must show an empty clean-dev database")
  if (!input.dryRunCompleted) reasons.push("mandatory dry-run must complete before apply")
  return { ok: reasons.length === 0, reasons }
}

export function rollbackSafetyAssertions(command: readonly string[]): string[] {
  const text = command.join(" ")
  const failures: string[] = []
  if (text.includes("rmzozuiamjcclvtgutgd")) failures.push("command names rollback DEV")
  if (text.includes("cxwwekdzkkjjbiyofrov")) failures.push("command names Production")
  if (text.includes("--project-ref")) failures.push("command mixes --project-ref with --db-url mode")
  if (text.includes("--linked")) failures.push("command mixes --linked with --db-url mode")
  if (!text.includes("--db-url=$CLEAN_DEV_SUPABASE_DB_URL") && !text.includes("--db-url")) {
    failures.push("command is missing --db-url")
  }
  return failures
}
