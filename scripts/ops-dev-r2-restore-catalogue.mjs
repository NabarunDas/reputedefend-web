#!/usr/bin/env node
/**
 * OPS-DEV-R2 approved-catalogue restore planner (source-only).
 *
 * Prints the post-Auth restore sequence for profilerelaunch-clean-dev.
 * Does not open a database socket. Does not print secret values.
 * Never installs TELLOYA-OPS-DEV-R1-DISPOSABLE.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const CLEAN = "zxrpyhqjlkkyjphctiam"
const ROLLBACK = "rmzozuiamjcclvtgutgd"
const PROD = "cxwwekdzkkjjbiyofrov"
const BODY_SHA = "9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26"
const CONTENT_HASH = "3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4"
const VERSION = "TELLOYA-REVIEW-2026-11-28-B"
const args = process.argv.slice(2)
const root = fileURLToPath(new URL("..", import.meta.url))

function value(name) {
  const prefix = `--${name}=`
  const hit = args.find(item => item.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

if (args.includes("--help")) {
  console.log(`OPS-DEV-R2 approved catalogue restore (plan only)

  --authorise=zxrpyhqjlkkyjphctiam
  --apply     still refuses hosted execution from this process

After migrations + real Admin Auth bind, the operator runs the PGlite-proven
installer against clean DEV only. This script never connects.
`)
  process.exit(0)
}

const authorise = value("authorise") || value("project-ref") || ""
if (authorise === PROD || args.includes("--production")) {
  console.error("Refused: Production is forbidden.")
  process.exit(2)
}
if (authorise === ROLLBACK || args.includes("--rollback-dev")) {
  console.error("Refused: profilerelaunch-dev is the rollback snapshot.")
  process.exit(2)
}
if (authorise && authorise !== CLEAN) {
  console.error("Refused: authorise must be zxrpyhqjlkkyjphctiam.")
  process.exit(2)
}
if (args.includes("--apply")) {
  console.error("Refused: hosted catalogue restore is operator-owned after Auth bind. This process does not apply SQL.")
  process.exit(2)
}

const body = readFileSync(new URL("../docs/ops/TELLOYA-REVIEW-2026-11-28-B.body.txt", import.meta.url), "utf8")
const bodySha = createHash("sha256").update(body, "utf8").digest("hex")
if (bodySha !== BODY_SHA || Buffer.byteLength(body, "utf8") !== 9986) {
  console.error("Refused: Telloya body fingerprint mismatch.")
  process.exit(2)
}
if (body.includes("TELLOYA-OPS-DEV-R1-DISPOSABLE")) {
  console.error("Refused: disposable synthetic agreement is forbidden.")
  process.exit(2)
}

console.log("OPS-DEV-R2 approved catalogue restore plan")
console.log(`target=${CLEAN} executeHosted=false`)
console.log(`telloyaVersion=${VERSION} bodySha=${BODY_SHA} contentHash=${CONTENT_HASH}`)
console.log("product_catalogue(TELLOYA) must become APPROVED")
console.log("sharedAgreements=6 sharedPrices=5 telloyaPlans=3")
console.log("module=apps/admin/lib/ops/dev-clean-approved-config.ts")
console.log("bind=scripts/admin/bind-admin.sql")
console.log("steps:")
console.log("  1. Hosted ledger 130 / 20261128140000")
console.log("  2. Real Auth confirmation for admin@profilerelaunch.com on the NEW project")
console.log("  3. bind-admin.sql")
console.log("  4. installApprovedTelloyaCatalogue + restoreSharedAgreementApprovals (new-environment evidence)")
console.log("  5. Verify APPROVED catalogue + hashes; zero journey rows")
console.log("This process did not open a database socket.")
process.exit(0)
