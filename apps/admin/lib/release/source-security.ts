/**
 * Limited first-party source checks for issue #672 Gate B.
 *
 * These are not a comprehensive SAST product and not Gitleaks.
 * Findings report path, rule and line only — never matched secret text.
 */

import { createRequire } from "node:module"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { scanForSecrets, type SecretFinding } from "./secrets"

export const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url))

const require = createRequire(join(repoRoot, "package.json"))
const yaml = require("js-yaml") as { load: (input: string) => unknown }

const SKIP_DIRECTORIES = new Set([
  ".git",
  ".next",
  "node_modules",
  "out",
  "build",
  "coverage",
  "dist",
  ".turbo",
])

const SCAN_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".yml",
  ".yaml",
  ".md",
  ".sql",
  ".sh",
  ".py",
  ".html",
])

const SKIP_BASENAMES = new Set(["package-lock.json"])

export type SourceFinding = {
  file: string
  rule: string
  line: number
}

function isTestFile(relativePath: string): boolean {
  return /\.test\.(ts|tsx|js|mjs)$/.test(relativePath)
}

function posixPath(file: string): string {
  return relative(repoRoot, file).replaceAll("\\", "/")
}

export function listFirstPartyFiles(): string[] {
  const files: string[] = []
  const walk = (directory: string) => {
    for (const name of readdirSync(directory)) {
      if (SKIP_DIRECTORIES.has(name)) continue
      if (name.startsWith(".") && name !== ".github") continue
      const path = join(directory, name)
      const stat = statSync(path)
      if (stat.isDirectory()) {
        walk(path)
        continue
      }
      if (SKIP_BASENAMES.has(name)) continue
      const dot = name.lastIndexOf(".")
      const extension = dot >= 0 ? name.slice(dot) : ""
      if (!SCAN_EXTENSIONS.has(extension)) continue
      files.push(path)
    }
  }
  walk(repoRoot)
  return files.sort()
}

export function scanRepositorySecrets(): Array<SourceFinding & { patternId: SecretFinding["patternId"] }> {
  return listFirstPartyFiles()
    .filter(file => !isTestFile(posixPath(file)))
    .flatMap(file => {
      const text = readFileSync(file, "utf8")
      return scanForSecrets(text).map(finding => ({
        file: posixPath(file),
        rule: `secret.${finding.patternId}`,
        line: finding.line,
        patternId: finding.patternId,
      }))
    })
}

