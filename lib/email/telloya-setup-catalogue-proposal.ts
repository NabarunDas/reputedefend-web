/**
 * DRAFT catalogue copy for seven Telloya notices.
 * Canonical SQL lives in
 * supabase/migrations/20261231230000_telloya_customer_email_copy_draft_v1.sql.
 * That file is applied once to canonical DEV. Never replay it. Do not apply
 * it to Production. Hosted DEV later approved the seven new catalogue
 * versions through settings; 13 earlier rows were unchanged. Named greetings
 * and consultation dates are synthetic preview-only: the database templates
 * begin with "Hello," and have no placeholders. This module does not send
 * mail or approve templates.
 */

export const TELLOYA_SETUP_PRIVACY =
  "Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice."

export type TelloyaSetupCatalogueKey =
  | "SETUP_ASSISTANCE_ACKNOWLEDGEMENT"
  | "SETUP_CONSULTATION_ARRANGED"
  | "SETUP_CONSULTATION_RESCHEDULED"
  | "SETUP_CONSULTATION_CANCELLED"
  | "SETUP_PREFERENCES_READY"
  | "SETUP_PREFERENCES_CONFIRMED"
  | "TELLOYA_CONNECTION_READY"

export type TelloyaSetupCatalogueProposal = {
  templateKey: TelloyaSetupCatalogueKey
  name: string
  originalV1Subject: string
  expectedBaseVersion: number
  expectedBaseStatus: "APPROVED" | "DRAFT"
  expectedBaseSubject: string
  expectedBaseBody: string
  proposedVersion: number
  proposedSubject: string
  proposedBody: string
}

