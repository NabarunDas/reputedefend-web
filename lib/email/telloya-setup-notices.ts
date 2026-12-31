/**
 * Preview composers for Telloya setup catalogue notices.
 *
 * Catalogue rows stay DRAFT until a separate approval. These functions do not
 * queue, send, or create a new dispatch path. They keep HTML and plain text in
 * lockstep with inventory preview copy.
 */
import { renderCustomerEmail } from "./customer-message"
import { telloyaCustomerEmailBrand } from "./telloya-brand"

export const TELLOYA_SETUP_PRIVACY =
  "Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice."

const SIGN_OFF_LEAD = "Kind regards,"
const SIGN_OFF_TEAM = "The Telloya team"

export const SETUP_ASSISTANCE_ACK_SUBJECT = "We've received your Telloya setup request"
export const SETUP_CONSULTATION_ARRANGED_SUBJECT = "Your Telloya setup consultation is arranged"
export const SETUP_CONSULTATION_RESCHEDULED_SUBJECT = "Your Telloya setup consultation has been rescheduled"
export const SETUP_CONSULTATION_CANCELLED_SUBJECT = "Your Telloya setup consultation has been cancelled"
export const SETUP_PREFERENCES_READY_SUBJECT = "Your Telloya business preferences are ready to review"
export const SETUP_PREFERENCES_CONFIRMED_SUBJECT = "Your Telloya business preferences are confirmed"
export const TELLOYA_CONNECTION_READY_SUBJECT = "Your Telloya connection is ready to review"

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

function present(value: string | null | undefined, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

function greeting(customerName?: string | null): string {
  const name = present(customerName)
  return name ? `Hello ${name},` : "Hello,"
}

function brand(htmlComment: string) {
  return telloyaCustomerEmailBrand({ htmlComment })
}

function compose(input: {
  title: string
  previewText: string
  subject: string
  htmlComment: string
  paragraphs: string[]
}): { subject: string; text: string; html: string } | null {
  const rendered = renderCustomerEmail({
    title: input.title,
    previewText: input.previewText,
    brand: brand(input.htmlComment),
    blocks: [
      ...input.paragraphs.map(text => ({ type: "paragraph" as const, text })),
      { type: "paragraph", text: SIGN_OFF_LEAD },
      { type: "paragraph", text: SIGN_OFF_TEAM },
    ],
  })
  if (!rendered) return null
  return { subject: input.subject, text: rendered.text, html: rendered.html }
}

export function composeSetupAssistanceAcknowledgement(input: {
  customerName?: string | null
}): { subject: string; text: string; html: string } | null {
  return compose({
    title: SETUP_ASSISTANCE_ACK_SUBJECT,
    previewText: SETUP_ASSISTANCE_ACK_PREVIEW,
    subject: SETUP_ASSISTANCE_ACK_SUBJECT,
    htmlComment: "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
    paragraphs: [
      greeting(input.customerName),
      "Thanks for asking for help with your setup. We're happy to help.",
      "Our setup team will review your details and get in touch using the information you provided.",
      "We'll agree any appointment with you separately; your receptionist is not answering calls yet.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

export function composeSetupConsultationArranged(input: {
  customerName?: string | null
  consultationDetails?: string | null
}): { subject: string; text: string; html: string } | null {
  const details = present(input.consultationDetails, 400)
  return compose({
    title: SETUP_CONSULTATION_ARRANGED_SUBJECT,
    previewText: SETUP_CONSULTATION_ARRANGED_PREVIEW,
    subject: SETUP_CONSULTATION_ARRANGED_SUBJECT,
    htmlComment: "SETUP_CONSULTATION_ARRANGED",
    paragraphs: [
      greeting(input.customerName),
      "We're looking forward to helping you set up your Telloya receptionist.",
      "Your consultation is arranged for the time and method agreed with your setup team.",
      ...(details ? [details] : []),
      "You'll find the details in Setup Centre. This does not take a payment or activate your service.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

export function composeSetupConsultationRescheduled(input: {
  customerName?: string | null
  consultationDetails?: string | null
}): { subject: string; text: string; html: string } | null {
  const details = present(input.consultationDetails, 400)
  return compose({
    title: SETUP_CONSULTATION_RESCHEDULED_SUBJECT,
    previewText: SETUP_CONSULTATION_RESCHEDULED_PREVIEW,
    subject: SETUP_CONSULTATION_RESCHEDULED_SUBJECT,
    htmlComment: "SETUP_CONSULTATION_RESCHEDULED",
    paragraphs: [
      greeting(input.customerName),
      "Your Telloya setup consultation has been moved to the new time agreed with your setup team.",
      ...(details ? [details] : []),
      "Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

export function composeSetupConsultationCancelled(input: {
  customerName?: string | null
}): { subject: string; text: string; html: string } | null {
  return compose({
    title: SETUP_CONSULTATION_CANCELLED_SUBJECT,
    previewText: SETUP_CONSULTATION_CANCELLED_PREVIEW,
    subject: SETUP_CONSULTATION_CANCELLED_SUBJECT,
    htmlComment: "SETUP_CONSULTATION_CANCELLED",
    paragraphs: [
      greeting(input.customerName),
      "Your setup consultation has been cancelled, but your questionnaire answers are safely saved.",
      "Your setup team will get in touch when a new conversation needs to be arranged.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

export function composeSetupPreferencesReady(input: {
  customerName?: string | null
}): { subject: string; text: string; html: string } | null {
  return compose({
    title: SETUP_PREFERENCES_READY_SUBJECT,
    previewText: SETUP_PREFERENCES_READY_PREVIEW,
    subject: SETUP_PREFERENCES_READY_SUBJECT,
    htmlComment: "SETUP_PREFERENCES_READY",
    paragraphs: [
      greeting(input.customerName),
      "Your receptionist is taking shape! We've brought together your business information and preferences.",
      "Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

export function composeSetupPreferencesConfirmed(input: {
  customerName?: string | null
}): { subject: string; text: string; html: string } | null {
  return compose({
    title: SETUP_PREFERENCES_CONFIRMED_SUBJECT,
    previewText: SETUP_PREFERENCES_CONFIRMED_PREVIEW,
    subject: SETUP_PREFERENCES_CONFIRMED_SUBJECT,
    htmlComment: "SETUP_PREFERENCES_CONFIRMED",
    paragraphs: [
      greeting(input.customerName),
      "Thanks for confirming your preferences. We'll use them to prepare your AI receptionist.",
      "Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.",
      TELLOYA_SETUP_PRIVACY,
    ],
  })
}

/** Catalogue sample only. This does not create a send path. */
export function composeTelloyaConnectionReadyPreview(input: {
  customerName?: string | null
}): { subject: string; text: string; html: string } | null {
  return compose({
    title: TELLOYA_CONNECTION_READY_SUBJECT,
    previewText: TELLOYA_CONNECTION_READY_PREVIEW,
    subject: TELLOYA_CONNECTION_READY_SUBJECT,
    htmlComment: "TELLOYA_CONNECTION_READY",
    paragraphs: [
      greeting(input.customerName),
      "You're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre.",
      "Please follow the instructions for your chosen connection method.",
      "This update does not turn forwarding or live answering on.",
    ],
  })
}
