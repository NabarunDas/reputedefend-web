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

function pgDump17QuotedCopy(lines: string): string {
  const rows = lines.split("\n").filter(Boolean)
    .map(line => {
      const [version, name] = line.split("|")
      return [version, "\\N", name, "\\N", "\\N", "\\N"].join("\t")
    })
    .join("\n")
  return [
    "SET session_replication_role = replica;",
    "-- PostgreSQL database dump",
    "-- Dumped from database version 17.11",
    "-- Dumped by pg_dump version 17.11",
    "SET statement_timeout = 0;",
    "SELECT pg_catalog.set_config('search_path', '', false);",
    "-- Data for Name: schema_migrations; Type: TABLE DATA; Schema: supabase_migrations; Owner: postgres",
    'COPY "supabase_migrations"."schema_migrations" ("version", "statements", "name", "created_by", "idempotency_key", "rollback") FROM stdin;',
    rows,
    "\\.",
    "-- PostgreSQL database dump complete",
  ].join("\n") + "\n"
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

  it("accepts PostgreSQL 17 quoted COPY and preserves the 42-row overlay digest", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ledger-pg17-"))
    try {
      const file = path.join(dir, "history_data.sql")
      const quotedDump = pgDump17QuotedCopy(overlayLines)
      expect(quotedDump).toContain(
        'COPY "supabase_migrations"."schema_migrations" ("version", "statements", "name", "created_by", "idempotency_key", "rollback") FROM stdin;',
      )
      writeFileSync(file, quotedDump)
      const quoted = classify([
        "copy",
        file,
        "--require-policy",
        "current_overlay_baseline",
        "--require-digest",
        PRODUCTION_BASELINE_LEDGER_DIGEST,
      ])
      expect(quoted.status, quoted.stderr).toBe(0)
      const parsed = JSON.parse(quoted.stdout)
      expect(parsed.digest).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)
      expect(parsed.digest).toBe("4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2")
      expect(parsed.row_count).toBe(42)
      expect(parsed.migration_aligned).toBe(true)
      expect(parsed.policy).toBe("current_overlay_baseline")
      expect(parsed.head).toBe("20261017114946|get_help_legacy_country_match_prod_v1")

      const withOtherTable = [
        quotedDump.trimEnd(),
        'COPY public.unrelated (id) FROM stdin;',
        "1",
        "\\.",
        "",
      ].join("\n")
      writeFileSync(file, withOtherTable)
      const extraTable = classify([
        "copy",
        file,
        "--require-digest",
        PRODUCTION_BASELINE_LEDGER_DIGEST,
      ])
      expect(extraTable.status, extraTable.stderr).toBe(0)
      expect(JSON.parse(extraTable.stdout).digest).toBe(PRODUCTION_BASELINE_LEDGER_DIGEST)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("rejects multiple schema_migrations COPY blocks including after a valid ledger", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ledger-multi-copy-"))
    try {
      const file = path.join(dir, "history_data.sql")
      const quoted = pgDump17QuotedCopy(overlayLines)
      const extraQuoted = [
        'COPY "supabase_migrations"."schema_migrations" ("version", "statements", "name", "created_by", "idempotency_key", "rollback") FROM stdin;',
        ["20261017114946", "\\N", "get_help_legacy_country_match_prod_v1", "\\N", "\\N", "\\N"].join("\t"),
        "\\.",
        "",
      ].join("\n")

      writeFileSync(file, `${quoted.trimEnd()}\n${extraQuoted}`)
      const afterValid = classify(["copy", file])
      expect(afterValid.status).toBe(2)
      expect(afterValid.stderr).toContain("multiple schema_migrations COPY blocks")
      expect(afterValid.stdout).toBe("")

      writeFileSync(file, quoted + quoted)
      const duplicatedQuoted = classify(["copy", file])
      expect(duplicatedQuoted.status).toBe(2)
      expect(duplicatedQuoted.stderr).toContain("multiple schema_migrations COPY blocks")

      writeFileSync(file, copyDump(overlayLines) + copyDump(overlayLines))
      const duplicatedUnquoted = classify(["copy", file])
      expect(duplicatedUnquoted.status).toBe(2)
      expect(duplicatedUnquoted.stderr).toContain("multiple schema_migrations COPY blocks")

      const publicThenQuoted = [
        "COPY public.schema_migrations (version, name) FROM stdin;",
        "20261017114946\tget_help_legacy_country_match_prod_v1",
        "\\.",
        quoted,
      ].join("\n")
      writeFileSync(file, publicThenQuoted)
      const twoSchemas = classify(["copy", file])
      expect(twoSchemas.status).toBe(2)
      expect(twoSchemas.stderr).toContain("multiple schema_migrations COPY blocks")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
