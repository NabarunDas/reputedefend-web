import { afterEach, describe, expect, it } from "vitest"
import { customerBackendConfig, customerRequestOriginAllowed } from "./config"
import {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
} from "../../../lib/supabase/projects"

const PROD = PROD_SUPABASE_PROJECT_REF
const CLEAN = CLEAN_DEV_SUPABASE_PROJECT_REF
const ROLLBACK = ROLLBACK_DEV_SUPABASE_PROJECT_REF

describe("Customer environment isolation", () => {
  afterEach(() => {
    for (const key of [
      "CUSTOMER_ORIGIN",
      "SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "VERCEL_ENV",
      "VERCEL_BRANCH_URL",
      "VERCEL_URL",
    ]) delete process.env[key]
  })

  function configure(projectRef: string, environment: "preview" | "production") {
    process.env.SUPABASE_URL = `https://${projectRef}.supabase.co`
    process.env.SUPABASE_SECRET_KEY = "test-value"
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-value"
    process.env.VERCEL_ENV = environment
    if (environment === "preview") {
      process.env.VERCEL_BRANCH_URL = "profilerelaunch-customer-git-preview-clientcove.vercel.app"
      process.env.VERCEL_URL = "profilerelaunch-customer-random-clientcove.vercel.app"
    }
  }

  it("accepts Preview -> clean DEV and rejects Preview -> PROD", () => {
    configure(CLEAN, "preview")
    expect(customerBackendConfig()?.url).toBe(`https://${CLEAN}.supabase.co`)
    expect(customerBackendConfig()?.origin).toBe("https://profilerelaunch-customer-git-preview-clientcove.vercel.app")
    expect(customerBackendConfig()?.allowedOrigins).toEqual([
      "https://profilerelaunch-customer-git-preview-clientcove.vercel.app",
      "https://profilerelaunch-customer-random-clientcove.vercel.app",
    ])
    expect(customerRequestOriginAllowed(
      "https://profilerelaunch-customer-random-clientcove.vercel.app",
      "https://profilerelaunch-customer-random-clientcove.vercel.app",
    )).toBe(true)
    expect(customerRequestOriginAllowed(
      "https://profilerelaunch-customer-git-preview-clientcove.vercel.app",
      "https://profilerelaunch-customer-git-preview-clientcove.vercel.app",
    )).toBe(true)
    expect(customerRequestOriginAllowed(
      "https://profilerelaunch-customer-git-preview-clientcove.vercel.app",
      "https://profilerelaunch-customer-random-clientcove.vercel.app",
    )).toBe(false)
    expect(customerRequestOriginAllowed("https://evil.example", "https://evil.example")).toBe(false)
    configure(PROD, "preview")
    expect(customerBackendConfig()).toBeNull()
  })

  it("accepts Preview -> rollback DEV for emergency remaps", () => {
    configure(ROLLBACK, "preview")
    expect(customerBackendConfig()?.url).toBe(`https://${ROLLBACK}.supabase.co`)
  })

  it("accepts Production -> PROD and rejects Production -> DEV", () => {
    configure(PROD, "production")
    process.env.CUSTOMER_ORIGIN = "https://attacker.example"
    expect(customerBackendConfig()?.url).toBe(`https://${PROD}.supabase.co`)
    expect(customerBackendConfig()?.origin).toBe("https://customer.profilerelaunch.com")
    expect(customerBackendConfig()?.allowedOrigins).toEqual(["https://customer.profilerelaunch.com"])
    expect(customerRequestOriginAllowed(
      "https://customer.profilerelaunch.com",
      "https://customer.profilerelaunch.com",
    )).toBe(true)
    expect(customerRequestOriginAllowed(
      "https://profilerelaunch-customer.vercel.app",
      "https://profilerelaunch-customer.vercel.app",
    )).toBe(false)
    configure(CLEAN, "production")
    expect(customerBackendConfig()).toBeNull()
    configure(ROLLBACK, "production")
    expect(customerBackendConfig()).toBeNull()
  })

  it("refuses a Production project when VERCEL_ENV is missing or development", () => {
    process.env.SUPABASE_URL = `https://${PROD}.supabase.co`
    process.env.SUPABASE_SECRET_KEY = "test-value"
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-value"
    process.env.CUSTOMER_ORIGIN = "https://customer-local.example"
    process.env.VERCEL_ENV = "development"
    expect(customerBackendConfig()).toBeNull()
    delete process.env.VERCEL_ENV
    expect(customerBackendConfig()).toBeNull()
  })

  it("fails Preview closed when Vercel does not provide a valid preview hostname", () => {
    configure(CLEAN, "preview")
    delete process.env.VERCEL_BRANCH_URL
    process.env.VERCEL_URL = "not-vercel.example"
    process.env.CUSTOMER_ORIGIN = "https://customer-preview.example.com"
    expect(customerBackendConfig()).toBeNull()
  })
})
