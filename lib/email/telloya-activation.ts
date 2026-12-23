/**
 * Branded preview of the activation confirmation.
 * Version 1 stays the closed draft. Version 2 is the live-service notice.
 * Templates stay DRAFT until a separate approval. This composer does not send mail.
 */
import { createHash } from "node:crypto"
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export type TelloyaActivationPreviewFields = {
  customerName: string | null
  businessName: string
  locationName: string
  recipient: string
  templateSubject: string
  templateBody: string
  templateVersion: number
}

const CLOSED_SENTENCE = "Live answering stays off."
export const TELLOYA_ACTIVATION_LIVE_SENTENCE =
  "Your Telloya receptionist is now answering calls for this location."

function present(value: string | null | undefined, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

export function renderTelloyaActivationConfirmation(fields: TelloyaActivationPreviewFields): { html: string; text: string; subject: string } | null {
  const businessName = present(fields.businessName)
  const locationName = present(fields.locationName)
  const recipient = present(fields.recipient, 320)
  const templateBody = present(fields.templateBody, 4000)
  const subject = present(fields.templateSubject, 200)
  if (!businessName || !locationName || !recipient || !templateBody || !subject) return null
  const live = templateBody.includes(TELLOYA_ACTIVATION_LIVE_SENTENCE)
  const closed = templateBody.includes("Live answering stays off")
  if (!live && !closed) return null
  const customerName = present(fields.customerName)
  const closing = live ? TELLOYA_ACTIVATION_LIVE_SENTENCE : CLOSED_SENTENCE
  const rendered = renderCustomerEmail({
    title: subject,
    caseRef: null,
    brand: telloyaCustomerEmailBrand({
      htmlComment: "TELLOYA_ACTIVATION_CONFIRMATION",
      extraLegalLines: [closing],
    }),
    blocks: [
      { type: "paragraph", text: customerName ? `Hello ${customerName},` : "Hello," },
      { type: "paragraph", text: `This note is for ${businessName}, ${locationName}.` },
      { type: "paragraph", text: templateBody },
      ...(templateBody.includes(closing) ? [] : [{ type: "paragraph" as const, text: closing }]),
    ],
  })
  if (!rendered) return null
  return { ...rendered, subject }
}

export function telloyaActivationFingerprint(input: {
  templateVersion: number
  subscriptionId: string
  locationId: string
  recipient: string
  html: string
  text: string
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex")
}
