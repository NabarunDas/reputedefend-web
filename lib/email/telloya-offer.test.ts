import { mkdirSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { brandColors, telloyaEmailLogoCid, telloyaEmailLogoDisplay } from "../../apps/telloya/lib/brand"
import { customerEmailSecurityNote } from "./customer-message"
import {
  TELLOYA_OFFER_COMPOSER_CONTRACT_V2,
  composeTelloyaOfferEmail,
  telloyaOfferFromDisplay,
} from "./telloya-offer"

const sample = {
  enquiryRef: "TY-26-Z8MUE7",
  customerName: "Alex Harbour",
  planLabel: "Basic",
  minutesText: "120",
  basePrice: "£49.00",
  guardText: "not included",
  totalPrice: "£49.00",
  reviewHref: "https://customer.profilerelaunch.com/portal/onboarding/offer/VC-26-W6WUPJ",
} as const

describe("Telloya premium offer email", () => {
  it("renders the shared branded layout with pricing summary, CTA, sign-off and legal footer", () => {
    const rendered = composeTelloyaOfferEmail(sample)
    expect(rendered).not.toBeNull()
    const html = rendered!.html
    const text = rendered!.text
    expect(rendered!.composerVersion).toBe(2)
    expect(rendered!.composerContract).toBe(TELLOYA_OFFER_COMPOSER_CONTRACT_V2)
    expect(rendered!.subject).toBe("Your Telloya proposal — TY-26-Z8MUE7")
    expect(html.startsWith(`<!-- ${TELLOYA_OFFER_COMPOSER_CONTRACT_V2} -->`)).toBe(true)
    expect(text).not.toContain(TELLOYA_OFFER_COMPOSER_CONTRACT_V2)
    expect(html).toContain(brandColors.forest)
    expect(html).toContain(brandColors.green)
    expect(html).toContain("Telloya")
    expect(html).toContain(`src="${telloyaEmailLogoCid}"`)
    expect(html).toContain('alt="Telloya"')
    expect(html).toContain(`width="${telloyaEmailLogoDisplay.width}"`)
    expect(html).toContain(`height="${telloyaEmailLogoDisplay.height}"`)
    expect(html).not.toContain("telloya.com/brand/")
    expect(html).toContain('bgcolor="#10261F"')
    expect(html).toMatch(/bgcolor="#10261F"[^>]*>\s*<img[^>]+alt="Telloya"[^>]*>\s*<\/td>/)
    expect(html).toContain("Your offer summary")
    expect(html).toContain("£49.00")
    expect(html).toContain("Recurring monthly total")
    expect(text).toContain("Thank you for sharing your requirements.")
    expect(text).toContain("Review the offer in the Customer Portal.")
    expect(html).toContain("Review your offer")
    expect(html).toContain(sample.reviewHref)
    expect(html).toContain("Kind regards,")
    expect(html).toContain("The Telloya team")
    expect(html).toContain("Telloya is operated by ProfileRelaunch Ltd.")
    expect(html).toContain("Company number 17520826")
    expect(html).toContain(customerEmailSecurityNote)
    expect(html).toMatch(/max-width:\s*600px/)
    expect(html).toContain("@media only screen and (max-width:620px)")
    expect(html).toContain("role=\"presentation\"")
    expect(html).not.toMatch(/<script|javascript:|data:|display\s*:\s*flex|display\s*:\s*grid/i)
    expect(html).not.toContain("Georgia")
    expect(text).toContain("Plan: Basic")
    expect(text).toContain("Recurring monthly total: £49.00")
    expect(text).toContain(sample.reviewHref)
    expect(text).toContain(customerEmailSecurityNote)
    expect(telloyaOfferFromDisplay("support@profilerelaunch.com")).toBe("Telloya <support@profilerelaunch.com>")
    expect(telloyaOfferFromDisplay("other@example.com")).toBe("other@example.com")
  })

  it("adds Managed Business Number only when the add-on is in the offer", () => {
    const withAddon = composeTelloyaOfferEmail({
      ...sample,
      managedNumberText: "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes",
      totalPrice: "£58.99",
    })
    expect(withAddon?.html).toContain("Managed Business Number")
    expect(withAddon?.html).toContain("Included at £9.99 / month with 1,000 mobile routing minutes")
    expect(withAddon?.html).not.toContain("Managed Business Number included at")
    expect(withAddon?.html).toContain("£58.99")
    expect(withAddon?.html).toContain("1,000 mobile routing minutes")
    expect(withAddon?.text).toContain("Managed Business Number: Included at £9.99 / month with 1,000 mobile routing minutes")
    expect(withAddon?.text).not.toContain("Managed Business Number: Managed Business Number")
    expect(composeTelloyaOfferEmail({
      ...sample,
      minutesText: "300 AI receptionist minutes",
      managedNumberText: "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes",
      totalPrice: "£88.99",
    })?.text).toContain("Included minutes: 300 AI receptionist minutes")
    expect(composeTelloyaOfferEmail(sample)?.html).not.toContain("Managed Business Number")
  })

  it("keeps draft estimates non-actionable and refuses untrusted review links", () => {
    const draft = composeTelloyaOfferEmail({ ...sample, draftEstimate: true, reviewHref: null })
    expect(draft?.subject).toContain("[Draft estimate]")
    expect(draft?.html).toContain("Illustrative draft")
    expect(draft?.text).toContain("Here's an illustrative proposal based on the details you've shared.")
    expect(draft?.html).not.toContain("Review your offer</a>")
    expect(composeTelloyaOfferEmail({
      ...sample,
      reviewHref: "https://evil.example/portal/onboarding/offer/VC-26-W6WUPJ?x=1",
    })).toBeNull()
    expect(composeTelloyaOfferEmail({
      ...sample,
      reviewHref: "https://customer.profilerelaunch.com/login/invite/ready",
    })).not.toBeNull()
  })

  it("writes owner-approval fixtures for desktop, mobile width, and images-blocked review", () => {
    const rendered = composeTelloyaOfferEmail(sample)!
    const dir = "/opt/cursor/artifacts/telloya-offer-email"
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/desktop.html`, rendered.html)
    writeFileSync(`${dir}/mobile.html`, rendered.html)
    writeFileSync(`${dir}/images-blocked.html`, rendered.html.replace(/<img\b[^>]*>/gi, "<!-- image blocked -->"))
    writeFileSync(`${dir}/plain-text.txt`, rendered.text)
    expect(rendered.html.length).toBeGreaterThan(1000)
  })
})
