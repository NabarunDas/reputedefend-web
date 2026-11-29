import { applyChain, preparePlatform, type MigrationExecutor } from "../recovery/harness"
import { type Sql } from "./dev-clean-catalogue"
import { linkDisposableAdmin } from "./dev-clean-catalogue"
import {
  assertApprovedConfig,
  collectApprovedConfigValidation,
  installApprovedTelloyaCatalogue,
  restoreSharedAgreementApprovals,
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
  const catalogue = await installApprovedTelloyaCatalogue(db, adminAuthUserId)
  const shared = await restoreSharedAgreementApprovals(db, adminToken)
  const snapshot = await collectApprovedConfigValidation(db)
  return {
    chain,
    catalogue,
    shared,
    snapshot,
    failures: assertApprovedConfig(snapshot),
  }
}
