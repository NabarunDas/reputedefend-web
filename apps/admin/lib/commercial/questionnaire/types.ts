/**
 * Admin copy of the shared questionnaire contract used for assisted editing.
 * Kept inside the admin package so Next/tsc do not resolve customer `@/` paths.
 * Draft answers are not confirmed commercial preferences or service activation.
 */

import { isCallHandlingPreference } from "./call-options"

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

/** Draft FAQs may be partial. Only complete pairs are final approved FAQs. */
export function isCompleteFaqEntry(entry: FaqEntry): boolean {
  return entry.question.trim().length > 0 && entry.answer.trim().length > 0
}

/**
 * Final approved FAQ pairs for receptionist configuration and similar confirmed
 * outputs. Incomplete draft cards stay in questionnaire answers/submissions but
 * must not feed confirmed configuration.
 */
export function approvedFaqEntries(entries: readonly FaqEntry[]): FaqEntry[] {
  return entries.filter(isCompleteFaqEntry).map(entry => ({
    question: entry.question.trim(),
    answer: entry.answer.trim(),
  }))
}

export function formatFaqEntriesForReview(entries: readonly FaqEntry[]): string | null {
  if (entries.length === 0) return null
  return entries.map(entry => {
    if (isCompleteFaqEntry(entry)) return `${entry.question.trim()} — ${entry.answer.trim()}`
    const question = entry.question.trim() || "(question still needed)"
    const answer = entry.answer.trim() || "(answer still needed)"
    return `Incomplete: ${question} — ${answer}`
  }).join("\n")
}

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

export const CALLBACK_DAYS: OpeningHourDay["day"][] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

export const CALLBACK_DAY_LABELS: Record<OpeningHourDay["day"], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}

export function formatCallbackWindows(windows: CallbackWindow[] | null | undefined): string | null {
  if (!windows || windows.length === 0) return null
  return windows
    .map(window => `${CALLBACK_DAY_LABELS[window.day] ?? window.day} ${window.starts}–${window.ends}`)
    .join("; ")
}

export type CallbackWindowAppendResult =
  | { ok: true; windows: CallbackWindow[] }
  | { ok: false; reason: "time" | "days" | "limit" }

export function appendCallbackWindows(
  existing: CallbackWindow[] | null | undefined,
  days: readonly OpeningHourDay["day"][],
  starts: string,
  ends: string,
): CallbackWindowAppendResult {
  if (!TIME.test(starts) || !TIME.test(ends) || ends <= starts) return { ok: false, reason: "time" }
  const uniqueDays = [...new Set(days.filter(day => DAYS.has(day)))]
  if (uniqueDays.length === 0) return { ok: false, reason: "days" }
  const windows = [...(existing ?? [])]
  for (const day of uniqueDays) {
    if (windows.some(window => window.day === day && window.starts === starts && window.ends === ends)) continue
    windows.push({ day, starts, ends })
  }
  if (windows.length > 14) return { ok: false, reason: "limit" }
  return { ok: true, windows }
}

export function removeCallbackWindow(
  existing: CallbackWindow[] | null | undefined,
  index: number,
): CallbackWindow[] | null {
  const windows = [...(existing ?? [])]
  if (index < 0 || index >= windows.length) return existing ?? null
  windows.splice(index, 1)
  return windows.length === 0 ? null : windows
}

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

/** FAQ side text may be blank in drafts; over-length or non-strings are rejected. */
function faqSide(value: unknown, max: number): string | undefined {
  if (value === null || value === undefined) return ""
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed.length > max) return undefined
  return trimmed
}

function faqs(value: unknown): FaqEntry[] | undefined {
  if (!Array.isArray(value) || value.length > 12) return undefined
  const rows: FaqEntry[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return undefined
    const row = entry as Record<string, unknown>
    const question = faqSide(row.question, 200)
    const answer = faqSide(row.answer, 800)
    if (question === undefined || answer === undefined) return undefined
    // Keep partial and blank cards so customers can save and resume them.
    // Confirmed receptionist configuration must use approvedFaqEntries() only.
    rows.push({ question, answer })
  }
  return rows
}

