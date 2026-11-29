import { afterEach, describe, expect, it } from "vitest"
import {
  authConfig,
  cleanDevPreviewAuthEnabled,
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
} from "./config"

const PROD = PROD_SUPABASE_PROJECT_REF
const DEV = ROLLBACK_DEV_SUPABASE_PROJECT_REF
const CLEAN = CLEAN_DEV_SUPABASE_PROJECT_REF
const CLEAN_BRANCH = "ops/clean-dev-admin-auth-preview"

describe("Admin environment isolation", () => {
  afterEach(() => {
    for (const key of [
      "ADMIN_AUTH_ENABLED",
      "ADMIN_ORIGIN",
      "ADMIN_CLEAN_DEV_PREVIEW_AUTH",
      "ADMIN_CLEAN_DEV_PREVIEW_BRANCH",
      "SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "CUSTOMER_ORIGIN",
      "VERCEL_ENV",
      "VERCEL_BRANCH_URL",
      "VERCEL_URL",
      "VERCEL_GIT_COMMIT_REF",
    ]) delete process.env[key]
  })

  function configure(projectRef: string, environment: "preview" | "production" | "development") {
    process.env.ADMIN_AUTH_ENABLED = "true"
    process.env.SUPABASE_URL = `https://${projectRef}.supabase.co`
    process.env.SUPABASE_SECRET_KEY = "test-value"
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-value"
    process.env.VERCEL_ENV = environment
    if (environment === "preview") {
      process.env.VERCEL_BRANCH_URL = "profilerelaunch-admin-git-preview-clientcove.vercel.app"
      process.env.VERCEL_URL = "profilerelaunch-admin-random-clientcove.vercel.app"
    }
  }

  function enableCleanDevOptIn(branch = CLEAN_BRANCH) {
    process.env.ADMIN_CLEAN_DEV_PREVIEW_AUTH = "true"
    process.env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH = branch
    process.env.VERCEL_GIT_COMMIT_REF = branch
  }

  it("accepts Preview -> DEV and rejects Preview -> PROD", () => {
    configure(DEV, "preview")
    expect(authConfig()?.url).toBe(`https://${DEV}.supabase.co`)
    expect(authConfig()?.origin).toBe("https://profilerelaunch-admin-git-preview-clientcove.vercel.app")
    expect(authConfig()?.allowedOrigins).toEqual([
      "https://profilerelaunch-admin-git-preview-clientcove.vercel.app",
      "https://profilerelaunch-admin-random-clientcove.vercel.app",
    ])
    configure(PROD, "preview")
    expect(authConfig()).toBeNull()
  })

  it("accepts Production -> PROD and rejects Production -> DEV", () => {
    configure(PROD, "production")
    process.env.ADMIN_ORIGIN = "https://attacker.example"
    expect(authConfig()?.url).toBe(`https://${PROD}.supabase.co`)
    expect(authConfig()?.origin).toBe("https://admin.profilerelaunch.com")
    expect(authConfig()?.allowedOrigins).toEqual(["https://admin.profilerelaunch.com"])
    expect(authConfig()?.customerOrigin).toBe("https://customer.profilerelaunch.com")
    configure(DEV, "production")
    expect(authConfig()).toBeNull()
  })

  it("fails Preview closed when Vercel does not provide a valid preview hostname", () => {
    configure(DEV, "preview")
    delete process.env.VERCEL_BRANCH_URL
    process.env.VERCEL_URL = "not-vercel.example"
    process.env.ADMIN_ORIGIN = "https://admin-preview.example.com"
    expect(authConfig()).toBeNull()
  })

  it("accepts Preview -> clean DEV only with explicit opt-in and rejects otherwise", () => {
    configure(CLEAN, "preview")
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(true)
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
    configure(DEV, "preview")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
  })

  it("ignores clean-DEV opt-in on Production", () => {
    configure(PROD, "production")
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()?.url).toBe(`https://${PROD}.supabase.co`)
    configure(CLEAN, "production")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
  })
})
