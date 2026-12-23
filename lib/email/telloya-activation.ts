/**
 * Branded preview of the activation confirmation.
 * Version 1 stays the closed draft. Version 2 is the historical live-service
 * notice. Version 3 is the DEV operational-testing wording. Templates stay
 * DRAFT until a separate approval. This composer does not send mail.
 */
import { createHash } from "node:crypto"
import {
  DEV_CUSTOMER_PORTAL_HREF,
  PRODUCTION_CUSTOMER_PORTAL_HREF,
} from "../customer-portal-href"
import { renderCustomerEmail, trustedCustomerLink, type CustomerEmailBlock } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export type TelloyaActivationPreviewFields = {
  customerName: string | null
  businessName: string
  locationName: string
  recipient: string
  templateSubject: string
  templateBody: string
  templateVersion: number
  dashboardHref?: string | null
  lane?: "dev" | "production"
}

const CLOSED_SENTENCE = "Live answering stays off."
export const TELLOYA_ACTIVATION_LIVE_SENTENCE =
  "Your Telloya receptionist is now answering calls for this location."
export const TELLOYA_ACTIVATION_DEV_SENTENCE =
  "Authorised DEV operational testing is in place for this location. This is not a live business telephone service, and forwarding has not been verified."
export const TELLOYA_ACTIVATION_DASHBOARD_CTA = "Open your Telloya dashboard"
export const TELLOYA_ACTIVATION_CLOSING = "Kind regards,"
export const TELLOYA_ACTIVATION_SIGN_OFF = "The Telloya team"

export const telloyaDashboardHrefPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/telloya$/

function present(value: string | null | undefined, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

export function telloyaActivationDashboardHref(lane: "dev" | "production"): string {
  const portal = lane === "production" ? PRODUCTION_CUSTOMER_PORTAL_HREF : DEV_CUSTOMER_PORTAL_HREF
  return `${portal}/telloya`
}

function occurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let from = 0
  const lower = haystack.toLowerCase()
  const match = needle.toLowerCase()
  while (from < lower.length) {
    const at = lower.indexOf(match, from)
    if (at < 0) break
    count += 1
    from = at + match.length
  }
  return count
}

function bodyParagraphs(templateBody: string): string[] {
  return templateBody
    .split(/\n{2,}/)
    .map(part => part.replace(/\s+/g, " ").trim())
    .filter(part => part.length > 0)
    .filter(part => !/^hello(?:\s+[^,]*)?,?\s*$/i.test(part))
    .filter(part => !/^telloya\.?$/i.test(part))
    .filter(part => !/^kind regards,?$/i.test(part))
    .filter(part => !/^the telloya team\.?$/i.test(part))
}

export function renderTelloyaActivationConfirmation(fields: TelloyaActivationPreviewFields): { html: string; text: string; subject: string } | null {
  const businessName = present(fields.businessName)
  const locationName = present(fields.locationName)
  const recipient = present(fields.recipient, 320)
  const templateBody = present(fields.templateBody, 4000)
  const subject = present(fields.templateSubject, 200)
  if (!businessName || !locationName || !recipient || !templateBody || !subject) return null
  const live = templateBody.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)
  const closed = templateBody.includes("Live answering stays off")
  const testing = templateBody.includes(TELLOYA_ACTIVATION_DEV_SENTENCE)
  if (!live && !closed && !testing) return null
  const lane = fields.lane ?? (live && !testing ? "production" : "dev")
  if (lane === "dev" && live && !testing) return null
  const customerName = present(fields.customerName)
  const greeting = customerName ? `Hello ${customerName},` : "Hello,"
  const place = `This note is for ${businessName} at ${locationName}.`
  const templateHasGreeting = /^\s*hello\b/i.test(templateBody)
  const templateHasSignOff = /\btelloya\.?\s*$/i.test(templateBody) || /kind regards/i.test(templateBody)
  const structured = testing || (!templateHasGreeting && !templateHasSignOff)
  const dashboardHref = present(fields.dashboardHref, 400) ?? telloyaActivationDashboardHref(lane)
  const blocks: CustomerEmailBlock[] = []
  if (structured) {
    blocks.push({ type: "paragraph", text: greeting })
    blocks.push({ type: "paragraph", text: place })
    for (const text of bodyParagraphs(templateBody)) {
      if (text.toLowerCase() === place.toLowerCase()) continue
      blocks.push({ type: "paragraph", text })
    }
    const closing = testing || lane === "dev" || closed ? CLOSED_SENTENCE : TELLOYA_ACTIVATION_LIVE_SENTENCE
    if (!blocks.some(block => block.type === "paragraph" && block.text.includes(closing))) {
      blocks.push({ type: "paragraph", text: closing })
    }
  } else {
    if (!templateBody.toLowerCase().includes(place.toLowerCase()) && !templateBody.includes(businessName)) {
      blocks.push({ type: "paragraph", text: place })
    }
    blocks.push({ type: "paragraph", text: templateBody })
  }
  if (telloyaDashboardHrefPattern.test(dashboardHref) && trustedCustomerLink(dashboardHref)) {
    blocks.push({ type: "button", label: TELLOYA_ACTIVATION_DASHBOARD_CTA, url: dashboardHref })
  }
  if (structured) {
    blocks.push({ type: "paragraph", text: TELLOYA_ACTIVATION_CLOSING })
    blocks.push({ type: "paragraph", text: TELLOYA_ACTIVATION_SIGN_OFF })
  }
  const rendered = renderCustomerEmail({
    title: subject,
    caseRef: null,
    brand: telloyaCustomerEmailBrand({
      htmlComment: "TELLOYA_ACTIVATION_CONFIRMATION",
    }),
    blocks,
  })
  if (!rendered) return null
  if (structured) {
    if (occurrences(rendered.text, greeting) !== 1) return null
    if (occurrences(rendered.text, businessName) !== 1) return null
    if (occurrences(rendered.text, locationName) !== 1) return null
    if (occurrences(rendered.text, TELLOYA_ACTIVATION_CLOSING) !== 1) return null
  }
  if (lane === "dev" && rendered.text.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)) return null
  if (!rendered.text.includes(templateBody) && !bodyParagraphs(templateBody).every(part => rendered.text.includes(part))) {
    return null
  }
  return { ...rendered, subject }
}

export function telloyaActivationFingerprint(input: {
  templateVersion: number
  subscriptionId: string
  locationId: string
  recipient: string
  html: string
  text: string
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex")
}
