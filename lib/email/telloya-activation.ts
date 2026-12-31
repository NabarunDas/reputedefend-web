/**
 * Branded layout for the activation confirmation.
 * Version 1 stays the closed draft. Version 2 is the historical live-service
 * notice. Version 3 is the DEV operational-testing wording. Templates stay
 * DRAFT until a separate approval. `apps/admin/lib/commercial/telloya-activation.ts`
 * uses this renderer for approved-version preview and welcome_queue, so it must
 * not rewrite historic v1/v2/v3 bodies.
 */
import { createHash } from "node:crypto"
import {
  DEV_CUSTOMER_PORTAL_HREF,
  PRODUCTION_CUSTOMER_PORTAL_HREF,
} from "../customer-portal-href"
import { renderCustomerEmail, trustedCustomerLink, type CustomerEmailBlock } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export type TelloyaActivationState = "inactive" | "dev_testing" | "production"

export type TelloyaActivationPreviewFields = {
  customerName: string | null
  businessName: string
  locationName: string
  receptionistName?: string | null
  recipient: string
  templateSubject: string
  templateBody: string
  templateVersion: number
  dashboardHref?: string | null
  lane?: "dev" | "production"
  activationState?: TelloyaActivationState
}

const CLOSED_SENTENCE = "Live answering stays off."
export const TELLOYA_ACTIVATION_LIVE_SENTENCE =
  "Your Telloya receptionist is now answering calls for this location."
export const TELLOYA_ACTIVATION_PRODUCTION_WELCOME =
  "Welcome to Telloya! Your receptionist is ready to support your business."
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

export function telloyaActivationPlaceLine(businessName: string, locationName: string): string {
  const business = businessName.trim()
  const location = locationName.trim()
  const businessKey = business.toLowerCase()
  const locationKey = location.toLowerCase()
  if (businessKey === locationKey) return `This note is for ${business}.`
  if (locationKey.includes(businessKey)) return `This note is for ${location}.`
  if (businessKey.includes(locationKey)) return `This note is for ${business}.`
  return `This note is for ${business} at ${location}.`
}

export function telloyaActivationStateFromPreview(input: {
  lane: "dev" | "production"
  live?: boolean
  activationState?: string | null
}): TelloyaActivationState {
  if (input.activationState === "inactive" || input.activationState === "dev_testing" || input.activationState === "production") {
    return input.activationState
  }
  if (input.lane === "production") return "production"
  if (input.live === true) return "dev_testing"
  return "inactive"
}

function inferActivationState(
  fields: TelloyaActivationPreviewFields,
  lane: "dev" | "production",
  live: boolean,
  testing: boolean,
): TelloyaActivationState {
  if (fields.activationState === "inactive" || fields.activationState === "dev_testing" || fields.activationState === "production") {
    return fields.activationState
  }
  if (lane === "production" || (live && !testing)) return "production"
  if (testing) return "dev_testing"
  return "inactive"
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
  const state = inferActivationState(fields, lane, live, testing)
  if (lane === "dev" && (state === "production" || (live && !testing))) return null
  if (lane === "production" && state === "dev_testing") return null
  if (state === "dev_testing" && !testing) return null
  if (state === "production" && !live) return null
  if (state === "inactive" && live) return null
  const customerName = present(fields.customerName)
  const receptionistName = present(fields.receptionistName)
  const greeting = customerName ? `Hello ${customerName},` : "Hello,"
  const place = telloyaActivationPlaceLine(businessName, locationName)
  const receptionistLine = receptionistName
    ? `Your AI receptionist is ${receptionistName}.`
    : null
  const templateHasGreeting = /^\s*hello\b/i.test(templateBody)
  const templateHasSignOff = /\btelloya\.?\s*$/i.test(templateBody) || /kind regards/i.test(templateBody)
  const structured = testing || (!templateHasGreeting && !templateHasSignOff)
  const dashboardHref = present(fields.dashboardHref, 400) ?? telloyaActivationDashboardHref(lane)
  const blocks: CustomerEmailBlock[] = []
  if (structured) {
    blocks.push({ type: "paragraph", text: greeting })
    blocks.push({ type: "paragraph", text: place })
    if (receptionistLine) {
      blocks.push({ type: "paragraph", text: receptionistLine })
    }
    for (const text of bodyParagraphs(templateBody)) {
      if (text.toLowerCase() === place.toLowerCase()) continue
      if (receptionistLine && text.toLowerCase() === receptionistLine.toLowerCase()) continue
      blocks.push({ type: "paragraph", text })
    }
    if (state === "inactive" && !blocks.some(block => block.type === "paragraph" && block.text.includes(CLOSED_SENTENCE))) {
      blocks.push({ type: "paragraph", text: CLOSED_SENTENCE })
    }
    if (state === "production" && !blocks.some(block => block.type === "paragraph" && block.text.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE))) {
      blocks.push({ type: "paragraph", text: TELLOYA_ACTIVATION_LIVE_SENTENCE })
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
    previewText: state === "dev_testing"
      ? "Authorised DEV operational testing. This is not live answering."
      : state === "production"
        ? "Your receptionist is answering for this location."
        : "Live answering stays off until activation is complete.",
    caseRef: null,
    brand: telloyaCustomerEmailBrand({
      htmlComment: "TELLOYA_ACTIVATION_CONFIRMATION",
    }),
    blocks,
  })
  if (!rendered) return null
  if (structured) {
    if (occurrences(rendered.text, greeting) !== 1) return null
    if (occurrences(rendered.text, place) !== 1) return null
    if (occurrences(rendered.text, TELLOYA_ACTIVATION_CLOSING) !== 1) return null
  }
  if (state === "dev_testing") {
    if (!rendered.text.includes(TELLOYA_ACTIVATION_DEV_SENTENCE)) return null
    if (rendered.text.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)) return null
    if (rendered.text.includes(CLOSED_SENTENCE)) return null
  }
  if (state === "inactive" && rendered.text.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)) return null
  if (state === "production" && rendered.text.includes(TELLOYA_ACTIVATION_DEV_SENTENCE)) return null
  if (lane === "dev" && rendered.text.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)) return null
  if (!rendered.text.includes(templateBody) && !bodyParagraphs(templateBody).every(part => rendered.text.includes(part))) {
    return null
  }
  return { ...rendered, subject }
}

/**
 * Future genuine-production sample only. Not used by welcome_queue or by
 * approved v1/v2/v3 paths. Does not approve or relabel any activation template.
 */
export function renderTelloyaActivationProductionWelcomeDraftPreview(
  fields: TelloyaActivationPreviewFields,
): { html: string; text: string; subject: string } | null {
  const templateBody = present(fields.templateBody, 4000)
  if (!templateBody || !templateBody.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)) return null
  if (templateBody.includes(TELLOYA_ACTIVATION_DEV_SENTENCE)) return null
  if (templateBody.includes("Live answering stays off")) return null
  const draftedBody = templateBody.includes(TELLOYA_ACTIVATION_PRODUCTION_WELCOME)
    ? templateBody
    : `${TELLOYA_ACTIVATION_PRODUCTION_WELCOME}\n\n${templateBody}`
  return renderTelloyaActivationConfirmation({
    ...fields,
    templateBody: draftedBody,
    lane: "production",
    activationState: "production",
  })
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
