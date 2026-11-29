/**
 * Disposable rebuild. Never import this against a hosted Supabase client.
 */

import { applyChain, preparePlatform, type MigrationExecutor } from "../recovery/harness"
import {
  assertCleanJourney,
  collectCleanBootValidation,
  installCleanDevCatalogue,
  linkDisposableAdmin,
  type Sql,
} from "./dev-clean-catalogue"

export type DisposableDatabase = MigrationExecutor & Sql

export async function applyDisposableCleanBoot(db: DisposableDatabase, adminAuthUserId: string) {
  await preparePlatform(db)
  const chain = await applyChain(db)
  await linkDisposableAdmin(db, adminAuthUserId)
  const catalogue = await installCleanDevCatalogue(db, adminAuthUserId)
  const snapshot = await collectCleanBootValidation(db)
  return {
    chain,
    catalogue,
    snapshot,
    failures: assertCleanJourney(snapshot),
  }
}