const SAST_RULES: Array<{ rule: string; pattern: RegExp }> = [
  { rule: "sast.eval", pattern: /\beval\s*\(/ },
  { rule: "sast.new-function", pattern: /\bnew\s+Function\s*\(/ },
  { rule: "sast.document-write", pattern: /\bdocument\.write\s*\(/ },
  { rule: "sast.innerhtml-assignment", pattern: /\.innerHTML\s*=/ },
]

function jsonLdSinkIsSafe(block: string): boolean {
  return block.includes("serializeJsonLd") && !block.includes("JSON.stringify")
}

/** Limited first-party SAST over a single source blob. Used by regression tests. */
export function scanSastSource(text: string, file = "fixture.tsx"): SourceFinding[] {
  const findings: SourceFinding[] = []
  const lines = text.split("\n")
  lines.forEach((content, index) => {
    for (const { rule, pattern } of SAST_RULES) {
      if (pattern.test(content)) findings.push({ file, rule, line: index + 1 })
    }
  })
  const htmlBlocks = text.matchAll(/dangerouslySetInnerHTML=\{\{([\s\S]{0,500}?)\}\}/g)
  for (const match of htmlBlocks) {
    const block = match[1] ?? ""
    const prefix = text.slice(0, match.index ?? 0)
    const line = prefix.split("\n").length
    if (block.includes("JSON.stringify")) {
      findings.push({ file, rule: "sast.json-stringify-html-sink", line })
    }
    if (!jsonLdSinkIsSafe(block)) {
      findings.push({ file, rule: "sast.unencoded-dangerously-set-html", line })
    }
  }
  return findings
}

export function scanFirstPartySast(): SourceFinding[] {
  const findings: SourceFinding[] = []
  for (const file of listFirstPartyFiles()) {
    const relativePath = posixPath(file)
    if (isTestFile(relativePath)) continue
    if (!/\.(ts|tsx|js|mjs)$/.test(relativePath)) continue
    findings.push(...scanSastSource(readFileSync(file, "utf8"), relativePath))
  }
  return findings
}

export const OIDC_WORKFLOWS = [
  "prod-db-backup.yml",
  "prod-db-restore-rehearsal.yml",
] as const

export const WORKFLOW_DIRECTORY = join(repoRoot, ".github/workflows")
export const ALLOWED_PERMISSION_KEYS = ["contents", "id-token"] as const

export function listWorkflowFiles(): string[] {
  return readdirSync(WORKFLOW_DIRECTORY)
    .filter(name => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort()
}

function permissionLine(text: string, needle: string): number {
  const index = text.split("\n").findIndex(line => line.includes(needle))
  return index >= 0 ? index + 1 : 1
}

export function inspectPermissionBlock(
  file: string,
  scope: string,
  permissions: unknown,
  allowOidc: boolean,
  required: boolean,
): SourceFinding[] {
  const findings: SourceFinding[] = []
  const prefix = `${scope}.`
  if (permissions == null) {
    if (required) findings.push({ file, rule: `${prefix}missing-permissions`, line: 1 })
    return findings
  }
  if (typeof permissions === "string") {
    findings.push({
      file,
      rule: permissions === "write-all" || permissions === "read-all"
        ? `${prefix}permission-escalation`
        : `${prefix}invalid-permissions`,
      line: 1,
    })
    return findings
  }
  if (typeof permissions !== "object" || Array.isArray(permissions)) {
    findings.push({ file, rule: `${prefix}invalid-permissions`, line: 1 })
    return findings
  }
  const mapping = permissions as Record<string, unknown>
  for (const key of Object.keys(mapping)) {
    if (!(ALLOWED_PERMISSION_KEYS as readonly string[]).includes(key)) {
      findings.push({ file, rule: `${prefix}unexpected-permission`, line: 1 })
    }
  }
  const contents = mapping.contents
  if (required && contents !== "read") {
    findings.push({ file, rule: `${prefix}contents-not-read`, line: 1 })
  }
  if (contents === "write") {
    findings.push({ file, rule: `${prefix}permission-escalation`, line: 1 })
  }
  const token = mapping["id-token"]
  if (token != null && token !== "write" && token !== "read") {
    findings.push({ file, rule: `${prefix}invalid-id-token`, line: 1 })
  }
  if (token === "write" && !allowOidc) {
    findings.push({ file, rule: `${prefix}permission-escalation`, line: 1 })
  }
  for (const [key, value] of Object.entries(mapping)) {
    if (key !== "contents" && key !== "id-token" && value === "write") {
      findings.push({ file, rule: `${prefix}permission-escalation`, line: 1 })
    }
  }
  return findings
}

export function inspectLoadedWorkflow(file: string, loaded: unknown, text: string): SourceFinding[] {
  const findings: SourceFinding[] = []
  const name = file.split("/").pop() ?? file
  const allowOidc = (OIDC_WORKFLOWS as readonly string[]).includes(name)
  if (!loaded || typeof loaded !== "object") {
    return [{ file, rule: "workflow.invalid-yaml", line: 1 }]
  }
  const workflow = loaded as { permissions?: unknown; jobs?: Record<string, { permissions?: unknown }> }
  if (/\bpull_request_target\b/.test(text)) {
    findings.push({ file, rule: "workflow.pull-request-target", line: permissionLine(text, "pull_request_target") })
  }
  findings.push(...inspectPermissionBlock(file, "workflow", workflow.permissions, allowOidc, true))
  for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
    if (!job || typeof job !== "object") continue
    findings.push(
      ...inspectPermissionBlock(file, `job.${jobName}`, job.permissions, allowOidc, false).map(finding => ({
        ...finding,
        line: permissionLine(text, `${jobName}:`) || finding.line,
      })),
    )
  }
  if (/uses:\s+actions\/checkout@/.test(text) && !/persist-credentials:\s+false/.test(text)) {
    findings.push({ file, rule: "workflow.checkout-persists-credentials", line: permissionLine(text, "actions/checkout@") })
  }
  return findings
}

export function inspectWorkflowPermissions(): SourceFinding[] {
  return listWorkflowFiles().flatMap(name => {
    const text = readFileSync(join(WORKFLOW_DIRECTORY, name), "utf8")
    const file = `.github/workflows/${name}`
    return inspectLoadedWorkflow(file, yaml.load(text), text)
  })
}