const ASSISTANCE_V1_BODY =
  `Hello,\n\nThank you for asking for help setting up your Telloya receptionist. A member of the setup team will review your request and contact you using the details you provided.\n\nThis message does not book an appointment or turn your receptionist on.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const ARRANGED_V1_BODY =
  `Hello,\n\nYour setup consultation is arranged for the time and method agreed with your setup team. Please use the details shown in Setup Centre.\n\nThis is not a booking engine confirmation, a payment step, or service activation.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const RESCHEDULED_V1_BODY =
  `Hello,\n\nYour setup consultation has been moved to the new time agreed with your setup team. The previous time no longer applies. Current details are shown in Setup Centre.\n\nThis is not service activation.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const CANCELLED_V1_BODY =
  `Hello,\n\nYour setup consultation has been cancelled. Your questionnaire answers remain saved. Your setup team will contact you when a new conversation should be arranged.\n\nThis page and this message do not invent available appointment times.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const PREFERENCES_READY_V1_BODY =
  `Hello,\n\nYour receptionist is taking shape. We have brought together your business information and agreed preferences. Please review the details in Setup Centre so we can prepare your receptionist for the next stage.\n\nConfirming your preferences does not turn the receptionist on and does not take a further payment.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const PREFERENCES_CONFIRMED_V1_BODY =
  `Hello,\n\nThank you. Your receptionist preferences are confirmed. Technical setup comes next. This is not yet an operational receptionist and no telephone number has been allocated.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`

const CONNECTION_READY_V1_BODY =
  "Hello,\n\nTelloya has a connection update for you to review. This message does not turn forwarding on.\n\nTelloya"

export const TELLOYA_SETUP_CATALOGUE_PROPOSAL: readonly TelloyaSetupCatalogueProposal[] = [
  {
    templateKey: "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
    name: "Setup assistance acknowledgement",
    originalV1Subject: "We have your Telloya setup help request",
    expectedBaseVersion: 2,
    expectedBaseStatus: "DRAFT",
    expectedBaseSubject: "We've received your Telloya setup request",
    expectedBaseBody: ASSISTANCE_V1_BODY,
    proposedVersion: 3,
    proposedSubject: "We've received your Telloya setup request",
    proposedBody:
      `Hello,\n\nThanks for asking for help with your setup. We're happy to help. Our setup team will review your details and get in touch using the information you provided. We'll agree any appointment with you separately; your receptionist is not answering calls yet.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "SETUP_CONSULTATION_ARRANGED",
    name: "Setup consultation arranged",
    originalV1Subject: "Your Telloya setup consultation is arranged",
    expectedBaseVersion: 1,
    expectedBaseStatus: "APPROVED",
    expectedBaseSubject: "Your Telloya setup consultation is arranged",
    expectedBaseBody: ARRANGED_V1_BODY,
    proposedVersion: 2,
    proposedSubject: "Your Telloya setup consultation is arranged",
    proposedBody:
      `Hello,\n\nWe're looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You'll find the details in Setup Centre. This does not take a payment or activate your service.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "SETUP_CONSULTATION_RESCHEDULED",
    name: "Setup consultation rescheduled",
    originalV1Subject: "Your Telloya setup consultation has been rescheduled",
    expectedBaseVersion: 1,
    expectedBaseStatus: "APPROVED",
    expectedBaseSubject: "Your Telloya setup consultation has been rescheduled",
    expectedBaseBody: RESCHEDULED_V1_BODY,
    proposedVersion: 2,
    proposedSubject: "Your Telloya setup consultation has been rescheduled",
    proposedBody:
      `Hello,\n\nYour Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "SETUP_CONSULTATION_CANCELLED",
    name: "Setup consultation cancelled",
    originalV1Subject: "Your Telloya setup consultation has been cancelled",
    expectedBaseVersion: 1,
    expectedBaseStatus: "APPROVED",
    expectedBaseSubject: "Your Telloya setup consultation has been cancelled",
    expectedBaseBody: CANCELLED_V1_BODY,
    proposedVersion: 2,
    proposedSubject: "Your Telloya setup consultation has been cancelled",
    proposedBody:
      `Hello,\n\nYour setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "SETUP_PREFERENCES_READY",
    name: "Final preferences ready for review",
    originalV1Subject: "Your AI receptionist is ready for your review",
    expectedBaseVersion: 2,
    expectedBaseStatus: "DRAFT",
    expectedBaseSubject: "Your Telloya business preferences are ready to review",
    expectedBaseBody: PREFERENCES_READY_V1_BODY,
    proposedVersion: 3,
    proposedSubject: "Your Telloya business preferences are ready to review",
    proposedBody:
      `Hello,\n\nYour receptionist is taking shape! We've brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "SETUP_PREFERENCES_CONFIRMED",
    name: "Customer preferences confirmed",
    originalV1Subject: "We have your confirmed Telloya receptionist preferences",
    expectedBaseVersion: 2,
    expectedBaseStatus: "DRAFT",
    expectedBaseSubject: "Your Telloya business preferences are confirmed",
    expectedBaseBody: PREFERENCES_CONFIRMED_V1_BODY,
    proposedVersion: 3,
    proposedSubject: "Your Telloya business preferences are confirmed",
    proposedBody:
      `Hello,\n\nThanks for confirming your preferences. We'll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.\n\n${TELLOYA_SETUP_PRIVACY}\n\nTelloya`,
  },
  {
    templateKey: "TELLOYA_CONNECTION_READY",
    name: "Connection ready",
    originalV1Subject: "Your Telloya connection is ready to review",
    expectedBaseVersion: 1,
    expectedBaseStatus: "APPROVED",
    expectedBaseSubject: "Your Telloya connection is ready to review",
    expectedBaseBody: CONNECTION_READY_V1_BODY,
    proposedVersion: 2,
    proposedSubject: "Your Telloya connection is ready to review",
    proposedBody:
      "Hello,\n\nYou're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.\n\nTelloya",
  },
]

export const TELLOYA_SETUP_CATALOGUE_KEYS = TELLOYA_SETUP_CATALOGUE_PROPOSAL.map(row => row.templateKey)

export function telloyaSetupCatalogueProposal(key: TelloyaSetupCatalogueKey): TelloyaSetupCatalogueProposal {
  const row = TELLOYA_SETUP_CATALOGUE_PROPOSAL.find(entry => entry.templateKey === key)
  if (!row) throw new Error(`Unknown setup catalogue key ${key}`)
  return row
}

export function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}
