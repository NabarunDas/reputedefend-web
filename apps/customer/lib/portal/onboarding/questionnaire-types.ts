/**
 * Shared typed questionnaire contract for customer Setup Centre and future
 * Admin-assisted editing. Draft answers are not confirmed commercial preferences.
 */

export const QUESTIONNAIRE_SCHEMA_VERSION = 1

export const QUESTIONNAIRE_STEPS = [
  "business",
  "hours",
  "receptionist",
  "calls",
  "notifications",
  "review",
] as const

export type QuestionnaireStep = (typeof QUESTIONNAIRE_STEPS)[number]

export const QUESTIONNAIRE_STEP_LABELS: Record<QuestionnaireStep, string> = {
  business: "Your business",
  hours: "Your working hours",
  receptionist: "Your receptionist",
  calls: "Handling your calls",
  notifications: "Receiving your enquiries",
  review: "Review your answers",
}

export type QuestionnaireStatus = "none" | "draft" | "submitted"

export type OpeningHourDay = {
  day: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun"
  closed: boolean
  opens: string | null
  closes: string | null
  breaks: { starts: string; ends: string }[]
}

export type CallbackWindow = {
  day: OpeningHourDay["day"]
  starts: string
  ends: string
}

export type FaqEntry = { question: string; answer: string }

export type QuestionnaireAnswers = {
  business: {
    tradingName: string | null
    customerFacingName: string | null
    website: string | null
    description: string | null
    servicesProvided: string | null
    areasCovered: string | null
    servicesNotProvided: string | null
    faqs: FaqEntry[]
    otherKnowledge: string | null
  }
  hours: {
    timezone: string | null
    openingHours: OpeningHourDay[] | null
    exceptionalHours: string | null
    holidayNotes: string | null
    callbackWindows: CallbackWindow[] | null
    outOfHours: string | null
    urgentRules: string | null
  }
  receptionist: {
    voicePresentation: "female" | "male" | "no_preference" | null
    accent: string | null
    spokenLanguage: string | null
    additionalLanguages: string[]
    personality: "friendly" | "professional" | "calm" | "reassuring" | null
    receptionistName: string | null
    greeting: string | null
    pronunciationNotes: string | null
    communicationPreferences: string | null
  }
  calls: {
    newEnquiries: string | null
    existingCustomers: string | null
    urgentEnquiries: string | null
    callbackRequests: string | null
    complaints: string | null
    salesUnwanted: string | null
    unanswerable: string | null
    escalation: string | null
    specialInstructions: string | null
    enquiryDetails: string[]
    directContactRules: string | null
  }
  notifications: {
    primaryRecipientName: string | null
    primaryRecipientEmail: string | null
    additionalEmails: string[]
    deliveryMethods: ("email")[]
    urgentNotification: string | null
    summaryRequirements: string | null
  }
}

/** Dotted paths the customer marked as unsure (kept separate from answers). */
export type QuestionnaireUncertainty = Record<string, true>

export type QuestionnaireLocationOverride = {
  locationId: string
  locationName: string
  hours?: Partial<QuestionnaireAnswers["hours"]> | null
  calls?: Partial<QuestionnaireAnswers["calls"]> | null
}

export type QuestionnairePrepopulate = {
  tradingName: string | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  locations: { locationId: string; locationName: string }[]
  timezoneHint: string | null
}

export type QuestionnaireDraftView = {
  status: "draft" | "submitted"
  schemaVersion: number
  recordVersion: number
  currentStep: QuestionnaireStep
  answers: QuestionnaireAnswers
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
  submittedAt: string | null
  updatedAt: string
}

export type QuestionnaireRead =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "forbidden" }
  | { status: "active" }
  | {
      status: "ready"
      reference: string
      businessName: string
      product: "Telloya" | "Complete"
      financialVerified: boolean
      draft: QuestionnaireDraftView | null
      prepopulate: QuestionnairePrepopulate
    }

const DAYS = new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])
const VOICES = new Set(["female", "male", "no_preference"])
const PERSONALITIES = new Set(["friendly", "professional", "calm", "reassuring"])
const LANG = /^[a-z]{2}(-[A-Z]{2})?$/
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

