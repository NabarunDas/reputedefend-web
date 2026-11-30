import { describe, expect, it } from "vitest"
import {
  CLEAN_DEV_SUPABASE_URL,
  PROD_SUPABASE_URL,
  ROLLBACK_DEV_SUPABASE_URL,
  cleanDevCatalogueRestoreBlock,
  restoreTargetsProduction,
  restoreTargetsRollbackDev,
  type CatalogueRestoreEnv,
} from "./dev-clean-r2-restore-gate"

const branch = "ops/clean-dev-admin-auth-preview"

function allowed(overrides: Partial<CatalogueRestoreEnv> = {}): CatalogueRestoreEnv {
  return {
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: branch,
    SUPABASE_URL: CLEAN_DEV_SUPABASE_URL,
    ADMIN_CLEAN_DEV_PREVIEW_AUTH: "true",
    ADMIN_CLEAN_DEV_PREVIEW_BRANCH: branch,
    ADMIN_CLEAN_DEV_CATALOGUE_RESTORE: "true",
    ...overrides,
  }
}

describe("clean DEV catalogue restore gate", () => {
  it("opens only for authorised clean-DEV Preview with external capabilities off", () => {
    expect(cleanDevCatalogueRestoreBlock(allowed())).toBeNull()
  })

  it("rejects Production, rollback DEV, and wrong environments", () => {
    expect(cleanDevCatalogueRestoreBlock(allowed({ VERCEL_ENV: "production" }))).toBe("wrong_environment")
    expect(cleanDevCatalogueRestoreBlock(allowed({ SUPABASE_URL: PROD_SUPABASE_URL }))).toBe("wrong_project")
    expect(cleanDevCatalogueRestoreBlock(allowed({ SUPABASE_URL: ROLLBACK_DEV_SUPABASE_URL }))).toBe("wrong_project")
    expect(restoreTargetsProduction(allowed({ SUPABASE_URL: PROD_SUPABASE_URL }))).toBe(true)
    expect(restoreTargetsRollbackDev(allowed({ SUPABASE_URL: ROLLBACK_DEV_SUPABASE_URL }))).toBe(true)
  })

  it("rejects missing restore flag, auth opt-in, or branch mismatch", () => {
    expect(cleanDevCatalogueRestoreBlock(allowed({ ADMIN_CLEAN_DEV_CATALOGUE_RESTORE: undefined }))).toBe("restore_disabled")
    expect(cleanDevCatalogueRestoreBlock(allowed({ ADMIN_CLEAN_DEV_PREVIEW_AUTH: "false" }))).toBe("auth_opt_in_required")
    expect(cleanDevCatalogueRestoreBlock(allowed({ VERCEL_GIT_COMMIT_REF: "develop" }))).toBe("auth_opt_in_required")
    expect(cleanDevCatalogueRestoreBlock(allowed({ ADMIN_CLEAN_DEV_PREVIEW_BRANCH: "ops/*" }))).toBe("auth_opt_in_required")
  })

  it("rejects when communications, live Stripe, or Retell are configured", () => {
    expect(cleanDevCatalogueRestoreBlock(allowed({ COMMUNICATIONS_SEND_ENABLED: "true" }))).toBe("communications_send_enabled")
    expect(cleanDevCatalogueRestoreBlock(allowed({ COMMUNICATIONS_INBOUND_ENABLED: "true" }))).toBe("communications_inbound_enabled")
    expect(cleanDevCatalogueRestoreBlock(allowed({ PAYMENTS_PROVIDER_MODE: "stripe_live" }))).toBe("stripe_live")
    expect(cleanDevCatalogueRestoreBlock(allowed({ STRIPE_LIVE_ACTIVATION: "enabled" }))).toBe("stripe_live_activation")
    expect(cleanDevCatalogueRestoreBlock(allowed({ TELLOYA_RETELL_DEV_API_KEY: "retell-key" }))).toBe("retell_configured")
  })
})
