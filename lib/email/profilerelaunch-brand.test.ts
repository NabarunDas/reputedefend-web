import { describe, expect, it } from "vitest"
import { brandAssets, brandColors, brandName, brandSiteUrl } from "../brand"
import {
  PROFILERELAUNCH_CTA_GREEN,
  PROFILERELAUNCH_HEADER_FOREST,
  PROFILERELAUNCH_SENDER_DISPLAY_NAME,
  customerEmailGreeting,
  profilerelaunchCustomerEmailBrand,
  profilerelaunchEmailLogoUrl,
  profilerelaunchFromDisplay,
} from "./profilerelaunch-brand"

describe("ProfileRelaunch customer email brand", () => {
  it("uses the light logo on a forest header and does not change the mailbox", () => {
    const brand = profilerelaunchCustomerEmailBrand()
    expect(brand.name).toBe(brandName)
    expect(brand.headerTone).toBe("dark")
    expect(brand.logoUrl).toBe(`${brandSiteUrl}${brandAssets.horizontal.light}`)
    expect(profilerelaunchEmailLogoUrl).toBe(brand.logoUrl)
    expect(PROFILERELAUNCH_HEADER_FOREST).toBe(brandColors.forest)
    expect(PROFILERELAUNCH_CTA_GREEN).toBe(brandColors.green)
    expect(profilerelaunchFromDisplay("ops@profilerelaunch.com")).toBe(`${PROFILERELAUNCH_SENDER_DISPLAY_NAME} <ops@profilerelaunch.com>`)
    expect(profilerelaunchFromDisplay("ProfileRelaunch Support <ops@profilerelaunch.com>")).toBe(`${PROFILERELAUNCH_SENDER_DISPLAY_NAME} <ops@profilerelaunch.com>`)
    expect(customerEmailGreeting("Alex Morgan")).toBe("Hello Alex Morgan,")
    expect(customerEmailGreeting("x")).toBe("Hello,")
    expect(customerEmailGreeting("Alex\nMorgan")).toBe("Hello,")
  })
})
