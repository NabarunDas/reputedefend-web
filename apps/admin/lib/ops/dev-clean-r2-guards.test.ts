import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  APPROVED_TELLOYA_BODY_SHA256,
  CANONICAL_LEDGER_HEAD,
  CLEAN_DEV_PROJECT_REF,
  HOSTED_TELLOYA_AGREEMENT,
  buildOfficialPushCommand,
  buildR2Plan,
  canonicalMigrationVersions,
  parseCleanDevDatabaseUrl,
} from "./dev-clean-r2"
import { assertApprovedConfig } from "./dev-clean-approved-config"
import {
  assertRestoreDoesNotUseDisposable,
  buildHostedRestorePlan,
  evaluateIncompleteCatalogueSnapshot,
  migrationApplyGate,
  rollbackSafetyAssertions,
} from "./dev-clean-r2-restore"
import {
  evaluateHostedLedger,
  evaluateHostedPreflight,
  ROLLBACK_DEV_PROJECT_REF,
  PROD_FORBIDDEN_PROJECT_REF,
} from "./dev-clean-r2-url"
import { runOpsDevR2 } from "./dev-clean-r2-cli"

const repoPath = fileURLToPath(new URL("../../../../", import.meta.url))

function directUrl(host = `db.${CLEAN_DEV_PROJECT_REF}.supabase.co`) {
  return `postgresql://postgres:secret@${host}:5432/postgres?sslmode=require`
}

describe("OPS-DEV-R2 incorrect targets", () => {
  it("refuses rollback DEV, Production, and unknown project refs", () => {
    expect(buildR2Plan({ projectRef: ROLLBACK_DEV_PROJECT_REF }).allowed).toBe(false)
    expect(buildR2Plan({ projectRef: PROD_FORBIDDEN_PROJECT_REF }).allowed).toBe(false)
    expect(buildR2Plan({ projectRef: "aaaaaaaaaaaaaaaaaaaa" }).allowed).toBe(false)
    expect(parseCleanDevDatabaseUrl(directUrl(`db.${ROLLBACK_DEV_PROJECT_REF}.supabase.co`)).ok).toBe(false)
    expect(parseCleanDevDatabaseUrl(directUrl(`db.${PROD_FORBIDDEN_PROJECT_REF}.supabase.co`)).ok).toBe(false)
    expect(runOpsDevR2([`--project-ref=${ROLLBACK_DEV_PROJECT_REF}`]).exitCode).toBe(2)
    expect(runOpsDevR2([`--project-ref=${PROD_FORBIDDEN_PROJECT_REF}`]).exitCode).toBe(2)
  })
})

describe("OPS-DEV-R2 missing credentials", () => {
  it("fails closed when the database URL is absent or empty", () => {
    expect(parseCleanDevDatabaseUrl(null).ok).toBe(false)
    expect(parseCleanDevDatabaseUrl("").ok).toBe(false)
    expect(parseCleanDevDatabaseUrl(undefined).reason).toContain("not set")
    const plan = buildR2Plan({
      target: "clean-dev",
      projectRef: CLEAN_DEV_PROJECT_REF,
      dbUrl: null,
    })
    expect(plan.executeHosted).toBe(false)
    const restore = buildHostedRestorePlan({
      authoriseProjectRef: CLEAN_DEV_PROJECT_REF,
      dbUrl: null,
      adminBound: true,
      adminEmailConfirmed: true,
      migrationRows: 130,
      ledgerHead: CANONICAL_LEDGER_HEAD,
    })
    expect(restore.executeHosted).toBe(false)
    expect(restore.reasons.some(item => item.includes("not set") || item.includes("not a valid"))).toBe(true)
  })
})

