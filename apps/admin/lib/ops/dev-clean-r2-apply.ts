import { applyChain, preparePlatform, type MigrationExecutor } from "../recovery/harness"
import { type Sql } from "./dev-clean-catalogue"
import { linkDisposableAdmin } from "./dev-clean-catalogue"
import {
  assertApprovedConfig,
  runApprovedCatalogueRestore,
} from "./dev-clean-approved-config"

export type DisposableDatabase = MigrationExecutor & Sql

export async function applyDisposableApprovedBoot(
  db: DisposableDatabase,
  adminAuthUserId: string,
  adminToken: string,
) {
  await preparePlatform(db)
  const chain = await applyChain(db)
  await linkDisposableAdmin(db, adminAuthUserId)
  await db.query(
    `insert into public.admin_sessions(token_hash, auth_user_id, created_at)
     values ($1, $2, now())`,
    [adminToken, adminAuthUserId],
  )
  const restored = await runApprovedCatalogueRestore(db, adminAuthUserId, adminToken)
  return {
    chain,
    catalogue: { contentHash: restored.contentHash, bodySha256: restored.bodySha256 },
    shared: { statuses: restored.statuses },
    snapshot: restored.snapshot,
    failures: restored.failures.length > 0 ? restored.failures : assertApprovedConfig(restored.snapshot),
  }
}
