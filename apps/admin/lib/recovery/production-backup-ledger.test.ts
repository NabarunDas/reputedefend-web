import { describe, expect, it } from "vitest"
import {
  AWS_APPROVED_MIGRATION_HEAD_OPERATOR_PLAN,
  HISTORICAL_CANONICAL_LEDGER_DIGEST,
  PRODUCTION_BASELINE_LEDGER_DIGEST,
  PRODUCTION_OVERLAY_HEAD,
  classifyProductionLedger,
  ledgerIdentity,
  parseLedgerLines,
  pinnedProductionBaselineLedger,
  validateBackupManifest,
} from "./production-backup-ledger"
import { expectedProductionRemote } from "./production-manifest"
import { expectedCandidateRemote } from "./production-candidate"
import { VERIFIED_PRODUCTION } from "./canonical-dev"

const overlay = pinnedProductionBaselineLedger()
const historical = overlay.slice(0, -1)

describe("Production backup ledger policy", () => {
  it("pins the independently verified 42-row overlay baseline", () => {
    expect(overlay).toHaveLength(42)
    expect(ledgerIdentity(overlay)).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)
    expect(ledgerIdentity(expectedProductionRemote())).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)
    expect(`${overlay.at(-1)?.version}|${overlay.at(-1)?.name}`).toBe(PRODUCTION_OVERLAY_HEAD)
    expect(ledgerIdentity(historical)).toBe(HISTORICAL_CANONICAL_LEDGER_DIGEST)
  })

  it("treats the overlay ledger as the only current restore identity", () => {
    const current = classifyProductionLedger(overlay)
    expect(current.policy).toBe("current_overlay_baseline")
    expect(current.currentRestoreEligible).toBe(true)
    expect(current.migrationAligned).toBe(true)
  })

  it("keeps the 41-row canonical ledger as a historical archive, not a current restore", () => {
    const classified = classifyProductionLedger(historical)
    expect(classified.policy).toBe("historical_canonical_head")
    expect(classified.currentRestoreEligible).toBe(false)
    expect(classified.migrationAligned).toBe(false)
  })

  it("rejects a missing overlay, a wrong overlay name, and an extra overlay row", () => {
    expect(classifyProductionLedger(historical).policy).toBe("historical_canonical_head")
    const missingName = overlay.map(row =>
      row.version === "20261017114946"
        ? { ...row, name: "get_help_legacy_country_match_dev_v1" }
        : row,
    )
    expect(classifyProductionLedger(missingName).policy).toBe("rejected")
    expect(classifyProductionLedger(missingName).reasons.join(" ")).toMatch(/wrong name|does not match/)
    const extra = [...overlay, { version: "20261017114947", name: "extra_overlay_row" }]
    expect(classifyProductionLedger(extra).policy).toBe("rejected")
  })

  it("classifies the future candidate ledger as not a current restore point", () => {
    const classified = classifyProductionLedger(expectedCandidateRemote(), {
      candidateRows: expectedCandidateRemote(),
    })
    expect(classified.policy).toBe("approved_candidate")
    expect(classified.currentRestoreEligible).toBe(false)
    expect(classified.migrationAligned).toBe(false)
  })

  it("validates a current overlay backup manifest and refuses historical or tampered ones", () => {
    const current = {
      backup_format: "profilerelaunch-logical-v1",
      backup_id: "20261229T000000Z",
      source_project_ref: VERIFIED_PRODUCTION.projectRef,
      database_migration_head: PRODUCTION_OVERLAY_HEAD,
      migration_aligned: true,
      ledger_digest: PRODUCTION_BASELINE_LEDGER_DIGEST,
      ledger_policy: "current_overlay_baseline",
      ledger_row_count: 42,
      overlay_version: "20261017114946",
      previous_canonical: "20261014170000",
      files: ["roles.sql", "schema.sql", "data.sql", "history_schema.sql", "history_data.sql"],
    }
    expect(validateBackupManifest(current, {
      backupId: "20261229T000000Z",
      archiveChecksum: { expected: "abc", actual: "abc" },
      completedMarker: current,
    }).ok).toBe(true)

    const historicalManifest = {
      ...current,
      migration_aligned: true,
      ledger_digest: undefined,
      ledger_policy: undefined,
    }
    const historicalResult = validateBackupManifest(historicalManifest)
    expect(historicalResult.ok).toBe(false)
    expect(historicalResult.classification?.policy).toBe("incomplete_historical_manifest")

    const wrongSource = validateBackupManifest({ ...current, source_project_ref: "zxrpyhqjlkkyjphctiam" })
    expect(wrongSource.ok).toBe(false)
    expect(wrongSource.errors.join(" ")).toContain("source_project_ref")

    const tampered = validateBackupManifest(current, {
      archiveChecksum: { expected: "abc", actual: "def" },
    })
    expect(tampered.ok).toBe(false)
    expect(tampered.errors.join(" ")).toContain("SHA-256")
  })

  it("records an AWS ApprovedMigrationHead operator plan without deploying it", () => {
    expect(AWS_APPROVED_MIGRATION_HEAD_OPERATOR_PLAN.deployFromThisChange).toBe(false)
    expect(AWS_APPROVED_MIGRATION_HEAD_OPERATOR_PLAN.proposedParameter).toBe(
      "20261017114946_get_help_legacy_country_match_prod_v1",
    )
    expect(AWS_APPROVED_MIGRATION_HEAD_OPERATOR_PLAN.liveRecordedHead).toBe("20261014170000")
  })

  it("parses ordered ledger lines fail-closed", () => {
    expect(parseLedgerLines(overlay.map(row => `${row.version}|${row.name}`).join("\n"))).toEqual(overlay)
    expect(() => parseLedgerLines("not-a-ledger")).toThrow(/unexpected ledger line/)
  })
})
