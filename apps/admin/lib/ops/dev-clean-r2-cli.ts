import {
  CLEAN_DEV_PROJECT_REF,
  HOSTED_RESTORE_PHASES,
  PINNED_SUPABASE_CLI,
  R2_FORBIDDEN,
  ROLLBACK_DEV_PROJECT_REF,
  buildR2Plan,
  type R2Plan,
} from "./dev-clean-r2"
import { planAdminBootstrap } from "./dev-clean-boot"

export type R2CliResult = { exitCode: number; plan: R2Plan; stdout: string }

function value(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`
  const hit = args.find(item => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

export function runOpsDevR2(argv: readonly string[]): R2CliResult {
  const args = [...argv]
  const plan = buildR2Plan({
    target: value(args, "target"),
    projectRef: value(args, "project-ref"),
    apply: args.includes("--apply") && !args.includes("--dry-run"),
    authorise: value(args, "authorise"),
  })
  const admin = planAdminBootstrap(value(args, "existing-auth-user-id") ?? null)
  const lines = [
    "OPS-DEV-R2 clean DEV deploy",
    `pinnedCli=${PINNED_SUPABASE_CLI}`,
    `target=${plan.target} allowed=${plan.allowed} executeHosted=${plan.executeHosted}`,
    `sourceFiles=${plan.inventoryFiles} expectedLedger=${plan.expectedLedger}`,
    `rollbackDev=${ROLLBACK_DEV_PROJECT_REF} cleanDev=${CLEAN_DEV_PROJECT_REF}`,
    "command:",
    `  ${plan.command.join(" ")}`,
    "hostedPhases:",
    ...HOSTED_RESTORE_PHASES.map(
      phase => `  - ${phase.id} workflow=${phase.workflow} catalogue=${phase.deliversApprovedCatalogue}`,
    ),
    "forbidden:",
    ...R2_FORBIDDEN.map(item => `  - ${item}`),
    "reasons:",
    ...plan.reasons.map(item => `  - ${item}`),
  ]
  if ("ok" in admin && admin.ok === false) lines.push(`adminBootstrap=${admin.reason}`)
  else if (!("ok" in admin)) {
    lines.push("adminBootstrap=preview")
    lines.push(admin.sqlPreview)
  }
  if (!plan.allowed) {
    lines.push("STOPPED. Hosted databases are unchanged.")
    return { exitCode: 2, plan, stdout: lines.join("\n") }
  }
  lines.push("Dry-run complete. This process did not open a database socket.")
  return { exitCode: 0, plan, stdout: lines.join("\n") }
}
