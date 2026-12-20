import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { customerBackendConfig, customerConfig } from "@/lib/config"
import { invitedLoginAvailable, portalAvailable, portalContinueCookieName, portalCookieOptions, portalInviteCookieName, portalPendingCookieName, portalSessionCookieName } from "./config"
import { productsHubEnabled } from "./products-hub"
import { onboardingStatusReadEnabled } from "./onboarding/flag"
import { productsReadEnabled } from "./products-read"

const origin = "https://customer.profilerelaunch.com"

function customerEnv() {
  vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
}

afterEach(() => vi.unstubAllEnvs())

describe("portal feature gate", () => {
  it("keeps the action gate and the portal gate independent of each other", () => {
    expect(customerBackendConfig()).toBeNull()
    expect(customerConfig()).toBeNull()
    expect(portalAvailable()).toBe(false)
    customerEnv()
    vi.stubEnv("CUSTOMER_AUTH_ENABLED", "false")
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "")
    expect(customerBackendConfig()?.origin).toBe(origin)
    expect(customerConfig()).toBeNull()
    expect(portalAvailable()).toBe(false)

    vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
    expect(customerConfig()?.origin).toBe(origin)
    expect(portalAvailable()).toBe(false)

    vi.stubEnv("CUSTOMER_AUTH_ENABLED", "false")
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    expect(customerConfig()).toBeNull()
    expect(portalAvailable()).toBe(true)

    vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
    expect(customerConfig()?.origin).toBe(origin)
    expect(portalAvailable()).toBe(true)

    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "TRUE")
    expect(portalAvailable()).toBe(false)
    expect(customerConfig()?.origin).toBe(origin)

    for (const value of ["", "false", "1", "yes", "on", "True", "true "]) {
      customerEnv()
      vi.stubEnv("CUSTOMER_PORTAL_ENABLED", value)
      expect(portalAvailable()).toBe(false)
      expect(customerConfig()?.origin).toBe(origin)
    }
    vi.unstubAllEnvs()
    customerEnv()
    expect(process.env.CUSTOMER_PORTAL_ENABLED).toBeUndefined()
    expect(portalAvailable()).toBe(false)
  })

  it("closes both capabilities when the shared backend configuration is missing or malformed", () => {
    customerEnv()
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    for (const [name, value] of [
      ["CUSTOMER_ORIGIN", ""],
      ["SUPABASE_URL", ""],
      ["SUPABASE_SECRET_KEY", ""],
      ["SUPABASE_PUBLISHABLE_KEY", ""],
      ["SUPABASE_URL", "http://example.supabase.co"],
      ["CUSTOMER_ORIGIN", "https://user:secret@customer.profilerelaunch.com"],
    ] as const) {
      customerEnv()
      vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
      vi.stubEnv(name, value)
      expect(customerBackendConfig()).toBeNull()
      expect(customerConfig()).toBeNull()
      expect(portalAvailable()).toBe(false)
    }
  })

  it("uses host-only production cookie names and development names otherwise", () => {
    expect(portalSessionCookieName()).toBe("pr-portal-dev")
    expect(portalPendingCookieName()).toBe("pr-portal-pending-dev")
    expect(portalInviteCookieName()).toBe("pr-portal-invite-dev")
    expect(portalContinueCookieName()).toBe("pr-portal-continue-dev")
    expect(portalCookieOptions()).toEqual({ httpOnly: true, secure: false, sameSite: "strict", path: "/" })
    vi.stubEnv("NODE_ENV", "production")
    expect(portalSessionCookieName()).toBe("__Host-pr-portal")
    expect(portalPendingCookieName()).toBe("__Host-pr-portal-pending")
    expect(portalInviteCookieName()).toBe("__Host-pr-portal-invite")
    expect(portalContinueCookieName()).toBe("__Host-pr-portal-continue")
    expect(portalCookieOptions()).toEqual({ httpOnly: true, secure: true, sameSite: "strict", path: "/" })
    expect(portalCookieOptions()).not.toHaveProperty("domain")
  })

  it("does not keep a Supabase browser session or store portal tokens in web storage", () => {
    const files = [
      "lib/portal/http.ts",
      "lib/portal/session.ts",
      "lib/portal/config.ts",
      "app/login/login-client.tsx",
      "app/login/invite/[token]/invited-login-client.tsx",
      "app/portal/page.tsx",
    ]
    const source = files.map(file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")).join("\n")
    expect(source).not.toMatch(/getSession\(|localStorage|sessionStorage|@supabase\/ssr/)
    expect(source).not.toMatch(/customer_action_session_v1|actionSessionFromToken/)
    expect(source).toMatch(/customer_portal_session_v1/)
    const proxy = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8")
    expect(proxy).toContain("portalSessionFromToken")
    expect(proxy).toContain("actionSessionFromToken")
    expect(proxy).not.toMatch(/getSession\(|localStorage|@supabase\/ssr/)
  })

  it("keeps invited login closed unless its own flag is exactly true", () => {
    customerEnv()
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    expect(invitedLoginAvailable()).toBe(false)
    for (const value of ["", "false", "1", "yes", "on", "TRUE", "true "]) {
      vi.stubEnv("CUSTOMER_INVITED_LOGIN_ENABLED", value)
      expect(invitedLoginAvailable()).toBe(false)
      expect(portalAvailable()).toBe(true)
    }
    vi.stubEnv("CUSTOMER_INVITED_LOGIN_ENABLED", "true")
    expect(invitedLoginAvailable()).toBe(true)
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "")
    expect(portalAvailable()).toBe(false)
    expect(invitedLoginAvailable()).toBe(false)
  })

  it("keeps My Products closed unless its own flag is exactly true", () => {
    expect(productsHubEnabled()).toBe(false)
    expect(portalAvailable()).toBe(false)
    for (const value of ["", "false", "1", "yes", "on", "TRUE", "true "]) {
      vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", value)
      expect(productsHubEnabled()).toBe(false)
    }
    vi.stubEnv("VERCEL_ENV", "preview")
    expect(productsHubEnabled()).toBe(false)
    vi.stubEnv("VERCEL_ENV", "production")
    expect(productsHubEnabled()).toBe(false)
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    expect(productsHubEnabled()).toBe(true)
    expect(portalAvailable()).toBe(false)
    vi.stubEnv("VERCEL_ENV", "production")
    expect(productsHubEnabled()).toBe(true)
  })

  it("keeps the entitlement projection closed unless its own flag is exactly true", () => {
    expect(productsReadEnabled()).toBe(false)
    expect(productsHubEnabled()).toBe(false)
    for (const value of ["", "false", "1", "yes", "on", "TRUE", "true "]) {
      vi.stubEnv("CUSTOMER_PRODUCTS_READ_ENABLED", value)
      expect(productsReadEnabled()).toBe(false)
    }
    vi.stubEnv("CUSTOMER_PRODUCTS_READ_ENABLED", "true")
    expect(productsReadEnabled()).toBe(true)
    expect(productsHubEnabled()).toBe(false)
    expect(portalAvailable()).toBe(false)
  })

  it("keeps the onboarding progress read closed unless its own flag is exactly true", () => {
    expect(onboardingStatusReadEnabled()).toBe(false)
    for (const value of ["", "false", "1", "yes", "on", "TRUE", "true "]) {
      vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", value)
      expect(onboardingStatusReadEnabled()).toBe(false)
    }
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    expect(onboardingStatusReadEnabled()).toBe(true)
    expect(productsReadEnabled()).toBe(false)
    expect(productsHubEnabled()).toBe(false)
  })
})
