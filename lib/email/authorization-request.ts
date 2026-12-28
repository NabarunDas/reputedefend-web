import { renderCustomerEmail, trustedCustomerLink, type CustomerEmailBlock } from "./customer-message"
import { customerCaseSubject, strictCaseReference } from "./customer-reference"
import { profilerelaunchCustomerEmailBrand, PROFILERELAUNCH_ISOLATED_EMAIL_NOTICE } from "./profilerelaunch-brand"
import { validReplyMailbox } from "./reply-mailbox"

export const agreementRequestButton = "Review service agreement"
export const permissionRequestButton = "Review case-management permission"
export const authorizationPortalSentence = "The signed-in Customer Portal also shows this action. Opening this email does not accept anything."
export const authorizationGoogleSentence = "We never ask for a Google password, one-time code or recovery code. Accepting this request does not grant Google Manager access."
export const authorizationSeparateSentence = "This operational request is separate from the paid-service agreement accepted with the quotation."

export type AuthorizationRequestKind = "SERVICE_AGREEMENT" | "CASE_MANAGEMENT_PERMISSION"

const CASE_REF = /\b((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})\b/

export function authorizationPortalUrl(origin: string, caseRef: string): string | null {
  const host = origin.trim().replace(/\/$/, "")
  const ref = caseRef.trim()
  if (!host || !strictCaseReference(ref)) return null
  const url = `${host}/portal/cases/${ref}/service`
  return trustedCustomerLink(url) ? url : null
}

export function authorizationExpiresLabel(expiresAt: string): string | null {
  const at = Date.parse(expiresAt)
  if (!Number.isFinite(at)) return null
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(at))
}

export function configuredCustomerPortalOrigin(
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (env.VERCEL_ENV === "production") return "https://customer.profilerelaunch.com"
  const raw = (env.CUSTOMER_ORIGIN || "").trim().replace(/\/$/, "")
  if (!raw || !/^https:\/\/[A-Za-z0-9.-]+$/.test(raw)) return null
  return raw
}

export function authorizationDestinationValid(input: {
  origin: string | null | undefined
  caseRef: string
  subject: string
  bodyText: string
  bodyHtml?: string | null
  configuredOrigin?: string | null
}): boolean {
  const origin = (input.origin || "").trim().replace(/\/$/, "")
  const configured = (input.configuredOrigin || "").trim().replace(/\/$/, "")
  if (configured && origin !== configured) return false
  const portalUrl = authorizationPortalUrl(origin, input.caseRef)
  if (!portalUrl) return false
  const body = `${input.subject}\n${input.bodyText}\n${input.bodyHtml ?? ""}`
  if (body.includes("#t=") || body.includes("/action/")) return false
  if (!body.includes(portalUrl)) return false
  if (!input.subject.includes(input.caseRef) || !input.bodyText.includes(input.caseRef)) return false
  return true
}

export function isAuthorizationCaseUpdate(subject: string, body: string): boolean {
  return /operational service agreement|case-management permission/i.test(`${subject}\n${body}`)
}

export function authorizationRequestKindFromBody(body: string): AuthorizationRequestKind {
  return /case-management permission/i.test(body) ? "CASE_MANAGEMENT_PERMISSION" : "SERVICE_AGREEMENT"
}

export function caseRefFromAuthorizationCopy(text: string): string | null {
  const match = text.match(CASE_REF)
  return match?.[1] ?? null
}

export function authorizationCaseUpdateFields(kind: AuthorizationRequestKind, caseRef: string, origin?: string | null) {
  const portal = origin ? authorizationPortalUrl(origin, caseRef) : null
  const nextStep = portal
    ? `Open your signed-in Customer Portal and review the request: ${portal}`
    : `Open Service and permissions for case ${caseRef} in your signed-in Customer Portal.`
  if (kind === "CASE_MANAGEMENT_PERMISSION") {
    return {
      fact: `We have issued a case-management permission for case ${caseRef}.`,
      effect: "This permission is separate from the quotation. Accepting it does not grant Google access or take a payment.",
      nextStep,
    }
  }
  return {
    fact: `We have issued an operational service agreement for case ${caseRef}.`,
    effect: "This is separate from the paid-service agreement accepted with the quotation. Work does not start until you accept it.",
    nextStep,
  }
}

