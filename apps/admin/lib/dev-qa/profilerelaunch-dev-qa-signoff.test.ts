import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CANONICAL_DEV, CANONICAL_DEV_LEDGER } from "../recovery/canonical-dev"
import { appliedMigrationHead, pendingMigrations } from "../recovery/manifest"
import { item } from "../release/readiness"

const signoff = readFileSync(
  new URL("../../../../docs/admin/profilerelaunch-dev-qa-signoff.md", import.meta.url),
  "utf8",
)

describe("ProfileRelaunch DEV QA sign-off", () => {
  it("records the applied canonical DEV ledger and both journey rehearsals", () => {
    expect(appliedMigrationHead.version).toBe("20261228140000")
    expect(appliedMigrationHead.appliedToDev).toBe(true)
    expect(appliedMigrationHead.containsDataChange).toBe(false)
    expect(appliedMigrationHead.safeToReplay).toBe(false)
    expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261230120000_public_table_privilege_hardening_v1.sql"])
    expect(CANONICAL_DEV.projectRef).toBe("zxrpyhqjlkkyjphctiam")
    expect(CANONICAL_DEV_LEDGER.hostedEntryCount).toBe(200)
    expect(CANONICAL_DEV_LEDGER.repositoryCanonicalVersionCount).toBe(200)
    expect(CANONICAL_DEV_LEDGER.pendingVersions).toEqual(["20261230120000"])
    expect(signoff).toContain("`20261228140000`")
    expect(signoff).toContain("199")
    expect(signoff).toContain("200")
    expect(signoff).toContain("pendingMigrations()")
    expect(signoff).toContain("empty")
    expect(signoff).toContain("acceptance-walk.database.test.ts")
    expect(signoff).toContain("managed-acceptance-walk.database.test.ts")
    expect(signoff).toContain("outcome verification")
    expect(signoff).toContain("success-fee eligibility")
    expect(signoff).toContain("simulated test-mode payment")
    expect(signoff).toContain("closure")
    expect(signoff).toContain("Location Monitoring remains disabled")
    expect(signoff).toContain("not a Production sign-off")
    expect(signoff).toContain("Do not deploy to Production")
    expect(item("guard.automation-disabled")?.status).toBe("READY_DISABLED")
    expect(item("google.api-inactive")?.status).toBe("READY_DISABLED")
  })
})
