import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const workflow = readFileSync(
  new URL("../../../../.github/workflows/prod-db-restore-rehearsal.yml", import.meta.url),
  "utf8",
)

describe("production database restore rehearsal policy", () => {
  it("is manual-only and keeps hosted restore disabled", () => {
    expect(workflow).toContain("workflow_dispatch:")
    expect(workflow).not.toContain("schedule:")
    expect(workflow).toContain("EXPECTED_TARGET_PROJECT_REF: \"\"")
    expect(workflow).not.toMatch(/EXPECTED_TARGET_PROJECT_REF: "(wuruhkqptsrovzjrygkq|mwslcylayvqjiwdldwos)"/)
    expect(workflow).toContain("INACTIVE_RESTORE_PROJECT_REF: mguynvowyhupycznwbyd")
    expect(workflow).toContain("DELETED_RESTORE_PROJECT_REF: wuruhkqptsrovzjrygkq")
    expect(workflow).toContain("Permanently deleted previous recovery project is not an approved Step 22B target.")
    expect(workflow).toContain("PRODUCTION_PROJECT_REF: cxwwekdzkkjjbiyofrov")
    expect(workflow).toContain("Hosted restore is disabled until a separately approved empty target")
    expect(workflow).toContain("Inactive historical restore project is not an approved Step 22B target.")
    expect(workflow).toContain("Refusing to restore to the production Supabase project.")
  })

  it("uses the independent S3 backup and verifies it before restore", () => {
    expect(workflow).toContain("aws-actions/configure-aws-credentials@v6.3.0")
    expect(workflow).toContain('sha256sum "$archive"')
    expect(workflow).toContain("completed/${BACKUP_ID}.json")
    expect(workflow).toContain("restore-set/external-manifest.json")
    expect(workflow).toContain("restore-set/completed.json")
    expect(workflow).toContain("Archive member list mismatch")
    expect(workflow).toContain("classify-production-ledger.py copy restore-set/archive/history_data.sql")
    expect(workflow).toContain('.ledger_policy == "current_overlay_baseline"')
    expect(workflow).toContain('4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2')
    expect(workflow).toContain('.overlay_version == "20261017114946"')
    expect(workflow).toContain('source_project_ref == $source')
    expect(workflow).not.toContain("Restored migration head does not match repository head.")
    expect(workflow).toContain("Restored migration head is not the approved Production overlay.")
  })

  it("refuses a non-empty target and uses transactional Supabase restore order", () => {
    expect(workflow).toContain("Restore target is not empty")
    expect(workflow).toContain("--single-transaction")
    expect(workflow).toContain("Confirm no application database roles are defined")
    expect(workflow).not.toContain("--file /restore/roles.sql")
    expect(workflow).toContain("Apply restore privilege baseline")
    expect(workflow).toContain("neutralize-restore-default-acls.sql")
    expect(workflow).not.toContain("20261004223358_data_api_default_privileges_hardening_v1.sql")
    expect(workflow).toContain('"$PWD/restore-set/archive:/restore:ro"')
    expect(workflow).toContain("--file /restore/schema.sql")
    expect(workflow).toContain('SET session_replication_role = replica')
    expect(workflow).toContain("--file /restore/data.sql")
    expect(workflow).toContain("--file /restore/history_schema.sql")
    expect(workflow).toContain("--file /restore/history_data.sql")
    expect(workflow).toContain("Restore security mismatch:")
    expect(workflow).toContain("rls_auto_enable")
  })

  it("requires the restore secret to point to the approved Session pooler", () => {
    expect(workflow).toContain("RESTORE_SUPABASE_DB_URL")
    expect(workflow).toContain('RESTORE_DB_URL" != *"$EXPECTED_TARGET_PROJECT_REF"*')
    expect(workflow).toContain('RESTORE_DB_URL" != *":5432/postgres"*')
  })
})
