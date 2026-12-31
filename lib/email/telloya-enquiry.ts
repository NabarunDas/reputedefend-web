/**
 * Telloya captured-enquiry email. Templates stay DRAFT until separate approval.
 * This composer is the layout source for visual samples and for a later
 * approved queue path. It does not send mail.
 */
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export const TELLOYA_ENQUIRY_COMPOSER_CONTRACT_V1 = "TELLOYA_ENQUIRY_COMPOSER_CONTRACT_V1"

export const telloyaEnquiryHrefPattern =
  /^https:\/\/[A-Za-z0-9.-]+\/portal\/telloya\/enquiries\/te-[0-9a-f]{64}$/

export type TelloyaEnquiryEmailInput = {
  customerName?: string | null
  businessName: string
  locationName: string | null
  callTimeLabel: string
  callerName: string | null
  callbackNumber: string | null
  serviceRequested: string | null
  jobLocation: string | null
  callbackWindow: string | null
  urgency?: string | null
  summary: string
  followUpRequested: boolean | null
  incomplete: boolean
  enquiryHref: string
  additionalAnswers?: { label: string; value: string }[]
}

export type TelloyaEnquiryEmail = {
  subject: string
  text: string
  html: string
}

function telloyaBrand() {
  return telloyaCustomerEmailBrand({ htmlComment: TELLOYA_ENQUIRY_COMPOSER_CONTRACT_V1 })
}

function captured(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed === "Not captured" || trimmed === "Awaiting analysis.") return null
  return trimmed
}

export function telloyaEnquiryPlaceLine(businessName: string, locationName: string | null): string {
  const business = businessName.trim()
  const location = locationName?.trim() ?? ""
  if (!location || business.toLowerCase() === location.toLowerCase()) {
    return `We've captured a new telephone enquiry for ${business}.`
  }
  if (location.toLowerCase().includes(business.toLowerCase())) {
    return `We've captured a new telephone enquiry for ${location}.`
  }
  if (business.toLowerCase().includes(location.toLowerCase())) {
    return `We've captured a new telephone enquiry for ${business}.`
  }
  return `We've captured a new telephone enquiry for ${business} (${location}).`
}

function additionalRows(answers: { label: string; value: string }[] | undefined): { label: string; value: string }[] {
  if (!Array.isArray(answers)) return []
  return answers.flatMap(answer => {
    const label = captured(answer.label)
    const value = captured(answer.value)
    if (!label || !value) return []
    return [{ label, value }]
  })
}

export function composeTelloyaEnquiryEmail(input: TelloyaEnquiryEmailInput): TelloyaEnquiryEmail | null {
  if (!telloyaEnquiryHrefPattern.test(input.enquiryHref)) return null
  const businessName = captured(input.businessName)
  if (!businessName) return null
  const subject = `New Telloya enquiry — ${businessName}`
  const customerName = captured(input.customerName)
  const location = captured(input.locationName)
  const extra = additionalRows(input.additionalAnswers)
  const urgency = captured(input.urgency)
    ?? extra.find(row => /urgenc/i.test(row.label))?.value
    ?? null
  const summary = captured(input.summary)
  const rows = [
    captured(input.callTimeLabel) ? { label: "Call time", value: captured(input.callTimeLabel)! } : null,
    captured(input.callerName) ? { label: "Caller", value: captured(input.callerName)! } : null,
    captured(input.callbackNumber) ? { label: "Callback number", value: captured(input.callbackNumber)! } : null,
    captured(input.serviceRequested) ? { label: "Requested service", value: captured(input.serviceRequested)! } : null,
    captured(input.jobLocation) ? { label: "Location", value: captured(input.jobLocation)! } : null,
    captured(input.callbackWindow) ? { label: "Callback preference", value: captured(input.callbackWindow)! } : null,
    urgency ? { label: "Urgency", value: urgency } : null,
    input.followUpRequested === true
      ? { label: "Follow-up", value: "Follow-up requested." }
      : input.followUpRequested === false
        ? { label: "Follow-up", value: "Follow-up not requested." }
        : null,
    input.incomplete ? { label: "Capture", value: "Some details were incomplete." } : null,
    ...extra.filter(row => !urgency || !/urgenc/i.test(row.label)),
  ].filter((row): row is { label: string; value: string } => row != null)
  const rendered = renderCustomerEmail({
    title: subject,
    previewText: "Open this enquiry in your Telloya workspace. This is not an appointment.",
    brand: telloyaBrand(),
    blocks: [
      { type: "paragraph", text: customerName ? `Hello ${customerName},` : "Hello," },
      {
        type: "paragraph",
        text: telloyaEnquiryPlaceLine(businessName, location),
      },
      ...(rows.length > 0 ? [{ type: "summary" as const, title: "Enquiry", rows }] : []),
      ...(summary ? [{ type: "preformatted" as const, title: "Call summary", text: summary }] : []),
      {
        type: "paragraph",
        text: "This message does not mean an appointment was booked. A transcript and recording are not included.",
      },
      { type: "button", label: "View this enquiry", url: input.enquiryHref },
    ],
  })
  if (!rendered) return null
  return { subject, text: rendered.text, html: rendered.html }
}
