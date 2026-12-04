/** Operational Admin questionnaire helpers. Not customer-facing marketing copy. */

export const MAX_FAQ_PAIRS = 12

export const PERSONALITY_OPTIONS = [
  { value: "friendly" as const, label: "Friendly" },
  { value: "professional" as const, label: "Professional" },
  { value: "calm" as const, label: "Calm" },
  { value: "reassuring" as const, label: "Reassuring" },
]

export const VOICE_OPTIONS = [
  { value: "female" as const, label: "Female voice" },
  { value: "male" as const, label: "Male voice" },
  { value: "no_preference" as const, label: "No preference" },
]

export const OUT_OF_HOURS_OPTIONS = [
  {
    value: "message_callback",
    label: "Take a message and offer a next-day callback",
    text: "Take a message and offer a callback the next working morning.",
  },
  {
    value: "message_only",
    label: "Take a message only",
    text: "Take a clear message and thank the caller. Do not promise a callback time.",
  },
  {
    value: "urgent_path",
    label: "Follow our urgent instructions",
    text: "Follow the urgent availability instructions recorded for this business.",
  },
]

export const DAY_LABELS = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
} as const

export function faqQuestionKey(question: string): string {
  return question.trim().toLowerCase()
}
