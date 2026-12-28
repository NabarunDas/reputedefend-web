/**
 * Inventory of customer-facing ProfileRelaunch Recovery emails.
 * Automated mail uses the ProfileRelaunch sender display name. The authorised
 * mailbox stays the stored sender address; only the From display name is branded.
 * Guard enrolment mail is deferred and is not listed here.
 */
import { PROFILERELAUNCH_SENDER_DISPLAY_NAME } from "./profilerelaunch-brand"

export type ProfileRelaunchEmailInventoryRow = {
  templateKey: string
  name: string
  senderDisplayName: typeof PROFILERELAUNCH_SENDER_DISPLAY_NAME
  subject: string
  previewText: string
  customerFacing: boolean
  composedInApp: boolean
}

export const PROFILERELAUNCH_EMAIL_INVENTORY: readonly ProfileRelaunchEmailInventoryRow[] = [
  {
    templateKey: "ENQUIRY_ACK",
    name: "Enquiry acknowledgement",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "[ProfileRelaunch] We've received your {service} assessment — Case {case_ref}",
    previewText: "We have received your assessment and saved the details you shared.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "EMAIL_CONFIRMATION",
    name: "Verification / email confirmation",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "[ProfileRelaunch] Confirm your email — Case {case_ref}",
    previewText: "Confirm this email address for your ProfileRelaunch case.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    // Provider-managed Supabase Auth OTP. Not composed in-app. Shared Admin
    // and Customer Auth template. Canonical DEV subject keeps the [DEV] prefix.
    // Paste supabaseAuthOtpTemplate("customer") HTML; do not modify hosted
    // templates from this repository.
    templateKey: "AUTH_OTP",
    name: "Identity verification code",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "Your ProfileRelaunch verification code",
    previewText: "Enter this one-time code to continue. ProfileRelaunch will never ask for your Google password.",
    customerFacing: true,
    composedInApp: false,
  },
  {
    // Same shared Auth OTP HTML as AUTH_OTP. Admin Auth uses the same paste.
    templateKey: "ADMIN_AUTH_OTP",
    name: "Admin identity verification code",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "Your ProfileRelaunch verification code",
    previewText: "Enter this one-time code to continue. ProfileRelaunch will never ask for your Google password.",
    customerFacing: false,
    composedInApp: false,
  },
  {
    templateKey: "EVIDENCE_REQUEST",
    name: "Evidence request",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Documents needed · Case {case_ref}",
    previewText: "Upload the listed documents through the secure link.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "QUOTE_OFFER",
    name: "Quotation and acceptance",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your quotation is ready · Case {case_ref}",
    previewText: "Review and accept this quotation. Acceptance does not charge a card.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    // Presentation renderer. Live dispatch remains CASE_UPDATE, branded by renderAuthorizationRequest.
    templateKey: "SERVICE_AGREEMENT_REQUEST",
    name: "Operational service agreement request",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your service agreement is ready · Case {case_ref}",
    previewText: "Review the operational service agreement. This is not a payment request.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    // Presentation renderer. Live dispatch remains CASE_UPDATE, branded by renderAuthorizationRequest.
    templateKey: "CASE_PERMISSION_REQUEST",
    name: "Case-management permission request",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your case-management permission is ready · Case {case_ref}",
    previewText: "Review the case-management permission. This is not Google access.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "GUIDED_PAYMENT_REQUEST",
    name: "Payment request",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your payment is ready · Case {case_ref}",
    previewText: "Open the secure payments page. Opening this email does not start a card payment.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "PAYMENT_CONFIRMATION",
    name: "Payment confirmation / receipt",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Payment received · Case {case_ref}",
    previewText: "Your payment is recorded. This email does not contain card details.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "CUSTOMER_PORTAL_INVITATION",
    name: "Customer Portal invitation / service authorisation entry",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "Your ProfileRelaunch Customer Portal invitation",
    previewText: "This invitation does not start a subscription or take a payment.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "GUIDED_PACK_READY",
    name: "Submission pack ready",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your submission pack is ready · Case {case_ref}",
    previewText: "Your documents are ready in the Customer Portal.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "GUIDED_COMPLETION",
    name: "Guided completion",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your case is complete · Case {case_ref}",
    previewText: "Your preparation is complete. You submit the pack to Google yourself.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "MANAGED_PROGRESS",
    name: "Managed submission or follow-up",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — We have submitted your {service} · Case {case_ref}",
    previewText: "This note does not finish the case and it does not create a fee.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "MANAGED_RESULT",
    name: "Managed Google reply / outcome",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Google has replied · Case {case_ref}",
    previewText: "A reply is not the same as the agreed successful outcome.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "MANAGED_INVOICE",
    name: "Managed success-fee invoice",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your success fee invoice is ready · Case {case_ref}",
    previewText: "Payable within 14 days from the signed-in Customer Portal.",
    customerFacing: true,
    composedInApp: true,
  },
  {
    templateKey: "MANAGED_COMPLETION",
    name: "Managed completion",
    senderDisplayName: PROFILERELAUNCH_SENDER_DISPLAY_NAME,
    subject: "ProfileRelaunch — Your {service} is complete · Case {case_ref}",
    previewText: "The agreed outcome was checked. This does not enrol Relaunch Guard.",
    customerFacing: true,
    composedInApp: true,
  },
]
