import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { migrationSql } from "./harness"
import {
  offerMailAllowlistProductionSql,
  receptionistReapprovalProductionSql,
} from "./production-candidate-sql"
import { overlayFixtureSql, PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE } from "./production-overlay-fixture"

describe("Production candidate SQL restatements", () => {
  it("loads the published overlay fixture without rewriting country columns", () => {
    const sql = overlayFixtureSql()
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public._intake_country_key")
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_case_intake_v1")
    expect(sql).not.toMatch(/\bUPDATE\b[\s\S]{0,200}\bcountry\b/i)
    expect(PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.hostedByteIdentityVerified).toBe(false)
    expect(PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sourcePath).toBe(
      "docs/customer/proposed-intake-country-key-v1.sql",
    )
    expect(readFileSync(new URL("../../../../docs/customer/proposed-intake-country-key-v1.sql", import.meta.url), "utf8")).toContain(sql.slice(0, 40))
  })

  it("does not copy the overlay into supabase/migrations", () => {
    expect(PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sourcePath.startsWith("docs/")).toBe(true)
    expect(PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sourcePath).not.toContain("supabase/migrations")
    expect(readFileSync(
      new URL("../../../../supabase/migrations/20261017113702_get_help_legacy_country_match_dev_v1.sql", import.meta.url),
      "utf8",
    ).length).toBeGreaterThan(0)
  })

  it("strips DROP TABLE from the offer-mail allowlist restatement", () => {
    const restated = offerMailAllowlistProductionSql(migrationSql("20261113120000_telloya_offer_mail_test_allowlist_v1.sql"))
    expect(restated).not.toMatch(/DROP TABLE IF EXISTS/i)
    expect(restated).toContain("CREATE TABLE IF NOT EXISTS admin_private.telloya_offer_mail_test_owner_grants")
    expect(restated).toContain("CREATE TABLE IF NOT EXISTS admin_private.telloya_offer_mail_test_recipients")
    expect(restated).toContain("Production restatement of 20261113120000")
  })

  it("omits the DEV test-number table from receptionist reapproval", () => {
    const restated = receptionistReapprovalProductionSql(
      migrationSql("20261223180000_telloya_receptionist_reapproval_v1.sql"),
    )
    expect(restated).not.toContain("commercial_test_number_releases")
    expect(restated).toContain("current_receptionist_acceptance_v1")
    expect(restated).toContain("WHERE false")
    expect(restated).toContain("commercial_connection_test_releases")
  })
})
