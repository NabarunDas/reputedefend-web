import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const script = readFileSync(
  new URL("../../../../scripts/recovery/run-gitleaks.sh", import.meta.url),
  "utf8",
)
const summarize = readFileSync(
  new URL("../../../../scripts/recovery/gitleaks-summarize.py", import.meta.url),
  "utf8",
)
const verify = readFileSync(
  new URL("../../../../scripts/recovery/gitleaks-verify-archive.py", import.meta.url),
  "utf8",
)
const wrapperTests = readFileSync(
  new URL("../../../../scripts/recovery/test-gitleaks-wrapper.py", import.meta.url),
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
    expect(script).toContain("gitleaks-summarize.py")
    expect(summarize).toContain('item.get("RuleID")')
    expect(summarize).toContain('item.get("File")')
    expect(summarize).toContain('item.get("StartLine")')
    expect(summarize).not.toMatch(/item\.get\(["']Secret["']\)/)
    expect(summarize).not.toContain('print(item.get("Secret")')
    expect(summarize).toContain("missing Gitleaks report")
    expect(summarize).toContain("scanner error")
    expect(summarize).toContain("EXIT_SECRETS = 1")
    expect(summarize).toContain("EXIT_ERROR = 2")
  })

  it("verifies the downloaded archive, fails closed, and cleans temporary reports", () => {
    expect(script).toContain("GITLEAKS_ARCHIVE_SHA256=")
    expect(script).toContain("GITLEAKS_BINARY_SHA256=")
    expect(script).toContain("gitleaks-verify-archive.py")
    expect(verify).toContain("PASS: checksum")
    expect(script).toContain("trap cleanup EXIT")
    expect(script).toContain("rm -rf")
    expect(script).not.toContain("--exit-code 0")
    expect(script).toContain("--scanner-status")
    expect(verify).toContain("sha256")
    expect(verify).toContain("checksum mismatch")
  })

  it("does not blanket-exclude test files; only verified fixtures and generated trees", () => {
    expect(config).toContain("useDefault = true")
    expect(config).not.toMatch(/\.test\\\.\(ts\|tsx\|js\|mjs\)/)
    expect(config).not.toContain(".+.test.")
    expect(config).toContain("node_modules")
    expect(config).toContain("[A-Z][A-Z0-9_]+")
    expect(config).toContain("apps/admin/lib/release/secrets\\.test\\.ts$")
    expect(config).toContain("individually verified false-positive fixtures")
    expect(ignore).toContain("curl-auth-header")
    expect(ignore).toContain("dev-payment-event-worker.yml")
    expect(ignore).not.toMatch(/Bearer [A-Za-z0-9._-]{8,}/)
  })

  it("covers missing reports, scanner errors and detected secrets in wrapper tests", () => {
    expect(wrapperTests).toContain("test_missing_report_is_an_error")
    expect(wrapperTests).toContain("test_invalid_json_is_an_error")
    expect(wrapperTests).toContain("test_scanner_error_status_is_an_error")
    expect(wrapperTests).toContain("test_detected_secrets_fail_closed")
    expect(wrapperTests).toContain("test_scanner_reported_secrets_with_empty_report_still_fails")
    expect(wrapperTests).toContain("should-not-print")
    expect(wrapperTests).toContain("sk_live_should_not_appear")
  })
})
