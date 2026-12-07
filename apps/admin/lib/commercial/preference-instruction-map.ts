/**
 * Approved customer selections become receptionist instructions.
 * Raw enum codes are never stored as customer-facing copy.
 * None of these sentences invent a telephone number, a callback time,
 * a regional accent, or emergency cover.
 */

export const NO_ACCENT_PREFERENCE = "No preference"

export const NO_EXCEPTIONAL_HOURS = "No exceptional or holiday hours were recorded."

export const NO_OUT_OF_HOURS = "Outside opening hours, take a message. No other arrangement was recorded."

export const NO_DIRECT_CONTACT = "No direct telephone number was approved. Do not share a number or invent one."

export const NO_CALLBACK_ARRANGEMENT = "No callback arrangement was approved. Do not promise a callback time."

export const NO_URGENT_ARRANGEMENT = "No urgent instruction was approved. Do not invent emergency cover or a response time."

export const CALL_INSTRUCTIONS = {
  capture_details_and_message: "Capture the caller's details and the message. Do not promise a time or outcome that was not approved.",
  offer_callback: "Offer a callback. No preferred callback time was approved, so do not promise a time.",
  escalate_urgently: "Treat the call as urgent and escalate using only approved instructions. Do not invent emergency cover or a response time.",
  polite_decline: "Decline politely and do not continue the conversation.",
  share_approved_contact: "The customer asked to share an approved direct contact. If no contact was provided, do not share a number and take a message instead.",
  follow_extra_instructions: "Follow only the approved special instructions. Do not add steps that were not approved.",
} as const

export type CallInstructionCode = keyof typeof CALL_INSTRUCTIONS

const CODES = new Set<string>(Object.keys(CALL_INSTRUCTIONS))

export function isCallInstructionCode(value: string): value is CallInstructionCode {
  return CODES.has(value)
}

export function callInstruction(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ""
  if (!trimmed) return null
  if (isCallInstructionCode(trimmed)) return CALL_INSTRUCTIONS[trimmed]
  if (trimmed.length >= 10 && trimmed.length <= 800) return trimmed
  return null
}
