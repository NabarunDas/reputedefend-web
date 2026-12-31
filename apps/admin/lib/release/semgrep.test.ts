import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const script = readFileSync(
  new URL("../../../../scripts/recovery/run-semgrep.sh", import.meta.url),
  "utf8",
)
const summarize = readFileSync(
  new URL("../../../../scripts/recovery/semgrep-summarize.py", import.meta.url),
  "utf8",
)
const wrapperTests = readFileSync(
  new URL("../../../../scripts/recovery/test-semgrep-wrapper.py", import.meta.url),
  "utf8",
)
const ignore = readFileSync(new URL("../../../../.semgrepignore", import.meta.url), "utf8")

describe("Semgrep wrapper", () => {
  it("runs maintained Semgrep packs, pins the wheel checksum, and never prints matched text", () => {
    expect(script).toContain("p/javascript")
    expect(script).toContain("p/typescript")
    expect(script).toContain("p/react")
    expect(script).toContain("p/nextjs")
    expect(script).toContain("p/security-audit")
    expect(script).toContain("SEMGREP_WHEEL_SHA256=")
    expect(script).toContain("gitleaks-verify-archive.py")
    expect(script).toContain("semgrep-summarize.py")
    expect(script).toContain("trap cleanup EXIT")
    expect(script).toContain("SEMGREP_SEND_METRICS")
    expect(script).toContain("pip install --target")
    expect(script).toContain("--break-system-packages")
    expect(script).toContain("py/bin/semgrep")
    expect(readFileSync(new URL("../../../../.github/workflows/admin-foundation.yml", import.meta.url), "utf8")).toContain("run-semgrep.sh")
    expect(ignore).toContain("scripts/smoke-admin.mjs")
    expect(ignore).toContain("http://127.0.0.1")
    expect(ignore).not.toMatch(/\.test\\\.\(ts\|tsx\|js\|mjs\)/)
    expect(summarize).toContain("missing Semgrep report")
    expect(summarize).toContain("scanner error")
    expect(summarize).toContain("FAIL_SEVERITIES")
    expect(summarize).toContain("KNOWN_SEVERITIES")
    expect(summarize).toContain("semgrep report listed")
    expect(summarize).not.toContain('item.get("extra").get("lines")')
    expect(summarize).not.toContain("print(item.get(\"extra\")")
  })

  it("covers missing reports, scanner errors and high/critical findings", () => {
    expect(wrapperTests).toContain("test_missing_report_is_an_error")
    expect(wrapperTests).toContain("test_scanner_error_status_is_an_error")
    expect(wrapperTests).toContain("test_json_scanner_errors_fail_even_when_status_is_zero")
    expect(wrapperTests).toContain("test_invalid_severity_is_an_error")
    expect(wrapperTests).toContain("test_missing_severity_is_an_error")
    expect(wrapperTests).toContain("test_reduce_errors_omits_message_text")
    expect(wrapperTests).toContain("test_high_critical_findings_fail_closed")
    expect(wrapperTests).toContain("should-not-print")
    expect(wrapperTests).toContain("secret_should_not_appear")
  })
})
