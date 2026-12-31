/**
 * Inventory of customer-facing Telloya emails. Automated mail uses the
 * Telloya sender display name. Human support correspondence may use
 * Telloya Support. Authorised mailbox stays support@profilerelaunch.com.
 * Customer sign-in OTP is the shared ProfileRelaunch AUTH_OTP template
 * (provider-managed, not composed here).
 */
import { TELLOYA_SENDER_DISPLAY_NAME, TELLOYA_SUPPORT_SENDER_DISPLAY_NAME } from "./telloya-brand"
import { TELLOYA_PAYMENT_CONFIRMATION_SUBJECT } from "./telloya-payment"
import { TELLOYA_RECEPTIONIST_REVIEW_SUBJECT } from "./telloya-receptionist-review"
import {
  SETUP_ASSISTANCE_ACK_PREVIEW,
  SETUP_ASSISTANCE_ACK_SUBJECT,
  SETUP_CONSULTATION_ARRANGED_PREVIEW,
  SETUP_CONSULTATION_ARRANGED_SUBJECT,
  SETUP_CONSULTATION_CANCELLED_PREVIEW,
  SETUP_CONSULTATION_CANCELLED_SUBJECT,
  SETUP_CONSULTATION_RESCHEDULED_PREVIEW,
  SETUP_CONSULTATION_RESCHEDULED_SUBJECT,
  SETUP_PREFERENCES_CONFIRMED_PREVIEW,
  SETUP_PREFERENCES_CONFIRMED_SUBJECT,
  SETUP_PREFERENCES_READY_PREVIEW,
  SETUP_PREFERENCES_READY_SUBJECT,
  TELLOYA_CONNECTION_READY_PREVIEW,
  TELLOYA_CONNECTION_READY_SUBJECT,
} from "./telloya-setup-notices"
import { TELLOYA_TEST_SUCCESS_SUBJECT } from "./telloya-test-notice"

export type TelloyaEmailInventoryRow = {
  templateKey: string
  name: string
  senderDisplayName: typeof TELLOYA_SENDER_DISPLAY_NAME | typeof TELLOYA_SUPPORT_SENDER_DISPLAY_NAME
  subject: string
  previewText: string
  customerFacing: boolean
  /** Seven setup/connection notices: DRAFT catalogue preview only, no send path. */
  draftCataloguePreview?: true
}

export const TELLOYA_EMAIL_INVENTORY: readonly TelloyaEmailInventoryRow[] = [
  {
    templateKey: "TELLOYA_ENQUIRY_ACK",
    name: "Marketing enquiry acknowledgement",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Thanks for getting in touch with Telloya — {reference}",
    previewText: "We'll review your requirements and get in touch to discuss the next steps.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_DEMO_ACK",
    name: "Marketing demonstration acknowledgement",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Thanks for requesting your Telloya demo — {reference}",
    previewText: "We'll review your requirements and arrange a suitable time with you.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_OFFER",
    name: "Commercial proposal",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya proposal — {proposalReference}",
    previewText: "Review your proposal in the Customer Portal. This is not a payment link.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_PAYMENT_CONFIRMATION",
    name: "Payment confirmation",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: TELLOYA_PAYMENT_CONFIRMATION_SUBJECT,
    previewText: "Let's get your receptionist ready. Setup and checks still come first.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_PREFERENCES_READY",
    name: "Business preferences ready for review",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_PREFERENCES_READY_SUBJECT,
    previewText: SETUP_PREFERENCES_READY_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "SETUP_PREFERENCES_CONFIRMED",
    name: "Business preferences confirmed",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_PREFERENCES_CONFIRMED_SUBJECT,
    previewText: SETUP_PREFERENCES_CONFIRMED_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "SETUP_RECEPTIONIST_REVIEW",
    name: "Receptionist review request",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: TELLOYA_RECEPTIONIST_REVIEW_SUBJECT,
    previewText: "Review your receptionist in Setup Centre. Live answering stays off.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_TEST_SUMMARY",
    name: "Controlled receptionist test summary",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: TELLOYA_TEST_SUCCESS_SUBJECT,
    previewText: "This was a controlled test. Live answering stays off.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_CONNECTION_READY",
    name: "Connection guidance",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: TELLOYA_CONNECTION_READY_SUBJECT,
    previewText: TELLOYA_CONNECTION_READY_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "TELLOYA_ACTIVATION_CONFIRMATION",
    name: "Activation confirmation",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya DEV operational testing note",
    previewText: "Authorised DEV operational testing. This is not live answering.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_ENQUIRY_CAPTURED",
    name: "Operational enquiry",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "New Telloya enquiry — {businessName}",
    previewText: "Open this enquiry in your Telloya workspace. This is not an appointment.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
    name: "Setup assistance acknowledgement",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_ASSISTANCE_ACK_SUBJECT,
    previewText: SETUP_ASSISTANCE_ACK_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_ARRANGED",
    name: "Setup consultation arranged",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_CONSULTATION_ARRANGED_SUBJECT,
    previewText: SETUP_CONSULTATION_ARRANGED_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_RESCHEDULED",
    name: "Setup consultation rescheduled",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_CONSULTATION_RESCHEDULED_SUBJECT,
    previewText: SETUP_CONSULTATION_RESCHEDULED_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_CANCELLED",
    name: "Setup consultation cancelled",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: SETUP_CONSULTATION_CANCELLED_SUBJECT,
    previewText: SETUP_CONSULTATION_CANCELLED_PREVIEW,
    customerFacing: true,
    draftCataloguePreview: true,
  },
  {
    templateKey: "HUMAN_SUPPORT",
    name: "Genuine human support correspondence",
    senderDisplayName: TELLOYA_SUPPORT_SENDER_DISPLAY_NAME,
    subject: "(thread subject)",
    previewText: "(conversation preview)",
    customerFacing: true,
  },
]
