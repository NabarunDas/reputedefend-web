import { brandName, brandSiteUrl } from "../brand"
import { standardScopeExclusions } from "../commercial/scope-templates"
import { customerPriceBoundary } from "../pricing"
import {
  customerEmailSecurityNote,
  renderCustomerEmail,
  trustedActionUrl,
  type CustomerEmailBlock,
} from "./customer-message"
import { customerCaseSubject, quotationNumberLine, strictCaseReference } from "./customer-reference"
import { validReplyMailbox } from "./reply-mailbox"

export const quotationButtonLabel = "Review and accept quotation"
export const managedQuotationButtonLabel = "Review your quotation"
export const quotationIndependenceSentence = `${brandName} is independent of Google. We do not control Google's systems, decisions or timescales.`
export const quotationLinkExpirySentence = "This secure link expires before that date and no later than seven days after it is sent."
export const quotationReplySentence = "If you have any questions about this quotation, simply reply to this email and keep your case reference in the subject."
export const quotationWebsiteSentence = "If you have a question about this quotation, contact us through the ProfileRelaunch website."
export const quotationWordingMarker = "Standard wording version "
export const publishedCustomerPriceLabels = ["£99.00", "£59.00", "£299.00", "£149.00", "£9.99"] as const

const defaultIntroduction = [
  "Hello,",
  `Thank you for contacting ${brandName}. Please review the quotation below for the service we discussed. It describes this service only.`,
]

export function quoteMoneyLabel(amountMinor: number, currency: string): string | null {
  if (!Number.isInteger(amountMinor) || amountMinor < 0 || amountMinor > 100_000_000) return null
  if (!/^[A-Z]{3}$/.test(currency)) return null
  const pounds = Math.floor(amountMinor / 100)
  const pence = String(amountMinor % 100).padStart(2, "0")
  return `£${pounds}.${pence} ${currency}`
}

export function quoteValidUntilLabel(validUntil: string): string | null {
  const at = Date.parse(validUntil)
  if (!Number.isFinite(at)) return null
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatToParts(new Date(at))
  const day = parts.find(part => part.type === "day")?.value
  const month = parts.find(part => part.type === "month")?.value
  const year = parts.find(part => part.type === "year")?.value
  if (!day || !month || !year) return null
  return `${day} ${month} ${year}`
}

export function quotePaymentLabel(paymentModel: string): string | null {
  if (paymentModel === "UPFRONT") return "Upfront"
  if (paymentModel === "SUCCESS_FEE") return "Success fee"
  if (paymentModel === "RECURRING_MONTHLY") return "Recurring monthly"
  return null
}

function unsafeCopy(value: string): boolean {
  const lower = value.toLowerCase()
  return value.includes("<") || value.includes(">") || value.includes("#t=")
    || lower.includes("http:") || lower.includes("https:") || lower.includes("javascript:")
    || lower.includes("data:") || lower.includes("www.")
}

export function editableQuotationIntroduction(value: string | null | undefined): string | null {
  const source = value?.trim() ? value.trim() : defaultIntroduction.join("\n\n")
  if (source.length < 20 || source.length > 4000 || unsafeCopy(source)) return null
  const paragraphs = source.split(/\n{2,}/).map(item => item.trim()).filter(Boolean)
  if (paragraphs.length === 0 || paragraphs.some(item => item.length > 2000)) return null
  return paragraphs.join("\n\n")
}

function customerLines(value: string): string[] | null {
  const items = value.split("\n").map(item => item.trim()).filter(item => item && !item.startsWith(quotationWordingMarker))
  if (items.length === 0 || items.length > 20) return null
  if (items.some(item => item.length > 2000 || unsafeCopy(item))) return null
  return items
}

