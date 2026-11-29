/**
 * Fail-closed Preview gate for authenticated clean-DEV catalogue restore.
 * Production, rollback DEV, and any Preview with live external capabilities stay closed.
 */

import { CLEAN_DEV_PROJECT_REF, ROLLBACK_DEV_PROJECT_REF } from "./dev-clean-r2-url"
import { PROD_FORBIDDEN_PROJECT_REF } from "./dev-clean-boot"

export const CLEAN_DEV_SUPABASE_URL = `https://${CLEAN_DEV_PROJECT_REF}.supabase.co`
export const ROLLBACK_DEV_SUPABASE_URL = `https://${ROLLBACK_DEV_PROJECT_REF}.supabase.co`
export const PROD_SUPABASE_URL = `https://${PROD_FORBIDDEN_PROJECT_REF}.supabase.co`

export type CatalogueRestoreEnv = Record<string, string | undefined>

/** Exact reasons the restore command refuses before touching the database. */
export function cleanDevCatalogueRestoreBlock(env: CatalogueRestoreEnv = process.env): string | null {
  if (env.VERCEL_ENV !== "preview") return "wrong_environment"
  if (env.ADMIN_CLEAN_DEV_CATALOGUE_RESTORE !== "true") return "restore_disabled"
  if (env.ADMIN_CLEAN_DEV_PREVIEW_AUTH !== "true") return "auth_opt_in_required"
  const allowedBranch = env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH?.trim() ?? ""
  const deployBranch = env.VERCEL_GIT_COMMIT_REF?.trim() ?? ""
  if (!allowedBranch || !deployBranch) return "auth_opt_in_required"
  if (allowedBranch.includes("*") || allowedBranch.includes("?")) return "auth_opt_in_required"
  if (!/^[A-Za-z0-9._/-]+$/.test(allowedBranch)) return "auth_opt_in_required"
  if (allowedBranch !== deployBranch) return "auth_opt_in_required"
  if ((env.SUPABASE_URL ?? "").trim() !== CLEAN_DEV_SUPABASE_URL) return "wrong_project"
  if (env.COMMUNICATIONS_SEND_ENABLED === "true") return "communications_send_enabled"
  if (env.COMMUNICATIONS_INBOUND_ENABLED === "true") return "communications_inbound_enabled"
  if (env.PAYMENTS_PROVIDER_MODE === "stripe_live") return "stripe_live"
  if (env.STRIPE_LIVE_ACTIVATION) return "stripe_live_activation"
  if (env.TELLOYA_RETELL_DEV_API_KEY || env.TELLOYA_RETELL_PRODUCTION_API_KEY) return "retell_configured"
  return null
}

export function restoreTargetsProduction(env: CatalogueRestoreEnv = process.env): boolean {
  return (env.SUPABASE_URL ?? "").includes(PROD_FORBIDDEN_PROJECT_REF)
    || (env.SUPABASE_URL ?? "").trim() === PROD_SUPABASE_URL
}

export function restoreTargetsRollbackDev(env: CatalogueRestoreEnv = process.env): boolean {
  return (env.SUPABASE_URL ?? "").trim() === ROLLBACK_DEV_SUPABASE_URL
}
