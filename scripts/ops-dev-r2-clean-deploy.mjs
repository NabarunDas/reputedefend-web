#!/usr/bin/env node
/**
 * OPS-DEV-R2 fail-closed wrapper.
 *
 * Prints the official Supabase CLI command for profilerelaunch-clean-dev.
 * Does not connect. Does not reset profilerelaunch-dev. Does not touch Production.
 * Does not print secret values.
 */
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

const CLEAN = "zxrpyhqjlkkyjphctiam"
const ROLLBACK = "rmzozuiamjcclvtgutgd"
const PROD = "cxwwekdzkkjjbiyofrov"
const args = process.argv.slice(2)

function value(name) {
  const prefix = `--${name}=`
  const hit = args.find(item => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

if (args.includes("--help")) {
  console.log(`OPS-DEV-R2 clean DEV deploy (source-only, dry-run)

  --target=clean-dev|disposable
  --project-ref=zxrpyhqjlkkyjphctiam
  --authorise=zxrpyhqjlkkyjphctiam
  --existing-auth-user-id=<uuid>
  --apply     still does not execute hosted DDL

GitHub Actions workflow_dispatch is the only hosted path. Secrets stay in the
ops-dev-r2-clean-dev environment: CLEAN_DEV_SUPABASE_DB_URL, CLEAN_DEV_SUPABASE_ACCESS_TOKEN.
`)
  process.exit(0)
}

const projectRef = value("project-ref") || ""
const target = (value("target") || "clean-dev").toLowerCase()
const dbUrl = process.env.CLEAN_DEV_SUPABASE_DB_URL || ""

if (args.includes("--reset-hosted") || args.includes("--remote") || args.some(item => item.includes("db-reset"))) {
  console.error("Refused: hosted reset is closed.")
  process.exit(2)
}
if (target === "production" || projectRef === PROD || dbUrl.includes(PROD)) {
  console.error("Refused: Production is forbidden.")
  process.exit(2)
}
if (target === "hosted-dev" || projectRef === ROLLBACK || dbUrl.includes(ROLLBACK)) {
  console.error("Refused: profilerelaunch-dev is the rollback snapshot.")
  process.exit(2)
}
if (projectRef && projectRef !== CLEAN && target !== "disposable") {
  console.error("Refused: project ref is not profilerelaunch-clean-dev.")
  process.exit(2)
}

const files = readdirSync(fileURLToPath(new URL("../supabase/migrations/", import.meta.url))).filter(name => name.endsWith(".sql")).sort()
console.log("OPS-DEV-R2 clean DEV deploy")
console.log(`target=${target} files=${files.length} expected=130 head=${files.at(-1)}`)
console.log(`cleanDev=${CLEAN} rollbackDev=${ROLLBACK}`)
console.log("command: supabase db push --include-all --dry-run --project-ref=zxrpyhqjlkkyjphctiam --db-url=$CLEAN_DEV_SUPABASE_DB_URL --yes")
console.log("This process did not open a database socket. Hosted apply is workflow_dispatch only.")
process.exit(0)
