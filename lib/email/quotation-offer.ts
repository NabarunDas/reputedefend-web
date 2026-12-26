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
export const quotationFullTermsSentence =
  "Your full quotation and service agreement are available through the secure link."
export const managedGoogleDecisionSentence = "Google makes the final decision."

const defaultIntroduction = [
  "Hello,",
  `Thank you for contacting ${brandName}. Please review the quotation below for the service we discussed. It describes this service only.`,
]

const managedIncluded = [
  "Evidence assessment.",
  "Authorised case management.",
  "Outcome verification.",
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

function templateBody(template: string): string {
  const markerAt = template.lastIndexOf(`\n\n${quotationWordingMarker}`)
  return (markerAt >= 0 ? template.slice(0, markerAt) : template).trim()
}

function usesStandardTemplate(stored: string, template: string | null | undefined): boolean {
  if (!template) return false
  const storedTrim = stored.trim()
  if (storedTrim === template.trim()) return true
  return storedTrim.includes(templateBody(template))
}

/** Stored lines that are not part of the standard template. Version markers are already omitted. */
export function extraQuotationLines(stored: string[], template: string | null | undefined): string[] {
  if (!template) return stored
  return stored.filter(line => !template.includes(line))
}

function personalisedIntroduction(input: string | null | undefined, resolved: string): boolean {
  const raw = input?.trim() ?? ""
  if (!raw) return false
  return resolved !== defaultIntroduction.join("\n\n")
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
  const guidedRelaunch = standardScopeExclusions("GUIDED_RELAUNCH")
  const guidedReview = standardScopeExclusions("GUIDED_REVIEW")
  const managedReviewTemplate = standardScopeExclusions("MANAGED_REVIEW")
  const managedRelaunchTemplate = standardScopeExclusions("MANAGED_RELAUNCH")
  const taxOk = input.taxBehaviour === "NOT_APPLICABLE" || input.taxBehaviour === "INCLUSIVE"
  const conciseGuidedRelaunch = guidedRelaunch !== null
    && input.serviceName === "Guided Relaunch"
    && input.amountMinor === 9900
    && input.currency === "GBP"
    && input.paymentModel === "UPFRONT"
    && taxOk
    && usesStandardTemplate(input.scope, guidedRelaunch.scope)
    && usesStandardTemplate(input.exclusions, guidedRelaunch.exclusions)
  const conciseGuidedReview = guidedReview !== null
    && input.serviceName === "Guided Review"
    && input.amountMinor === 5900
    && input.currency === "GBP"
    && input.paymentModel === "UPFRONT"
    && taxOk
    && usesStandardTemplate(input.scope, guidedReview.scope)
    && usesStandardTemplate(input.exclusions, guidedReview.exclusions)
  const conciseGuided = conciseGuidedRelaunch || conciseGuidedReview
  const conciseManagedReview = input.serviceName === "Managed Review"
    && input.paymentModel === "SUCCESS_FEE"
  const conciseManagedRelaunch = input.serviceName === "Managed Relaunch"
    && input.paymentModel === "SUCCESS_FEE"
  const conciseManaged = conciseManagedReview || conciseManagedRelaunch
  const extraScope = extraQuotationLines(
    scope,
    conciseManagedReview
      ? managedReviewTemplate?.scope
      : conciseManagedRelaunch
        ? managedRelaunchTemplate?.scope
        : conciseGuidedRelaunch
          ? guidedRelaunch?.scope
          : conciseGuidedReview
            ? guidedReview?.scope
            : null,
  )
  const extraExclusions = extraQuotationLines(
    exclusions,
    conciseManagedReview
      ? managedReviewTemplate?.exclusions
      : conciseManagedRelaunch
        ? managedRelaunchTemplate?.exclusions
        : conciseGuidedRelaunch
          ? guidedRelaunch?.exclusions
          : conciseGuidedReview
            ? guidedReview?.exclusions
            : null,
  )
  const guidedIncluded = conciseGuidedRelaunch
    ? [
      "We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.",
      "You review and submit the prepared materials to Google yourself.",
    ]
    : [
      "We organise your evidence and prepare the materials needed for your Google Business Profile review submission.",
      "You review and submit the prepared materials to Google yourself.",
    ]
  const includedItems = conciseManaged
    ? [...managedIncluded, ...extraScope]
    : conciseGuided
      ? [...guidedIncluded, ...extraScope]
      : scope
  const excludedItems = conciseManaged
    ? [
      conciseManagedReview ? "Guaranteed removal or timescale." : "Guaranteed restoration or timescale.",
      "Ongoing profile and review monitoring.",
      ...extraExclusions,
    ]
    : conciseGuided
      ? [
        "Submitting the prepared work to Google or managing the case with Google on your behalf.",
        "Ongoing profile and review monitoring.",
        "A guaranteed result or processing time; Google makes the final decision.",
        ...extraExclusions,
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
  const customIntro = personalisedIntroduction(input.introduction, introduction)
  const opening = conciseManaged && !customIntro
    ? ["Hello,"]
    : introduction.split(/\n{2,}/)
  const payWhen = conciseManagedReview
    ? "Only after verified successful review removal."
    : "Only after verified successful profile restoration."
  const guidedPayment = conciseGuidedRelaunch
    ? "Payment: The £99 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card."
    : "Payment: The £59 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card."
  const glanceOutcome = conciseManagedReview
    ? "payable only following verified successful removal"
    : "payable only following verified successful restoration"
  const blocks: CustomerEmailBlock[] = conciseManaged
    ? [
      ...opening.map(text => ({ type: "paragraph" as const, text })),
      {
        type: "figures",
        items: [
          { label: "Pay today", value: "£0.00", tone: "pay-today" },
          { label: "Success fee", value: amountLabel, tone: "success-fee" },
        ],
      },
      {
        type: "list",
        title: "Your quotation at a glance",
        items: [
          `Service: ${serviceName}.`,
          "Upfront fee: £0.",
          `Agreed fee ${amountLabel}, ${glanceOutcome}.`,
          "We manage the authorised case work on your behalf.",
          "Google makes the final decision.",
          "No automatic card charge.",
        ],
      },
      { type: "heading", text: "What happens next?" },
      { type: "paragraph", text: "Open the secure link below to review your quotation." },
      { type: "list", title: "What's included", items: includedItems },
      {
        type: "list",
        title: "When you pay",
        items: [
          payWhen,
          "Two verification checks, at least 48 hours apart.",
          "No automatic card charge.",
          "No additional mandatory fees.",
        ],
      },
      { type: "list", title: "What's not included", items: excludedItems },
      { type: "paragraph", text: managedGoogleDecisionSentence },
      { type: "button", label: buttonLabel, url: input.actionUrl, fullWidth: true },
      {
        type: "paragraph",
        text: `Quotation number ${publicRef}. Valid until ${validUntilLabel}. ${quotationFullTermsSentence}`,
      },
      { type: "paragraph", text: quotationLinkExpirySentence },
      { type: "paragraph", text: replyTo ? (caseRef ? quotationReplySentence : "If you have any questions about this quotation, simply reply to this email and keep your quotation reference in the subject.") : quotationWebsiteSentence },
      { type: "paragraph", text: "Kind regards," },
      { type: "paragraph", text: `${brandName} Support Team` },
      { type: "paragraph", text: quotationIndependenceSentence },
    ]
    : [
      ...opening.map(text => ({ type: "paragraph" as const, text })),
      {
        type: "summary",
        title: "Quotation summary",
        rows: [
          { label: "Quotation number", value: publicRef },
          { label: "Service", value: serviceName },
          { label: "Amount", value: amountLabel, emphasize: true },
          ...(conciseGuided ? [] : [{ label: "Payment", value: payment }]),
          { label: "Valid until", value: validUntilLabel },
        ],
      },
      { type: "paragraph" as const, text: quotationNumberLine(publicRef) },
      { type: "paragraph" as const, text: `Service: ${serviceName}` },
      { type: "paragraph" as const, text: conciseGuided
        ? `Amount: ${amountLabel} — inclusive of any applicable taxes.`
        : `Amount: ${amountLabel}` },
      ...(conciseGuided ? [{ type: "paragraph" as const, text: customerPriceBoundary }] : []),
      { type: "paragraph" as const, text: conciseGuided
        ? guidedPayment
        : `Payment: ${payment}` },
      { type: "paragraph" as const, text: `This quotation is valid until ${validUntilLabel}.` },
      { type: "list", title: "Included in this quotation", items: includedItems },
      { type: "list", title: "Not included", items: excludedItems },
      { type: "button", label: buttonLabel, url: input.actionUrl },
      { type: "paragraph", text: quotationLinkExpirySentence },
      { type: "paragraph", text: replyTo ? (caseRef ? quotationReplySentence : "If you have any questions about this quotation, simply reply to this email and keep your quotation reference in the subject.") : quotationWebsiteSentence },
      { type: "paragraph", text: "Kind regards," },
      { type: "paragraph", text: `${brandName} Support Team` },
      { type: "paragraph", text: quotationIndependenceSentence },
    ]
  const rendered = renderCustomerEmail({
    title: conciseManaged ? "Your quotation is ready to review" : "Your quotation",
    headerKicker: conciseManaged ? `Your ${serviceName} quotation` : null,
    blocks,
    caseRef: caseRef || null,
    previewText: conciseManaged
      ? "Pay today £0.00. Review your quotation. Acceptance does not charge a card."
      : "Review and accept this quotation. Acceptance does not charge a card.",
  })
  if (!rendered) return null
  if (rendered.text.includes("#t=") || rendered.html.includes("#t=")) return null
  if (rendered.text.includes(quotationWordingMarker) || rendered.html.includes(quotationWordingMarker)) return null
  if (!rendered.text.includes(customerEmailSecurityNote) || !rendered.html.includes(customerEmailSecurityNote)) return null
  if (!rendered.text.includes(brandSiteUrl)) return null
  if (conciseManaged) {
    if (!rendered.text.includes("Pay today: £0.00") || !rendered.html.includes("Pay today")) return null
    if (!rendered.text.includes(`Success fee: ${amountLabel}`) || !rendered.html.includes(ownPrice)) return null
    if (!rendered.text.includes(publicRef) || !rendered.html.includes(publicRef)) return null
    if (!rendered.text.includes(serviceName) || !rendered.html.includes(serviceName)) return null
    if (!rendered.text.includes(input.currency) || !rendered.html.includes(input.currency)) return null
    if (rendered.text.includes("You authorise us. We manage the case.") || rendered.html.includes("You authorise us. We manage the case.")) return null
  }
  return { subject, html: rendered.html, text: rendered.text, amountLabel, validUntilLabel }
}
