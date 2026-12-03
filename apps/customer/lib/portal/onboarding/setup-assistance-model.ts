/**
 * Client-safe assistance / consultation types and parsers.
 * Server load/command stay in setup-assistance.ts (server-only).
 */

const QUESTIONNAIRE_STEPS = [
  "business",
  "hours",
  "receptionist",
  "calls",
  "notifications",
  "review",
] as const

type QuestionnaireStep = (typeof QUESTIONNAIRE_STEPS)[number]

function isQuestionnaireStep(value: unknown): value is QuestionnaireStep {
  return typeof value === "string" && (QUESTIONNAIRE_STEPS as readonly string[]).includes(value)
}

export const SETUP_ASSISTANCE_CONFIRMATION =
  "Your setup assistance request has been received.\n\nOur team will contact you to arrange a suitable time. You can continue answering your setup questions whenever you like."

export const ASSISTANCE_CONTACT_METHODS = ["telephone", "video", "either"] as const
export type AssistanceContactMethod = (typeof ASSISTANCE_CONTACT_METHODS)[number]

export const ASSISTANCE_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const
export type AssistanceDay = (typeof ASSISTANCE_DAYS)[number]

export const ASSISTANCE_DAY_LABELS: Record<AssistanceDay, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}

export type AssistanceStatus = "open" | "resolved" | "cancelled"

export type ConsultationStatus =
  | "to_arrange"
  | "requested"
  | "arranged"
  | "completed"
  | "cancelled"
  | "reschedule_required"

export type SetupAssistanceView = {
  status: AssistanceStatus
  contactMethod: AssistanceContactMethod
  preferredDays: AssistanceDay[]
  preferredTimeWindow: string | null
  timezone: string
  notes: string | null
  updatedAt: string
  recordVersion: number
}

/** Customer-safe consultation projection. Never includes internal_notes. */
export type SetupConsultationView = {
  status: ConsultationStatus
  arrangedAt: string | null
  arrangedTimezone: string | null
  contactMethod: AssistanceContactMethod | null
  meetingDetails: string | null
  customerNotes: string | null
  completedAt: string | null
}

export type SetupAssistancePayload = {
  contactMethod: AssistanceContactMethod
  preferredDays: AssistanceDay[]
  preferredTimeWindow: string | null
  timezone: string
  notes: string | null
  questionnaireStep: QuestionnaireStep | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
}

export type SetupAssistanceContact = {
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  timezoneHint: string | null
}

const CONTACT_METHODS = new Set<string>(ASSISTANCE_CONTACT_METHODS)
const DAYS = new Set<string>(ASSISTANCE_DAYS)
const ASSISTANCE_STATUSES = new Set<string>(["open", "resolved", "cancelled"])
const CONSULTATION_STATUSES = new Set<string>([
  "to_arrange",
  "requested",
  "arranged",
  "completed",
  "cancelled",
  "reschedule_required",
])

function textField(value: unknown, max: number, allowNull = true): string | null | undefined {
  if (value === null) return allowNull ? null : undefined
  if (value === undefined) return allowNull ? null : undefined
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0) return allowNull ? null : undefined
  if (trimmed.length > max) return undefined
  return trimmed
}

export function isAssistanceContactMethod(value: unknown): value is AssistanceContactMethod {
  return typeof value === "string" && CONTACT_METHODS.has(value)
}

export function isAssistanceDay(value: unknown): value is AssistanceDay {
  return typeof value === "string" && DAYS.has(value)
}

export function parseAssistancePreferredDays(value: unknown): AssistanceDay[] | null {
  if (!Array.isArray(value)) return null
  if (value.length > 7) return null
  const days: AssistanceDay[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!isAssistanceDay(entry)) return null
    if (seen.has(entry)) return null
    seen.add(entry)
    days.push(entry)
  }
  return days
}

