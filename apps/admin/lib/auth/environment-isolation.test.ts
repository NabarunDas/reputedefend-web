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

const OPT_IN_KEYS = [
  "ADMIN_CLEAN_DEV_PREVIEW_AUTH",
  "ADMIN_CLEAN_DEV_PREVIEW_BRANCH",
  "VERCEL_GIT_COMMIT_REF",
] as const

describe("Admin environment isolation", () => {
  afterEach(() => {
    for (const key of [
      "ADMIN_AUTH_ENABLED",
      "ADMIN_ORIGIN",
      "SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "CUSTOMER_ORIGIN",
      "VERCEL_ENV",
      "VERCEL_BRANCH_URL",
      "VERCEL_URL",
      ...OPT_IN_KEYS,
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

  it("rejects Preview -> clean DEV when the opt-in flag is absent", () => {
    configure(CLEAN, "preview")
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
  })

  it("accepts Preview -> clean DEV only with flag, exact branch pin, and matching URL", () => {
    configure(CLEAN, "preview")
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(true)
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
  })

  it("rejects Preview -> rollback DEV while clean-DEV opt-in is active", () => {
    configure(DEV, "preview")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
  })

  it("rejects Preview -> Production while clean-DEV opt-in is active", () => {
    configure(PROD, "preview")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
  })

  it("rejects clean DEV when the deploy branch does not match the pin", () => {
    configure(CLEAN, "preview")
    process.env.ADMIN_CLEAN_DEV_PREVIEW_AUTH = "true"
    process.env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH = CLEAN_BRANCH
    process.env.VERCEL_GIT_COMMIT_REF = "develop"
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
  })

  it("rejects clean DEV when the branch pin is a wildcard", () => {
    configure(CLEAN, "preview")
    process.env.ADMIN_CLEAN_DEV_PREVIEW_AUTH = "true"
    process.env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH = "ops/*"
    process.env.VERCEL_GIT_COMMIT_REF = "ops/clean-dev-admin-auth-preview"
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
  })

  it("rejects clean DEV when the flag is not exactly true", () => {
    configure(CLEAN, "preview")
    process.env.ADMIN_CLEAN_DEV_PREVIEW_AUTH = "1"
    process.env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH = CLEAN_BRANCH
    process.env.VERCEL_GIT_COMMIT_REF = CLEAN_BRANCH
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
  })

  it("ignores clean-DEV opt-in on Production and keeps the production pin", () => {
    configure(PROD, "production")
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()?.url).toBe(`https://${PROD}.supabase.co`)
    configure(CLEAN, "production")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
    configure(DEV, "production")
    enableCleanDevOptIn()
    expect(authConfig()).toBeNull()
  })

  it("keeps Vercel Development on rollback DEV and never opens clean DEV there", () => {
    configure(DEV, "development")
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    expect(authConfig()?.url).toBe(`https://${DEV}.supabase.co`)
    configure(CLEAN, "development")
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()).toBeNull()
  })

  it("fails closed when Preview credentials are incomplete", () => {
    configure(CLEAN, "preview")
    enableCleanDevOptIn()
    delete process.env.SUPABASE_PUBLISHABLE_KEY
    expect(authConfig()).toBeNull()
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-value"
    process.env.SUPABASE_URL = "http://zxrpyhqjlkkyjphctiam.supabase.co"
    expect(authConfig()).toBeNull()
  })
})
