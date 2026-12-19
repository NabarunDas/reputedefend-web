import {
  telloyaEmailLogoCid,
  telloyaEmailLogoContentId,
  telloyaEmailLogoUrl,
} from "../../apps/telloya/lib/brand"
import { TELLOYA_EMAIL_LOGO_PNG_BASE64 } from "./telloya-email-logo-png"

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const MIN_PNG_BYTES = 1024
const MAX_PNG_BYTES = 200_000

export type TelloyaEmailInlineLogoAttachment = {
  filename: "telloya-connected-t-lockup-email.png"
  content: Buffer
  contentId: typeof telloyaEmailLogoContentId
  contentType: "image/png"
}

let cached: TelloyaEmailInlineLogoAttachment | null = null

/** Approved Connected T email PNG. Bundled with the send path so mail does not fetch telloya.com. */
export function telloyaEmailLogoAttachment(): TelloyaEmailInlineLogoAttachment {
  if (cached) return cached
  const content = Buffer.from(TELLOYA_EMAIL_LOGO_PNG_BASE64, "base64")
  if (
    content.length < MIN_PNG_BYTES
    || content.length > MAX_PNG_BYTES
    || content.subarray(0, 4).compare(PNG_MAGIC) !== 0
  ) {
    throw new Error("Telloya email logo PNG is missing or invalid")
  }
  cached = {
    filename: "telloya-connected-t-lockup-email.png",
    content,
    contentId: telloyaEmailLogoContentId,
    contentType: "image/png",
  }
  return cached
}

export function applyTelloyaInlineLogo(html: string): {
  html: string
  attachments?: [TelloyaEmailInlineLogoAttachment]
} {
  if (!html.includes(telloyaEmailLogoUrl) && !html.includes(telloyaEmailLogoCid)) {
    return { html }
  }
  return {
    html: html.replaceAll(telloyaEmailLogoUrl, telloyaEmailLogoCid),
    attachments: [telloyaEmailLogoAttachment()],
  }
}

/**
 * Admin sandboxed previews cannot resolve cid: or fetch protected telloya.com.
 * CSP already allows data: images. Never persist this HTML.
 */
export function telloyaEmailHtmlForBrowserPreview(html: string): string {
  const prepared = applyTelloyaInlineLogo(html)
  if (!prepared.attachments) return prepared.html
  const dataUrl = `data:image/png;base64,${prepared.attachments[0].content.toString("base64")}`
  return prepared.html.replaceAll(telloyaEmailLogoCid, dataUrl)
}
