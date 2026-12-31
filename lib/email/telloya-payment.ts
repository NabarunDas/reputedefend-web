/**
 * Branded TELLOYA_PAYMENT_CONFIRMATION layout. The database remains
 * authoritative for queueing, origin checks and stored MIME parts.
 * This composer is the visual source for previews and for newly composed
 * confirmations. It does not send mail or rewrite delivered snapshots.
 */
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export const TELLOYA_PAYMENT_CONFIRMATION_SUBJECT = "Your Telloya payment is confirmed"
export const TELLOYA_PAYMENT_CONFIRMATION_CTA = "Continue your setup"
export const TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF =
  "The receptionist will not start answering calls until service setup and checks are complete."
export const TELLOYA_PAYMENT_CONFIRMATION_OPENING =
  "Thank you for choosing Telloya! Your payment is confirmed. Let's get your receptionist ready for your business."

export const telloyaSetupHomeHrefPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/onboarding\/setup$/
export const telloyaPaymentsHrefPattern = /^https:\/\/[A-Za-z0-9.-]+\/portal\/payments$/

export type TelloyaPaymentConfirmationInput = {
  customerName: string | null
  planLabel: string
  planAmount: string
  totalAmount: string
  receiptRef: string
  setupHref: string
  receiptHref: string
  managedAmount?: string | null
  guardText?: string | null
}

export type TelloyaPaymentConfirmationEmail = {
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

export function composeTelloyaPaymentConfirmationEmail(
  input: TelloyaPaymentConfirmationInput,
): TelloyaPaymentConfirmationEmail | null {
  if (!telloyaSetupHomeHrefPattern.test(input.setupHref)) return null
  if (!telloyaPaymentsHrefPattern.test(input.receiptHref)) return null
  const planLabel = present(input.planLabel)
  const planAmount = present(input.planAmount)
  const totalAmount = present(input.totalAmount)
  const receiptRef = present(input.receiptRef)
  if (!planLabel || !planAmount || !totalAmount || !receiptRef) return null
  const customerName = present(input.customerName)
  const managedAmount = present(input.managedAmount)
  const guardText = present(input.guardText)
  const rendered = renderCustomerEmail({
    title: TELLOYA_PAYMENT_CONFIRMATION_SUBJECT,
    previewText: "Let's get your receptionist ready. Setup and checks still come first.",
    brand: telloyaCustomerEmailBrand({ htmlComment: "TELLOYA_PAYMENT_CONFIRMATION_V1" }),
    blocks: [
      { type: "paragraph", text: customerName ? `Hello ${customerName},` : "Hello," },
      { type: "paragraph", text: TELLOYA_PAYMENT_CONFIRMATION_OPENING },
      {
        type: "summary",
        title: "Payment",
        rows: [
          { label: "Payment received", value: totalAmount, emphasize: true },
          { label: planLabel, value: planAmount },
          ...(managedAmount ? [{ label: "Managed Business Number", value: managedAmount }] : []),
          ...(guardText ? [{ label: "Relaunch Guard", value: guardText }] : []),
          { label: "Receipt reference", value: receiptRef },
        ],
      },
      { type: "paragraph", text: TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF },
      { type: "button", label: TELLOYA_PAYMENT_CONFIRMATION_CTA, url: input.setupHref },
      { type: "button", label: "View your receipt", url: input.receiptHref },
      { type: "paragraph", text: "Kind regards," },
      { type: "paragraph", text: "The Telloya team" },
    ],
  })
  if (!rendered) return null
  return { subject: TELLOYA_PAYMENT_CONFIRMATION_SUBJECT, text: rendered.text, html: rendered.html }
}
