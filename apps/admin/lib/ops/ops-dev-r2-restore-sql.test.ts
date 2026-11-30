import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const install = readFileSync(new URL("../../../../scripts/ops/ops-dev-r2-restore-rpc.sql", import.meta.url), "utf8")
const uninstall = readFileSync(new URL("../../../../scripts/ops/ops-dev-r2-restore-rpc-uninstall.sql", import.meta.url), "utf8")

describe("OPS-DEV-R2 restore SQL fail-closed guards", () => {
  it("refuses install and uninstall without the clean DEV target GUC", () => {
    for (const sql of [install, uninstall]) {
      expect(sql).toContain("ops.dev_r2_target_project_ref")
      expect(sql).toContain("zxrpyhqjlkkyjphctiam")
      expect(sql).toMatch(/RAISE EXCEPTION[\s\S]*Never run against rollback DEV or Production/)
    }
  })

  it("validates exact approved configuration before replay and already_restored", () => {
    expect(install).toContain("ops_dev_r2_assert_exact_approved_catalogue_v1")
    expect(install).toContain("stale_config")
    expect(install).toContain("minutes_rollover = false")
    expect(install).toContain("included_minutes = 120")
    expect(install).toContain("included_minutes = 300")
    expect(install).toContain("included_minutes = 500")
    expect(install).toContain("amount_minor = 4900")
    expect(install).toContain("amount_minor = 7900")
    expect(install).toContain("amount_minor = 12000")
    expect(install).toContain("solicitor_confirmed_at IS NOT NULL")
    expect(install).toContain("owner_approved_at IS NOT NULL")
    expect(install).toContain("0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4")
    expect(install).toContain("public.communications")
    expect(install).toContain("admin_private.jobs")
    expect(install).toContain("admin_private.job_outbox")
    expect(install).toContain("promoted_at IS NULL")
  })
})