describe("OPS-DEV-R2 failed migrations", () => {
  it("rejects non-empty preflight and incomplete ledgers before/after apply", () => {
    expect(evaluateHostedPreflight({ publicTables: 12, migrationLedgerPresent: 0, authUsers: 0 }).ok).toBe(false)
    expect(evaluateHostedPreflight({ publicTables: 0, migrationLedgerPresent: 1, authUsers: 0 }).ok).toBe(false)
    const versions = canonicalMigrationVersions()
    expect(evaluateHostedLedger({
      migrationRows: 40,
      head: CANONICAL_LEDGER_HEAD,
      expectedVersions: versions,
    }).ok).toBe(false)
    expect(evaluateHostedLedger({
      migrationRows: 130,
      head: "20261014170000",
      expectedVersions: versions,
    }).ok).toBe(false)
    expect(evaluateHostedLedger({
      migrationRows: 130,
      head: CANONICAL_LEDGER_HEAD,
      versions: versions.slice(0, 127),
      expectedVersions: versions,
    }).ok).toBe(false)
    expect(migrationApplyGate({
      phase: "apply",
      applyMigrations: true,
      confirmDryRunReviewed: false,
      preflightOk: true,
      dryRunCompleted: true,
    }).ok).toBe(false)
    expect(migrationApplyGate({
      phase: "apply",
      applyMigrations: true,
      confirmDryRunReviewed: true,
      preflightOk: false,
      dryRunCompleted: true,
    }).ok).toBe(false)
    expect(migrationApplyGate({
      phase: "dry-run",
      applyMigrations: true,
      confirmDryRunReviewed: true,
      preflightOk: true,
      dryRunCompleted: true,
    }).ok).toBe(false)
  })
})

