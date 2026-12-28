import {
  brandAssets,
  brandColors,
  brandSiteUrl,
  logoSize,
} from "../brand"
import { profilerelaunchCustomerEmailBrand } from "./profilerelaunch-brand"

const EMAIL_LOGO_WIDTH = 180
const EMAIL_LOGO_HEIGHT = Math.round((EMAIL_LOGO_WIDTH * logoSize.height) / logoSize.width)
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export const customerEmailLogoUrl = `${brandSiteUrl}${brandAssets.horizontal.dark}`

export const customerEmailSecurityNote =
  "For your security, please never share passwords, verification codes or sign-in credentials."

const actionUrlPattern = /^https:\/\/[A-Za-z0-9.-]+\/action\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export type CustomerEmailFigure = {
  label: string
  value: string
  /** Pay-today amounts use the brand green. Success-fee amounts stay forest. */
  tone?: "pay-today" | "success-fee"
}

export type CustomerEmailBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; title?: string; items: string[] }
  | { type: "summary"; title?: string; rows: { label: string; value: string; emphasize?: boolean }[] }
  | { type: "figures"; items: CustomerEmailFigure[] }
  | { type: "preformatted"; title?: string; text: string; emphasis?: "otp" }
  | { type: "button"; label: string; url: string; fullWidth?: boolean; trust?: "customer" | "confirmation" }

export type CustomerEmailBrandColors = {
  forest: string
  green: string
  paper: string
  muted: string
  mist: string
  headerBackground?: string
  headerForeground?: string
}

export type CustomerEmailBrand = {
  name: string
  tagline: string
  siteUrl: string
  logoUrl?: string | null
  logoWidth?: number
  logoHeight?: number
  referenceLabel?: string
  /** Optional palette override. Defaults keep the ProfileRelaunch appearance. */
  colors?: Partial<CustomerEmailBrandColors> | null
  /** Dark emerald header for product brands. Default light header is unchanged. */
  headerTone?: "light" | "dark"
  /** Extra legal operator lines under the standard security note. */
  legalLines?: string[] | null
  /** Optional HTML comment marker (composer contract). Never copied into plain text. */
  htmlComment?: string | null
  /**
   * Visible DEV-only marker. Production templates must leave this unset.
   * Copied into both HTML and plain text so image-blocked clients still see it.
   */
  isolatedNotice?: string | null
}

export type CustomerEmailContent = {
  title: string
  blocks: CustomerEmailBlock[]
  caseRef?: string | null
  brand?: CustomerEmailBrand | null
  /** Hidden inbox preview. Must not repeat the subject or include sensitive caller details. */
  previewText?: string | null
  /** Optional product line under the header wordmark, such as the service quotation name. */
  headerKicker?: string | null
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function safeText(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= 2000 && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(trimmed)
}

const portalCasePagePattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}(?:\/(?:payments|documents|service))?$/
const invitationPlaceholderPattern = /^https:\/\/[A-Za-z0-9.-]+\/login\/invite\/ready$/
const offerReviewPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/offer\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const telloyaEnquiryPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/telloya\/enquiries\/te-[0-9a-f]{64}$/
const telloyaConnectionPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/setup\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/connection$/
const telloyaReceptionistReviewPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/setup\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/receptionist$/
const telloyaSetupHomePattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/setup$/
const telloyaPaymentsPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/payments$/
const telloyaDashboardPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/telloya$/

export function trustedActionUrl(value: string): boolean {
  return actionUrlPattern.test(value) && !value.includes("#") && !value.includes("?")
}

/** An action URL, authenticated case page, invitation placeholder, or Telloya offer review path. No query, fragment, or token. */
export function trustedCustomerLink(value: string): boolean {
  if (value.includes("#") || value.includes("?") || value.includes("#t=")) return false
  return (
    trustedActionUrl(value)
    || portalCasePagePattern.test(value)
    || invitationPlaceholderPattern.test(value)
    || offerReviewPattern.test(value)
    || telloyaEnquiryPattern.test(value)
    || telloyaConnectionPattern.test(value)
    || telloyaReceptionistReviewPattern.test(value)
    || telloyaSetupHomePattern.test(value)
    || telloyaPaymentsPattern.test(value)
    || telloyaDashboardPattern.test(value)
  )
}

