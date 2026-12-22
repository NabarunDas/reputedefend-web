import type { QuestionnaireAnswers, QuestionnaireLocationOverride } from "./setup-questionnaire-types"
import {
  NO_ACCENT_PREFERENCE,
  NO_CALLBACK_ARRANGEMENT,
  NO_DIRECT_CONTACT,
  NO_EXCEPTIONAL_HOURS,
  NO_OUT_OF_HOURS,
  NO_URGENT_ARRANGEMENT,
  callInstruction,
  isCallInstructionCode,
} from "./preference-instruction-map"

const SHORT_DAY = {
  mon: "monday",
  tue: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
} as const

type WeekDay = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday"

export type PreferenceGap = {
  path: string
  label: string
  reason: "missing" | "outstanding"
}

const DAY_LABEL: Record<WeekDay, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
}

export type AdoptedCommercialPreferences = {
  timezone: string
  openingHours: {
    day: WeekDay
    closed: boolean
    opens: string | null
    closes: string | null
    breaks: { starts: string; ends: string }[]
  }[]
  exceptionalHours: string
  outOfHours: string
  greeting: string
  enquiryDetails: string[]
  callbackInstructions: string
  callbackWindows: { day: WeekDay; starts: string; ends: string }[]
  urgentRules: string
  directContactRules: string
  specialInstructions: string | null
  voicePresentation: "female" | "male" | "no_preference"
  accent: string
  spokenLanguage: string
  additionalLanguages: string[]
  pronunciationNotes: string | null
}

function bounded(value: string | null | undefined, min: number, max: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) return null
  return trimmed
}

export function isLegacyCallbackHolidayNote(value: string): boolean {
  const text = value.trim()
  const holiday = /\b(holiday|bank holidays?|closed|christmas|boxing day|new year|easter)\b/i.test(text)
  const callbackLike = /\b(weekdays?|callback)\b/i.test(text)
    && /\b(\d{1,2}(:\d{2})?\s*(am|pm)|[01]?\d:[0-5]\d)\b/i.test(text)
  return callbackLike && !holiday
}

export function operationalExceptionalHours(
  exceptionalHours: string | null | undefined,
  holidayNotes: string | null | undefined,
): string {
  const exceptional = bounded(exceptionalHours, 10, 400)
  const holidayRaw = bounded(holidayNotes, 10, 400)
  const holiday = holidayRaw && !isLegacyCallbackHolidayNote(holidayRaw) ? holidayRaw : null
  if (exceptional && holiday && holiday !== exceptional) {
    return `${exceptional} Holiday notes: ${holiday}`.slice(0, 400)
  }
  return exceptional ?? holiday ?? NO_EXCEPTIONAL_HOURS
}

function clock(value: unknown): string | null {
  return typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value) ? value : null
}

function mergeAnswers(
  answers: QuestionnaireAnswers,
  locationId: string,
  overrides: QuestionnaireLocationOverride[],
): QuestionnaireAnswers {
  const override = overrides.find(item => item.locationId === locationId)
  if (!override) return answers
  return {
    ...answers,
    hours: { ...answers.hours, ...(override.hours ?? {}) },
    calls: { ...answers.calls, ...(override.calls ?? {}) },
  }
}

function fail(missing: PreferenceGap[]): { ok: false; reason: "incomplete_preferences"; missing: PreferenceGap[] } {
  return { ok: false, reason: "incomplete_preferences", missing }
}

