/**
 * Whole-script URL-gate tests for scripts/ops-dev-r2-hosted.sh.
 * Does not connect to hosted Supabase.
 */
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  CLEAN_DEV_POOLER_HOST,
  CLEAN_DEV_PROJECT_REF,
  ROLLBACK_DEV_PROJECT_REF,
} from "./dev-clean-r2-url"

const repoPath = fileURLToPath(new URL("../../../../", import.meta.url))
const hosted = join(repoPath, "scripts/ops-dev-r2-hosted.sh")

function runUrlGate(url: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "ops-dev-r2-url-gate-"))
  const script = join(dir, "url-gate.sh")
  writeFileSync(
    script,
    `#!/usr/bin/env bash
set -euo pipefail
ROOT=${JSON.stringify(repoPath)}
CLEAN_DEV_SUPABASE_DB_URL=${JSON.stringify(url)}
url_json="$(mktemp)"
trap 'rm -f "$url_json"' EXIT
if ! printf '%s' "$CLEAN_DEV_SUPABASE_DB_URL" | node "$ROOT/scripts/ops-dev-r2-url.mjs" --stdin >"$url_json"; then
  echo "Refused: database URL failed clean-dev host/user/ssl checks."
  cat "$url_json" || true
  exit 2
fi
echo URL_GATE_OK
`,
    { mode: 0o755 },
  )
  const result = spawnSync("bash", [script], { encoding: "utf8" })
  rmSync(dir, { recursive: true, force: true })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

describe("OPS-DEV-R2 hosted shell URL gate", () => {
  it("refuses invalid URLs even under set -euo pipefail", () => {
    const bad = [
      `postgresql://postgres:secret@db.${ROLLBACK_DEV_PROJECT_REF}.supabase.co:5432/postgres?sslmode=require`,
      `postgresql://postgres:secret@evil.example:5432/postgres?sslmode=require&application_name=${CLEAN_DEV_PROJECT_REF}`,
      `postgresql://postgres.${CLEAN_DEV_PROJECT_REF}:secret@localhost:5432/postgres?sslmode=require`,
      `postgresql://postgres.${CLEAN_DEV_PROJECT_REF}:secret@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require`,
      `postgresql://postgres:secret@${CLEAN_DEV_POOLER_HOST}:5432/postgres?sslmode=require`,
    ]
    for (const url of bad) {
      const result = runUrlGate(url)
      expect(result.status).toBe(2)
      expect(result.stdout).toContain("Refused: database URL failed")
      expect(result.stdout).not.toContain("URL_GATE_OK")
      expect(result.stdout).not.toContain("secret")
    }
  })

  it("accepts the clean-dev direct host and confirmed aws-1 pooler URL shapes", () => {
    const urls = [
      `postgresql://postgres:secret@db.${CLEAN_DEV_PROJECT_REF}.supabase.co:5432/postgres?sslmode=require`,
      `postgresql://postgres.${CLEAN_DEV_PROJECT_REF}:secret@${CLEAN_DEV_POOLER_HOST}:5432/postgres?sslmode=require`,
    ]
    for (const url of urls) {
      const result = runUrlGate(url)
      expect(result.status).toBe(0)
      expect(result.stdout).toContain("URL_GATE_OK")
      expect(result.stdout).not.toContain("secret")
    }
  })

  it("keeps the hosted script on the fixed exit-status check and catalog-only preflight", () => {
    const source = spawnSync("bash", ["-n", hosted], { encoding: "utf8" })
    expect(source.status).toBe(0)
    const text = spawnSync("cat", [hosted], { encoding: "utf8" }).stdout
    expect(text).toContain('if ! printf \'%s\' "$CLEAN_DEV_SUPABASE_DB_URL" | node')
    expect(text).not.toContain('process.exit(j.ok?0:2)')
    expect(text).toContain("pg_catalog.pg_class")
    expect(text).toContain("migration_ledger_present")
    expect(text).not.toMatch(/case when to_regclass\('supabase_migrations\.schema_migrations'\)/)
    expect(text).toContain("APPROVED_SOURCE_SHA")
  })
})