const confirmationHttpsPattern = /^https:\/\/[A-Za-z0-9.-]+\/confirm-email\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}#t=[0-9a-f]{64}$/i
const confirmationLoopbackPattern = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/confirm-email\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}#t=[0-9a-f]{64}$/i

/**
 * Confirmation emails carry the token in a `#t=` fragment. That shape is
 * refused by `trustedCustomerLink` and must stay refused there. This check
 * is only the confirmation composer’s button path, after
 * `usableConfirmationUrl` has already bound the host to the current lane.
 */
export function trustedConfirmationLink(value: string): boolean {
  if (value.includes("?") || value.includes(" ")) return false
  return confirmationHttpsPattern.test(value) || confirmationLoopbackPattern.test(value)
}

function trustedButtonUrl(block: Extract<CustomerEmailBlock, { type: "button" }>): boolean {
  if (block.trust === "confirmation") return trustedConfirmationLink(block.url)
  return trustedCustomerLink(block.url)
}

function resolveColors(brand: CustomerEmailBrand): CustomerEmailBrandColors {
  return {
    forest: brand.colors?.forest || brandColors.forest,
    green: brand.colors?.green || brandColors.green,
    paper: brand.colors?.paper || brandColors.paper,
    muted: brand.colors?.muted || brandColors.muted,
    mist: brand.colors?.mist || brandColors.mist,
    headerBackground: brand.colors?.headerBackground,
    headerForeground: brand.colors?.headerForeground,
  }
}

function blockText(block: CustomerEmailBlock): string | null {
  if (block.type === "paragraph" || block.type === "heading") {
    return safeText(block.text) ? block.text.trim() : null
  }
  if (block.type === "list") {
    if (block.items.length === 0 || block.items.length > 20) return null
    if (block.title && !safeText(block.title)) return null
    if (block.items.some(item => !safeText(item))) return null
    const title = block.title?.trim()
    const lines = block.items.map(item => `- ${item.trim()}`)
    return title ? `${title}\n${lines.join("\n")}` : lines.join("\n")
  }
  if (block.type === "summary") {
    if (block.rows.length === 0 || block.rows.length > 20) return null
    if (block.title && !safeText(block.title)) return null
    if (block.rows.some(row => !safeText(row.label) || !safeText(row.value))) return null
    const title = block.title?.trim()
    const lines = block.rows.map(row => `${row.label.trim()}: ${row.value.trim()}`)
    return title ? `${title}\n${lines.join("\n")}` : lines.join("\n")
  }
  if (block.type === "preformatted") {
    if (!safeText(block.text)) return null
    if (block.title && !safeText(block.title)) return null
    const title = block.title?.trim()
    return title ? `${title}\n${block.text}` : block.text
  }
  if (block.type === "figures") {
    if (block.items.length === 0 || block.items.length > 2) return null
    if (block.items.some(item => !safeText(item.label) || !safeText(item.value))) return null
    return block.items.map(item => `${item.label.trim()}: ${item.value.trim()}`).join("\n")
  }
  if (block.type !== "button") return null
  if (!safeText(block.label) || !trustedButtonUrl(block)) return null
  return `${block.label.trim()}\n${block.url}`
}

