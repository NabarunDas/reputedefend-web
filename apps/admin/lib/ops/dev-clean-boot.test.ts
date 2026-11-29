import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  ADMIN_BOOTSTRAP_EMAIL,
  DEV_ALLOWED_PROJECT_REF,
  FORBIDDEN_HOSTED_OPERATIONS,
  HOSTED_TELLOYA_AGREEMENT,
  LIVE_LEDGER_OMITTED_FOUNDATION,
  PROD_FORBIDDEN_PROJECT_REF,
  VERIFIED_LIVE_LEDGER_COUNT,
  VERIFIED_LIVE_LEDGER_HEAD,
  buildCleanBootPlan,
  inventorySourceMigrations,
  planAdminBootstrap,
  reconcileVerifiedLiveLedger,
} from "./dev-clean-boot"
import { runOpsDevCleanBoot } from "./dev-clean-boot-cli"

const repoRoot = new URL("../../../../", import.meta.url)

function source(relative: string) {
  return readFileSync(new URL(relative, repoRoot), "utf8")
}

describe("OPS-DEV-R1 source inventory", () => {
  it("matches the verified 127-row live ledger plus three omitted foundation files", () => {
    const inventory = inventorySourceMigrations()
    expect(inventory.repositoryFileCount).toBe(130)
    expect(inventory.manifestCount).toBe(130)
    expect(inventory.appliedToDevCount).toBe(130)
    expect(inventory.pendingCount).toBe(0)
    expect(inventory.verifiedLiveLedgerCount).toBe(VERIFIED_LIVE_LEDGER_COUNT)
    expect(inventory.verifiedLiveLedgerHead).toBe(VERIFIED_LIVE_LEDGER_HEAD)
    expect(inventory.repositoryHead).toBe(VERIFIED_LIVE_LEDGER_HEAD)
    expect(inventory.omittedFromLiveLedger).toEqual([...LIVE_LEDGER_OMITTED_FOUNDATION])
    expect(inventory.missingFromDisk).toEqual([])
    expect(inventory.extraOnDisk).toEqual([])
    expect(inventory.reproducibleFromSource).toBe(true)
    expect(inventory.rows.every(row => row.safeToReplay === false)).toBe(true)
  })

  it("records issue #190 as applied-not-in-remote, not as a hosted rewrite", () => {
    const report = reconcileVerifiedLiveLedger()
    const omitted = report.findings.filter(finding => finding.code === "applied_not_in_remote")
    expect(omitted.map(finding => finding.version).sort()).toEqual([
      "20260915120000",
      "20260915193000",
      "20260916000000",
    ])
    expect(report.findings.every(finding => finding.code === "applied_not_in_remote")).toBe(true)
    expect(report.status).toBe("diverged")
  })
})

describe("OPS-DEV-R1 fail-closed CLI", () => {
  it("defaults to dry-run and never opens a hosted apply", () => {
    const dry = runOpsDevCleanBoot([])
    expect(dry.exitCode).toBe(0)
    expect(dry.plan.mode).toBe("dry-run")
    expect(dry.plan.hostedReset).toBe("closed")
    expect(dry.plan.keepCurrentDevAsRollback).toBe(true)
    expect(dry.stdout).toContain("Dry-run complete")

    const hosted = runOpsDevCleanBoot([
      "--apply",
      "--target=hosted-dev",
      `--project-ref=${DEV_ALLOWED_PROJECT_REF}`,
    ])
    expect(hosted.exitCode).toBe(2)
    expect(hosted.plan.allowed).toBe(false)
    expect(hosted.stdout).toContain("STOPPED")

    const production = runOpsDevCleanBoot([`--project-ref=${PROD_FORBIDDEN_PROJECT_REF}`, "--apply"])
    expect(production.exitCode).toBe(2)
    expect(production.plan.target).toBe("production")
  })

  it("requires a real auth UUID and never copies a password", () => {
    expect(planAdminBootstrap(null)).toMatchObject({ ok: false })
    const plan = planAdminBootstrap("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
    expect(plan).toMatchObject({
      email: ADMIN_BOOTSTRAP_EMAIL,
      copiesPassword: false,
      inventsVerification: false,
    })
    if ("sqlPreview" in plan) {
      expect(plan.sqlPreview).toContain("email_confirmed_at IS NOT NULL")
      expect(plan.sqlPreview).not.toContain("password")
      expect(plan.sqlPreview).not.toContain("encrypted_password")
    }
  })

  it("keeps the operator wrapper off the network and refuses hosted reset flags", () => {
    const script = source("scripts/ops-dev-clean-boot.mjs")
    expect(script).toContain(DEV_ALLOWED_PROJECT_REF)
    expect(script).toContain(PROD_FORBIDDEN_PROJECT_REF)
    expect(script).toContain("Does not connect to Supabase")
    for (const item of FORBIDDEN_HOSTED_OPERATIONS) {
      expect(source("apps/admin/lib/ops/dev-clean-boot.ts")).toContain(item)
    }
    const reset = spawnSync(process.execPath, ["scripts/ops-dev-clean-boot.mjs", "--reset-hosted"], {
      cwd: fileURLToPath(repoRoot),
      encoding: "utf8",
    })
    expect(reset.status).toBe(2)
    const hostedApply = spawnSync(
      process.execPath,
      ["scripts/ops-dev-clean-boot.mjs", "--apply", "--target=hosted-dev", `--project-ref=${DEV_ALLOWED_PROJECT_REF}`],
      { cwd: fileURLToPath(repoRoot), encoding: "utf8" },
    )
    expect(hostedApply.status).toBe(2)
    const dry = spawnSync(process.execPath, ["scripts/ops-dev-clean-boot.mjs"], {
      cwd: fileURLToPath(repoRoot),
      encoding: "utf8",
    })
    expect(dry.status).toBe(0)
    expect(dry.stdout).toContain("repository files=130")
    expect(dry.stdout).toContain("verified live ledger expected=127")
    expect(dry.stdout).toContain("Hosted DEV is unchanged")
  })

  it("does not invent the hosted TELLOYA-REVIEW-2026-11-28-B body", () => {
    const catalogue = source("apps/admin/lib/ops/dev-clean-catalogue.ts")
    expect(catalogue).toContain("HOSTED_TELLOYA_AGREEMENT")
    expect(catalogue).not.toContain(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(source("apps/admin/lib/ops/dev-clean-boot.ts")).toContain(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(source("apps/admin/lib/ops/dev-clean-apply.ts")).toContain("Never import this against a hosted")
  })
})
