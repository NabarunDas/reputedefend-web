/**
 * Telloya enquiry email content
 * Extends existing enquiry email infrastructure with Telloya-specific templates
 */

import { countryLabel } from "@shared/countries"
import { renderCustomerEmail } from "@shared/email/customer-message"
import { TELLOYA_SENDER_DISPLAY_NAME, telloyaCustomerEmailBrand } from "@shared/email/telloya-brand"
import { escapeHtml } from "@shared/enquiry-email"

const FIRST_NAME = /^[A-Za-z][A-Za-z'-]{1,39}$/

/** First token of a personal name when it is a plausible given name. */
export function telloyaGreetingName(fullName: string | undefined | null): string | null {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? ""
  return FIRST_NAME.test(first) ? first : null
}

export function telloyaCustomerGreeting(fullName?: string | null): string {
  const name = telloyaGreetingName(fullName)
  return name ? `Hello ${name},` : "Hello,"
}

/** Display name Telloya, same verified mailbox. Do not use for ProfileRelaunch mail. */
export function telloyaCustomerFromAddress(fromEmail: string): string {
  const mailbox = fromEmail.includes("<")
    ? fromEmail.replace(/^[\s\S]*<([^>]+)>[\s\S]*$/, "$1").trim()
    : fromEmail.trim()
  return `${TELLOYA_SENDER_DISPLAY_NAME} <${mailbox || fromEmail.trim()}>`
}

function telloyaAcknowledgementBrand() {
  return telloyaCustomerEmailBrand({ referenceLabel: "Your reference" })
}

export function telloyaCustomerAcknowledgementSubject(ref: string, requestIntent?: string) {
  return isPersonalisedDemo(requestIntent)
    ? `Thanks for requesting your Telloya demo — ${ref}`
    : `Thanks for getting in touch with Telloya — ${ref}`
}

function isPersonalisedDemo(requestIntent: string | undefined) {
  return requestIntent === "personalised-demo"
}

/** Internal operational notification only. Do not reuse as customer-facing copy. */
const personalisedDemoBoundary = "Requesting a demonstration does not confirm an appointment."
const customerDemoBoundary = "Your appointment will be agreed with you separately."

export function telloyaCustomerAcknowledgement(ref: string, requestIntent?: string, customerName?: string | null) {
  const personalisedDemo = isPersonalisedDemo(requestIntent)
  const greeting = telloyaCustomerGreeting(customerName)
  return renderCustomerEmail({
    title: personalisedDemo ? "Let's bring your AI receptionist to life" : "Great to hear from you",
    previewText: personalisedDemo
      ? "We'll review your requirements and arrange a suitable time with you."
      : "We'll review your requirements and get in touch to discuss the next steps.",
    blocks: personalisedDemo
      ? [
          { type: "paragraph", text: greeting },
          {
            type: "paragraph",
            text: "Thank you for your interest in Telloya! We're delighted you're exploring how an AI receptionist could work for your business.",
          },
          {
            type: "paragraph",
            text: "We'll review your requirements and get in touch to arrange a suitable time for your personalised demonstration, tailored to your business.",
          },
          {
            type: "paragraph",
            text: "There's no commitment at this stage, and we'll agree a time with you first.",
          },
          { type: "paragraph", text: customerDemoBoundary },
          { type: "paragraph", text: "Warm regards," },
          { type: "paragraph", text: "The Telloya team" },
        ]
      : [
          { type: "paragraph", text: greeting },
          {
            type: "paragraph",
            text: "Thank you for your interest in Telloya. We'd love to help you find the right AI receptionist for your business.",
          },
          {
            type: "paragraph",
            text: "We'll review the details you've shared and get in touch to discuss the next steps.",
          },
          { type: "paragraph", text: "Warm regards," },
          { type: "paragraph", text: "The Telloya team" },
        ],
    caseRef: ref,
    brand: telloyaAcknowledgementBrand(),
  })
}

export function telloyaCustomerAcknowledgementText(ref: string, requestIntent?: string, customerName?: string | null) {
  return telloyaCustomerAcknowledgement(ref, requestIntent, customerName)?.text ?? ""
}

export function telloyaCustomerAcknowledgementHtml(ref: string, requestIntent?: string, customerName?: string | null) {
  return telloyaCustomerAcknowledgement(ref, requestIntent, customerName)?.html ?? ""
}

interface TelloyaEnquiryData {
  fullName: string
  email: string
  phone: string
  businessName: string
  country: string
  trade: string
  locations?: string
  websiteUrl?: string
  product: string
  planTier?: string
  guardInterested?: boolean
  guardLocationCount?: number
  customMonthlyMinutes?: number
  customMonthlyCalls?: number
  customPhoneNumbers?: number
  customLocations?: number
  customLanguages?: string
  customRequirements?: string
  voicePreference?: string
  voiceAccent?: string
  primaryLanguage?: string
  speakingStyle?: string
  additionalLanguages?: string
  overageInterested?: boolean
  overageMonthlyCapGbp?: number
  connectionPreference?: string
  forwardingSupport?: string
  missedCallProblem?: string
  phoneSetup?: string
  contactPreference?: string
  receptionistQuestions?: string
  requestIntent?: string
}

export function telloyaInternalNotificationSubject(data: TelloyaEnquiryData, ref: string) {
  const business = data.businessName.replaceAll(/\s+/g, " ").trim().slice(0, 80) || "Business"
  const product = data.product === "complete" ? "Complete" : "Telloya"
  return `[Telloya] New ${product} enquiry (${ref}) — ${business}`
}

function productLabel(product: string): string {
  if (product === "telloya") return "Telloya (AI Receptionist)"
  if (product === "complete") return "Complete (Full Service Package)"
  return "Not specified"
}

function planTierLabel(tier: string | undefined): string {
  if (!tier) return "Not selected"
  if (tier === "basic") return "Basic (£49/month, 120 minutes)"
  if (tier === "growth") return "Growth (£79/month, 300 minutes)"
  if (tier === "pro") return "Pro (£120/month, 500 minutes)"
  if (tier === "custom") return "Custom (quotation required)"
  return tier
}

function voicePreferenceLabel(value: string | undefined): string {
  if (value === "female") return "Female"
  if (value === "male") return "Male"
  if (value === "no-preference") return "No preference"
  return value ?? ""
}

function speakingStyleLabel(value: string | undefined): string {
  if (value === "friendly") return "Friendly"
  if (value === "professional") return "Professional"
  if (value === "calm") return "Calm"
  if (value === "no-preference") return "No preference"
  return value ?? ""
}

const planConsultation = "Not selected — consultation required"
const planConsultationNextAction = "Contact the customer to discuss requirements and recommend a suitable Telloya plan."

type NotificationRow = { label: string; value: string }

function connectionRows(data: TelloyaEnquiryData): NotificationRow[] {
  const rows: NotificationRow[] = []
  if (data.connectionPreference === "managed") {
    rows.push({ label: "Connection preference", value: "Dedicated business number (Managed Business Number). Customer interest only. This is not a charge and it is not an approved offer." })
  } else if (data.connectionPreference === "existing") {
    rows.push({ label: "Connection preference", value: "Keep existing telephone number with call forwarding. Included in the standard plan." })
  } else if (data.connectionPreference === "unsure") {
    rows.push({ label: "Connection preference", value: "Not sure — help the customer choose." })
  }
  if (data.forwardingSupport === "no") {
    rows.push({ label: "Forwarding support", value: "No, or the customer has experienced problems. Managed Business Number may be a suitable alternative. Do not select the paid add-on automatically." })
  } else if (data.forwardingSupport === "yes") {
    rows.push({ label: "Forwarding support", value: "Yes." })
  } else if (data.forwardingSupport === "unsure") {
    rows.push({ label: "Forwarding support", value: "Not sure." })
  }
  return rows
}

function planInterestRows(data: TelloyaEnquiryData): NotificationRow[] {
  const rows: NotificationRow[] = [
    { label: "Product Interest", value: productLabel(data.product) },
  ]
  if (isPersonalisedDemo(data.requestIntent)) {
    rows.push({ label: "Request", value: `Personalised live demonstration. The team reviews the requirements, arranges a time and provides the demonstration telephone number. ${personalisedDemoBoundary}` })
  }
  if (data.planTier) {
    rows.push({ label: "Selected Plan", value: `${planTierLabel(data.planTier)}. Customer interest only. This is not an approved offer.` })
  } else {
    rows.push({ label: "Plan selection", value: planConsultation })
    rows.push({ label: "Next action", value: planConsultationNextAction })
  }
  if (data.guardInterested) {
    const locations = data.guardLocationCount ? ` (${data.guardLocationCount} locations)` : ""
    rows.push({ label: "Relaunch Guard", value: `Interested${locations}. This is not a Guard purchase and it is not the Complete bundle.` })
  }
  if (data.planTier === "custom") {
    const customParts: string[] = []
    if (data.customMonthlyMinutes) customParts.push(`Monthly minutes: ${data.customMonthlyMinutes}`)
    if (data.customMonthlyCalls) customParts.push(`Monthly calls: ${data.customMonthlyCalls}`)
    if (data.customPhoneNumbers) customParts.push(`Phone numbers: ${data.customPhoneNumbers}`)
    if (data.customLocations) customParts.push(`Locations: ${data.customLocations}`)
    if (data.customLanguages) customParts.push(`Languages: ${data.customLanguages}`)
    if (data.customRequirements) customParts.push(`Additional requirements:\n${data.customRequirements}`)
    if (customParts.length) rows.push({ label: "Custom Plan Requirements", value: customParts.join("\n") })
  }
  if (data.overageInterested) {
    const cap = data.overageMonthlyCapGbp ? ` (cap: £${data.overageMonthlyCapGbp}/month)` : ""
    rows.push({ label: "Additional Minutes Interest", value: `Interested in additional minutes${cap}. This proposed cap does not authorise overage billing.` })
  }
  return rows
}

function contactRows(data: TelloyaEnquiryData): NotificationRow[] {
  return [
    { label: "Name", value: data.fullName },
    { label: "Email", value: data.email },
    { label: "Phone", value: data.phone },
  ]
}

function businessRows(data: TelloyaEnquiryData): NotificationRow[] {
  const rows: NotificationRow[] = [
    { label: "Business", value: data.businessName },
    { label: "Trade", value: data.trade },
    { label: "Country", value: countryLabel(data.country) || data.country },
  ]
  if (data.locations) rows.push({ label: "Locations", value: data.locations })
  if (data.websiteUrl) rows.push({ label: "Website", value: data.websiteUrl })
  return rows
}

function demonstrationRows(data: TelloyaEnquiryData): NotificationRow[] {
  const rows: NotificationRow[] = []
  if (data.voicePreference || data.voiceAccent || data.primaryLanguage || data.speakingStyle || data.additionalLanguages) {
    const voiceParts: string[] = []
    if (data.voicePreference) voiceParts.push(`Voice preference: ${voicePreferenceLabel(data.voicePreference)}`)
    if (data.voiceAccent) voiceParts.push(`Accent: ${data.voiceAccent}`)
    if (data.primaryLanguage) voiceParts.push(`Primary language: ${data.primaryLanguage}`)
    if (data.speakingStyle) voiceParts.push(`Speaking style: ${speakingStyleLabel(data.speakingStyle)}`)
    if (data.additionalLanguages) voiceParts.push(`Additional languages: ${data.additionalLanguages}`)
    rows.push({ label: "Voice & Language Preferences", value: voiceParts.join("\n") })
  }
  if (data.missedCallProblem) rows.push({ label: "Missed Call Requirements", value: data.missedCallProblem })
  if (data.phoneSetup) rows.push({ label: "Phone Setup", value: data.phoneSetup })
  if (data.contactPreference) rows.push({ label: "Contact Preference", value: data.contactPreference })
  if (data.receptionistQuestions) {
    rows.push({
      label: "Receptionist questions",
      value: `${data.receptionistQuestions}\nThis does not book a demonstration or provision an agent.`,
    })
  }
  return rows
}

function appendTextSection(lines: string[], title: string, rows: NotificationRow[]) {
  if (rows.length === 0) return
  lines.push(title)
  for (const row of rows) {
    const value = row.value.includes("\n") ? `${row.label}:\n${row.value}` : `${row.label}: ${row.value}`
    lines.push(value)
  }
  lines.push("")
}

export function telloyaInternalNotificationText(data: TelloyaEnquiryData, ref: string, submittedAt: Date) {
  const lines: string[] = [
    `Enquiry Reference: ${ref}`,
    "Source: Telloya Marketing",
    "",
  ]
  appendTextSection(lines, "Contact details", contactRows(data))
  appendTextSection(lines, "Business information", businessRows(data))
  appendTextSection(lines, "Plan interest", planInterestRows(data))
  appendTextSection(lines, "Connection preference", connectionRows(data))
  appendTextSection(lines, "Demonstration requirements", demonstrationRows(data))
  lines.push(`Submitted: ${submittedAt.toISOString()}`)
  return lines.join("\n").replace(/\n{3,}/g, "\n\n")
}

function htmlSection(title: string, rows: NotificationRow[]): string {
  if (rows.length === 0) return ""
  const items = rows
    .map((row) => `<p style="margin:0 0 12px 0;"><strong>${escapeHtml(row.label)}</strong><br>${escapeHtml(row.value).replaceAll("\n", "<br>")}</p>`)
    .join("")
  return `<h2 style="margin:20px 0 8px 0;font-size:16px;line-height:1.4;">${escapeHtml(title)}</h2>${items}`
}

export function telloyaInternalNotificationHtml(data: TelloyaEnquiryData, ref: string, submittedAt: Date) {
  const header = `<p style="margin:0 0 12px 0;"><strong>Enquiry Reference</strong><br>${escapeHtml(ref)}</p><p style="margin:0 0 12px 0;"><strong>Source</strong><br>Telloya Marketing</p>`
  const submitted = `<p style="margin:20px 0 0 0;"><strong>Submitted</strong><br>${escapeHtml(submittedAt.toISOString())}</p>`
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;max-width:640px;">${header}${htmlSection("Contact details", contactRows(data))}${htmlSection("Business information", businessRows(data))}${htmlSection("Plan interest", planInterestRows(data))}${htmlSection("Connection preference", connectionRows(data))}${htmlSection("Demonstration requirements", demonstrationRows(data))}${submitted}</div>`
}
