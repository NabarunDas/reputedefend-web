import { afterEach, describe, expect, it, vi } from "vitest"
import robots from "./robots"
import sitemap from "./sitemap"
import { isSitePublic } from "@/lib/config"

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

  it("opens indexing only for production with TELLOYA_LAUNCHED=true", () => {
    expect(isSitePublic({ VERCEL_ENV: "production", TELLOYA_LAUNCHED: "true" })).toBe(true)
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("TELLOYA_LAUNCHED", "true")
    const launchedRobots = robots()
    expect(launchedRobots.rules).toEqual({ userAgent: "*", allow: "/", disallow: [] })
    expect(launchedRobots.sitemap).toBe("https://telloya.com/sitemap.xml")
    expect(sitemap().some((entry) => entry.url === "https://telloya.com/enquire")).toBe(true)
  })
})
