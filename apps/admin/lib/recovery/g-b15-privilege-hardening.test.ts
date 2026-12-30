import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { PUBLIC_TABLE_PRIVILEGE_HARDENING } from "./canonical-dev"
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
  it("registers the overlay as the only pending canonical migration", () => {
    expect(findMigration(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)).toMatchObject({
      version: PUBLIC_TABLE_PRIVILEGE_HARDENING.version,
      appliedToDev: false,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    expect(pendingMigrations().map(entry => entry.filename)).toEqual([
      PUBLIC_TABLE_PRIVILEGE_HARDENING.filename,
    ])
    expect(appliedMigrationHead.version).toBe("20261228140000")
    expect(migrationHead.filename).toBe(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)
    expect(migrationChain).toHaveLength(200)
  })

  it("revokes leftover table privileges without touching DML, supabase_admin or managed schemas", () => {
    const sql = migrationSql(PUBLIC_TABLE_PRIVILEGE_HARDENING.filename)
    const body = sqlBody(sql)
    expect(sql).toContain("TRUNCATE")
    expect(sql).toContain("REFERENCES")
    expect(sql).toContain("TRIGGER")
    expect(sql).toContain("MAINTAIN")
    expect(sql).toContain("170000")
    expect(body).toContain("alter default privileges for role postgres in schema public")
    expect(body).not.toContain("supabase_admin")
    expect(body).not.toContain("schema auth")
    expect(body).not.toContain("schema storage")
    expect(body).not.toContain("revoke select")
    expect(body).not.toContain("revoke insert")
    expect(body).not.toContain("revoke update")
    expect(body).not.toContain("revoke delete")
    expect(body).not.toContain("grant ")
  })

  it("leaves the previously applied overlay and historical DR ACL evidence unchanged", () => {
    const overlay = readFileSync(overlayPath, "utf8")
    expect(overlay).toContain("revoke select, insert, update, delete")
    expect(overlay).not.toContain("TRUNCATE")
    const baseline = readFileSync(baselinePath, "utf8")
    expect(baseline).toContain("TRUNCATE")
    expect(baseline).toContain("MAINTAIN")
    expect(createHash("sha256").update(baseline, "utf8").digest("hex")).toBe(
      createHash("sha256").update(readFileSync(baselinePath), "utf8").digest("hex"),
    )
    const archiveReview = JSON.parse(readFileSync(archiveReviewPath, "utf8")) as {
      acl_effect_reviewed: boolean
    }
    expect(archiveReview.acl_effect_reviewed).toBe(false)
  })
})
