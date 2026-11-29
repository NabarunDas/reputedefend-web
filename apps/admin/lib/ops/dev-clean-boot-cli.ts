/**
 * Fail-closed OPS-DEV-R1 CLI. Default is dry-run. Hosted apply is refused.
 */

import { buildCleanBootPlan, FORBIDDEN_HOSTED_OPERATIONS, planAdminBootstrap, type CleanBootPlan } from "./dev-clean-boot"

export type CliResult = {
  exitCode: number
  plan: CleanBootPlan
  stdout: string
}

function flag(args: string[], name: string): boolean {
  return args.includes(`--${name}`)
}

function value(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`
  const hit = args.find(item => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

export function parseCliArgs(args: readonly string[]): {
  target?: string
  projectRef?: string
  apply: boolean
  dryRun: boolean
  existingAuthUserId: string | null
} {
  return {
    target: value([...args], "target"),
    projectRef: value([...args], "project-ref"),
    apply: flag([...args], "apply"),
    dryRun: !flag([...args], "apply") || flag([...args], "dry-run"),
    existingAuthUserId: value([...args], "existing-auth-user-id") ?? null,
  }
}

export function runOpsDevCleanBoot(argv: readonly string[]): CliResult {
  const parsed = parseCliArgs(argv)
  const plan = buildCleanBootPlan(parsed)
  const admin = planAdminBootstrap(parsed.existingAuthUserId)
  const lines: string[] = [
    "OPS-DEV-R1 clean DEV boot",
    `mode=${plan.mode} target=${plan.target} allowed=${plan.allowed}`,
    `repository files=${plan.inventory.repositoryFileCount} manifest=${plan.inventory.manifestCount}`,
    `appliedToDev=${plan.inventory.appliedToDevCount} verified live ledger=${plan.inventory.verifiedLiveLedgerCount}`,
    `head=${plan.inventory.repositoryHead} reproducible=${plan.inventory.reproducibleFromSource}`,
    `cutover=${plan.preferredCutover}`,
    `hostedReset=${plan.hostedReset}`,
    "forbidden:",
    ...FORBIDDEN_HOSTED_OPERATIONS.map(item => `  - ${item}`),
    "reasons:",
    ...plan.reasons.map(item => `  - ${item}`),
  ]
  if ("ok" in admin && admin.ok === false) {
    lines.push(`adminBootstrap=${admin.reason}`)
  } else if (!("ok" in admin)) {
    lines.push("adminBootstrap=preview")
    lines.push(admin.sqlPreview)
  }
  if (!plan.allowed) {
    lines.push("STOPPED. Nothing was applied.")
    return { exitCode: 2, plan, stdout: lines.join("\n") }
  }
  if (plan.mode === "apply" && plan.target === "disposable") {
    lines.push("Apply would run only inside an in-process disposable database (tests). This CLI does not open a socket.")
  } else {
    lines.push("Dry-run complete. Hosted DEV is unchanged.")
  }
  return { exitCode: 0, plan, stdout: lines.join("\n") }
}
