import { afterEach, describe, expect, it, vi } from "vitest"
import robots, { telloyaRobotsDocument } from "./robots"
import sitemap, { telloyaSitemapDocument } from "./sitemap"
import { isSitePublic } from "@/lib/config"
import { currentLegalNoticesPublicationReady } from "@/lib/launch-readiness"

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
