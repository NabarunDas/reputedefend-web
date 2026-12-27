import { formattedFromAddress } from "@/lib/enquiry-config"
import { brandName } from "@/lib/brand"
import { caseTypeLabel, type CaseType } from "@/lib/cases/domain"
import { caseServiceLabel, type EnquiryInput } from "@/lib/enquiry"
import { customerCaseSubject } from "@/lib/email/customer-reference"
import { renderCustomerEmail, type CustomerEmailBlock } from "@/lib/email/customer-message"
import {
  profilerelaunchCustomerEmailBrand,
  profilerelaunchEmailLogoUrl,
} from "@/lib/email/profilerelaunch-brand"
import { escapeHtml } from "@/lib/enquiry-email"
import type { EnquiryEmailMessage } from "@/lib/enquiry-provider"
import {
  EMAIL_CONFIRM_BODY,
  EMAIL_CONFIRM_BUTTON,
  EMAIL_CONFIRM_HEADING,
  EMAIL_CONFIRM_SAVED,
  usableConfirmationUrl,
} from "@/lib/cases/email-confirmation"

function brandedSubject(rest: string) {
  return `[${brandName}] ${rest}`
}

function compact(value: string) {
  return value.replaceAll(/\s+/g, " ").trim().slice(0, 80)
}

export function caseReceivedCustomerLogoUrl() {
  return profilerelaunchEmailLogoUrl
}

function composeCaseReceivedCustomer(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  confirmationUrl?: string | null,
) {
  const serviceName = caseTypeLabel(caseType)
  const confirmUrl = usableConfirmationUrl(confirmationUrl)
  const greeting = data.fullName.trim() ? `Hello ${data.fullName.trim()},` : "Hello,"
  const intro = `Thank you for telling us about ${data.businessName}. We have received your ${serviceName} assessment and saved the details you shared.`
  const nextBody = confirmUrl
    ? "Our team will review your information and contact you by email if we need anything else."
    : "Our team will review your information and contact you by email if we need anything else. There is nothing further you need to do right now."
  const blocks: CustomerEmailBlock[] = [
    { type: "paragraph", text: greeting },
    { type: "paragraph", text: intro },
    { type: "figures", items: [{ label: "Case reference", value: publicRef }] },
    { type: "paragraph", text: "Please keep this reference. We'll use it in future correspondence about this case." },
  ]
  if (confirmUrl) {
    blocks.push(
      { type: "heading", text: EMAIL_CONFIRM_HEADING },
      { type: "paragraph", text: EMAIL_CONFIRM_BODY },
      { type: "button", label: EMAIL_CONFIRM_BUTTON, url: confirmUrl, fullWidth: true, trust: "confirmation" },
      { type: "paragraph", text: EMAIL_CONFIRM_SAVED },
    )
  }
  blocks.push(
    { type: "heading", text: "What happens next" },
    { type: "paragraph", text: nextBody },
    {
      type: "list",
      title: "Security reminder",
      items: [
        `${brandName} will never ask you for your Google password, one-time password, verification code or security answers.`,
      ],
    },
    {
      type: "paragraph",
      text: "If you need to add something to your case, simply reply to this email and keep your case reference in the subject.",
    },
  )
  return renderCustomerEmail({
    title: `We've received your ${serviceName} assessment`,
    previewText: "Your assessment is saved. We will email you if we need anything else.",
    caseRef: publicRef,
    brand: profilerelaunchCustomerEmailBrand(),
    blocks,
  })
}

export function caseReceivedCustomerSubject(_caseType: CaseType, publicRef: string) {
  return customerCaseSubject("We've received your enquiry", publicRef)
}

export function caseReceivedCustomerText(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  confirmationUrl?: string | null,
) {
  return composeCaseReceivedCustomer(data, caseType, publicRef, confirmationUrl)?.text ?? ""
}

export function caseReceivedCustomerHtml(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  confirmationUrl?: string | null,
) {
  return composeCaseReceivedCustomer(data, caseType, publicRef, confirmationUrl)?.html ?? ""
}

export function buildCaseReceivedCustomerMessage(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  fromEmail: string,
  recipient: string = data.email,
  confirmationUrl?: string | null,
): EnquiryEmailMessage {
  return {
    kind: "customer-ack",
    from: formattedFromAddress(fromEmail),
    to: recipient,
    replyTo: fromEmail,
    subject: caseReceivedCustomerSubject(caseType, publicRef),
    text: caseReceivedCustomerText(data, caseType, publicRef, confirmationUrl),
    html: caseReceivedCustomerHtml(data, caseType, publicRef, confirmationUrl),
  }
}

export function caseReceivedInternalSubject(
  caseType: CaseType,
  publicRef: string,
  businessName: string,
) {
  return brandedSubject(`New ${caseTypeLabel(caseType)} case — ${publicRef} — ${compact(businessName) || "Business"}`)
}

export function caseReceivedInternalText(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  submittedAt: Date,
) {
  const rows: Array<[string, string]> = [
    ["Case reference", publicRef],
    ["Service", caseTypeLabel(caseType)],
    ["Form route", caseServiceLabel(data.service)],
    ["Name", data.fullName],
    ["Email", data.email],
  ]
  if (data.phone) rows.push(["Phone", data.phone])
  rows.push(["Business", data.businessName], ["Country", data.country])
  if (data.websiteUrl) rows.push(["Website", data.websiteUrl])
  if (data.businessProfileUrl) rows.push(["Business Profile URL", data.businessProfileUrl])
  if (data.reviewUrl) rows.push(["Review URL", data.reviewUrl])
  if (data.supportModel === "guided") rows.push(["Preferred support", "Guided — customer submits"])
  else if (data.supportModel === "managed") rows.push(["Preferred support", "Managed — authorised case work"])
  else if (data.supportModel === "unsure") rows.push(["Preferred support", "Not sure yet"])
  rows.push(["Case description", data.details], ["Submitted", submittedAt.toISOString()])
  return rows.map(([label, value]) => `${label}: ${value}`).join("\n\n")
}

export function caseReceivedInternalHtml(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  submittedAt: Date,
) {
  const items = caseReceivedInternalText(data, caseType, publicRef, submittedAt)
    .split("\n\n")
    .map((row) => {
      const index = row.indexOf(": ")
      const label = index === -1 ? "Detail" : row.slice(0, index)
      const value = index === -1 ? row : row.slice(index + 2)
      return `<p><strong>${escapeHtml(label)}</strong><br>${escapeHtml(value).replaceAll("\n", "<br>")}</p>`
    })
    .join("")
  return `<div>${items}</div>`
}

export function buildCaseReceivedInternalMessage(
  data: EnquiryInput,
  caseType: CaseType,
  publicRef: string,
  fromEmail: string,
  toEmail: string,
  extraReplyTo: string | undefined,
  submittedAt: Date,
): EnquiryEmailMessage {
  const replyTo = extraReplyTo && extraReplyTo.toLowerCase() !== data.email.toLowerCase()
    ? [data.email, extraReplyTo]
    : data.email
  return {
    kind: "internal",
    from: formattedFromAddress(fromEmail),
    to: toEmail,
    replyTo,
    subject: caseReceivedInternalSubject(caseType, publicRef, data.businessName),
    text: caseReceivedInternalText(data, caseType, publicRef, submittedAt),
    html: caseReceivedInternalHtml(data, caseType, publicRef, submittedAt),
  }
}
