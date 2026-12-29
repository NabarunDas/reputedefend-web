import { afterEach, describe, expect, it, vi } from "vitest"
import robots, { telloyaRobotsDocument } from "./robots"
import sitemap, { telloyaSitemapDocument } from "./sitemap"
import { isSitePublic } from "@/lib/config"
import { currentLegalNoticesPublicationReady } from "@/lib/launch-readiness"
import { getCustomerPortalHref } from "@/lib/customer-portal"
import { DEV_CUSTOMER_PORTAL_HREF, PRODUCTION_CUSTOMER_PORTAL_HREF } from "../../../lib/customer-portal-href"

describe("preview versus launched indexing", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("keeps preview and unlaunched production closed to indexing", () => {
    expect(isSitePublic({ VERCEL_ENV: "preview", TELLOYA_LAUNCHED: "false" })).toBe(false)
    expect(isSitePublic({ VERCEL_ENV: "preview", TELLOYA_LAUNCHED: "true" })).toBe(false)
    expect(isSitePublic({ VERCEL_ENV: "production", TELLOYA_LAUNCHED: "false" })).toBe(false)

    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("TELLOYA_LAUNCHED", "false")
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } })
    expect(sitemap()).toEqual([])
  })

  it("fail-closes a launched flag while publication blockers remain", () => {
    expect(currentLegalNoticesPublicationReady()).toBe(false)
    expect(isSitePublic({ VERCEL_ENV: "production", TELLOYA_LAUNCHED: "true" })).toBe(false)

    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("TELLOYA_LAUNCHED", "true")
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } })
    expect(sitemap()).toEqual([])
  })

  it("keeps develop Preview Customer Login on the DEV portal when TELLOYA_LAUNCHED is true", () => {
    expect(getCustomerPortalHref({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "develop",
      TELLOYA_LAUNCHED: "true",
    })).toBe(DEV_CUSTOMER_PORTAL_HREF)
    expect(getCustomerPortalHref({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "develop",
      TELLOYA_LAUNCHED: "true",
    })).not.toBe(PRODUCTION_CUSTOMER_PORTAL_HREF)
    expect(getCustomerPortalHref({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/isolation",
      TELLOYA_LAUNCHED: "true",
    })).toBeNull()
  })

  it("simulates opened indexing only when production, launched, and legal notices are ready", () => {
    expect(
      isSitePublic(
        { VERCEL_ENV: "production", TELLOYA_LAUNCHED: "true" },
        { legalPublicationReady: true },
      ),
    ).toBe(true)
    const launchedRobots = telloyaRobotsDocument(true)
    expect(launchedRobots.rules).toEqual({ userAgent: "*", allow: "/", disallow: [] })
    expect(launchedRobots.sitemap).toBe("https://telloya.com/sitemap.xml")
    expect(telloyaSitemapDocument(true).some((entry) => entry.url === "https://telloya.com/enquire")).toBe(true)
  })
})