function text(value: unknown, max: number): string | null | undefined {
  if (value === null) return null
  if (value === undefined) return undefined
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > max) return undefined
  return trimmed
}

function emptyAnswers(): QuestionnaireAnswers {
  return {
    business: {
      tradingName: null,
      customerFacingName: null,
      website: null,
      description: null,
      servicesProvided: null,
      areasCovered: null,
      servicesNotProvided: null,
      faqs: [],
      otherKnowledge: null,
    },
    hours: {
      timezone: null,
      openingHours: null,
      exceptionalHours: null,
      holidayNotes: null,
      callbackWindows: null,
      outOfHours: null,
      urgentRules: null,
    },
    receptionist: {
      voicePresentation: null,
      accent: null,
      spokenLanguage: null,
      additionalLanguages: [],
      personality: null,
      receptionistName: null,
      greeting: null,
      pronunciationNotes: null,
      communicationPreferences: null,
    },
    calls: {
      newEnquiries: null,
      existingCustomers: null,
      urgentEnquiries: null,
      callbackRequests: null,
      complaints: null,
      salesUnwanted: null,
      unanswerable: null,
      escalation: null,
      specialInstructions: null,
      enquiryDetails: [],
      directContactRules: null,
    },
    notifications: {
      primaryRecipientName: null,
      primaryRecipientEmail: null,
      additionalEmails: [],
      deliveryMethods: ["email"],
      urgentNotification: null,
      summaryRequirements: null,
    },
  }
}

function openingHours(value: unknown): OpeningHourDay[] | null | undefined {
  if (value === null) return null
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length !== 7) return undefined
  const days: OpeningHourDay[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return undefined
    const row = entry as Record<string, unknown>
    if (typeof row.day !== "string" || !DAYS.has(row.day) || seen.has(row.day)) return undefined
    seen.add(row.day)
    if (typeof row.closed !== "boolean") return undefined
    if (!Array.isArray(row.breaks) || row.breaks.length > 3) return undefined
    const breaks: { starts: string; ends: string }[] = []
    for (const item of row.breaks) {
      if (!item || typeof item !== "object") return undefined
      const br = item as Record<string, unknown>
      if (typeof br.starts !== "string" || !TIME.test(br.starts)) return undefined
      if (typeof br.ends !== "string" || !TIME.test(br.ends)) return undefined
      breaks.push({ starts: br.starts, ends: br.ends })
    }
    if (row.closed) {
      if (row.opens !== null || row.closes !== null || breaks.length !== 0) return undefined
      days.push({ day: row.day as OpeningHourDay["day"], closed: true, opens: null, closes: null, breaks: [] })
      continue
    }
    if (typeof row.opens !== "string" || !TIME.test(row.opens)) return undefined
    if (typeof row.closes !== "string" || !TIME.test(row.closes)) return undefined
    if (row.opens === row.closes) return undefined
    days.push({
      day: row.day as OpeningHourDay["day"],
      closed: false,
      opens: row.opens,
      closes: row.closes,
      breaks,
    })
  }
  if (seen.size !== 7) return undefined
  return days
}

function faqs(value: unknown): FaqEntry[] | undefined {
  if (!Array.isArray(value) || value.length > 12) return undefined
  const rows: FaqEntry[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return undefined
    const row = entry as Record<string, unknown>
    const question = text(row.question, 200)
    const answer = text(row.answer, 800)
    if (question === undefined || answer === undefined) return undefined
    if (!question || !answer) continue
    rows.push({ question, answer })
  }
  return rows
}

function stringList(value: unknown, maxItems: number, maxLen: number, minLen = 1): string[] | undefined {
  if (!Array.isArray(value) || value.length > maxItems) return undefined
  const rows: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== "string") return undefined
    const trimmed = entry.trim()
    if (trimmed.length < minLen || trimmed.length > maxLen) return undefined
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rows.push(trimmed)
  }
  return rows
}

