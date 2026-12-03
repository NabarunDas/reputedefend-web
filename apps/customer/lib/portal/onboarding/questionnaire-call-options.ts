/** Recommended call-handling choices for the customer questionnaire. */

export const CALL_HANDLING_OPTIONS = [
  {
    value: "capture_details_and_message",
    label: "Take a message and capture key details",
    hint: "Best for most new enquiries.",
  },
  {
    value: "offer_callback",
    label: "Offer a callback in our preferred windows",
    hint: "Does not guarantee a callback time.",
  },
  {
    value: "escalate_urgently",
    label: "Treat as urgent and alert the team",
    hint: "Use for genuine emergencies only.",
  },
  {
    value: "polite_decline",
    label: "Politely decline and end the call",
    hint: "Useful for sales or unwanted calls.",
  },
  {
    value: "share_approved_contact",
    label: "Share an approved direct contact when appropriate",
    hint: "Only contacts you have approved.",
  },
  {
    value: "follow_extra_instructions",
    label: "Follow the extra instructions below",
    hint: "Use when none of the options above fit.",
  },
] as const

export type CallHandlingPreference = (typeof CALL_HANDLING_OPTIONS)[number]["value"]

export const CALL_SCENARIOS = [
  { key: "newEnquiries", label: "New enquiries", recommended: "capture_details_and_message" },
  { key: "existingCustomers", label: "Existing customer calls", recommended: "offer_callback" },
  { key: "urgentEnquiries", label: "Urgent enquiries", recommended: "escalate_urgently" },
  { key: "callbackRequests", label: "Callback requests", recommended: "offer_callback" },
  { key: "complaints", label: "Complaints", recommended: "capture_details_and_message" },
  { key: "salesUnwanted", label: "Sales or unwanted calls", recommended: "polite_decline" },
  { key: "unanswerable", label: "Questions the receptionist cannot answer", recommended: "offer_callback" },
  { key: "escalation", label: "Escalation and direct contact", recommended: "share_approved_contact" },
] as const

export type CallScenarioKey = (typeof CALL_SCENARIOS)[number]["key"]

export const PREDEFINED_ENQUIRY_DETAILS = [
  "Caller name",
  "Telephone number",
  "Email address",
  "Reason for calling",
  "Service required",
  "Address or postcode",
  "Urgency",
  "Preferred callback time",
] as const

export const MAX_ENQUIRY_DETAILS = 8
export const ENQUIRY_DETAIL_MIN_LEN = 3
export const ENQUIRY_DETAIL_MAX_LEN = 80

export function callHandlingLabel(value: string | null | undefined): string | null {
  if (!value) return null
  const match = CALL_HANDLING_OPTIONS.find(option => option.value === value)
  return match?.label ?? value
}

export function isCallHandlingPreference(value: string): value is CallHandlingPreference {
  return CALL_HANDLING_OPTIONS.some(option => option.value === value)
}
