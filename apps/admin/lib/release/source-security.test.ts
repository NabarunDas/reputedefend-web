import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  inspectLoadedWorkflow,
  inspectWorkflowPermissions,
  listFirstPartyFiles,
  listWorkflowFiles,
  OIDC_WORKFLOWS,
  repoRoot,
  scanFirstPartySast,
  scanRepositorySecrets,
  scanSastSource,
  WORKFLOW_DIRECTORY,
} from "./source-security"

describe("limited first-party SAST", () => {
  it("rejects eval, Function, document.write, innerHTML assignment and unencoded HTML sinks in first-party source", () => {
    expect(scanFirstPartySast()).toEqual([])
  })

  it("accepts JSON-LD that uses serializeJsonLd", () => {
    const jsonLd = readFileSync(join(repoRoot, "apps/telloya/components/organization-json-ld.tsx"), "utf8")
    expect(jsonLd).toContain("dangerouslySetInnerHTML")
    expect(jsonLd).toContain("serializeJsonLd")
    expect(jsonLd).not.toContain("JSON.stringify")
    expect(scanSastSource(jsonLd, "organization-json-ld.tsx")).toEqual([])
    expect(
      scanSastSource(
        'dangerouslySetInnerHTML={{ __html: serializeJsonLd({ "@type": "Organization" }) }}',
        "positive.tsx",
      ),
    ).toEqual([])
  })

  it("rejects JSON.stringify in a dangerouslySetInnerHTML JSON-LD sink", () => {
    const findings = scanSastSource(
      'dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@type": "Organization" }) }}',
      "negative.tsx",
    )
    expect(findings.map(finding => finding.rule).sort()).toEqual([
      "sast.json-stringify-html-sink",
      "sast.unencoded-dangerously-set-html",
    ])
    expect(findings.every(finding => finding.file === "negative.tsx")).toBe(true)
  })

  it("rejects an unencoded HTML sink that is not serializeJsonLd", () => {
    expect(scanSastSource('dangerouslySetInnerHTML={{ __html: markup }}', "raw.tsx")).toEqual([
      { file: "raw.tsx", rule: "sast.unencoded-dangerously-set-html", line: 1 },
    ])
  })
})

describe("limited first-party credential-shape scan", () => {
  it("walks first-party source and reports no credential-shaped values", () => {
    const files = listFirstPartyFiles().map(file => file.replaceAll("\\", "/"))
    expect(files.some(file => file.endsWith("/apps/admin/lib/release/readiness.ts"))).toBe(true)
    expect(files.every(file => !file.includes("/node_modules/"))).toBe(true)
    expect(files.every(file => !file.endsWith("package-lock.json"))).toBe(true)
    expect(scanRepositorySecrets()).toEqual([])
  })
})

describe("CI/CD workflow and job permissions", () => {
  it("keeps every workflow least-privilege and refuses pull_request_target", () => {
    expect(listWorkflowFiles().length).toBeGreaterThanOrEqual(5)
    expect(inspectWorkflowPermissions()).toEqual([])
    for (const name of listWorkflowFiles()) {
      const text = readFileSync(join(WORKFLOW_DIRECTORY, name), "utf8")
      expect(text).toMatch(/^permissions:\s*$/m)
      expect(text).toMatch(/contents:\s+read/)
      expect(text).not.toMatch(/contents:\s+write/)
      expect(text).not.toContain("pull_request_target")
      if (/\bid-token:\s+write\b/.test(text)) {
        expect(OIDC_WORKFLOWS).toContain(name)
      }
      if (/uses:\s+actions\/checkout@/.test(text)) {
        expect(text).toContain("persist-credentials: false")
      }
    }
    expect(readdirSync(join(repoRoot, ".github/workflows"))).toEqual(
      expect.arrayContaining(["admin-foundation.yml", ...OIDC_WORKFLOWS]),
    )
    const foundation = readFileSync(join(WORKFLOW_DIRECTORY, "admin-foundation.yml"), "utf8")
    const foundationLines = foundation.split("\n").map(line => line.trim())
    expect(foundation).toContain("fetch-depth: 0")
    expect(foundationLines).toContain("run: npm audit --omit=dev --audit-level=high")
    expect(foundationLines).toContain("run: npm audit --audit-level=high")
    expect(foundation).toContain("Full dependency audit including dev and build")
  })

  it("rejects job-level permission escalation", () => {
    const text = [
      "permissions:",
      "  contents: read",
      "jobs:",
      "  verify:",
      "    permissions:",
      "      contents: write",
    ].join("\n")
    const loaded = {
      permissions: { contents: "read" },
      jobs: { verify: { permissions: { contents: "write" } } },
    }
    expect(
      inspectLoadedWorkflow("ci.yml", loaded, text).some(finding => finding.rule === "job.verify.permission-escalation"),
    ).toBe(true)
  })

  it("rejects unauthorized job-level id-token write", () => {
    const loaded = {
      permissions: { contents: "read" },
      jobs: { verify: { permissions: { contents: "read", "id-token": "write" } } },
    }
    expect(
      inspectLoadedWorkflow("ci.yml", loaded, "permissions:\n  contents: read\njobs:\n  verify:\n").some(
        finding => finding.rule === "job.verify.permission-escalation",
      ),
    ).toBe(true)
  })

  it("rejects write-all at workflow or job level", () => {
    expect(
      inspectLoadedWorkflow("ci.yml", { permissions: "write-all", jobs: {} }, "permissions: write-all\n").some(
        finding => finding.rule === "workflow.permission-escalation",
      ),
    ).toBe(true)
    expect(
      inspectLoadedWorkflow(
        "ci.yml",
        { permissions: { contents: "read" }, jobs: { verify: { permissions: "read-all" } } },
        "jobs:\n  verify:\n",
      ).some(finding => finding.rule === "job.verify.permission-escalation"),
    ).toBe(true)
  })

  it("allows OIDC id-token write only on backup and restore workflows", () => {
    const loaded = {
      permissions: { contents: "read", "id-token": "write" },
      jobs: { backup: { permissions: { contents: "read", "id-token": "write" } } },
    }
    expect(inspectLoadedWorkflow(".github/workflows/prod-db-backup.yml", loaded, "id-token: write\n")).toEqual([])
  })
})
