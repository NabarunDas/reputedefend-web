import { afterEach, describe, expect, it } from "vitest"
import {
  authConfig,
  cleanDevPreviewAuthEnabled,
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
} from "./config"

const PROD = PROD_SUPABASE_PROJECT_REF
const CLEAN = CLEAN_DEV_SUPABASE_PROJECT_REF
const ROLLBACK = ROLLBACK_DEV_SUPABASE_PROJECT_REF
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

  it("accepts Preview -> clean DEV and rejects Preview -> PROD", () => {
    configure(CLEAN, "preview")
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
    expect(authConfig()?.origin).toBe("https://profilerelaunch-admin-git-preview-clientcove.vercel.app")
    expect(authConfig()?.allowedOrigins).toEqual([
      "https://profilerelaunch-admin-git-preview-clientcove.vercel.app",
      "https://profilerelaunch-admin-random-clientcove.vercel.app",
    ])
    configure(PROD, "preview")
    expect(authConfig()).toBeNull()
  })

  it("accepts Preview -> rollback DEV for emergency remaps without opt-in", () => {
    configure(ROLLBACK, "preview")
    expect(authConfig()?.url).toBe(`https://${ROLLBACK}.supabase.co`)
  })

  it("accepts Production -> PROD and rejects Production -> DEV", () => {
    configure(PROD, "production")
    process.env.ADMIN_ORIGIN = "https://attacker.example"
    expect(authConfig()?.url).toBe(`https://${PROD}.supabase.co`)
    expect(authConfig()?.origin).toBe("https://admin.profilerelaunch.com")
    expect(authConfig()?.allowedOrigins).toEqual(["https://admin.profilerelaunch.com"])
    expect(authConfig()?.customerOrigin).toBe("https://customer.profilerelaunch.com")
    configure(CLEAN, "production")
    expect(authConfig()).toBeNull()
    configure(ROLLBACK, "production")
    expect(authConfig()).toBeNull()
  })

  it("fails Preview closed when Vercel does not provide a valid preview hostname", () => {
    configure(CLEAN, "preview")
    delete process.env.VERCEL_BRANCH_URL
    process.env.VERCEL_URL = "not-vercel.example"
    process.env.ADMIN_ORIGIN = "https://admin-preview.example.com"
    expect(authConfig()).toBeNull()
  })

  it("does not require the legacy clean-DEV opt-in for Preview Auth", () => {
    configure(CLEAN, "preview")
    expect(cleanDevPreviewAuthEnabled()).toBe(false)
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
  })

  it("still reports the legacy opt-in helper when flag and branch match", () => {
    configure(CLEAN, "preview")
    enableCleanDevOptIn()
    expect(cleanDevPreviewAuthEnabled()).toBe(true)
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
  })

  it("rejects Preview -> Production while legacy clean-DEV opt-in is active", () => {
    configure(PROD, "preview")
    enableCleanDevOptIn()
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
  })

  it("accepts Vercel Development on clean DEV and rollback DEV", () => {
    configure(CLEAN, "development")
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    expect(authConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
    configure(ROLLBACK, "development")
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    expect(authConfig()?.url).toBe(`https://${ROLLBACK}.supabase.co`)
  })

  it("refuses a Production project when VERCEL_ENV is missing or development", () => {
    configure(PROD, "development")
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    expect(authConfig()).toBeNull()
    delete process.env.VERCEL_ENV
    process.env.ADMIN_ORIGIN = "https://admin-local.example"
    expect(authConfig()).toBeNull()
  })

  it("fails closed when Preview credentials are incomplete", () => {
    configure(CLEAN, "preview")
    delete process.env.SUPABASE_PUBLISHABLE_KEY
    expect(authConfig()).toBeNull()
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-value"
    process.env.SUPABASE_URL = "http://zxrpyhqjlkkyjphctiam.supabase.co"
    expect(authConfig()).toBeNull()
  })
})
