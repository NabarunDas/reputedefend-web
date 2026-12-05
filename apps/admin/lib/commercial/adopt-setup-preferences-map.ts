import type { QuestionnaireAnswers, QuestionnaireLocationOverride } from "./setup-questionnaire-types"

const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const
const SHORT_DAY = {
  mon: "monday",
  tue: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
} as const

type WeekDay = (typeof WEEK)[number]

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

export function mapSetupPreferenceToCommercial(
  answers: QuestionnaireAnswers,
  locationId: string,
  overrides: QuestionnaireLocationOverride[] = [],
): { ok: true; preferences: AdoptedCommercialPreferences } | { ok: false; reason: "incomplete_preferences" } {
  const merged = mergeAnswers(answers, locationId, overrides)
  const timezone = bounded(merged.hours.timezone, 3, 80)
  if (!timezone || !timezone.includes("/")) return { ok: false, reason: "incomplete_preferences" }
  const exceptionalHours = bounded(merged.hours.exceptionalHours, 10, 400)
  const outOfHours = bounded(merged.hours.outOfHours, 10, 800)
  const greeting = bounded(merged.receptionist.greeting, 10, 400)
  const callbackInstructions = bounded(merged.calls.callbackRequests, 10, 800)
  const urgentRules = bounded(merged.hours.urgentRules ?? merged.calls.urgentEnquiries, 10, 800)
  const directContactRules = bounded(merged.calls.directContactRules, 10, 800)
  const accent = bounded(merged.receptionist.accent, 2, 40)
  const spokenLanguage = bounded(merged.receptionist.spokenLanguage, 2, 5)
  if (!exceptionalHours || !outOfHours || !greeting || !callbackInstructions || !urgentRules || !directContactRules) {
    return { ok: false, reason: "incomplete_preferences" }
  }
  if (!accent || !spokenLanguage) return { ok: false, reason: "incomplete_preferences" }
  const voice = merged.receptionist.voicePresentation
  if (voice !== "female" && voice !== "male" && voice !== "no_preference") {
    return { ok: false, reason: "incomplete_preferences" }
  }
  const openingSource = merged.hours.openingHours
  if (!Array.isArray(openingSource) || openingSource.length !== 7) {
    return { ok: false, reason: "incomplete_preferences" }
  }
  const seen = new Set<string>()
  const openingHours: AdoptedCommercialPreferences["openingHours"] = []
  for (const row of openingSource) {
    const day = SHORT_DAY[row.day]
    if (!day || seen.has(day)) return { ok: false, reason: "incomplete_preferences" }
    seen.add(day)
    if (typeof row.closed !== "boolean" || !Array.isArray(row.breaks) || row.breaks.length > 3) {
      return { ok: false, reason: "incomplete_preferences" }
    }
    const breaks: { starts: string; ends: string }[] = []
    for (const item of row.breaks) {
      const starts = clock(item.starts)
      const ends = clock(item.ends)
      if (!starts || !ends || ends <= starts) return { ok: false, reason: "incomplete_preferences" }
      breaks.push({ starts, ends })
    }
    if (row.closed) {
      if (row.opens !== null || row.closes !== null || breaks.length !== 0) {
        return { ok: false, reason: "incomplete_preferences" }
      }
      openingHours.push({ day, closed: true, opens: null, closes: null, breaks: [] })
    } else {
      const opens = clock(row.opens)
      const closes = clock(row.closes)
      if (!opens || !closes || opens === closes) return { ok: false, reason: "incomplete_preferences" }
      openingHours.push({ day, closed: false, opens, closes, breaks })
    }
  }
  if (seen.size !== 7) return { ok: false, reason: "incomplete_preferences" }

  const details = (merged.calls.enquiryDetails ?? [])
    .map(item => bounded(item, 3, 80))
    .filter((item): item is string => item != null)
  if (details.length < 1 || details.length > 8) return { ok: false, reason: "incomplete_preferences" }

  const callbackWindows: AdoptedCommercialPreferences["callbackWindows"] = []
  for (const item of merged.hours.callbackWindows ?? []) {
    const day = SHORT_DAY[item.day]
    const starts = clock(item.starts)
    const ends = clock(item.ends)
    if (!day || !starts || !ends || ends <= starts) return { ok: false, reason: "incomplete_preferences" }
    callbackWindows.push({ day, starts, ends })
    if (callbackWindows.length > 14) return { ok: false, reason: "incomplete_preferences" }
  }

  const additionalLanguages = (merged.receptionist.additionalLanguages ?? [])
    .map(item => bounded(item, 2, 5))
    .filter((item): item is string => item != null)
  if (additionalLanguages.length > 4) return { ok: false, reason: "incomplete_preferences" }

  const specialInstructions = merged.calls.specialInstructions == null
    ? null
    : bounded(merged.calls.specialInstructions, 1, 1000)
  if (merged.calls.specialInstructions != null && specialInstructions == null) {
    return { ok: false, reason: "incomplete_preferences" }
  }
  const pronunciationNotes = merged.receptionist.pronunciationNotes == null
    ? null
    : bounded(merged.receptionist.pronunciationNotes, 1, 400)
  if (merged.receptionist.pronunciationNotes != null && pronunciationNotes == null) {
    return { ok: false, reason: "incomplete_preferences" }
  }

  return {
    ok: true,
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
