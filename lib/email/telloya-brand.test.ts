import { describe, expect, it } from "vitest"
import { brandColors } from "../../apps/telloya/lib/brand"
import {
  TELLOYA_CTA_GREEN,
  TELLOYA_HEADER_FOREST,
  TELLOYA_SENDING_MAILBOX,
  isTelloyaCustomerTemplate,
  telloyaCustomerEmailBrand,
  telloyaFromDisplay,
} from "./telloya-brand"

describe("Telloya customer email brand", () => {
  it("uses forest headers, green CTAs, the CID lockup, and the verified mailbox", () => {
    const brand = telloyaCustomerEmailBrand({ htmlComment: "TELLOYA_OFFER_COMPOSER_CONTRACT_V2" })
    expect(TELLOYA_HEADER_FOREST).toBe("#10261F")
    expect(TELLOYA_CTA_GREEN).toBe("#0A6E3C")
    expect(brand.headerTone).toBe("dark")
    expect(brand.colors?.headerBackground).toBe(brandColors.forest)
    expect(brand.colors?.green).toBe(brandColors.green)
    expect(brand.logoUrl).toBe("cid:telloya-logo")
    expect(brand.logoWidth).toBe(180)
    expect(brand.logoHeight).toBe(88)
    expect(brand.legalLines?.[0]).toBe("Telloya is operated by ProfileRelaunch Ltd.")
    expect(brand.legalLines?.join(" ")).toContain("17520826")
    expect(telloyaFromDisplay(TELLOYA_SENDING_MAILBOX)).toBe("Telloya <support@profilerelaunch.com>")
    expect(telloyaFromDisplay("support <support@profilerelaunch.com>")).toBe("Telloya <support@profilerelaunch.com>")
    expect(telloyaFromDisplay("other@example.com")).toBe("other@example.com")
    expect(isTelloyaCustomerTemplate("TELLOYA_ENQUIRY_CAPTURED")).toBe(true)
    expect(isTelloyaCustomerTemplate("SETUP_RECEPTIONIST_REVIEW")).toBe(true)
    expect(isTelloyaCustomerTemplate("SETUP_PREFERENCES_READY")).toBe(true)
    expect(isTelloyaCustomerTemplate("QUOTE_OFFER")).toBe(false)
  })

  it("does not rebrand the shared ProfileRelaunch Auth OTP mailbox", () => {
    expect(telloyaFromDisplay("noreply@mail.app.supabase.io")).toBe("noreply@mail.app.supabase.io")
    expect(TELLOYA_SENDING_MAILBOX).toBe("support@profilerelaunch.com")
  })
})
