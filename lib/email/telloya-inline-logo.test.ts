import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { customerEmailLogoUrl, renderCustomerEmail } from "./customer-message"
import { profilerelaunchEmailLogoUrl } from "./profilerelaunch-brand"
import {
  applyTelloyaInlineLogo,
  telloyaEmailHtmlForBrowserPreview,
  telloyaEmailLogoAttachment,
} from "./telloya-inline-logo"
import { TELLOYA_EMAIL_LOGO_PNG_BASE64 } from "./telloya-email-logo-png"
import { telloyaEmailLogoCid, telloyaEmailLogoUrl } from "../../apps/telloya/lib/brand"

const pngPath = fileURLToPath(
  new URL("../../apps/telloya/public/brand/telloya-connected-t-lockup-email.png", import.meta.url),
)

describe("Telloya inline email logo", () => {
  it("loads the approved PNG with email display dimensions preserved in the attachment metadata", () => {
    const file = readFileSync(pngPath)
    const attachment = telloyaEmailLogoAttachment()
    expect(file.length).toBe(37858)
    expect(file.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    expect(attachment.content.equals(file)).toBe(true)
    expect(attachment.content.toString("base64")).toBe(TELLOYA_EMAIL_LOGO_PNG_BASE64)
    expect(attachment.filename).toBe("telloya-connected-t-lockup-email.png")
    expect(attachment.contentId).toBe("telloya-logo")
    expect(attachment.contentType).toBe("image/png")
    expect(attachment).toBe(telloyaEmailLogoAttachment())
  })

  it("rewrites the protected telloya.com URL to a CID and leaves ProfileRelaunch HTML unchanged", () => {
    const remote = `<img src="${telloyaEmailLogoUrl}" alt="Telloya" width="180" height="88" />`
    const prepared = applyTelloyaInlineLogo(remote)
    expect(prepared.html).toContain(`src="${telloyaEmailLogoCid}"`)
    expect(prepared.html).not.toContain(telloyaEmailLogoUrl)
    expect(prepared.attachments).toHaveLength(1)
    expect(prepared.attachments?.[0].contentId).toBe("telloya-logo")

    const alreadyCid = applyTelloyaInlineLogo(`<img src="${telloyaEmailLogoCid}" alt="Telloya" />`)
    expect(alreadyCid.html).toContain(telloyaEmailLogoCid)
    expect(alreadyCid.attachments).toHaveLength(1)

    const profile = `<img src="${customerEmailLogoUrl}" alt="ProfileRelaunch" />`
    expect(applyTelloyaInlineLogo(profile)).toEqual({ html: profile })
    expect(profile).toContain("profilerelaunch.com/brand/")
    expect(profile).not.toContain("telloya.com")
  })

  it("uses a data URI only for browser preview and never for ProfileRelaunch customer mail", () => {
    const preview = telloyaEmailHtmlForBrowserPreview(`<img src="${telloyaEmailLogoUrl}" alt="Telloya" />`)
    expect(preview).toMatch(/src="data:image\/png;base64,[A-Za-z0-9+/=]+"/)
    expect(preview).not.toContain(telloyaEmailLogoUrl)
    expect(preview).not.toContain(telloyaEmailLogoCid)
    const decoded = Buffer.from(preview.match(/base64,([A-Za-z0-9+/=]+)/)?.[1] ?? "", "base64")
    expect(decoded.equals(readFileSync(pngPath))).toBe(true)

    const branded = renderCustomerEmail({
      title: "Supporting documents",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(branded?.html).toContain(profilerelaunchEmailLogoUrl)
    expect(branded?.html).not.toContain(customerEmailLogoUrl)
    expect(branded?.html).not.toContain(telloyaEmailLogoCid)
    expect(branded?.html).not.toContain("data:image/png")
    expect(applyTelloyaInlineLogo(branded?.html ?? "")).toEqual({ html: branded?.html })
  })
})
