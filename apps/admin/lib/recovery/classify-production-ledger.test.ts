import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  HISTORICAL_CANONICAL_LEDGER_DIGEST,
  PRODUCTION_BASELINE_LEDGER_DIGEST,
  pinnedProductionBaselineLedger,
} from "./production-backup-ledger"

const repoRoot = path.resolve(new URL("../../../..", import.meta.url).pathname)
const helper = path.join(repoRoot, "scripts/recovery/classify-production-ledger.py")
const overlayLines = pinnedProductionBaselineLedger()
  .map(row => `${row.version}|${row.name}`)
  .join("\n")

function classify(args: string[], input?: string) {
  return spawnSync("python3", [helper, ...args], {
    encoding: "utf8",
    input,
    cwd: repoRoot,
  })
}

function copyDump(lines: string): string {
  const rows = lines.split("\n").filter(Boolean)
    .map(line => {
      const [version, name] = line.split("|")
      return `${version}\t${name}`
    })
    .join("\n")
  return `COPY supabase_migrations.schema_migrations (version, name) FROM stdin;\n${rows}\n\\.\n`
}

describe("Production ledger classifier helper", () => {
  it("classifies overlay and historical line ledgers fail-closed", () => {
    const overlay = classify(["lines"], overlayLines)
    expect(overlay.status, overlay.stderr).toBe(0)
    const overlayJson = JSON.parse(overlay.stdout)
    expect(overlayJson.digest).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)
    expect(overlayJson.policy).toBe("current_overlay_baseline")
    expect(overlayJson.migration_aligned).toBe(true)

    const historical = classify(["lines"], overlayLines.split("\n").slice(0, -1).join("\n"))
    expect(JSON.parse(historical.stdout).digest).toBe(HISTORICAL_CANONICAL_LEDGER_DIGEST)
    expect(JSON.parse(historical.stdout).policy).toBe("historical_canonical_head")
    expect(JSON.parse(historical.stdout).current_restore_eligible).toBe(false)

    const malformed = classify(["lines"], `${overlayLines}\nnot-a-row`)
    expect(malformed.status).toBe(2)
    expect(malformed.stderr).toContain("unexpected ledger line")
  })

  it("parses schema_migrations COPY dumps before any restore write", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ledger-copy-"))
    try {
      const file = path.join(dir, "history_data.sql")
      writeFileSync(file, copyDump(overlayLines))
      const result = classify([
        "copy",
        file,
        "--require-policy",
        "current_overlay_baseline",
        "--require-digest",
        PRODUCTION_BASELINE_LEDGER_DIGEST,
      ])
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(result.stdout).digest).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)

      writeFileSync(file, "fixture dump\n")
      const invalid = classify(["copy", file])
      expect(invalid.status).toBe(2)
      expect(invalid.stderr).toContain("not a schema_migrations COPY")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
