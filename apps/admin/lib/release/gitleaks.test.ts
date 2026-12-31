import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const script = readFileSync(
  new URL("../../../../scripts/recovery/run-gitleaks.sh", import.meta.url),
  "utf8",
)
const config = readFileSync(new URL("../../../../.gitleaks.toml", import.meta.url), "utf8")
const ignore = readFileSync(new URL("../../../../.gitleaksignore", import.meta.url), "utf8")

describe("Gitleaks wrapper", () => {
  it("scans the working tree and git history, and never prints secret values", () => {
    expect(script).toContain("--no-git")
    expect(script).toContain("--redact")
    expect(script).toContain("gitleaks-history.json")
    expect(script).toContain("gitleaks-tree.json")
    expect(script).toContain(">/dev/null")
    expect(script).toContain('item.get("RuleID")')
    expect(script).toContain('item.get("File")')
    expect(script).toContain('item.get("StartLine")')
    expect(script).not.toMatch(/item\.get\(["']Secret["']\)/)
    expect(script).not.toContain("print(item.get(\"Secret\")")
  })

  it("uses the default Gitleaks rule set with an allowlist that excludes tests", () => {
    expect(config).toContain("useDefault = true")
    expect(config).toContain(".test\\.(ts")
    expect(config).toContain("node_modules")
    expect(config).toContain("[A-Z][A-Z0-9_]+")
    expect(ignore).toContain("curl-auth-header")
    expect(ignore).toContain("dev-payment-event-worker.yml")
    expect(ignore).not.toMatch(/Bearer [A-Za-z0-9._-]{8,}/)
  })
})