export function renderQuotationOffer(input: {
  publicRef: string
  caseRef?: string | null
  serviceName: string
  amountMinor: number
  currency: string
  paymentModel: string
  taxBehaviour?: string
  scope: string
  exclusions: string
  validUntil: string
  actionUrl: string
  replyTo?: string | null
  subject?: string | null
  introduction?: string | null
}): { subject: string; html: string; text: string; amountLabel: string; validUntilLabel: string } | null {
  const publicRef = input.publicRef.trim()
  const serviceName = input.serviceName.trim()
  if (!publicRef || publicRef.length > 40 || unsafeCopy(publicRef)) return null
  if (!serviceName || serviceName.length > 120 || unsafeCopy(serviceName)) return null
  if (!trustedActionUrl(input.actionUrl) || input.actionUrl.includes("#t=")) return null
  const amountLabel = quoteMoneyLabel(input.amountMinor, input.currency)
  const validUntilLabel = quoteValidUntilLabel(input.validUntil)
  const payment = quotePaymentLabel(input.paymentModel)
  const scope = customerLines(input.scope)
  const exclusions = customerLines(input.exclusions)
  const introduction = editableQuotationIntroduction(input.introduction)
  if (!amountLabel || !validUntilLabel || !payment || !scope || !exclusions || !introduction) return null
  // Only shorten the unchanged, approved Guided Relaunch standard wording.
  // Edited quote scopes, other services and frozen contract records are never rewritten.
  const canonical = standardScopeExclusions("GUIDED_RELAUNCH")
  const conciseGuided = canonical !== null
    && input.serviceName === "Guided Relaunch"
    && input.amountMinor === 9900
    && input.currency === "GBP"
    && input.paymentModel === "UPFRONT"
    && (input.taxBehaviour === "NOT_APPLICABLE" || input.taxBehaviour === "INCLUSIVE")
    && input.scope.trim() === canonical.scope
    && input.exclusions.trim() === canonical.exclusions
  const conciseManagedReview = input.serviceName === "Managed Review"
    && input.amountMinor === 14900
    && input.currency === "GBP"
    && input.paymentModel === "SUCCESS_FEE"
  const conciseManagedRelaunch = input.serviceName === "Managed Relaunch"
    && input.amountMinor === 29900
    && input.currency === "GBP"
    && input.paymentModel === "SUCCESS_FEE"
  const conciseManaged = conciseManagedReview || conciseManagedRelaunch
  const includedItems = conciseGuided
    ? [
      "We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.",
      "You review and submit the prepared materials to Google yourself.",
    ]
    : conciseManagedReview
      ? [
        "We prepare and manage your review case.",
        "We carry out authorised case work on your behalf.",
        "We verify the agreed outcome.",
      ]
      : conciseManagedRelaunch
        ? [
          "We prepare and manage your recovery case.",
          "We carry out authorised case work on your behalf.",
          "We verify the agreed restoration outcome.",
        ]
        : scope
  const excludedItems = conciseGuided
    ? [
      "Submitting the prepared work to Google or managing the case with Google on your behalf.",
      "Ongoing profile and review monitoring.",
      "A guaranteed result or processing time; Google makes the final decision.",
    ]
    : conciseManagedReview
      ? [
        "Guaranteed removal — Google makes the final decision.",
        "Guided service or Relaunch Guard monitoring.",
      ]
      : conciseManagedRelaunch
        ? [
          "Guaranteed restoration — Google makes the final decision.",
          "Guided service or Relaunch Guard monitoring.",
        ]
        : exclusions
  const ownPrice = amountLabel.split(" ")[0]
  if (publishedCustomerPriceLabels.some(label => label !== ownPrice && input.scope.includes(label))) return null
  if (publishedCustomerPriceLabels.some(label => label !== ownPrice && input.exclusions.includes(label))) return null
  const replyTo = validReplyMailbox(input.replyTo)
  const caseRef = input.caseRef?.trim() || ""
  if (caseRef && (caseRef.length > 40 || unsafeCopy(caseRef))) return null
  const subject = (input.subject?.trim() || (caseRef
    ? customerCaseSubject("Your quotation is ready", caseRef)
    : `Your quotation is ready — Quotation number ${publicRef}`)).trim()
  if (subject.length > 200 || unsafeCopy(subject)) return null
  if (caseRef && strictCaseReference(caseRef) && !subject.includes(caseRef)) return null
  if (caseRef && !strictCaseReference(caseRef) && !subject.includes(caseRef)) return null
  if (!caseRef && !subject.includes(publicRef)) return null
  const buttonLabel = conciseManaged ? managedQuotationButtonLabel : quotationButtonLabel
  const successOutcome = conciseManagedReview ? "removal" : "restoration"
  const blocks: CustomerEmailBlock[] = [
    ...introduction.split(/\n{2,}/).map(text => ({ type: "paragraph" as const, text })),
    {
      type: "summary",
      title: conciseManaged ? undefined : "Quotation summary",
      rows: conciseManaged
        ? [
          { label: "Quotation", value: publicRef },
          { label: "Amount due today", value: "£0.00", emphasize: true },
          { label: "Success fee", value: amountLabel },
          { label: "Valid until", value: validUntilLabel },
        ]
        : [
          { label: "Quotation number", value: publicRef },
          { label: "Service", value: serviceName },
          { label: "Amount", value: amountLabel, emphasize: true },
          ...(conciseGuided ? [] : [{ label: "Payment", value: payment }]),
          { label: "Valid until", value: validUntilLabel },
        ],
    },
    ...(conciseManaged ? [] : [
      { type: "paragraph" as const, text: quotationNumberLine(publicRef) },
      { type: "paragraph" as const, text: `Service: ${serviceName}` },
      { type: "paragraph" as const, text: conciseGuided
        ? `Amount: ${amountLabel} — inclusive of any applicable taxes.`
        : `Amount: ${amountLabel}` },
      ...(conciseGuided ? [{ type: "paragraph" as const, text: customerPriceBoundary }] : []),
      { type: "paragraph" as const, text: conciseGuided
        ? "Payment: The £99 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card."
        : `Payment: ${payment}` },
      { type: "paragraph" as const, text: `This quotation is valid until ${validUntilLabel}.` },
    ]),
    { type: "list", title: conciseManaged ? "What's included" : "Included in this quotation", items: includedItems },
    ...(conciseManaged
      ? [{
        type: "list" as const,
        title: "When you pay",
        items: [
          "Nothing to pay upfront.",
          `${ownPrice} only after verified successful ${successOutcome}.`,
          "Two verification checks at least 48 hours apart.",
          "No automatic card charge.",
        ],
      }]
      : []),
    { type: "list", title: conciseManaged ? "What's not included" : "Not included", items: excludedItems },
    { type: "button", label: buttonLabel, url: input.actionUrl },
    { type: "paragraph", text: quotationLinkExpirySentence },
    { type: "paragraph", text: replyTo ? (caseRef ? quotationReplySentence : "If you have any questions about this quotation, simply reply to this email and keep your quotation reference in the subject.") : quotationWebsiteSentence },
    { type: "paragraph", text: "Kind regards," },
    { type: "paragraph", text: `${brandName} Support Team` },
    ...(conciseManaged ? [] : [{ type: "paragraph" as const, text: quotationIndependenceSentence }]),
  ]
  const rendered = renderCustomerEmail({
    title: conciseManaged ? "Your quotation is ready" : "Your quotation",
    blocks,
    caseRef: caseRef || null,
    previewText: "Review and accept this quotation. Acceptance does not charge a card.",
  })
  if (!rendered) return null
  if (rendered.text.includes("#t=") || rendered.html.includes("#t=")) return null
  if (rendered.text.includes(quotationWordingMarker) || rendered.html.includes(quotationWordingMarker)) return null
  if (!rendered.text.includes(customerEmailSecurityNote) || !rendered.html.includes(customerEmailSecurityNote)) return null
  if (!rendered.text.includes(brandSiteUrl)) return null
  return { subject, html: rendered.html, text: rendered.text, amountLabel, validUntilLabel }
}