function stringList(
  value: unknown,
  maxItems: number,
  maxLen: number,
  minLen = 1,
  options: { rejectDuplicates?: boolean } = {},
): string[] | undefined {
  if (!Array.isArray(value) || value.length > maxItems) return undefined
  const rows: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== "string") return undefined
    const trimmed = entry.trim()
    if (trimmed.length < minLen || trimmed.length > maxLen) return undefined
    const key = trimmed.toLowerCase()
    if (seen.has(key)) {
      if (options.rejectDuplicates) return undefined
      continue
    }
    seen.add(key)
    rows.push(trimmed)
  }
  return rows
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Strict location-override contract. Empty array means “no override edits in this request”. */
export function parseQuestionnaireLocationOverrides(
  value: unknown,
  allowedLocationIds?: ReadonlySet<string>,
): QuestionnaireLocationOverride[] | null {
  if (!Array.isArray(value) || value.length > 20) return null
  const rows: QuestionnaireLocationOverride[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null
    const row = entry as Record<string, unknown>
    const keys = Object.keys(row)
    if (keys.some(key => !["locationId", "locationName", "hours", "calls"].includes(key))) return null
    if (typeof row.locationId !== "string" || !UUID.test(row.locationId)) return null
    if (typeof row.locationName !== "string") return null
    const locationName = text(row.locationName, 120)
    if (!locationName) return null
    if (seen.has(row.locationId.toLowerCase())) return null
    seen.add(row.locationId.toLowerCase())
    if (allowedLocationIds && !allowedLocationIds.has(row.locationId)) return null
    let hours: Partial<QuestionnaireAnswers["hours"]> | null | undefined
    if (row.hours === null) hours = null
    else if (row.hours !== undefined) {
      const parsed = parseQuestionnaireAnswers({ hours: row.hours })
      if (!parsed) return null
      hours = parsed.hours
    }
    let calls: Partial<QuestionnaireAnswers["calls"]> | null | undefined
    if (row.calls === null) calls = null
    else if (row.calls !== undefined) {
      const parsed = parseQuestionnaireAnswers({ calls: row.calls })
      if (!parsed) return null
      calls = parsed.calls
    }
    rows.push({
      locationId: row.locationId,
      locationName,
      ...(hours !== undefined ? { hours } : {}),
      ...(calls !== undefined ? { calls } : {}),
    })
  }
  return rows
}

export type ReviewFieldKind = "provided" | "suggested" | "unanswered" | "needs_help"

export type ReviewField = {
  key: string
  label: string
  value: string | null
  kind: ReviewFieldKind
}

export type ReviewSection = {
  step: QuestionnaireStep
  label: string
  fields: ReviewField[]
  complete: boolean
}

function displayValue(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) {
    if (value.length === 0) return null
    if (value.every(item => typeof item === "string")) return value.join(", ")
    return JSON.stringify(value)
  }
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

function fieldKind(
  path: string,
  current: unknown,
  baseline: unknown,
  uncertainty: QuestionnaireUncertainty,
): ReviewFieldKind {
  if (uncertainty[path]) return "needs_help"
  const shown = displayValue(current)
  if (!shown) return "unanswered"
  const base = displayValue(baseline)
  if (base != null && base === shown) return "suggested"
  return "provided"
}