export function mapSetupPreferenceToCommercial(
  answers: QuestionnaireAnswers,
  locationId: string,
  overrides: QuestionnaireLocationOverride[] = [],
): { ok: true; preferences: AdoptedCommercialPreferences; outstanding: PreferenceGap[] } | { ok: false; reason: "incomplete_preferences"; missing: PreferenceGap[] } {
  const merged = mergeAnswers(answers, locationId, overrides)
  const outstanding: PreferenceGap[] = []
  const timezone = bounded(merged.hours.timezone, 3, 80)
  if (!timezone || !timezone.includes("/")) {
    return fail([{ path: "hours.timezone", label: "Timezone", reason: "missing" }])
  }
  const greeting = bounded(merged.receptionist.greeting, 10, 400)
  if (!greeting) {
    return fail([{ path: "receptionist.greeting", label: "Welcome greeting", reason: "missing" }])
  }
  const spokenLanguage = bounded(merged.receptionist.spokenLanguage, 2, 12)
  if (!spokenLanguage || !/^[a-z]{2}(-[A-Z]{2})?$/.test(spokenLanguage)) {
    return fail([{ path: "receptionist.spokenLanguage", label: "Primary language", reason: "missing" }])
  }
  const voice = merged.receptionist.voicePresentation
  if (voice !== "female" && voice !== "male" && voice !== "no_preference") {
    return fail([{ path: "receptionist.voicePresentation", label: "Preferred voice", reason: "missing" }])
  }
  const accentRaw = bounded(merged.receptionist.accent, 2, 40)
  const accent = accentRaw && !/voice_/i.test(accentRaw) ? accentRaw : NO_ACCENT_PREFERENCE
  const exceptionalHours = operationalExceptionalHours(merged.hours.exceptionalHours, merged.hours.holidayNotes)
  const outOfHours = bounded(merged.hours.outOfHours, 10, 800) ?? NO_OUT_OF_HOURS
  const approvedContact = bounded(merged.calls.directContactRules, 10, 800)
  const directContactRules = approvedContact ?? NO_DIRECT_CONTACT
  if (!approvedContact && merged.calls.escalation === "share_approved_contact") {
    outstanding.push({
      path: "calls.directContactRules",
      label: "Approved direct contact",
      reason: "outstanding",
    })
  }
  const hoursMissing = fail([{ path: "hours.openingHours", label: "Opening hours", reason: "missing" }])
  const openingSource = merged.hours.openingHours
  if (!Array.isArray(openingSource) || openingSource.length !== 7) return hoursMissing
  const seen = new Set<string>()
  const openingHours: AdoptedCommercialPreferences["openingHours"] = []
  for (const row of openingSource) {
    const day = SHORT_DAY[row.day]
    if (!day || seen.has(day)) return hoursMissing
    seen.add(day)
    if (typeof row.closed !== "boolean" || !Array.isArray(row.breaks) || row.breaks.length > 3) return hoursMissing
    const breaks: { starts: string; ends: string }[] = []
    for (const item of row.breaks) {
      const starts = clock(item.starts)
      const ends = clock(item.ends)
      if (!starts || !ends || ends <= starts) return hoursMissing
      breaks.push({ starts, ends })
    }
    if (row.closed) {
      if (row.opens !== null || row.closes !== null || breaks.length !== 0) return hoursMissing
      openingHours.push({ day, closed: true, opens: null, closes: null, breaks: [] })
    } else {
      const opens = clock(row.opens)
      const closes = clock(row.closes)
      if (!opens || !closes || opens === closes) return hoursMissing
      openingHours.push({ day, closed: false, opens, closes, breaks })
    }
  }
  if (seen.size !== 7) return hoursMissing

  const details = (merged.calls.enquiryDetails ?? [])
    .map(item => bounded(item, 3, 80))
    .filter((item): item is string => item != null)
  if (details.length < 1 || details.length > 8) {
    return fail([{ path: "calls.enquiryDetails", label: "Enquiry details", reason: "missing" }])
  }

  const callbackWindows: AdoptedCommercialPreferences["callbackWindows"] = []
  for (const item of merged.hours.callbackWindows ?? []) {
    const day = SHORT_DAY[item.day]
    const starts = clock(item.starts)
    const ends = clock(item.ends)
    if (!day || !starts || !ends || ends <= starts) {
      return fail([{ path: "hours.callbackWindows", label: "Callback windows", reason: "missing" }])
    }
    callbackWindows.push({ day, starts, ends })
    if (callbackWindows.length > 14) {
      return fail([{ path: "hours.callbackWindows", label: "Callback windows", reason: "missing" }])
    }
  }

  const windowNote = callbackWindows.length === 0
    ? ""
    : callbackWindows.map(item => `${DAY_LABEL[item.day]} ${item.starts}–${item.ends}`).join(", ")
  const callbackBase = callInstruction(merged.calls.callbackRequests) ?? NO_CALLBACK_ARRANGEMENT
  const callbackInstructions = (
    isCallInstructionCode(merged.calls.callbackRequests?.trim() ?? "")
    && merged.calls.callbackRequests?.trim() === "offer_callback"
    && windowNote
      ? `Offer a callback only inside these approved windows: ${windowNote}. This is not a guaranteed appointment or a guaranteed callback.`
      : callbackBase
  ).slice(0, 800)

  const urgentWritten = bounded(merged.hours.urgentRules, 10, 800)
  const urgentRules = urgentWritten ?? callInstruction(merged.calls.urgentEnquiries) ?? NO_URGENT_ARRANGEMENT

  const scenarios = [
    merged.calls.newEnquiries,
    merged.calls.existingCustomers,
    merged.calls.urgentEnquiries,
    merged.calls.callbackRequests,
    merged.calls.complaints,
    merged.calls.salesUnwanted,
    merged.calls.unanswerable,
    merged.calls.escalation,
  ]
  const specialInstructions = merged.calls.specialInstructions == null
    ? null
    : bounded(merged.calls.specialInstructions, 1, 1000)
  if (merged.calls.specialInstructions != null && specialInstructions == null) {
    return fail([{ path: "calls.specialInstructions", label: "Special call instructions", reason: "missing" }])
  }
  if (scenarios.some(item => item === "follow_extra_instructions") && (specialInstructions == null || specialInstructions.length < 10)) {
    return fail([{ path: "calls.specialInstructions", label: "Special call instructions", reason: "missing" }])
  }

  const additionalLanguages = (merged.receptionist.additionalLanguages ?? [])
    .map(item => bounded(item, 2, 5))
    .filter((item): item is string => item != null)
  if (additionalLanguages.length > 4) {
    return fail([{ path: "receptionist.additionalLanguages", label: "Additional languages", reason: "missing" }])
  }

  const pronunciationNotes = merged.receptionist.pronunciationNotes == null
    ? null
    : bounded(merged.receptionist.pronunciationNotes, 1, 400)
  if (merged.receptionist.pronunciationNotes != null && pronunciationNotes == null) {
    return fail([{ path: "receptionist.pronunciationNotes", label: "Pronunciation notes", reason: "missing" }])
  }

  return {
    ok: true,
    outstanding,
    preferences: {
      timezone,
      openingHours,
      exceptionalHours,
      outOfHours,
      greeting,
      enquiryDetails: details,
      callbackInstructions,
      callbackWindows,
      urgentRules,
      directContactRules,
      specialInstructions,
      voicePresentation: voice,
      accent,
      spokenLanguage,
      additionalLanguages,
      pronunciationNotes,
    },
  }
}