/** Parse draft answers. Rejects unexpected fields and oversized values. */
export function parseQuestionnaireAnswers(value: unknown): QuestionnaireAnswers | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const root = value as Record<string, unknown>
  const allowed = ["business", "hours", "receptionist", "calls", "notifications"]
  if (Object.keys(root).some(key => !allowed.includes(key))) return null
  const base = emptyAnswers()

  if (root.business != null) {
    if (typeof root.business !== "object" || Array.isArray(root.business)) return null
    const b = root.business as Record<string, unknown>
    const keys = [
      "tradingName", "customerFacingName", "website", "description", "servicesProvided",
      "areasCovered", "servicesNotProvided", "faqs", "otherKnowledge",
    ]
    if (Object.keys(b).some(key => !keys.includes(key))) return null
    const tradingName = b.tradingName === undefined ? null : text(b.tradingName, 120)
    const customerFacingName = b.customerFacingName === undefined ? null : text(b.customerFacingName, 120)
    const website = b.website === undefined ? null : text(b.website, 200)
    const description = b.description === undefined ? null : text(b.description, 1000)
    const servicesProvided = b.servicesProvided === undefined ? null : text(b.servicesProvided, 1000)
    const areasCovered = b.areasCovered === undefined ? null : text(b.areasCovered, 800)
    const servicesNotProvided = b.servicesNotProvided === undefined ? null : text(b.servicesNotProvided, 800)
    const otherKnowledge = b.otherKnowledge === undefined ? null : text(b.otherKnowledge, 1000)
    const faqRows = b.faqs === undefined ? base.business.faqs : faqs(b.faqs)
    if ([tradingName, customerFacingName, website, description, servicesProvided, areasCovered, servicesNotProvided, otherKnowledge].includes(undefined)) return null
    if (faqRows === undefined) return null
    base.business = {
      tradingName: tradingName ?? null,
      customerFacingName: customerFacingName ?? null,
      website: website ?? null,
      description: description ?? null,
      servicesProvided: servicesProvided ?? null,
      areasCovered: areasCovered ?? null,
      servicesNotProvided: servicesNotProvided ?? null,
      faqs: faqRows,
      otherKnowledge: otherKnowledge ?? null,
    }
  }

  if (root.hours != null) {
    if (typeof root.hours !== "object" || Array.isArray(root.hours)) return null
    const h = root.hours as Record<string, unknown>
    const keys = ["timezone", "openingHours", "exceptionalHours", "holidayNotes", "callbackWindows", "outOfHours", "urgentRules"]
    if (Object.keys(h).some(key => !keys.includes(key))) return null
    const timezone = h.timezone === undefined ? null : text(h.timezone, 80)
    const exceptionalHours = h.exceptionalHours === undefined ? null : text(h.exceptionalHours, 400)
    const holidayNotes = h.holidayNotes === undefined ? null : text(h.holidayNotes, 400)
    const outOfHours = h.outOfHours === undefined ? null : text(h.outOfHours, 800)
    const urgentRules = h.urgentRules === undefined ? null : text(h.urgentRules, 800)
    const hours = h.openingHours === undefined ? null : openingHours(h.openingHours)
    if ([timezone, exceptionalHours, holidayNotes, outOfHours, urgentRules].includes(undefined) || hours === undefined) return null
    let callbackWindows: CallbackWindow[] | null = null
    if (h.callbackWindows !== undefined && h.callbackWindows !== null) {
      if (!Array.isArray(h.callbackWindows) || h.callbackWindows.length > 14) return null
      const windows: CallbackWindow[] = []
      for (const entry of h.callbackWindows) {
        if (!entry || typeof entry !== "object") return null
        const row = entry as Record<string, unknown>
        if (typeof row.day !== "string" || !DAYS.has(row.day)) return null
        if (typeof row.starts !== "string" || !TIME.test(row.starts)) return null
        if (typeof row.ends !== "string" || !TIME.test(row.ends)) return null
        if (row.ends <= row.starts) return null
        windows.push({ day: row.day as OpeningHourDay["day"], starts: row.starts, ends: row.ends })
      }
      callbackWindows = windows
    } else if (h.callbackWindows === null) {
      callbackWindows = null
    }
    base.hours = {
      timezone: timezone ?? null,
      openingHours: hours,
      exceptionalHours: exceptionalHours ?? null,
      holidayNotes: holidayNotes ?? null,
      callbackWindows,
      outOfHours: outOfHours ?? null,
      urgentRules: urgentRules ?? null,
    }
  }

  if (root.receptionist != null) {
    if (typeof root.receptionist !== "object" || Array.isArray(root.receptionist)) return null
    const r = root.receptionist as Record<string, unknown>
    const keys = [
      "voicePresentation", "accent", "spokenLanguage", "additionalLanguages", "personality",
      "receptionistName", "greeting", "pronunciationNotes", "communicationPreferences",
    ]
    if (Object.keys(r).some(key => !keys.includes(key))) return null
    let voice: QuestionnaireAnswers["receptionist"]["voicePresentation"] = null
    if (r.voicePresentation != null) {
      if (typeof r.voicePresentation !== "string" || !VOICES.has(r.voicePresentation)) return null
      voice = r.voicePresentation as "female" | "male" | "no_preference"
    }
    let personality: QuestionnaireAnswers["receptionist"]["personality"] = null
    if (r.personality != null) {
      if (typeof r.personality !== "string" || !PERSONALITIES.has(r.personality)) return null
      personality = r.personality as "friendly" | "professional" | "calm" | "reassuring"
    }
    const accent = r.accent === undefined ? null : text(r.accent, 40)
    const spokenLanguage = r.spokenLanguage === undefined ? null : text(r.spokenLanguage, 5)
    if (spokenLanguage && !LANG.test(spokenLanguage)) return null
    const additional = r.additionalLanguages === undefined ? [] : stringList(r.additionalLanguages, 4, 5)
    if (additional === undefined) return null
    if (additional.some(lang => !LANG.test(lang) || lang === spokenLanguage)) return null
    const receptionistName = r.receptionistName === undefined ? null : text(r.receptionistName, 40)
    const greeting = r.greeting === undefined ? null : text(r.greeting, 400)
    const pronunciationNotes = r.pronunciationNotes === undefined ? null : text(r.pronunciationNotes, 400)
    const communicationPreferences = r.communicationPreferences === undefined ? null : text(r.communicationPreferences, 800)
    if ([accent, spokenLanguage, receptionistName, greeting, pronunciationNotes, communicationPreferences].includes(undefined)) return null
    base.receptionist = {
      voicePresentation: voice,
      accent: accent ?? null,
      spokenLanguage: spokenLanguage ?? null,
      additionalLanguages: additional,
      personality,
      receptionistName: receptionistName ?? null,
      greeting: greeting ?? null,
      pronunciationNotes: pronunciationNotes ?? null,
      communicationPreferences: communicationPreferences ?? null,
    }
  }

  if (root.calls != null) {
    if (typeof root.calls !== "object" || Array.isArray(root.calls)) return null
    const c = root.calls as Record<string, unknown>
    const keys = [
      "newEnquiries", "existingCustomers", "urgentEnquiries", "callbackRequests", "complaints",
      "salesUnwanted", "unanswerable", "escalation", "specialInstructions", "enquiryDetails", "directContactRules",
    ]
    if (Object.keys(c).some(key => !keys.includes(key))) return null
    const fields = [
      "newEnquiries", "existingCustomers", "urgentEnquiries", "callbackRequests", "complaints",
      "salesUnwanted", "unanswerable", "escalation", "specialInstructions", "directContactRules",
    ] as const
    const parsed: Record<string, string | null> = {}
    for (const key of fields) {
      const value = c[key] === undefined ? null : text(c[key], 800)
      if (value === undefined) return null
      parsed[key] = value ?? null
    }
    const enquiryDetails = c.enquiryDetails === undefined ? [] : stringList(c.enquiryDetails, 8, 80, 3)
    if (enquiryDetails === undefined) return null
    base.calls = {
      newEnquiries: parsed.newEnquiries,
      existingCustomers: parsed.existingCustomers,
      urgentEnquiries: parsed.urgentEnquiries,
      callbackRequests: parsed.callbackRequests,
      complaints: parsed.complaints,
      salesUnwanted: parsed.salesUnwanted,
      unanswerable: parsed.unanswerable,
      escalation: parsed.escalation,
      specialInstructions: parsed.specialInstructions,
      enquiryDetails,
      directContactRules: parsed.directContactRules,
    }
  }

  if (root.notifications != null) {
    if (typeof root.notifications !== "object" || Array.isArray(root.notifications)) return null
    const n = root.notifications as Record<string, unknown>
    const keys = [
      "primaryRecipientName", "primaryRecipientEmail", "additionalEmails",
      "deliveryMethods", "urgentNotification", "summaryRequirements",
    ]
    if (Object.keys(n).some(key => !keys.includes(key))) return null
    const primaryRecipientName = n.primaryRecipientName === undefined ? null : text(n.primaryRecipientName, 120)
    const primaryRecipientEmail = n.primaryRecipientEmail === undefined ? null : text(n.primaryRecipientEmail, 200)
    const urgentNotification = n.urgentNotification === undefined ? null : text(n.urgentNotification, 800)
    const summaryRequirements = n.summaryRequirements === undefined ? null : text(n.summaryRequirements, 800)
    if ([primaryRecipientName, primaryRecipientEmail, urgentNotification, summaryRequirements].includes(undefined)) return null
    const additionalEmails = n.additionalEmails === undefined ? [] : stringList(n.additionalEmails, 5, 200)
    if (additionalEmails === undefined) return null
    let deliveryMethods: ("email")[] = ["email"]
    if (n.deliveryMethods !== undefined) {
      if (!Array.isArray(n.deliveryMethods) || n.deliveryMethods.length < 1 || n.deliveryMethods.length > 2) return null
      if (!n.deliveryMethods.every(item => item === "email")) return null
      deliveryMethods = ["email"]
    }
    base.notifications = {
      primaryRecipientName: primaryRecipientName ?? null,
      primaryRecipientEmail: primaryRecipientEmail ?? null,
      additionalEmails,
      deliveryMethods,
      urgentNotification: urgentNotification ?? null,
      summaryRequirements: summaryRequirements ?? null,
    }
  }

  return base
}

