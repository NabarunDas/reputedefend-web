import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repoRoot = path.resolve(new URL("../../../..", import.meta.url).pathname)
const require = createRequire(path.join(repoRoot, "package.json"))
const yaml = require("js-yaml") as { load: (input: string) => unknown }
const workflowPath = path.join(repoRoot, ".github/workflows/admin-foundation.yml")
const installScriptPath = path.join(repoRoot, "scripts/recovery/ci-install-postgres-postgrest.sh")
const retellBrowserTest = path.join(repoRoot, "apps/admin/lib/security/retell-gateway.browser.test.ts")
const validator = path.join(repoRoot, "scripts/recovery/validate-github-workflows.py")
const classifier = path.join(repoRoot, "scripts/recovery/classify-ci-impact.py")
const classifierTests = path.join(repoRoot, "scripts/recovery/test-ci-impact-classifier.py")
const aggregateTests = path.join(repoRoot, "scripts/recovery/test-ci-aggregate.py")
const classificationDoc = path.join(repoRoot, "docs/admin/ci-parallel-verification.md")

type WorkflowJob = {
  name?: string
  "runs-on"?: string
  "timeout-minutes"?: number
  if?: string
  needs?: string[] | string
  "continue-on-error"?: boolean
  outputs?: Record<string, unknown>
  steps?: Array<{
    name?: string
    id?: string
    uses?: string
    run?: string
    if?: string
    "continue-on-error"?: boolean
    with?: Record<string, unknown>
    env?: Record<string, unknown>
  }>
}

type Workflow = {
  name?: string
  on?: unknown
  permissions?: Record<string, unknown>
  concurrency?: { group?: string; "cancel-in-progress"?: unknown }
  jobs?: Record<string, WorkflowJob>
}

const ALWAYS_JOBS = ["change_impact", "security"] as const
const SELECTIVE_JOBS = ["database", "core", "admin", "customer", "telloya"] as const
const MANDATORY_JOBS = [...ALWAYS_JOBS, ...SELECTIVE_JOBS] as const

const ORIGINAL_COMMANDS = [
  "python3 scripts/recovery/validate-github-workflows.py",
  "python3 scripts/recovery/test-step-22b-post-restore.py",
  "python3 scripts/recovery/test-review-archive-acl.py",
  "python3 scripts/recovery/test-gitleaks-wrapper.py",
  "python3 scripts/recovery/test-semgrep-wrapper.py",
  "bash scripts/recovery/run-gitleaks.sh",
  "bash scripts/recovery/run-semgrep.sh",
  "npm ci",
  "npm audit --omit=dev --audit-level=high",
  "npm audit --audit-level=high",
  "python3 scripts/recovery/test-restore-acl-fidelity.py",
  "python3 scripts/recovery/test-g-b15-privilege-hardening.py",
  "python3 scripts/recovery/test-sequence-function-privilege-hardening.py",
  "npm run lint",
  "npm test -- --maxWorkers=2",
  "npm run typecheck",
  "npm run build",
  "npm run smoke:marketing",
  "npm run test:pay-env-05",
  "npm run typecheck:pay-env-05",
  "npm run test:admin",
  "npm run build:admin",
  "npm run typecheck:admin",
  "npm run smoke:admin",
  "npm run test:customer",
  "npm run build:customer",
  "npm run typecheck:customer",
  "npm run smoke:customer",
  "npm run test:telloya",
  "npm run build:telloya",
  "npm run typecheck:telloya",
  "npm run smoke:telloya",
] as const

function loadWorkflow(): { source: string; workflow: Workflow } {
  const source = readFileSync(workflowPath, "utf8")
  return { source, workflow: yaml.load(source) as Workflow }
}

function walkRuns(node: unknown, found: string[]): void {
  if (!node || typeof node !== "object") return
  if (Array.isArray(node)) {
    for (const item of node) walkRuns(item, found)
    return
  }
  const record = node as Record<string, unknown>
  if (typeof record.run === "string") found.push(record.run)
  for (const value of Object.values(record)) walkRuns(value, found)
}

