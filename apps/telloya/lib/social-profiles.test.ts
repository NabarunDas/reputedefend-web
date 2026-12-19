import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  showPendingSocialProfiles,
  socialLinkLabel,
  socialPendingLabel,
  socialPlatformIds,
  telloyaSocialProfiles,
  verifiedSocialHrefs,
  visibleSocialProfiles,
} from "./social-profiles"

const registrySource = readFileSync(resolve(process.cwd(), "lib/social-profiles.ts"), "utf8")
const footerSocialSource = readFileSync(resolve(process.cwd(), "components/footer-social.tsx"), "utf8")
const iconsSource = readFileSync(resolve(process.cwd(), "components/social-icons.tsx"), "utf8")

describe("Telloya social profile registry", () => {
  it("registers five platforms in the approved order and excludes TikTok", () => {
    expect(telloyaSocialProfiles.map((profile) => profile.id)).toEqual([...socialPlatformIds])
    expect(telloyaSocialProfiles.map((profile) => profile.name)).toEqual([
      "YouTube",
      "Facebook",
      "Instagram",
      "LinkedIn",
      "X",
    ])
    expect(registrySource).not.toMatch(/tiktok/i)
    expect(footerSocialSource).toContain("verifiedSocialProfiles")
    expect(footerSocialSource).not.toMatch(/visibleSocialProfiles|showPendingSocialProfiles/)
    expect(footerSocialSource).not.toMatch(/tiktok/i)
    expect(iconsSource).not.toMatch(/tiktok/i)
    expect(iconsSource).not.toMatch(/twitter bird|twitter\.com/i)
  })

  it("keeps verified HTTPS destinations and leaves Instagram unlinked", () => {
    expect(verifiedSocialHrefs()).toEqual([
      "https://www.youtube.com/@TelloyaUK",
      "https://www.facebook.com/TelloyaUK",
      "https://www.linkedin.com/company/telloyauk/",
      "https://x.com/TelloyaUK",
    ])
    const instagram = telloyaSocialProfiles.find((profile) => profile.id === "instagram")
    expect(instagram?.status).toBe("pending")
    expect(instagram && "href" in instagram ? instagram.href : undefined).toBeUndefined()
    expect(instagram && "proposedHref" in instagram ? instagram.proposedHref : undefined).toBe(
      "https://www.instagram.com/telloyauk/",
    )
    expect(verifiedSocialHrefs().join(" ")).not.toMatch(/instagram/i)
  })

  it("shows pending profiles only on preview and development, and fails closed otherwise", () => {
    expect(showPendingSocialProfiles("preview")).toBe(true)
    expect(showPendingSocialProfiles("development")).toBe(true)
    expect(showPendingSocialProfiles(" preview ")).toBe(true)
    expect(showPendingSocialProfiles("production")).toBe(false)
    expect(showPendingSocialProfiles("Production")).toBe(false)
    expect(showPendingSocialProfiles("staging")).toBe(false)
    expect(showPendingSocialProfiles(undefined)).toBe(false)
    expect(showPendingSocialProfiles("")).toBe(false)
    expect(visibleSocialProfiles("preview")).toHaveLength(5)
    expect(visibleSocialProfiles("development")).toHaveLength(5)
    expect(visibleSocialProfiles("production")).toHaveLength(4)
    expect(visibleSocialProfiles()).toHaveLength(4)
    expect(visibleSocialProfiles("production").some((profile) => profile.id === "instagram")).toBe(false)
  })

  it("does not use NODE_ENV to choose visibility", () => {
    expect(registrySource).toContain("Do not use NODE_ENV")
    expect(registrySource).not.toMatch(/process\.env\.NODE_ENV/)
    expect(footerSocialSource).not.toMatch(/NODE_ENV/)
  })

  it("uses accessible names for verified links and pending treatments", () => {
    expect(socialLinkLabel("YouTube")).toBe("Telloya on YouTube (opens in a new tab)")
    expect(socialPendingLabel("Instagram")).toBe("Telloya on Instagram (profile unavailable)")
  })
})
