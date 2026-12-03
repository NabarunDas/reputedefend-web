/**
 * Customer-facing questionnaire copy helpers (TELLOYA-SETUP-02 / 02B).
 * Examples and FAQ suggestions stay outside persisted answers — never write
 * placeholders into drafts until the customer explicitly adds them.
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

export type BusinessIndustry =
  | "plumbing"
  | "electrical"
  | "dental"
  | "salon"
  | "garage"
  | "accountant"
  | "generic"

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

/** Industry inference for illustrative FAQ suggestions — not confirmed business facts. */
const INDUSTRY_HINTS: { match: RegExp; industry: BusinessIndustry }[] = [
  { match: /plumb|drain|heating|boiler/i, industry: "plumbing" },
  { match: /electr|wiring|socket|fuse|light(?:ing)?\b/i, industry: "electrical" },
  { match: /dentist|dental|orthodont/i, industry: "dental" },
  { match: /salon|hair|beauty|barber/i, industry: "salon" },
  { match: /garage|auto(?:motive)?|motor|car\b|vehicle|\bMOT\b/i, industry: "garage" },
  { match: /accountan|bookkeep|tax advis|chartered account/i, industry: "accountant" },
]

const SUGGESTED_FAQ_BY_INDUSTRY: Record<BusinessIndustry, string[]> = {
  plumbing: [
    "What are your opening hours?",
    "Which areas do you cover?",
    "Do you offer emergency callouts?",
    "Do you provide free quotations?",
    "Is there a callout charge?",
    "How soon can you visit?",
    "What services do you provide?",
    "Can I arrange a callback?",
  ],
  electrical: [
    "What are your opening hours?",
    "Which areas do you cover?",
    "Do you handle emergency electrical work?",
    "Are you NICEIC or similarly registered?",
    "Do you provide free quotations?",
    "What electrical services do you offer?",
    "How soon can an electrician visit?",
    "Can I arrange a callback?",
  ],
  dental: [
    "What are your opening hours?",
    "Do you accept new patients?",
    "Do you offer emergency dental appointments?",
    "Are you currently taking NHS patients?",
    "What treatments do you provide?",
    "How do I book a check-up?",
    "Where are you located and is parking available?",
    "Can I arrange a callback from the practice?",
  ],
  salon: [
    "What are your opening hours?",
    "Do I need an appointment?",
    "What services do you offer?",
    "How long does a typical appointment take?",
    "Do you take walk-ins?",
    "What are your prices?",
    "Where are you based?",
    "Can I leave a message for a callback?",
  ],
  garage: [
    "What are your opening hours?",
    "Do you offer MOTs?",
    "Do you provide free quotations?",
    "Can I drop my car off early?",
    "Do you offer courtesy cars?",
    "Which makes and models do you service?",
    "How long does a service usually take?",
    "Can I arrange a callback?",
  ],
  accountant: [
    "What are your opening hours?",
    "What services do you provide?",
    "Do you work with limited companies and sole traders?",
    "How do I become a new client?",
    "Do you offer fixed-fee packages?",
    "Can you help with Self Assessment?",
    "How should I send you my documents?",
    "Can I arrange a callback?",
  ],
  generic: [
    "What are your opening hours?",
    "Where are you based?",
    "What services do you provide?",
    "Do you provide free quotations?",
    "Which areas do you cover?",
    "How soon can you help?",
    "How do I book or make an enquiry?",
    "Can I arrange a callback?",
  ],
}

export function examplesForBusiness(businessName: string): BusinessExampleSet {
  const matched = TRADE_HINTS.find(entry => entry.match.test(businessName))
  const base = matched?.examples ?? GENERIC
  return {
    ...base,
    greeting: base.greeting.replace("{business}", businessName.trim() || "us"),
  }
}

export function inferBusinessIndustry(businessName: string): BusinessIndustry {
  return INDUSTRY_HINTS.find(entry => entry.match.test(businessName))?.industry ?? "generic"
}

/** Normalise FAQ question text for case-insensitive duplicate checks. */
export function faqQuestionKey(question: string): string {
  return question.trim().toLowerCase()
}

/**
 * Industry-relevant FAQ question strings for the customer to opt into.
 * Inferred from the business name only — treat as illustrative examples, not facts.
 * Never persist these until the customer adds one.
 */
export function suggestedFaqQuestions(businessName: string): string[] {
  return [...SUGGESTED_FAQ_BY_INDUSTRY[inferBusinessIndustry(businessName)]]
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