describe("parallel CI verification pipeline", () => {
  it("keeps independent mandatory jobs and an aggregate verify check", () => {
    const { source, workflow } = loadWorkflow()
    expect(workflow.name).toBe("Marketing, admin and customer checks")
    expect(source).toMatch(/^on:\s*$/m)
    expect(source).toContain("pull_request:")
    expect(source).toContain("branches: [main]")
    expect(source).toContain("workflow_dispatch:")
    expect(source).toContain("full_verification:")
    expect(workflow.permissions?.contents).toBe("read")
    expect(source).not.toContain("pull_request_target")
    expect(source).not.toContain("continue-on-error")
    expect(source).not.toMatch(/paths-ignore:/)
    expect(source).not.toMatch(/^on:[\s\S]*?paths:\s*$/m)
    expect(workflow.concurrency?.group).toContain("github.workflow")
    expect(workflow.concurrency?.group).toContain("github.event_name == 'pull_request'")
    expect(workflow.concurrency?.group).toContain("format('pr-{0}', github.event.pull_request.number)")
    expect(workflow.concurrency?.group).toContain("format('run-{0}', github.run_id)")
    expect(workflow.concurrency?.group).not.toContain("github.ref")
    expect(JSON.stringify(workflow.concurrency?.["cancel-in-progress"])).toContain("pull_request")
    expect(JSON.stringify(workflow.concurrency?.["cancel-in-progress"])).not.toContain("push")

    const jobs = workflow.jobs ?? {}
    expect(Object.keys(jobs)).toEqual([...MANDATORY_JOBS, "verify"])
    for (const name of ALWAYS_JOBS) {
      expect(jobs[name]?.needs, name).toBeUndefined()
      expect(jobs[name]?.if, name).toBeUndefined()
      expect(jobs[name]?.["runs-on"], name).toBe("ubuntu-latest")
      expect(jobs[name]?.["continue-on-error"], name).toBeUndefined()
    }
    for (const name of SELECTIVE_JOBS) {
      expect(jobs[name]?.needs, name).toEqual(["change_impact"])
      expect(jobs[name]?.if, name).toContain(`needs.change_impact.outputs.run_${name} == 'true'`)
      expect(jobs[name]?.["runs-on"], name).toBe("ubuntu-latest")
      expect(jobs[name]?.["timeout-minutes"], name).toBe(25)
      expect(jobs[name]?.["continue-on-error"], name).toBeUndefined()
    }
    expect(jobs.security?.["timeout-minutes"]).toBe(25)
    expect(jobs.change_impact?.["timeout-minutes"]).toBe(15)
    expect(jobs.verify?.name).toBeUndefined()
    expect(jobs.verify?.if).toBe("${{ always() }}")
    expect(jobs.verify?.needs).toEqual([...MANDATORY_JOBS])
    expect(jobs.verify?.["continue-on-error"]).toBeUndefined()
    const verifyRun = jobs.verify?.steps?.map(step => step.run).join("\n") ?? ""
    expect(verifyRun).toContain("python3 scripts/recovery/verify-ci-aggregate.py")
    expect(verifyRun).toContain("--classification-json")
    expect(verifyRun).toContain("--event")
    expect(verifyRun).toContain("--base-ref")
    expect(verifyRun).toContain("--force-full")
    expect(jobs.change_impact?.steps?.some(step => step.env?.CLASSIFY_REASON != null)).toBe(true)
    const durationRun = jobs.change_impact?.steps?.find(step => step.id === "record_duration")?.run ?? ""
    expect(durationRun).toContain("printf '%s\\n'")
    expect(durationRun).not.toContain("steps.classify.outputs.reason")
    const aggregateSource = readFileSync(path.join(repoRoot, "scripts/recovery/verify-ci-aggregate.py"), "utf8")
    expect(aggregateSource).toContain("unexpected skipped job")
    expect(aggregateSource).toContain("change detection did not complete successfully")
    expect(aggregateSource).toContain("full classification omitted required job")
  })

  it("retains every original verification command", () => {
    const { source, workflow } = loadWorkflow()
    const runs: string[] = []
    walkRuns(workflow, runs)
    const combined = `${source}\n${runs.join("\n")}`
    for (const command of ORIGINAL_COMMANDS) {
      expect(combined, command).toContain(command)
    }
    expect(source).toContain("fetch-depth: 0")
    expect(source).toContain("persist-credentials: false")
    expect(source).toContain("actions/checkout@v5")
    expect(source).toContain("actions/setup-node@v5")
    expect(source).toContain('node-version: "24"')
    expect(source).toContain("cache: npm")
    expect(source).toContain("run: npm ci")
    expect(source).toContain("Full dependency audit including dev and build")
    expect(source).toContain("lib/release/source-security.test.ts")
    expect(source).toContain("lib/release/secrets.test.ts")
    expect(source).toContain("lib/release/gate-register.test.ts")
    expect(source).toContain("lib/release/gitleaks.test.ts")
    expect(source).toContain("lib/release/semgrep.test.ts")
    expect(source).toContain("bash scripts/recovery/ci-install-postgres-postgrest.sh --postgres")
    const installer = readFileSync(installScriptPath, "utf8")
    expect(installer).toContain("postgresql-17")
    expect(installer).toContain("postgrest-v16.5-linux-static-x86-64.tar.xz")
    expect(source).not.toContain("retell-gateway.browser.test.ts")
  })

  it("maps original sequential steps onto the parallel jobs", () => {
    const { workflow } = loadWorkflow()
    const jobs = workflow.jobs ?? {}
    const securityRuns = [] as string[]
    const databaseRuns = [] as string[]
    const coreRuns = [] as string[]
    const adminRuns = [] as string[]
    const customerRuns = [] as string[]
    const telloyaRuns = [] as string[]
    const changeImpactRuns = [] as string[]
    walkRuns(jobs.security, securityRuns)
    walkRuns(jobs.database, databaseRuns)
    walkRuns(jobs.core, coreRuns)
    walkRuns(jobs.admin, adminRuns)
    walkRuns(jobs.customer, customerRuns)
    walkRuns(jobs.telloya, telloyaRuns)
    walkRuns(jobs.change_impact, changeImpactRuns)
    const security = securityRuns.join("\n")
    const database = databaseRuns.join("\n")
    const core = coreRuns.join("\n")
    const admin = adminRuns.join("\n")
    const customer = customerRuns.join("\n")
    const telloya = telloyaRuns.join("\n")
    const changeImpact = changeImpactRuns.join("\n")

    expect(security).toContain("validate-github-workflows.py")
    expect(security).toContain("run-gitleaks.sh")
    expect(security).toContain("run-semgrep.sh")
    expect(security).toContain("test-gitleaks-wrapper.py")
    expect(security).toContain("test-semgrep-wrapper.py")
    expect(security).toContain("npm audit --omit=dev --audit-level=high")
    expect(security).toContain("npm audit --audit-level=high")
    expect(security).toContain("npm run lint")
    expect(security).toContain("source-security.test.ts")
    expect(jobs.security?.steps?.some(step => step.with?.["fetch-depth"] === 0)).toBe(true)

    expect(database).toContain("test-step-22b-post-restore.py")
    expect(database).toContain("test-review-archive-acl.py")
    expect(database).toContain("test-restore-acl-fidelity.py")
    expect(database).toContain("test-g-b15-privilege-hardening.py")
    expect(database).toContain("test-sequence-function-privilege-hardening.py")
    expect(database).toContain("ci-install-postgres-postgrest.sh --postgres")

    expect(core).toContain("npm run lint")
    expect(core).toContain("npm test -- --maxWorkers=2")
    expect(core).toContain("npm run typecheck")
    expect(core).toContain("npm run build")
    expect(core).toContain("npm run smoke:marketing")
    expect(core).toContain("npm run test:pay-env-05")
    expect(core).toContain("ci-install-postgres-postgrest.sh --postgres")

    expect(admin).toContain("npm run test:admin")
    expect(admin).toContain("npm run build:admin")
    expect(admin).toContain("npm run typecheck:admin")
    expect(admin).toContain("npm run smoke:admin")
    expect(admin).toContain("ci-install-postgres-postgrest.sh --postgres")

    expect(customer).toContain("npm run test:customer")
    expect(customer).toContain("npm run build:customer")
    expect(customer).toContain("ci-install-postgres-postgrest.sh --poppler")

    expect(telloya).toContain("npm run test:telloya")
    expect(telloya).toContain("npm run build:telloya")
    expect(telloya).toContain("npm run typecheck:telloya")
    expect(telloya).toContain("npm run smoke:telloya")

    expect(changeImpact).toContain("test-ci-impact-classifier.py")
    expect(changeImpact).toContain("test-ci-aggregate.py")
    expect(changeImpact).toContain("classify-ci-impact.py")
    expect(jobs.change_impact?.steps?.some(step => step.with?.["fetch-depth"] === 0)).toBe(true)
  })

  it("does not skip or weaken the Retell Chrome security test", () => {
    const source = readFileSync(retellBrowserTest, "utf8")
    expect(source).toContain('new Error("Chrome did not open a debugger port")')
    expect(source).toContain("15000")
    expect(source).toContain("describe.skipIf(!chromeBinary)")
    expect(source).not.toContain("describe.skip(")
    expect(source).not.toContain("it.skip(")
    expect(source).not.toContain("continue-on-error")
  })

  it("keeps the package installer executable and fail-closed", () => {
    const script = readFileSync(installScriptPath, "utf8")
    expect(script).toContain("set -euo pipefail")
    expect(script).toContain("postgresql-17")
    expect(script).toContain("poppler-utils")
    expect(script).toContain("postgrest-v16.5-linux-static-x86-64.tar.xz")
    expect(script).not.toContain("continue-on-error")
    const syntax = spawnSync("bash", ["-n", installScriptPath], { encoding: "utf8" })
    expect(syntax.status, syntax.stderr).toBe(0)
    const yamlCheck = spawnSync("python3", ["-c", "import yaml"], { encoding: "utf8" })
    expect(yamlCheck.status, yamlCheck.stderr).toBe(0)
    const result = spawnSync("python3", [validator], { cwd: repoRoot, encoding: "utf8" })
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
  })

  it("runs classifier and aggregate regression tests", () => {
    const classifierResult = spawnSync("python3", [classifierTests], { cwd: repoRoot, encoding: "utf8" })
    expect(classifierResult.status, `${classifierResult.stdout}\n${classifierResult.stderr}`).toBe(0)
    const aggregateResult = spawnSync("python3", [aggregateTests], { cwd: repoRoot, encoding: "utf8" })
    expect(aggregateResult.status, `${aggregateResult.stdout}\n${aggregateResult.stderr}`).toBe(0)
    expect(readFileSync(classifier, "utf8")).toContain("SCHEMA_VERSION = 1")
    expect(readFileSync(classifier, "utf8")).toContain("PRESENTATIONAL_PREFIXES")
    expect(readFileSync(classifier, "utf8")).toContain("git ls-tree")
    expect(readFileSync(classifier, "utf8")).toContain("git cat-file")
  }, 60_000)

  it("documents classification rules and before-after durations", () => {
    const doc = readFileSync(classificationDoc, "utf8")
    expect(doc).toContain("Classification rules")
    expect(doc).toContain("15 minutes 43 seconds")
    expect(doc).toContain("53176243758")
    expect(doc).toContain("docs_only")
    expect(doc).toContain("Audited standalone documentation allowlist")
    expect(doc).toContain("**estimates**")
    expect(doc).toContain("paths-ignore")
    expect(doc).toContain("are not used")
    expect(doc).toContain("git ls-tree")
    expect(doc).toContain("route.ts")
    expect(doc).toContain("actions.ts")
  })
})
