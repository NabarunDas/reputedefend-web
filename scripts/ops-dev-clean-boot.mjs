#!/usr/bin/env node
/**
 * OPS-DEV-R1 fail-closed wrapper.
 *
 * Does not connect to Supabase, Stripe, Resend, Retell, Vercel, or Production.
 * Default is dry-run. Hosted apply is refused. Destructive remote reset is refused.
 *
 * Logic and inventory live in apps/admin/lib/ops (tested). This file is the
 * operator-safe entry that never opens a database socket.
 */
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

const DEV_REF = "rmzozuiamjcclvtgutgd"
const PROD_REF = "cxwwekdzkkjjbiyofrov"
const LIVE_COUNT = 127
const LIVE_HEAD = "20261128140000"
const OMITTED = 3

const args = process.argv.slice(2)
if (args.includes("--help")) {
  console.log(`OPS-DEV-R1 clean DEV boot (source-only, dry-run default)

  --target=disposable|hosted-dev
  --project-ref=<supabase project ref>
  --existing-auth-user-id=<uuid>
  --apply     refused unless --target=disposable (still no network)
  --dry-run   default

Forbidden: supabase db reset --remote, Production, password copies, fake verification.
`)
  process.exit(0)
}

function value(name) {
  const prefix = `--${name}=`
  const hit = args.find(item => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

const target = (value("target") || "disposable").toLowerCase()
const projectRef = value("project-ref") || ""
const apply = args.includes("--apply") && !args.includes("--dry-run")

if (args.includes("--reset-hosted") || args.includes("--remote") || args.some(item => item.includes("db-reset"))) {
  console.error("Refused: hosted reset is closed for this script.")
  process.exit(2)
}

if (target === "production" || projectRef === PROD_REF) {
  console.error("Refused: Production is forbidden for OPS-DEV-R1.")
  process.exit(2)
}

if (target === "hosted-dev" && projectRef && projectRef !== DEV_REF) {
  console.error("Refused: hosted target is not the approved DEV project ref.")
  process.exit(2)
}

if (apply && target !== "disposable") {
  console.error("Refused: apply is closed for hosted DEV. Keep profilerelaunch-dev as the rollback snapshot.")
  process.exit(2)
}

const migrationsDir = fileURLToPath(new URL("../supabase/migrations/", import.meta.url))
const files = readdirSync(migrationsDir).filter(name => name.endsWith(".sql")).sort()
const liveEstimate = files.length - OMITTED

console.log("OPS-DEV-R1 clean DEV boot")
console.log(`mode=${apply ? "apply" : "dry-run"} target=${target}`)
console.log(`repository files=${files.length} verified live ledger expected=${LIVE_COUNT}`)
console.log(`live estimate from source minus omitted foundation=${liveEstimate}`)
console.log(`expected head=${LIVE_HEAD} last file=${files.at(-1)}`)
console.log("hostedReset=closed keepCurrentDevAsRollback=true")
console.log("preferredCutover=new isolated DEV branch or project, then Preview remapping after checks")
console.log("admin bootstrap requires a pre-existing auth.users UUID; no password copy; no invented email_confirmed_at")
console.log("Dry-run complete. Hosted DEV is unchanged.")
process.exit(0)
