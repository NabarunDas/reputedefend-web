/**
 * Draft-catalogue preview composers for seven Telloya notices.
 *
 * Catalogue rows stay DRAFT until a separate approval. These functions do not
 * queue, send, or create a new dispatch path. Named greetings and consultation
 * dates are synthetic preview-only: the proposed SQL bodies start with
 * "Hello," and have no placeholders. Closing "Telloya" is the catalogue
 * sign-off; branded chrome is preview layout only.
 */
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"
import {
  TELLOYA_SETUP_PRIVACY,
  telloyaSetupCatalogueProposal,
  type TelloyaSetupCatalogueKey,
} from "./telloya-setup-catalogue-proposal"

export { TELLOYA_SETUP_PRIVACY }

export const SETUP_ASSISTANCE_ACK_SUBJECT = telloyaSetupCatalogueProposal("SETUP_ASSISTANCE_ACKNOWLEDGEMENT").proposedSubject
export const SETUP_CONSULTATION_ARRANGED_SUBJECT = telloyaSetupCatalogueProposal("SETUP_CONSULTATION_ARRANGED").proposedSubject
export const SETUP_CONSULTATION_RESCHEDULED_SUBJECT = telloyaSetupCatalogueProposal("SETUP_CONSULTATION_RESCHEDULED").proposedSubject
export const SETUP_CONSULTATION_CANCELLED_SUBJECT = telloyaSetupCatalogueProposal("SETUP_CONSULTATION_CANCELLED").proposedSubject
export const SETUP_PREFERENCES_READY_SUBJECT = telloyaSetupCatalogueProposal("SETUP_PREFERENCES_READY").proposedSubject
export const SETUP_PREFERENCES_CONFIRMED_SUBJECT = telloyaSetupCatalogueProposal("SETUP_PREFERENCES_CONFIRMED").proposedSubject
export const TELLOYA_CONNECTION_READY_SUBJECT = telloyaSetupCatalogueProposal("TELLOYA_CONNECTION_READY").proposedSubject

export const SETUP_ASSISTANCE_ACK_PREVIEW =
  "We'll agree any appointment with you separately. Your receptionist is not answering calls yet."
export const SETUP_CONSULTATION_ARRANGED_PREVIEW =
  "This records the appointment agreed with your setup team. It does not start live answering."
export const SETUP_CONSULTATION_RESCHEDULED_PREVIEW =
  "The previous time no longer applies. Your service has not been activated."
export const SETUP_CONSULTATION_CANCELLED_PREVIEW =
  "Your answers remain saved. This is not a new appointment."
export const SETUP_PREFERENCES_READY_PREVIEW =
  "Confirming your preferences does not take another payment or turn your receptionist on."
export const SETUP_PREFERENCES_CONFIRMED_PREVIEW =
  "Technical setup comes next. Your receptionist isn't operational yet."
export const TELLOYA_CONNECTION_READY_PREVIEW =
  "This update does not turn forwarding or live answering on."

export type TelloyaSetupNoticePreview = {
  subject: string
  text: string
  html: string
  catalogueBody: string
  draftCataloguePreview: true
  syntheticPreviewFields: string[]
}

function present(value: string | null | undefined, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

function catalogueParagraphs(body: string, customerName?: string | null, extraParagraph?: string | null): {
  paragraphs: string[]
  syntheticPreviewFields: string[]
} {
  const syntheticPreviewFields: string[] = []
  let text = body
  const name = present(customerName)
  if (name && text.startsWith("Hello,\n")) {
    text = `Hello ${name},\n${text.slice("Hello,\n".length)}`
    syntheticPreviewFields.push("named greeting")
  }
  const paragraphs = text
    .split(/\n{2,}/)
    .map(part => part.replace(/\s+/g, " ").trim())
    .filter(part => part.length > 0)
  if (extraParagraph) {
    const greetingIndex = paragraphs.findIndex(part => /^hello\b/i.test(part))
    const insertAt = greetingIndex >= 0 ? greetingIndex + 2 : 1
    paragraphs.splice(Math.min(insertAt, paragraphs.length), 0, extraParagraph)
    syntheticPreviewFields.push("consultation details")
  }
  return { paragraphs, syntheticPreviewFields }
}

function composeCatalogue(input: {
  key: TelloyaSetupCatalogueKey
  previewText: string
  customerName?: string | null
  consultationDetails?: string | null
}): TelloyaSetupNoticePreview | null {
  const row = telloyaSetupCatalogueProposal(input.key)
  const extra = present(input.consultationDetails, 400)
  const { paragraphs, syntheticPreviewFields } = catalogueParagraphs(row.proposedBody, input.customerName, extra)
  const rendered = renderCustomerEmail({
    title: row.proposedSubject,
    previewText: input.previewText,
    brand: telloyaCustomerEmailBrand({ htmlComment: `${input.key}_DRAFT_PREVIEW` }),
    blocks: paragraphs.map(text => ({ type: "paragraph" as const, text })),
  })
  if (!rendered) return null
  return {
    subject: row.proposedSubject,
    text: rendered.text,
    html: rendered.html,
    catalogueBody: row.proposedBody,
    draftCataloguePreview: true,
    syntheticPreviewFields,
  }
}

export function composeSetupAssistanceAcknowledgement(input: {
  customerName?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
    previewText: SETUP_ASSISTANCE_ACK_PREVIEW,
    customerName: input.customerName,
  })
}

export function composeSetupConsultationArranged(input: {
  customerName?: string | null
  consultationDetails?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_CONSULTATION_ARRANGED",
    previewText: SETUP_CONSULTATION_ARRANGED_PREVIEW,
    customerName: input.customerName,
    consultationDetails: input.consultationDetails,
  })
}

export function composeSetupConsultationRescheduled(input: {
  customerName?: string | null
  consultationDetails?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_CONSULTATION_RESCHEDULED",
    previewText: SETUP_CONSULTATION_RESCHEDULED_PREVIEW,
    customerName: input.customerName,
    consultationDetails: input.consultationDetails,
  })
}

export function composeSetupConsultationCancelled(input: {
  customerName?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_CONSULTATION_CANCELLED",
    previewText: SETUP_CONSULTATION_CANCELLED_PREVIEW,
    customerName: input.customerName,
  })
}

export function composeSetupPreferencesReady(input: {
  customerName?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_PREFERENCES_READY",
    previewText: SETUP_PREFERENCES_READY_PREVIEW,
    customerName: input.customerName,
  })
}

export function composeSetupPreferencesConfirmed(input: {
  customerName?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "SETUP_PREFERENCES_CONFIRMED",
    previewText: SETUP_PREFERENCES_CONFIRMED_PREVIEW,
    customerName: input.customerName,
  })
}

/** Catalogue sample only. This does not create a send path. */
export function composeTelloyaConnectionReadyPreview(input: {
  customerName?: string | null
}): TelloyaSetupNoticePreview | null {
  return composeCatalogue({
    key: "TELLOYA_CONNECTION_READY",
    previewText: TELLOYA_CONNECTION_READY_PREVIEW,
    customerName: input.customerName,
  })
}
