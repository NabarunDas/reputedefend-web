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
import { TELLOYA_TEST_SUCCESS_SUBJECT } from "./telloya-test-notice"

export type TelloyaEmailInventoryRow = {
  templateKey: string
  name: string
  senderDisplayName: typeof TELLOYA_SENDER_DISPLAY_NAME | typeof TELLOYA_SUPPORT_SENDER_DISPLAY_NAME
  subject: string
  previewText: string
  customerFacing: boolean
}

export const TELLOYA_EMAIL_INVENTORY: readonly TelloyaEmailInventoryRow[] = [
  {
    templateKey: "TELLOYA_ENQUIRY_ACK",
    name: "Marketing enquiry acknowledgement",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "We've received your Telloya enquiry — {reference}",
    previewText: "We'll review your requirements and get in touch.",
    customerFacing: true,
  },
  {
    templateKey: "TELLOYA_DEMO_ACK",
    name: "Marketing demonstration acknowledgement",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "We've received your Telloya demo request — {reference}",
    previewText: "We'll be in touch to arrange a time. This does not confirm an appointment.",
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
    previewText: "Your payment is recorded. Setup still needs to be completed before answering starts.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_PREFERENCES_READY",
    name: "Business preferences ready for review",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya business preferences are ready to review",
    previewText: "Confirm your business preferences in Setup Centre.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_PREFERENCES_CONFIRMED",
    name: "Business preferences confirmed",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya business preferences are confirmed",
    previewText: "Preferences are recorded. Live answering stays off.",
    customerFacing: true,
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
    subject: "Your Telloya connection is ready to review",
    previewText: "This update does not turn forwarding or live answering on.",
    customerFacing: true,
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
    subject: "We've received your Telloya setup request",
    previewText: "The team will review your request. Live answering stays off.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_ARRANGED",
    name: "Setup consultation arranged",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya setup consultation is arranged",
    previewText: "This records the appointment. It does not start live answering.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_RESCHEDULED",
    name: "Setup consultation rescheduled",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya setup consultation has been rescheduled",
    previewText: "The previous time no longer applies. Live answering stays off.",
    customerFacing: true,
  },
  {
    templateKey: "SETUP_CONSULTATION_CANCELLED",
    name: "Setup consultation cancelled",
    senderDisplayName: TELLOYA_SENDER_DISPLAY_NAME,
    subject: "Your Telloya setup consultation has been cancelled",
    previewText: "Your answers remain saved. This is not a new appointment.",
    customerFacing: true,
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