function blockHtml(block: CustomerEmailBlock, colors: CustomerEmailBrandColors): string | null {
  const forest = colors.forest
  const green = colors.green
  const mist = colors.mist
  const paper = colors.paper
  if (block.type === "paragraph") {
    if (!safeText(block.text)) return null
    return `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:${forest};">${escapeHtml(block.text.trim())}</p>`
  }
  if (block.type === "heading") {
    if (!safeText(block.text)) return null
    return `<h2 style="margin:0 0 8px 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${forest};">${escapeHtml(block.text.trim())}</h2>`
  }
  if (block.type === "list") {
    if (block.items.length === 0 || block.items.some(item => !safeText(item))) return null
    if (block.title && !safeText(block.title)) return null
    const title = block.title
      ? `<h2 style="margin:0 0 8px 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${forest};">${escapeHtml(block.title.trim())}</h2>`
      : ""
    const items = block.items.map(item => `<li style="margin:0 0 6px 0;">${escapeHtml(item.trim())}</li>`).join("")
    return `${title}<ul style="margin:0 0 16px 0;padding:0 0 0 20px;font-family:${FONT};font-size:16px;line-height:1.6;color:${forest};">${items}</ul>`
  }
  if (block.type === "summary") {
    if (block.rows.length === 0 || block.rows.some(row => !safeText(row.label) || !safeText(row.value))) return null
    if (block.title && !safeText(block.title)) return null
    const title = block.title
      ? `<h2 style="margin:0 0 12px 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${forest};">${escapeHtml(block.title.trim())}</h2>`
      : ""
    const rows = block.rows.map(row => {
      const label = escapeHtml(row.label.trim())
      const value = escapeHtml(row.value.trim())
      const weight = row.emphasize ? "700" : "400"
      const size = row.emphasize ? "18px" : "15px"
      return `<tr>
  <td style="padding:8px 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${colors.muted};border-bottom:1px solid ${mist};width:48%;">${label}</td>
  <td style="padding:8px 0;font-family:${FONT};font-size:${size};line-height:1.5;font-weight:${weight};color:${forest};border-bottom:1px solid ${mist};text-align:right;">${value}</td>
</tr>`
    }).join("")
    return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px 0;border-collapse:collapse;background-color:${paper};border:1px solid ${mist};">
  <tr><td style="padding:16px 18px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${rows}</table>
  </td></tr>
</table>`
  }
  if (block.type === "preformatted") {
    if (!safeText(block.text)) return null
    if (block.title && !safeText(block.title)) return null
    if (block.emphasis === "otp") {
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px 0;border-collapse:collapse;background-color:${paper};border:1px solid ${mist};">
  <tr><td align="center" style="padding:20px 18px;text-align:center;">
    <p class="email-otp" style="margin:0;font-family:Consolas,'Courier New',monospace;font-size:32px;line-height:1.2;font-weight:700;letter-spacing:0.18em;color:${forest};text-align:center;">${escapeHtml(block.text)}</p>
  </td></tr>
</table>`
    }
    const title = block.title
      ? `<h2 style="margin:0 0 12px 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${forest};">${escapeHtml(block.title.trim())}</h2>`
      : ""
    return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px 0;border-collapse:collapse;background-color:${paper};border:1px solid ${mist};">
  <tr><td style="padding:16px 18px;font-family:${FONT};font-size:15px;line-height:1.6;color:${forest};white-space:pre-line;">${escapeHtml(block.text)}</td></tr>
</table>`
  }
  if (block.type === "figures") {
    if (block.items.length === 0 || block.items.length > 2) return null
    if (block.items.some(item => !safeText(item.label) || !safeText(item.value))) return null
    const cells = block.items.map((item, index) => {
      const last = index === block.items.length - 1
      const valueColor = item.tone === "pay-today" ? green : forest
      const pad = last ? "0 0 16px 6px" : "0 6px 16px 0"
      return `<td class="email-figure" width="${block.items.length === 1 ? "100%" : "50%"}" valign="top" style="padding:${pad};width:${block.items.length === 1 ? "100%" : "50%"};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:${paper};border:1px solid ${mist};">
    <tr><td style="padding:16px 18px;">
      <p style="margin:0 0 6px 0;font-family:${FONT};font-size:13px;line-height:1.4;color:${colors.muted};">${escapeHtml(item.label.trim())}</p>
      <p style="margin:0;font-family:${FONT};font-size:26px;line-height:1.2;font-weight:700;color:${valueColor};">${escapeHtml(item.value.trim())}</p>
    </td></tr>
  </table>
</td>`
    }).join("")
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 8px 0;border-collapse:collapse;"><tr>${cells}</tr></table>`
  }
  if (block.type !== "button" || !safeText(block.label) || !trustedButtonUrl(block)) return null
  const label = escapeHtml(block.label.trim())
  const url = escapeHtml(block.url)
  if (block.fullWidth) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 16px 0;border-collapse:collapse;"><tr><td bgcolor="${green}" style="border-radius:4px;background-color:${green};text-align:center;"><a href="${url}" style="display:block;padding:14px 22px;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;background-color:${green};text-decoration:none;">${label}</a></td></tr></table>`
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;border-collapse:collapse;"><tr><td bgcolor="${green}" style="border-radius:4px;background-color:${green};"><a href="${url}" style="display:inline-block;padding:14px 22px;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;background-color:${green};text-decoration:none;">${label}</a></td></tr></table>`
}

