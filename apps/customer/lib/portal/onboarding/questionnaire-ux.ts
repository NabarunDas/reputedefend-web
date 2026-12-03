/**
 * Customer-facing questionnaire copy helpers (TELLOYA-SETUP-02A).
 * Examples stay outside persisted answers — never write placeholders into drafts.
 */

export const MAX_FAQ_PAIRS = 12

export type BusinessExampleSet = {
  description: string
  services: string[]
  areas: string
  notProvided: string
  otherKnowledge: string
  faqQuestion: string
  faqAnswer: string
  greeting: string
}

const TRADE_HINTS: { match: RegExp; examples: BusinessExampleSet }[] = [
  {
    match: /plumb|drain|heating|boiler/i,
    examples: {
      description: "We are a local plumbing business specialising in domestic repairs and emergency callouts.",
      services: ["Emergency leak repairs", "Boiler servicing", "Bathroom installations"],
      areas: "Guildford, Woking, and surrounding GU postcodes",
      notProvided: "Commercial new-build projects or gas-safe work outside our certified scope",
      otherKnowledge: "We offer same-day callouts for burst pipes when capacity allows.",
      faqQuestion: "Do you offer emergency callouts?",
      faqAnswer: "Yes — call as soon as you can and we will advise on the next available slot.",
      greeting: "Thank you for calling {business}. How can I help you today?",
    },
  },
  {
    match: /dentist|dental|orthodont/i,
    examples: {
      description: "We are a friendly local dental practice caring for families and new patients.",
      services: ["Check-ups", "Hygiene appointments", "Cosmetic whitening"],
      areas: "Patients across our town and neighbouring villages",
      notProvided: "Hospital surgical procedures",
      otherKnowledge: "New patients are welcome when diaries allow.",
      faqQuestion: "Do you accept new patients?",
      faqAnswer: "Yes, subject to availability. We can note your details for a callback.",
      greeting: "Thank you for calling {business}. How may I help you today?",
    },
  },
  {
    match: /salon|hair|beauty|barber/i,
    examples: {
      description: "We are a neighbourhood salon offering cuts, colour, and treatments.",
      services: ["Haircuts", "Colouring", "Blow-dries"],
      areas: "Clients across our local area",
      notProvided: "Home visits",
      otherKnowledge: "Walk-ins are welcome when we have gaps in the diary.",
      faqQuestion: "Do I need an appointment?",
      faqAnswer: "Appointments are preferred. We will take a message if the team are with clients.",
      greeting: "Thank you for calling {business}. How can I help?",
    },
  },
]

const GENERIC: BusinessExampleSet = {
  description: "We are a local business helping customers with day-to-day services in our area.",
  services: ["General enquiries", "Bookings", "Follow-up support"],
  areas: "Our town and nearby postcodes",
  notProvided: "Work outside our usual service list",
  otherKnowledge: "Please mention any special access or timing needs when you call.",
  faqQuestion: "What are your opening hours?",
  faqAnswer: "We will share our usual hours and take a message if you call when we are closed.",
  greeting: "Thank you for calling {business}. How can I help you today?",
}

export function examplesForBusiness(businessName: string): BusinessExampleSet {
  const matched = TRADE_HINTS.find(entry => entry.match.test(businessName))
  const base = matched?.examples ?? GENERIC
  return {
    ...base,
    greeting: base.greeting.replace("{business}", businessName.trim() || "us"),
  }
}

export function parseListField(value: string | null | undefined): string[] {
  if (!value) return []
  return value
    .split(/[\n,;]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

export function joinListField(items: string[]): string | null {
  const cleaned = items.map(item => item.trim()).filter(Boolean)
  return cleaned.length > 0 ? cleaned.join("\n") : null
}

export const PERSONALITY_OPTIONS = [
  {
    value: "friendly" as const,
    label: "Friendly",
    detail: "Warm and approachable — ideal for everyday customer service.",
  },
  {
    value: "professional" as const,
    label: "Professional",
    detail: "Clear and polished — suits formal or regulated businesses.",
  },
  {
    value: "calm" as const,
    label: "Calm",
    detail: "Steady and measured — helpful when callers may feel stressed.",
  },
  {
    value: "reassuring" as const,
    label: "Reassuring",
    detail: "Supportive and confident — good for urgent or sensitive calls.",
  },
]

export const VOICE_OPTIONS = [
  {
    value: "female" as const,
    label: "Female voice",
    detail: "A clear female presentation for your receptionist.",
  },
  {
    value: "male" as const,
    label: "Male voice",
    detail: "A clear male presentation for your receptionist.",
  },
  {
    value: "no_preference" as const,
    label: "Happy for Telloya to choose",
    detail: "We will recommend a suitable voice during your setup consultation.",
  },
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
    text: "Follow the urgent rules we provide for genuine emergencies, otherwise take a message.",
  },
] as const
