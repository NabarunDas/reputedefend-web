/**
 * First-party source security checks for issue #672 Gate B.
 *
 * These scanners run in CI. They are not independent hosted sign-off.
 * Findings report path, rule and line only — never matched secret text.
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { scanForSecrets, type SecretFinding } from "./secrets"

export const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url))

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

function jsonLdIsEncoded(block: string): boolean {
  return block.includes("JSON.stringify") || block.includes("serializeJsonLd")
}

export function scanFirstPartySast(): SourceFinding[] {
  const findings: SourceFinding[] = []
  for (const file of listFirstPartyFiles()) {
    const relativePath = posixPath(file)
    if (isTestFile(relativePath)) continue
    if (!/\.(ts|tsx|js|mjs)$/.test(relativePath)) continue
    const text = readFileSync(file, "utf8")
    const lines = text.split("\n")
    lines.forEach((content, index) => {
      for (const { rule, pattern } of SAST_RULES) {
        if (pattern.test(content)) findings.push({ file: relativePath, rule, line: index + 1 })
      }
    })
    const htmlBlocks = text.matchAll(/dangerouslySetInnerHTML=\{\{([\s\S]{0,500}?)\}\}/g)
    for (const match of htmlBlocks) {
      if (jsonLdIsEncoded(match[1] ?? "")) continue
      const prefix = text.slice(0, match.index ?? 0)
      const line = prefix.split("\n").length
      findings.push({ file: relativePath, rule: "sast.unencoded-dangerously-set-html", line })
    }
  }
  return findings
}

export const OIDC_WORKFLOWS = [
  "prod-db-backup.yml",
  "prod-db-restore-rehearsal.yml",
] as const

export const WORKFLOW_DIRECTORY = join(repoRoot, ".github/workflows")

export function listWorkflowFiles(): string[] {
  return readdirSync(WORKFLOW_DIRECTORY)
    .filter(name => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort()
}

export function inspectWorkflowPermissions(): SourceFinding[] {
  const findings: SourceFinding[] = []
  for (const name of listWorkflowFiles()) {
    const text = readFileSync(join(WORKFLOW_DIRECTORY, name), "utf8")
    const file = `.github/workflows/${name}`
    if (!/^permissions:\s*$/m.test(text)) {
      findings.push({ file, rule: "workflow.missing-top-level-permissions", line: 1 })
    }
    if (!/^\s+contents:\s+read\s*$/m.test(text) && !/^  contents:\s+read\s*$/m.test(text)) {
      findings.push({ file, rule: "workflow.contents-not-read", line: 1 })
    }
    if (/\bcontents:\s+write\b/.test(text)) {
      findings.push({ file, rule: "workflow.contents-write", line: 1 })
    }
    if (/\bpull_request_target\b/.test(text)) {
      findings.push({ file, rule: "workflow.pull-request-target", line: 1 })
    }
    const oidc = /\bid-token:\s+write\b/.test(text)
    const allowedOidc = (OIDC_WORKFLOWS as readonly string[]).includes(name)
    if (oidc && !allowedOidc) {
      findings.push({ file, rule: "workflow.unexpected-id-token-write", line: 1 })
    }
    if (/uses:\s+actions\/checkout@/.test(text) && !/persist-credentials:\s+false/.test(text)) {
      findings.push({ file, rule: "workflow.checkout-persists-credentials", line: 1 })
    }
  }
  return findings
}
