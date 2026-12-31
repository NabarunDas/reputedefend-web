import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  inspectWorkflowPermissions,
  listFirstPartyFiles,
  listWorkflowFiles,
  OIDC_WORKFLOWS,
  repoRoot,
  scanFirstPartySast,
  scanRepositorySecrets,
  WORKFLOW_DIRECTORY,
} from "./source-security"
import { scanForSecrets } from "./secrets"

describe("first-party SAST", () => {
  it("rejects eval, Function, document.write, innerHTML assignment and unencoded HTML sinks", () => {
    expect(scanFirstPartySast()).toEqual([])
  })

  it("treats JSON-LD dangerouslySetInnerHTML as encoded when JSON.stringify or serializeJsonLd is used", () => {
    const jsonLd = readFileSync(join(repoRoot, "apps/telloya/components/organization-json-ld.tsx"), "utf8")
    expect(jsonLd).toContain("dangerouslySetInnerHTML")
    expect(jsonLd).toContain("serializeJsonLd")
    const sample = 'dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@type": "Organization" }) }}'
    expect(scanForSecrets(sample)).toEqual([])
  })
})

describe("repository secret scan", () => {
  it("walks committed first-party source and reports no credential-shaped values", () => {
    const files = listFirstPartyFiles().map(file => file.replaceAll("\\", "/"))
    expect(files.some(file => file.endsWith("/apps/admin/lib/release/readiness.ts"))).toBe(true)
    expect(files.every(file => !file.includes("/node_modules/"))).toBe(true)
    expect(files.every(file => !file.endsWith("package-lock.json"))).toBe(true)
    expect(scanRepositorySecrets()).toEqual([])
  })
})

describe("CI/CD workflow permissions", () => {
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
  })
})