/**
 * Email-client HTML and the matching plain-text alternative.
 * Button addresses must already be server-generated action URLs or an authenticated case page, with no token.
 * Confirmation buttons may use `trust: "confirmation"` after `usableConfirmationUrl`.
 * Optionally accepts brand overrides for Telloya or other services; defaults to ProfileRelaunch branding.
 */
export function renderCustomerEmail(content: CustomerEmailContent): { html: string; text: string } | null {
  if (!safeText(content.title)) return null
  const effectiveBrand = content.brand || profilerelaunchCustomerEmailBrand()
  const colors = resolveColors(effectiveBrand)
  const textBlocks: string[] = []
  const htmlBlocks: string[] = []
  for (const block of content.blocks) {
    const text = blockText(block)
    const html = blockHtml(block, colors)
    if (!text || !html) return null
    textBlocks.push(text)
    htmlBlocks.push(html)
  }
  const caseRef = content.caseRef?.trim() || ""
  if (caseRef && !safeText(caseRef)) return null
  const headerKicker = content.headerKicker?.trim() || ""
  if (headerKicker && !safeText(headerKicker)) return null
  const legalLines = (effectiveBrand.legalLines || [])
    .map(line => line.trim())
    .filter(line => line.length > 0)
  if (legalLines.some(line => !safeText(line))) return null
  const isolatedNotice = effectiveBrand.isolatedNotice?.trim() || ""
  if (isolatedNotice && !safeText(isolatedNotice)) return null

  const siteHost = new URL(effectiveBrand.siteUrl).hostname
  const refLabel = effectiveBrand.referenceLabel || "Case reference"
  const darkHeader = effectiveBrand.headerTone === "dark"
  const headerBg = darkHeader
    ? (colors.headerBackground || colors.forest)
    : "#ffffff"
  const headerFg = darkHeader
    ? (colors.headerForeground || "#FFFFFF")
    : colors.forest

  const text = [
    isolatedNotice,
    effectiveBrand.name,
    headerKicker,
    content.title.trim(),
    ...textBlocks,
    caseRef ? `${refLabel}: ${caseRef}` : "",
    effectiveBrand.siteUrl,
    ...legalLines,
    customerEmailSecurityNote,
  ].filter(Boolean).join("\n\n")

  const forest = colors.forest
  const green = colors.green
  const paper = colors.paper
  const muted = colors.muted
  const mist = colors.mist
  const title = escapeHtml(content.title.trim())
  const logo = effectiveBrand.logoUrl ? escapeHtml(effectiveBrand.logoUrl) : null
  const logoW = effectiveBrand.logoWidth || EMAIL_LOGO_WIDTH
  const logoH = effectiveBrand.logoHeight || EMAIL_LOGO_HEIGHT
  const brand = escapeHtml(effectiveBrand.name)
  const tagline = escapeHtml(effectiveBrand.tagline)
  const site = escapeHtml(effectiveBrand.siteUrl)
  const host = escapeHtml(siteHost)
  const security = escapeHtml(customerEmailSecurityNote)
  const reference = caseRef
    ? `<p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:${muted};">${escapeHtml(refLabel)}: ${escapeHtml(caseRef)}</p>`
    : ""
  const legalHtml = legalLines
    .map(line => `<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:${muted};">${escapeHtml(line)}</p>`)
    .join("")
  const htmlComment = effectiveBrand.htmlComment?.trim()
  const commentPrefix = htmlComment && /^[A-Z0-9_]+$/.test(htmlComment)
    ? `<!-- ${htmlComment} -->\n`
    : ""
  const previewRaw = content.previewText?.trim() ?? ""
  if (previewRaw && (!safeText(previewRaw) || previewRaw.length > 140)) return null
  if (previewRaw && previewRaw.toLowerCase() === content.title.trim().toLowerCase()) return null
  const previewHtml = previewRaw
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(previewRaw)}</div>\n`
    : ""

  // Dark Telloya headers already carry the Connected T wordmark in the PNG.
  // ProfileRelaunch dark headers keep a visible text wordmark because Gmail
  // often blocks the hosted light PNG, which otherwise leaves an empty bar.
  const showHeaderWordmark = !darkHeader || effectiveBrand.name === "ProfileRelaunch"
  const kickerHtml = headerKicker
    ? `<p style="margin:6px 0 0 0;font-family:${FONT};font-size:14px;line-height:1.4;font-weight:400;color:${headerFg};">${escapeHtml(headerKicker)}</p>`
    : ""
  const isolatedHtml = isolatedNotice
    ? `<tr>
          <td class="email-pad" style="padding:12px 36px;background-color:#fff6e5;border-bottom:1px solid ${mist};font-family:${FONT};">
            <p style="margin:0;font-size:13px;line-height:1.5;font-weight:700;color:${forest};">${escapeHtml(isolatedNotice)}</p>
          </td>
        </tr>`
    : ""
  const headerInner = logo
    ? showHeaderWordmark
      ? `<img src="${logo}" alt="${brand}" width="${logoW}" height="${logoH}" style="display:block;width:${logoW}px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;" />
            <p style="margin:8px 0 0 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${headerFg};">${brand}</p>${kickerHtml}`
      : `<img src="${logo}" alt="${brand}" width="${logoW}" height="${logoH}" style="display:block;width:${logoW}px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;" />${kickerHtml}`
    : `<p style="margin:0;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:700;letter-spacing:0.02em;color:${headerFg};">${brand}</p>${kickerHtml}`

  const html = `${commentPrefix}<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<!--[if mso]>
