/**
 * Branded SETUP_RECEPTIONIST_REVIEW notice. The template stays approved in
 * catalogue; this composer is the layout source for newly queued develop
 * notices. It does not send mail or rewrite already-sent snapshots.
 */
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export const TELLOYA_RECEPTIONIST_REVIEW_SUBJECT = "Your Telloya receptionist is ready for your review"
export const TELLOYA_RECEPTIONIST_REVIEW_CTA = "Review your receptionist"
export const TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF =
  "Your telephone service is not live yet. Reviewing this receptionist does not turn answering on."

export const telloyaReceptionistReviewHrefPattern =
  /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/setup\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/receptionist$/

export type TelloyaReceptionistReviewEmailInput = {
  customerName: string | null
  businessName: string
  locationName: string | null
  reviewHref: string
}

export type TelloyaReceptionistReviewEmail = {
  subject: string
  text: string
  html: string
}

function present(value: string | null | undefined, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

function telloyaBrand() {
  return telloyaCustomerEmailBrand({
    htmlComment: "TELLOYA_RECEPTIONIST_REVIEW",
  })
}

function telloyaReviewPlace(businessName: string, locationName: string | null): string {
  if (!locationName) return businessName
  if (locationName.trim().toLowerCase() === businessName.trim().toLowerCase()) return businessName
  return `${businessName} (${locationName})`
}

export function composeTelloyaReceptionistReviewEmail(
  input: TelloyaReceptionistReviewEmailInput,
): TelloyaReceptionistReviewEmail | null {
  if (!telloyaReceptionistReviewHrefPattern.test(input.reviewHref)) return null
  const businessName = present(input.businessName)
  if (!businessName) return null
  const customerName = present(input.customerName)
  const locationName = present(input.locationName)
  const place = telloyaReviewPlace(businessName, locationName)
  const rendered = renderCustomerEmail({
    title: TELLOYA_RECEPTIONIST_REVIEW_SUBJECT,
    previewText: "Review your receptionist in Setup Centre. Live answering stays off.",
    brand: telloyaBrand(),
    blocks: [
      { type: "paragraph", text: customerName ? `Hello ${customerName},` : "Hello," },
      {
        type: "paragraph",
        text: `Your Telloya receptionist for ${place} is ready for your review! Take a look in Setup Centre and check that it reflects the way your business works.`,
      },
      { type: "paragraph", text: TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF },
      { type: "button", label: TELLOYA_RECEPTIONIST_REVIEW_CTA, url: input.reviewHref },
      { type: "paragraph", text: "Kind regards," },
      { type: "paragraph", text: "The Telloya team" },
    ],
  })
  if (!rendered) return null
  return { subject: TELLOYA_RECEPTIONIST_REVIEW_SUBJECT, text: rendered.text, html: rendered.html }
}
