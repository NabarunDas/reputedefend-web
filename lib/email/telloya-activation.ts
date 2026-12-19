/**
 * Branded preview of the draft activation confirmation.
 * The template stays DRAFT until a separate approval. This composer does not send mail.
 */
import { createHash } from "node:crypto"
import { telloyaEmailLogoCid, telloyaEmailLogoDisplay } from "../../apps/telloya/lib/brand"
import { renderCustomerEmail } from "./customer-message"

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
  if (!templateBody.includes("Live answering stays off")) return null
  const customerName = present(fields.customerName)
  const rendered = renderCustomerEmail({
    title: subject,
    caseRef: null,
    brand: {
      name: "Telloya",
      tagline: "AI Receptionist — operated by ProfileRelaunch Ltd",
      siteUrl: "https://telloya.com",
      logoUrl: telloyaEmailLogoCid,
      logoWidth: telloyaEmailLogoDisplay.width,
      logoHeight: telloyaEmailLogoDisplay.height,
      headerTone: "dark",
      colors: {
        forest: "#10261F",
        green: "#0A6E3C",
        paper: "#F7F8F3",
        muted: "#5D6D66",
        mist: "#A8B8B0",
        headerBackground: "#0A6E3C",
        headerForeground: "#FFFFFF",
      },
      legalLines: [
        "Telloya is operated by ProfileRelaunch Ltd.",
        CLOSED_SENTENCE,
      ],
      htmlComment: "TELLOYA_ACTIVATION_CONFIRMATION",
    },
    blocks: [
      { type: "paragraph", text: customerName ? `Hello ${customerName},` : "Hello," },
      { type: "paragraph", text: `This note is for ${businessName}, ${locationName}.` },
      { type: "paragraph", text: templateBody },
      { type: "paragraph", text: CLOSED_SENTENCE },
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
