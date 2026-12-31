import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repoRoot = path.resolve(new URL("../../../..", import.meta.url).pathname)
const require = createRequire(path.join(repoRoot, "package.json"))
const yaml = require("js-yaml") as { load: (input: string) => unknown }
const workflowDir = path.join(repoRoot, ".github/workflows")
const validator = path.join(repoRoot, "scripts/recovery/validate-github-workflows.py")

function walkRunScripts(node: unknown, found: string[]): void {
  if (node && typeof node === "object") {
    if (Array.isArray(node)) {
      for (const item of node) walkRunScripts(item, found)
      return
    }
    const record = node as Record<string, unknown>
    if (typeof record.run === "string" && record.run.trim()) found.push(record.run)
    for (const value of Object.values(record)) walkRunScripts(value, found)
  }
}

describe("GitHub workflow syntax", () => {
  it("loads every workflow with js-yaml and bash -n extracted run scripts", () => {
    const files = readdirSync(workflowDir).filter(name => name.endsWith(".yml") || name.endsWith(".yaml"))
    expect(files.length).toBeGreaterThan(0)
    const dir = mkdtempSync(path.join(tmpdir(), "workflow-run-"))
    try {
      for (const name of files) {
        const source = readFileSync(path.join(workflowDir, name), "utf8")
        const loaded = yaml.load(source)
        expect(loaded && typeof loaded === "object").toBe(true)
        const scripts: string[] = []
        walkRunScripts(loaded, scripts)
        for (const [index, script] of scripts.entries()) {
          const file = path.join(dir, `${name}-${index}.sh`)
          writeFileSync(file, script)
          const syntax = spawnSync("bash", ["-n", file], { encoding: "utf8" })
          expect(syntax.status, `${name} run ${index}: ${syntax.stderr}`).toBe(0)
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("passes the PyYAML workflow validator and helper fixture cases", () => {
    const yamlCheck = spawnSync("python3", ["-c", "import yaml"], { encoding: "utf8" })
    expect(yamlCheck.status, yamlCheck.stderr).toBe(0)
    const result = spawnSync("python3", [validator], { cwd: repoRoot, encoding: "utf8" })
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
    expect(result.stdout).toContain("prod-db-backup.yml")
    expect(result.stdout).toContain("prod-db-restore-rehearsal.yml")
    expect(result.stdout).toContain("PASS: GitHub workflow YAML and shell syntax")
  })

  it("keeps every workflow on contents: read and refuses leftover checkout credentials", () => {
    const files = readdirSync(workflowDir).filter(name => name.endsWith(".yml") || name.endsWith(".yaml"))
    for (const name of files) {
      const source = readFileSync(path.join(workflowDir, name), "utf8")
      const loaded = yaml.load(source) as {
        permissions?: Record<string, unknown>
        jobs?: Record<string, { permissions?: unknown }>
      }
      expect(loaded.permissions?.contents, name).toBe("read")
      expect(source).not.toContain("pull_request_target")
      if (name === "prod-db-backup.yml" || name === "prod-db-restore-rehearsal.yml") {
        expect(loaded.permissions?.["id-token"]).toBe("write")
      } else {
        expect(loaded.permissions?.["id-token"]).toBeUndefined()
      }
      if (/uses:\s+actions\/checkout@/.test(source)) {
        expect(source).toContain("persist-credentials: false")
      }
      const jobs = loaded.jobs ?? {}
      for (const [jobName, job] of Object.entries(jobs)) {
        if (job.permissions == null) continue
        expect(job.permissions, `${name} job ${jobName}`).not.toBe("write-all")
        expect(job.permissions, `${name} job ${jobName}`).not.toBe("read-all")
        if (typeof job.permissions === "object") {
          expect((job.permissions as { contents?: string }).contents, `${name} job ${jobName}`).not.toBe("write")
        }
      }
    }
  })
})