describe("OPS-DEV-R2 incomplete configuration", () => {
  it("fails when Telloya catalogue, plans, shared agreements or prices are incomplete", () => {
    const incomplete = evaluateIncompleteCatalogueSnapshot({
      telloyaCatalogueStatus: "DRAFT",
      telloyaApproved: 0,
      telloyaPlans: 0,
      sharedApproved: 0,
      sharedPrices: 0,
      disposableAgreements: 0,
    })
    expect(incomplete.length).toBeGreaterThan(0)
    expect(incomplete.some(item => item.includes("APPROVED"))).toBe(true)

    const afterMigrationsOnly = assertApprovedConfig({
      customers: 0,
      businesses: 0,
      enquiries: 0,
      cases: 0,
      quotes: 0,
      serviceOrders: 0,
      subscriptions: 0,
      communications: 0,
      jobs: 0,
      paymentReceipts: 0,
      disposableAgreements: 0,
      telloyaCatalogueStatus: "",
      telloyaApproved: 0,
      telloyaBodySha: "",
      telloyaPlans: 0,
      telloyaConditions: 0,
      sharedAgreements: 6,
      sharedApproved: 0,
      sharedPrices: 5,
      sellerVat: "NOT_VAT_REGISTERED",
      rlsCustomers: true,
    })
    expect(afterMigrationsOnly.some(item => item.includes("product_catalogue") || item.includes("Telloya"))).toBe(true)

    const withDisposable = assertApprovedConfig({
      customers: 0,
      businesses: 0,
      enquiries: 0,
      cases: 0,
      quotes: 0,
      serviceOrders: 0,
      subscriptions: 0,
      communications: 0,
      jobs: 0,
      paymentReceipts: 0,
      disposableAgreements: 1,
      telloyaCatalogueStatus: "APPROVED",
      telloyaApproved: 1,
      telloyaBodySha: APPROVED_TELLOYA_BODY_SHA256,
      telloyaPlans: 3,
      telloyaConditions: 3,
      sharedAgreements: 6,
      sharedApproved: 6,
      sharedPrices: 5,
      sellerVat: "NOT_VAT_REGISTERED",
      rlsCustomers: true,
    })
    expect(withDisposable).toContain("disposableAgreements expected 0, got 1")
  })

  it("prints a restore plan that requires Auth bind and refuses --apply", () => {
    const blocked = buildHostedRestorePlan({
      authoriseProjectRef: CLEAN_DEV_PROJECT_REF,
      dbUrl: directUrl(),
      migrationRows: 130,
      ledgerHead: CANONICAL_LEDGER_HEAD,
      adminBound: false,
      adminEmailConfirmed: false,
    })
    expect(blocked.allowed).toBe(false)
    expect(blocked.executeHosted).toBe(false)
    expect(blocked.productCatalogueMustBe).toBe("APPROVED")
    expect(assertRestoreDoesNotUseDisposable(blocked)).toEqual([])
    expect(blocked.telloyaContentHash).toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)

    const ready = buildHostedRestorePlan({
      authoriseProjectRef: CLEAN_DEV_PROJECT_REF,
      dbUrl: directUrl(),
      migrationRows: 130,
      ledgerHead: CANONICAL_LEDGER_HEAD,
      adminBound: true,
      adminEmailConfirmed: true,
    })
    expect(ready.allowed).toBe(true)
    expect(ready.executeHosted).toBe(false)
    const applyPlan = buildHostedRestorePlan({
      authoriseProjectRef: CLEAN_DEV_PROJECT_REF,
      dbUrl: directUrl(),
      migrationRows: 130,
      ledgerHead: CANONICAL_LEDGER_HEAD,
      adminBound: true,
      adminEmailConfirmed: true,
      apply: true,
    })
    expect(applyPlan.allowed).toBe(false)
    expect(applyPlan.executeHosted).toBe(false)

    const script = spawnSync(process.execPath, ["scripts/ops-dev-r2-restore-catalogue.mjs", `--authorise=${CLEAN_DEV_PROJECT_REF}`], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(script.status).toBe(0)
    expect(script.stdout).toContain("executeHosted=false")
    expect(script.stdout).toContain("APPROVED")
    expect(script.stdout).not.toContain("TELLOYA-OPS-DEV-R1-DISPOSABLE")
    const apply = spawnSync(process.execPath, ["scripts/ops-dev-r2-restore-catalogue.mjs", `--authorise=${CLEAN_DEV_PROJECT_REF}`, "--apply"], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(apply.status).toBe(2)
    const rollback = spawnSync(process.execPath, ["scripts/ops-dev-r2-restore-catalogue.mjs", `--authorise=${ROLLBACK_DEV_PROJECT_REF}`], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(rollback.status).toBe(2)
  })
})

describe("OPS-DEV-R2 rollback safety", () => {
  it("keeps official commands and workflows off rollback DEV and Production", () => {
    const dry = buildOfficialPushCommand({ apply: false })
    const apply = buildOfficialPushCommand({ apply: true })
    expect(rollbackSafetyAssertions(dry)).toEqual([])
    expect(rollbackSafetyAssertions(apply)).toEqual([])
    expect(dry).toContain("--dry-run")
    expect(apply).not.toContain("--dry-run")

    const hosted = readFileSync(new URL("../../../../scripts/ops-dev-r2-hosted.sh", import.meta.url), "utf8")
    expect(hosted).toContain("zxrpyhqjlkkyjphctiam")
    expect(hosted).not.toContain("--project-ref")
    expect(hosted).toContain("confirm_dry_run_reviewed")
    expect(hosted).toContain("APPROVED_SOURCE_SHA")
    expect(hosted).toContain("migration_ledger_present")
    expect(hosted).toContain("profilerelaunch-dev is untouched")

    const workflow = readFileSync(new URL("../../../../.github/workflows/ops-dev-r2-clean-deploy.yml", import.meta.url), "utf8")
    expect(workflow).toContain("workflow_dispatch:")
    expect(workflow).not.toContain("pull_request:")
    expect(workflow).not.toContain("push:")
    expect(workflow).toContain("source_sha")
    expect(workflow).toContain("ref: ${{ github.event.inputs.source_sha }}")

    const dispatcher = readFileSync(new URL("../../../../.github/workflows/ops-dev-r2-dispatch.yml", import.meta.url), "utf8")
    expect(dispatcher).toContain("workflow_dispatch:")
    expect(dispatcher).toContain("source_sha")
    expect(dispatcher).toContain("ref: ${{ github.event.inputs.source_sha }}")
    expect(dispatcher).not.toContain("pull_request:")

    const r1 = spawnSync(process.execPath, ["scripts/ops-dev-clean-boot.mjs", "--target=hosted-dev", "--apply"], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(r1.status).not.toBe(0)
  })
})