<style type="text/css">
  body, table, td { font-family: Arial, Helvetica, sans-serif !important; }
</style>
<![endif]-->
<style>
@media only screen and (max-width:620px){
  .email-container{width:100%!important;}
  .email-pad{padding-left:20px!important;padding-right:20px!important;}
  .email-figure{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;}
  .email-otp{font-size:28px!important;letter-spacing:0.12em!important;}
}
</style>
</head>
<body style="margin:0;padding:0;background-color:${paper};">
${previewHtml}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:${paper};border-collapse:collapse;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid ${mist};border-collapse:collapse;">
        <tr>
          <td class="email-pad" bgcolor="${headerBg}" style="padding:${darkHeader ? "28px 36px" : "28px 36px 8px 36px"};background-color:${headerBg};">
            ${headerInner}
          </td>
        </tr>
        ${isolatedHtml}
        <tr>
          <td class="email-pad" style="padding:20px 36px 8px 36px;font-family:${FONT};">
            <h1 style="margin:0;font-size:22px;line-height:1.35;font-weight:700;color:${forest};">${title}</h1>
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:16px 36px 8px 36px;">
            ${htmlBlocks.join("\n")}
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:20px 36px 28px 36px;border-top:1px solid ${mist};font-family:${FONT};background-color:${paper};">
            ${reference}
            <p style="margin:0 0 6px 0;font-size:14px;line-height:1.5;font-weight:700;color:${forest};">${brand}</p>
            <p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:${muted};">${tagline}</p>
            <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;"><a href="${site}" style="color:${green};text-decoration:underline;">${host}</a></p>
            ${legalHtml}
            <p style="margin:${legalHtml ? "8px" : "0"} 0 0 0;font-size:12px;line-height:1.5;color:${muted};">${security}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`
  return { html, text }
}
