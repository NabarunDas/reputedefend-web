import { legalIdentity } from "../legal"
import { renderCustomerEmail } from "./customer-message"

export const customerInvitationSubject = "Your ProfileRelaunch Customer Portal invitation"

const referencePattern = /^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const originPattern = /^https:\/\/[A-Za-z0-9.-]+$/

export function composeCustomerInvitationEmail(input: {
  origin: string
  reference?: string | null
}): { subject: string; text: string; html: string } | null {
  if (!originPattern.test(input.origin)) return null
  const reference = input.reference?.trim() || ""
  if (reference && !referencePattern.test(reference)) return null
  const rendered = renderCustomerEmail({
    title: "Your Customer Portal invitation",
    previewText: "This invitation does not start a subscription or take a payment.",
    blocks: [
      { type: "paragraph", text: "Telloya — a ProfileRelaunch company has invited you to the Customer Portal." },
      {
        type: "paragraph",
        text: `${legalIdentity.legalName} operates the Customer Portal. This invitation does not start a subscription, take a payment, or activate Telloya or Guard.`,
      },
      { type: "heading", text: "What happens next?" },
      {
        type: "list",
        items: [
          "Open your invitation.",
          "Enter the verification code sent to this email address.",
          "The link expires and works once.",
        ],
      },
      ...(reference ? [{ type: "paragraph" as const, text: `Reference: ${reference}` }] : []),
      { type: "button", label: "Open your invitation", url: `${input.origin}/login/invite/ready`, fullWidth: true },
    ],
  })
  if (!rendered) return null
  return { subject: customerInvitationSubject, text: rendered.text, html: rendered.html }
}