export function parseSetupAssistanceView(value: unknown): SetupAssistanceView | null {
  if (value == null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (!ASSISTANCE_STATUSES.has(String(row.status))) return null
  if (!isAssistanceContactMethod(row.contactMethod)) return null
  const preferredDays = parseAssistancePreferredDays(row.preferredDays)
  if (!preferredDays) return null
  if (typeof row.timezone !== "string" || row.timezone.trim().length === 0 || row.timezone.length > 64) return null
  if (row.preferredTimeWindow != null && (typeof row.preferredTimeWindow !== "string" || row.preferredTimeWindow.length > 200)) {
    return null
  }
  if (row.notes != null && (typeof row.notes !== "string" || row.notes.length > 2000)) return null
  if (typeof row.updatedAt !== "string" || Number.isNaN(new Date(row.updatedAt).getTime())) return null
  if (typeof row.recordVersion !== "number" || !Number.isInteger(row.recordVersion) || row.recordVersion < 1) return null
  return {
    status: row.status as AssistanceStatus,
    contactMethod: row.contactMethod,
    preferredDays,
    preferredTimeWindow: typeof row.preferredTimeWindow === "string" ? row.preferredTimeWindow : null,
    timezone: row.timezone,
    notes: typeof row.notes === "string" ? row.notes : null,
    updatedAt: row.updatedAt,
    recordVersion: row.recordVersion,
  }
}

export function parseSetupConsultationView(value: unknown): SetupConsultationView | null {
  if (value == null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (!CONSULTATION_STATUSES.has(String(row.status))) return null
  if (row.contactMethod != null && !isAssistanceContactMethod(row.contactMethod)) return null
  if (row.arrangedAt != null && (typeof row.arrangedAt !== "string" || Number.isNaN(new Date(row.arrangedAt).getTime()))) {
    return null
  }
  if (row.arrangedTimezone != null && (typeof row.arrangedTimezone !== "string" || row.arrangedTimezone.length > 64)) {
    return null
  }
  if (row.meetingDetails != null && (typeof row.meetingDetails !== "string" || row.meetingDetails.length > 2000)) {
    return null
  }
  if (row.customerNotes != null && (typeof row.customerNotes !== "string" || row.customerNotes.length > 2000)) {
    return null
  }
  if (row.completedAt != null && (typeof row.completedAt !== "string" || Number.isNaN(new Date(row.completedAt).getTime()))) {
    return null
  }
  // Appointment fields are only meaningful once arranged — strip them otherwise so UI
  // cannot invent a booked slot from requested / to_arrange projections.
  const arranged = row.status === "arranged"
  return {
    status: row.status as ConsultationStatus,
    arrangedAt: arranged && typeof row.arrangedAt === "string" ? row.arrangedAt : null,
    arrangedTimezone: arranged && typeof row.arrangedTimezone === "string" ? row.arrangedTimezone : null,
    contactMethod: arranged && isAssistanceContactMethod(row.contactMethod) ? row.contactMethod : null,
    meetingDetails: arranged && typeof row.meetingDetails === "string" ? row.meetingDetails : null,
    customerNotes: typeof row.customerNotes === "string" ? row.customerNotes : null,
    completedAt: typeof row.completedAt === "string" ? row.completedAt : null,
  }
}

export function parseSetupAssistancePayload(value: unknown): SetupAssistancePayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const keys = [
    "contactMethod",
    "preferredDays",
    "preferredTimeWindow",
    "timezone",
    "notes",
    "questionnaireStep",
    "contactName",
    "contactEmail",
    "contactPhone",
  ]
  if (Object.keys(row).length !== keys.length || keys.some(name => !Object.hasOwn(row, name))) return null
  if (!isAssistanceContactMethod(row.contactMethod)) return null
  const preferredDays = parseAssistancePreferredDays(row.preferredDays)
  if (!preferredDays) return null
  const preferredTimeWindow = textField(row.preferredTimeWindow, 200)
  if (preferredTimeWindow === undefined) return null
  const timezone = textField(row.timezone, 64, false)
  if (timezone === undefined || timezone === null) return null
  const notes = textField(row.notes, 2000)
  if (notes === undefined) return null
  let questionnaireStep: QuestionnaireStep | null = null
  if (row.questionnaireStep != null) {
    if (!isQuestionnaireStep(row.questionnaireStep)) return null
    questionnaireStep = row.questionnaireStep
  }
  const contactName = textField(row.contactName, 120)
  if (contactName === undefined) return null
  const contactEmail = textField(row.contactEmail, 254)
  if (contactEmail === undefined) return null
  if (contactEmail != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail)) return null
  const contactPhone = textField(row.contactPhone, 40)
  if (contactPhone === undefined) return null
  return {
    contactMethod: row.contactMethod,
    preferredDays,
    preferredTimeWindow,
    timezone,
    notes,
    questionnaireStep,
    contactName,
    contactEmail,
    contactPhone,
  }
}

export function assistanceOpen(assistance: SetupAssistanceView | null | undefined): boolean {
  return assistance?.status === "open"
}

export function assistanceExpectedVersion(assistance: SetupAssistanceView | null | undefined): number {
  return assistance?.recordVersion ?? 0
}