/** Grouped review model. Suggested defaults are not treated as completed answers. */
export function buildQuestionnaireReview(
  answers: QuestionnaireAnswers,
  uncertainty: QuestionnaireUncertainty,
  baseline: QuestionnaireAnswers,
): ReviewSection[] {
  const sections: ReviewSection[] = []

  const businessFields: ReviewField[] = [
    ["business.tradingName", "Trading name", answers.business.tradingName, baseline.business.tradingName],
    ["business.customerFacingName", "Name callers should hear", answers.business.customerFacingName, baseline.business.customerFacingName],
    ["business.website", "Website", answers.business.website, baseline.business.website],
    ["business.description", "Brief description", answers.business.description, baseline.business.description],
    ["business.servicesProvided", "Services you provide", answers.business.servicesProvided, baseline.business.servicesProvided],
    ["business.areasCovered", "Areas you cover", answers.business.areasCovered, baseline.business.areasCovered],
    ["business.servicesNotProvided", "Services you do not provide", answers.business.servicesNotProvided, baseline.business.servicesNotProvided],
    ["business.faqs", "FAQs", formatFaqEntriesForReview(answers.business.faqs), formatFaqEntriesForReview(baseline.business.faqs)],
    ["business.otherKnowledge", "Other useful knowledge", answers.business.otherKnowledge, baseline.business.otherKnowledge],
  ].map(([key, label, value, base]) => ({
    key: key as string,
    label: label as string,
    value: displayValue(value),
    kind: fieldKind(key as string, value, base, uncertainty),
  }))
  sections.push({
    step: "business",
    label: QUESTIONNAIRE_STEP_LABELS.business,
    fields: businessFields,
    complete: businessFields.some(field => field.kind === "provided"),
  })

  const hoursFields: ReviewField[] = [
    ["hours.timezone", "Timezone", answers.hours.timezone, baseline.hours.timezone],
    ["hours.openingHours", "Opening hours", answers.hours.openingHours, baseline.hours.openingHours],
    ["hours.exceptionalHours", "Holiday and exceptional hours", answers.hours.exceptionalHours, baseline.hours.exceptionalHours],
    ["hours.holidayNotes", "Holiday notes", answers.hours.holidayNotes, baseline.hours.holidayNotes],
    ["hours.callbackWindows", "Preferred callback windows", answers.hours.callbackWindows, baseline.hours.callbackWindows],
    ["hours.outOfHours", "Out-of-hours handling", answers.hours.outOfHours, baseline.hours.outOfHours],
    ["hours.urgentRules", "Emergency availability", answers.hours.urgentRules, baseline.hours.urgentRules],
  ].map(([key, label, value, base]) => ({
    key: key as string,
    label: label as string,
    value: key === "hours.openingHours" && Array.isArray(value)
      ? (value as OpeningHourDay[]).map(day => (
        day.closed ? `${day.day}: closed` : `${day.day}: ${day.opens}-${day.closes}`
      )).join("; ")
      : key === "hours.callbackWindows"
        ? formatCallbackWindows(value as CallbackWindow[] | null)
        : displayValue(value),
    kind: fieldKind(key as string, value, base, uncertainty),
  }))
  sections.push({
    step: "hours",
    label: QUESTIONNAIRE_STEP_LABELS.hours,
    fields: hoursFields,
    complete: hoursFields.some(field => field.kind === "provided"),
  })

  const receptionistFields: ReviewField[] = [
    ["receptionist.voicePresentation", "Preferred voice", answers.receptionist.voicePresentation, baseline.receptionist.voicePresentation],
    ["receptionist.accent", "Preferred accent", answers.receptionist.accent, baseline.receptionist.accent],
    ["receptionist.spokenLanguage", "Primary language", answers.receptionist.spokenLanguage, baseline.receptionist.spokenLanguage],
    ["receptionist.additionalLanguages", "Additional languages", answers.receptionist.additionalLanguages, baseline.receptionist.additionalLanguages],
    ["receptionist.personality", "Personality", answers.receptionist.personality, baseline.receptionist.personality],
    ["receptionist.receptionistName", "Receptionist name", answers.receptionist.receptionistName, baseline.receptionist.receptionistName],
    ["receptionist.greeting", "Welcome greeting", answers.receptionist.greeting, baseline.receptionist.greeting],
    ["receptionist.pronunciationNotes", "Pronunciation notes", answers.receptionist.pronunciationNotes, baseline.receptionist.pronunciationNotes],
    ["receptionist.communicationPreferences", "Communication preferences", answers.receptionist.communicationPreferences, baseline.receptionist.communicationPreferences],
  ].map(([key, label, value, base]) => ({
    key: key as string,
    label: label as string,
    value: displayValue(value),
    kind: fieldKind(key as string, value, base, uncertainty),
  }))
  sections.push({
    step: "receptionist",
    label: QUESTIONNAIRE_STEP_LABELS.receptionist,
    fields: receptionistFields,
    complete: receptionistFields.some(field => field.kind === "provided"),
  })

  const callFields: ReviewField[] = [
    ["calls.newEnquiries", "New enquiries", answers.calls.newEnquiries, baseline.calls.newEnquiries],
    ["calls.existingCustomers", "Existing customer calls", answers.calls.existingCustomers, baseline.calls.existingCustomers],
    ["calls.urgentEnquiries", "Urgent enquiries", answers.calls.urgentEnquiries, baseline.calls.urgentEnquiries],
    ["calls.callbackRequests", "Callback requests", answers.calls.callbackRequests, baseline.calls.callbackRequests],
    ["calls.complaints", "Complaints", answers.calls.complaints, baseline.calls.complaints],
    ["calls.salesUnwanted", "Sales or unwanted calls", answers.calls.salesUnwanted, baseline.calls.salesUnwanted],
    ["calls.unanswerable", "Questions the receptionist cannot answer", answers.calls.unanswerable, baseline.calls.unanswerable],
    ["calls.escalation", "Escalation and direct contact", answers.calls.escalation, baseline.calls.escalation],
    ["calls.specialInstructions", "Special instructions", answers.calls.specialInstructions, baseline.calls.specialInstructions],
    ["calls.enquiryDetails", "Details to capture", answers.calls.enquiryDetails, baseline.calls.enquiryDetails],
    ["calls.directContactRules", "Direct contact rules", answers.calls.directContactRules, baseline.calls.directContactRules],
  ].map(([key, label, value, base]) => ({
    key: key as string,
    label: label as string,
    value: displayValue(value),
    kind: fieldKind(key as string, value, base, uncertainty),
  }))
  sections.push({
    step: "calls",
    label: QUESTIONNAIRE_STEP_LABELS.calls,
    fields: callFields,
    complete: callFields.some(field => field.kind === "provided"),
  })

  const notificationFields: ReviewField[] = [
    ["notifications.primaryRecipientName", "Primary recipient name", answers.notifications.primaryRecipientName, baseline.notifications.primaryRecipientName],
    ["notifications.primaryRecipientEmail", "Primary recipient email", answers.notifications.primaryRecipientEmail, baseline.notifications.primaryRecipientEmail],
    ["notifications.additionalEmails", "Additional recipients", answers.notifications.additionalEmails, baseline.notifications.additionalEmails],
    ["notifications.urgentNotification", "Urgent notifications", answers.notifications.urgentNotification, baseline.notifications.urgentNotification],
    ["notifications.summaryRequirements", "Summary requirements", answers.notifications.summaryRequirements, baseline.notifications.summaryRequirements],
  ].map(([key, label, value, base]) => ({
    key: key as string,
    label: label as string,
    value: displayValue(value),
    kind: fieldKind(key as string, value, base, uncertainty),
  }))
  sections.push({
    step: "notifications",
    label: QUESTIONNAIRE_STEP_LABELS.notifications,
    fields: notificationFields,
    complete: notificationFields.some(field => field.kind === "provided"),
  })

  return sections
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
    const additional = r.additionalLanguages === undefined
      ? []
      : stringList(r.additionalLanguages, 4, 5, 1, { rejectDuplicates: true })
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
    const preferenceFields = [
      "newEnquiries", "existingCustomers", "urgentEnquiries", "callbackRequests", "complaints",
      "salesUnwanted", "unanswerable", "escalation",
    ] as const
    const freeTextFields = ["specialInstructions", "directContactRules"] as const
    const parsed: Record<string, string | null> = {}
    for (const key of preferenceFields) {
      if (c[key] === undefined || c[key] === null) {
        parsed[key] = null
        continue
      }
      if (typeof c[key] !== "string") return null
      const trimmed = c[key].trim()
      if (!trimmed) {
        parsed[key] = null
        continue
      }
      if (!isCallHandlingPreference(trimmed)) return null
      parsed[key] = trimmed
    }
    for (const key of freeTextFields) {
      const value = c[key] === undefined ? null : text(c[key], 800)
      if (value === undefined) return null
      parsed[key] = value ?? null
    }
    const enquiryDetails = c.enquiryDetails === undefined
      ? []
      : stringList(c.enquiryDetails, 8, 80, 3, { rejectDuplicates: true })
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
    const additionalEmails = n.additionalEmails === undefined
      ? []
      : stringList(n.additionalEmails, 5, 200, 1, { rejectDuplicates: true })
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

export function openingHoursSaved(answers: QuestionnaireAnswers): boolean {
  return Array.isArray(answers.hours.openingHours) && answers.hours.openingHours.length === 7
}

/** Persist the suggested week exactly as shown. Does not invent a different schedule. */
export function acceptSuggestedOpeningHours(answers: QuestionnaireAnswers): QuestionnaireAnswers {
  if (openingHoursSaved(answers)) return answers
  return {
    ...answers,
    hours: { ...answers.hours, openingHours: defaultWeeklyHours() },
  }
}

export function emptyQuestionnaireAnswers(): QuestionnaireAnswers {
  return emptyAnswers()
}

export function suggestedGreeting(businessName: string | null): string {
  const name = businessName?.trim() || "our business"
  return `Thank you for calling ${name}. How can I help you today?`
}

/** Soft progress for Setup Centre — suggested defaults alone do not count as completed. */
export function questionnaireProgress(
  answers: QuestionnaireAnswers,
  uncertainty: QuestionnaireUncertainty,
  baseline: QuestionnaireAnswers = emptyAnswers(),
): {
  answeredSections: number
  unsureCount: number
  unansweredHints: string[]
} {
  const review = buildQuestionnaireReview(answers, uncertainty, baseline)
  const unansweredHints = review
    .filter(section => !section.complete)
    .map(section => section.label)
  return {
    answeredSections: review.filter(section => section.complete).length,
    unsureCount: Object.keys(uncertainty).length,
    unansweredHints,
  }
}

/** Suggested starting answers shown before the customer confirms anything. */
export function suggestedQuestionnaireAnswers(prepopulate: QuestionnairePrepopulate): QuestionnaireAnswers {
  const base = emptyAnswers()
  base.business.tradingName = prepopulate.tradingName
  base.business.customerFacingName = prepopulate.tradingName
  base.hours.timezone = prepopulate.timezoneHint
  base.receptionist.greeting = suggestedGreeting(prepopulate.tradingName)
  base.receptionist.spokenLanguage = "en-GB"
  base.receptionist.voicePresentation = "no_preference"
  base.notifications.primaryRecipientName = prepopulate.contactName
  base.notifications.primaryRecipientEmail = prepopulate.contactEmail
  base.calls.enquiryDetails = [
    "Caller name",
    "Telephone number",
    "Reason for calling",
    "Preferred callback time",
  ]
  base.calls.newEnquiries = "capture_details_and_message"
  base.calls.existingCustomers = "offer_callback"
  base.calls.urgentEnquiries = "escalate_urgently"
  base.calls.callbackRequests = "offer_callback"
  base.calls.complaints = "capture_details_and_message"
  base.calls.salesUnwanted = "polite_decline"
  base.calls.unanswerable = "offer_callback"
  base.calls.escalation = "share_approved_contact"
  return base
}