export function parseQuestionnaireUncertainty(value: unknown): QuestionnaireUncertainty | null {
  if (value == null) return {}
  if (typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (Object.keys(row).length > 80) return null
  const out: QuestionnaireUncertainty = {}
  for (const [key, entry] of Object.entries(row)) {
    if (!/^[a-z]+(\.[a-zA-Z]+)+$/.test(key) || key.length > 80) return null
    if (entry !== true) return null
    out[key] = true
  }
  return out
}

export function isQuestionnaireStep(value: unknown): value is QuestionnaireStep {
  return typeof value === "string" && (QUESTIONNAIRE_STEPS as readonly string[]).includes(value)
}

export function defaultWeeklyHours(): OpeningHourDay[] {
  return (["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const).map(day => (
    day === "sat" || day === "sun"
      ? { day, closed: true, opens: null, closes: null, breaks: [] }
      : { day, closed: false, opens: "09:00", closes: "17:30", breaks: [] }
  ))
}

export function emptyQuestionnaireAnswers(): QuestionnaireAnswers {
  return emptyAnswers()
}

export function suggestedGreeting(businessName: string | null): string {
  const name = businessName?.trim() || "our business"
  return `Thank you for calling ${name}. How can I help you today?`
}

/** Soft progress for Setup Centre — not a completion percentage of activation. */
export function questionnaireProgress(answers: QuestionnaireAnswers, uncertainty: QuestionnaireUncertainty): {
  answeredSections: number
  unsureCount: number
  unansweredHints: string[]
} {
  const unansweredHints: string[] = []
  let answeredSections = 0
  if (answers.business.description || answers.business.servicesProvided || answers.business.faqs.length > 0) answeredSections += 1
  else unansweredHints.push("Business details")
  if (answers.hours.timezone || answers.hours.openingHours) answeredSections += 1
  else unansweredHints.push("Working hours")
  if (answers.receptionist.voicePresentation || answers.receptionist.greeting || answers.receptionist.personality) answeredSections += 1
  else unansweredHints.push("Receptionist")
  if (answers.calls.enquiryDetails.length > 0 || answers.calls.newEnquiries || answers.calls.callbackRequests) answeredSections += 1
  else unansweredHints.push("Call handling")
  if (answers.notifications.primaryRecipientEmail || answers.notifications.urgentNotification) answeredSections += 1
  else unansweredHints.push("Enquiry notifications")
  return { answeredSections, unsureCount: Object.keys(uncertainty).length, unansweredHints }
}
