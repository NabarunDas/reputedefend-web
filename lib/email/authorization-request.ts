import { customerEmailSecurityNote, renderCustomerEmail, trustedActionUrl, type CustomerEmailBlock } from "./customer-message"
import { customerCaseSubject, strictCaseReference } from "./customer-reference"
import { validReplyMailbox } from "./reply-mailbox"

export const agreementRequestButton = "Review service agreement"
export const permissionRequestButton = "Review case-management permission"
export const authorizationPortalSentence = "The signed-in Customer Portal also shows this action. Opening this email does not accept anything."
export const authorizationGoogleSentence = "We never ask for a Google password, one-time code or recovery code. Accepting this request does not grant Google Manager access."
export const authorizationSeparateSentence = "This operational request is separate from the paid-service agreement accepted with the quotation."

export type AuthorizationRequestKind = "SERVICE_AGREEMENT" | "CASE_MANAGEMENT_PERMISSION"

export function renderAuthorizationRequest(input: {
  kind: AuthorizationRequestKind
  caseRef: string
  businessName: string
  locationName?: string | null
  actionUrl: string
  replyTo?: string | null
  expiresLabel: string
}): { subject: string; html: string; text: string } | null {
  const caseRef = input.caseRef.trim()
  const replyTo = validReplyMailbox(input.replyTo)
  const url = input.actionUrl.trim()
  if (!strictCaseReference(caseRef) || !replyTo || !trustedActionUrl(url) || url.includes("#t=")) return null
  if (input.businessName.trim().length < 2 || input.expiresLabel.trim().length < 6) return null
  const agreement = input.kind === "SERVICE_AGREEMENT"
  const subject = customerCaseSubject(agreement ? "Your service agreement is ready" : "Your case-management permission is ready", caseRef)
  const button = agreement ? agreementRequestButton : permissionRequestButton
  const rows = [
    { label: "Case", value: caseRef },
    { label: "Business", value: input.businessName.trim() },
    ...(input.locationName?.trim() ? [{ label: "Location", value: input.locationName.trim() }] : []),
    { label: "Request", value: agreement ? "Operational service agreement" : "Case-management permission" },
    { label: "Secure link expiry", value: input.expiresLabel },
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
    { type: "paragraph", text: "Open the secure link, read the wording, and accept or decline. Acceptance records your decision. It does not take a payment." },
    { type: "button", label: button, url, fullWidth: true },
    { type: "paragraph", text: customerEmailSecurityNote },
  ]
  const rendered = renderCustomerEmail({
    title: agreement ? "Your service agreement" : "Your case-management permission",
    caseRef,
    previewText: agreement
      ? "Review the operational service agreement. This is not a payment request."
      : "Review the case-management permission. This is not Google access.",
    blocks,
  })
  if (!rendered) return null
  return { subject, html: rendered.html, text: rendered.text }
}
