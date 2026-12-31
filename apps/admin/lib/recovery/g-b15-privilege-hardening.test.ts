import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { PUBLIC_TABLE_PRIVILEGE_HARDENING } from "./canonical-dev"
import {
  G_B15_DEFAULT_LEFTOVER_SQL,
  G_B15_DIRECT_TABLE_LEFTOVER_SQL,
  G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL,
  G_B15_PINNED_RESTORE_ACL_BASELINE_SHA256,
} from "./g-b15-privileges"
import { migrationSql } from "./harness"
import {
  appliedMigrationHead,
  findMigration,
  migrationChain,
  migrationHead,
  pendingMigrations,
} from "./manifest"

const overlayPath = new URL(
  "../../../../supabase/migrations/20261004223358_data_api_default_privileges_hardening_v1.sql",
  import.meta.url,
)
const baselinePath = new URL(
  "../../../../scripts/recovery/restore-acl-default-baseline.json",
  import.meta.url,
)
const archiveReviewPath = new URL(
  "../../../../scripts/recovery/restore-acl-archive-review.json",
  import.meta.url,
)

function sqlBody(sql: string): string {
  return sql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .toLowerCase()
}

describe("G-B15 public table privilege hardening", () => {
  it("records the overlay as applied to canonical DEV with one later pending overlay", () => {
    expect(findMigration(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)).toMatchObject({
      version: PUBLIC_TABLE_PRIVILEGE_HARDENING.version,
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    expect(pendingMigrations().map(entry => entry.filename)).toEqual([
    "20261231120000_telloya_enquiry_review_historical_access_v1.sql",
  ])
    expect(appliedMigrationHead.version).toBe(PUBLIC_TABLE_PRIVILEGE_HARDENING.version)
    expect(appliedMigrationHead.filename).toBe(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)
    expect(migrationHead.filename).toBe("20261231120000_telloya_enquiry_review_historical_access_v1.sql")
    expect(migrationHead.appliedToDev).toBe(false)
    expect(migrationChain).toHaveLength(201)
  })

  it("revokes leftover table privileges without touching DML, supabase_admin, memberships or managed schemas", () => {
    const sql = migrationSql(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)
    const body = sqlBody(sql)
    expect(sql).toContain("TRUNCATE")
    expect(sql).toContain("REFERENCES")
    expect(sql).toContain("TRIGGER")
    expect(sql).toContain("MAINTAIN")
    expect(sql).toContain("170000")
    expect(body).toContain("alter default privileges for role postgres in schema public")
    expect(body).toMatch(/alter default privileges for role postgres\s+revoke/)
    expect(body).toContain("deptype = 'e'")
    expect(body).toContain("defaclnamespace = 0")
    expect(body).toContain("a.grantee = 0")
    expect(body).toContain("raise exception 'g-b15 unresolved leftover table privileges remain (%)'")
    expect(body).toContain("raise exception 'g-b15 unresolved leftover default privileges remain (%)'")
    expect(body).not.toContain("supabase_admin")
    expect(body).not.toContain("schema auth")
    expect(body).not.toContain("schema storage")
    expect(body).not.toContain("revoke select")
    expect(body).not.toContain("revoke insert")
    expect(body).not.toContain("revoke update")
    expect(body).not.toContain("revoke delete")
    expect(body).not.toContain("grant ")
    expect(body).not.toContain("alter role")
    expect(body).not.toContain("drop role")
    expect(body).not.toContain("pg_auth_members")
  })

  it("counts PUBLIC and global default leftovers in the verification probes", () => {
    expect(G_B15_DIRECT_TABLE_LEFTOVER_SQL).toContain("a.grantee = 0")
    expect(G_B15_DEFAULT_LEFTOVER_SQL).toContain("a.grantee = 0")
    expect(G_B15_DEFAULT_LEFTOVER_SQL).toContain("defaclnamespace = 0")
    expect(G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL).toContain("deptype = 'e'")
    expect(G_B15_DIRECT_TABLE_LEFTOVER_SQL).toContain("deptype = 'e'")
  })

  it("pins the historical DR ACL baseline checksum instead of hashing the file against itself", () => {
    const overlay = readFileSync(overlayPath, "utf8")
    expect(overlay).toContain("revoke select, insert, update, delete")
    expect(overlay).not.toContain("TRUNCATE")
    const baseline = readFileSync(baselinePath)
    expect(baseline.toString("utf8")).toContain("TRUNCATE")
    expect(baseline.toString("utf8")).toContain("MAINTAIN")
    expect(createHash("sha256").update(baseline).digest("hex")).toBe(
      G_B15_PINNED_RESTORE_ACL_BASELINE_SHA256,
    )
    const archiveReview = JSON.parse(readFileSync(archiveReviewPath, "utf8")) as {
      acl_effect_reviewed: boolean
    }
    expect(archiveReview.acl_effect_reviewed).toBe(false)
  })
})