export function renderAuthorizationRequest(input: {
  kind: AuthorizationRequestKind
  caseRef: string
  businessName: string
  locationName?: string | null
  portalUrl: string
  replyTo?: string | null
  expiresLabel: string
  /** Isolated DEV fixture mail only. Production templates must omit this. */
  isolated?: boolean
}): { subject: string; html: string; text: string } | null {
  const caseRef = input.caseRef.trim()
  const replyTo = validReplyMailbox(input.replyTo)
  const url = input.portalUrl.trim()
  if (!strictCaseReference(caseRef) || !replyTo || !trustedCustomerLink(url) || url.includes("#t=") || url.includes("/action/")) return null
  if (input.businessName.trim().length < 2 || input.expiresLabel.trim().length < 6) return null
  const agreement = input.kind === "SERVICE_AGREEMENT"
  const subject = customerCaseSubject(agreement ? "Your service agreement is ready" : "Your case-management permission is ready", caseRef)
  const button = agreement ? agreementRequestButton : permissionRequestButton
  const rows = [
    { label: "Case", value: caseRef },
    { label: "Business", value: input.businessName.trim() },
    ...(input.locationName?.trim() ? [{ label: "Location", value: input.locationName.trim() }] : []),
    { label: "Request", value: agreement ? "Operational service agreement" : "Case-management permission" },
    { label: "Review by", value: input.expiresLabel },
  ]
  const blocks: CustomerEmailBlock[] = [
    { type: "paragraph", text: "Hello," },
    {
      type: "paragraph",
      text: agreement
        ? "Please review and accept the operational service agreement for this case."
        : "Please review and accept the case-management permission for this case.",
    },
    { type: "summary", title: "What this is", rows },
    {
      type: "list",
      title: "What you need to know",
      items: [
        authorizationSeparateSentence,
        authorizationGoogleSentence,
        authorizationPortalSentence,
      ],
    },
    { type: "heading", text: "What you need to do" },
    { type: "paragraph", text: "Open the signed-in Customer Portal, read the wording, and accept or decline. Acceptance records your decision. It does not take a payment." },
    { type: "button", label: button, url, fullWidth: true },
  ]
  const rendered = renderCustomerEmail({
    title: agreement ? "Your service agreement" : "Your case-management permission",
    caseRef,
    previewText: agreement
      ? "Review the operational service agreement. This is not a payment request."
      : "Review the case-management permission. This is not Google access.",
    brand: profilerelaunchCustomerEmailBrand(
      input.isolated === true
        ? { isolatedNotice: PROFILERELAUNCH_ISOLATED_EMAIL_NOTICE }
        : {},
    ),
    blocks,
  })
  if (!rendered) return null
  return { subject, html: rendered.html, text: rendered.text }
}

export function brandAuthorizationCaseUpdate(input: {
  subject: string
  bodyText: string
  origin: string
  replyTo: string | null
  expiresLabel?: string
  businessName?: string
  isolated?: boolean
}): { subject: string; html: string; text: string } | null {
  if (!isAuthorizationCaseUpdate(input.subject, input.bodyText)) return null
  const caseRef = caseRefFromAuthorizationCopy(`${input.subject}\n${input.bodyText}`)
  if (!caseRef) return null
  const portalUrl = authorizationPortalUrl(input.origin, caseRef)
  if (!portalUrl) return null
  return renderAuthorizationRequest({
    kind: authorizationRequestKindFromBody(input.bodyText),
    caseRef,
    businessName: input.businessName?.trim() || "the named business",
    portalUrl,
    replyTo: input.replyTo,
    expiresLabel: input.expiresLabel?.trim() || "the date shown in your Customer Portal",
    isolated: input.isolated === true,
  })
}
