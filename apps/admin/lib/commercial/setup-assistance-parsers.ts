import { isUuid } from "../records/model"

export const ASSISTANCE_OPERATIONS = ["resolve", "cancel"] as const
export type AssistanceOperation = (typeof ASSISTANCE_OPERATIONS)[number]

export type AdminSetupAssistanceCommand = {
  subscriptionId: string
  expectedVersion: number
  operation: AssistanceOperation
  payload: Record<string, never>
}

export function parseAdminSetupAssistanceCommand(value: unknown): AdminSetupAssistanceCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (typeof body.subscriptionId !== "string" || !isUuid(body.subscriptionId)) return null
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    return null
  }
  if (body.operation !== "resolve" && body.operation !== "cancel") return null
  if (body.payload === undefined) {
    return {
      subscriptionId: body.subscriptionId,
      expectedVersion: body.expectedVersion,
      operation: body.operation,
      payload: {},
    }
  }
  if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) return null
  return {
    subscriptionId: body.subscriptionId,
    expectedVersion: body.expectedVersion,
    operation: body.operation,
    payload: {},
  }
}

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

export type AdminSetupAssistanceView = {
  subscriptionId: string
  customerId: string
  businessId: string
  onboardingRequestId: string
  status: "none" | "open" | "resolved" | "cancelled"
  recordVersion: number
  contactMethod: AssistanceContactMethod | null
  preferredDays: AssistanceDay[]
  preferredTimeWindow: string | null
  timezone: string | null
  notes: string | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  questionnaireStep: string | null
  createdAt: string | null
  updatedAt: string | null
}

function optionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") return undefined
  return value
}

function optionalIso(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) return undefined
  return value
}

export function parseAdminSetupAssistanceView(value: unknown): AdminSetupAssistanceView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.subscriptionId !== "string" || !isUuid(row.subscriptionId)) return null
  if (typeof row.customerId !== "string" || !isUuid(row.customerId)) return null
  if (typeof row.businessId !== "string" || !isUuid(row.businessId)) return null
  if (typeof row.onboardingRequestId !== "string" || !isUuid(row.onboardingRequestId)) return null
  const status = row.status === null || row.status === undefined
    ? "none"
    : row.status === "open" || row.status === "resolved" || row.status === "cancelled"
      ? row.status
      : null
  if (!status) return null
  const recordVersion = row.recordVersion === null || row.recordVersion === undefined
    ? 0
    : typeof row.recordVersion === "number" && Number.isInteger(row.recordVersion) && row.recordVersion >= 0
      ? row.recordVersion
      : null
  if (recordVersion === null) return null
  const contactMethod = row.contactMethod === null || row.contactMethod === undefined
    ? null
    : (ASSISTANCE_CONTACT_METHODS as readonly string[]).includes(row.contactMethod as string)
      ? row.contactMethod as AssistanceContactMethod
      : undefined
  if (contactMethod === undefined) return null
  let preferredDays: AssistanceDay[] = []
  if (row.preferredDays === null || row.preferredDays === undefined) {
    preferredDays = []
  } else if (!Array.isArray(row.preferredDays)) {
    return null
  } else {
    for (const day of row.preferredDays) {
      if (typeof day !== "string" || !(ASSISTANCE_DAYS as readonly string[]).includes(day)) return null
      preferredDays.push(day as AssistanceDay)
    }
  }
  const preferredTimeWindow = optionalText(row.preferredTimeWindow)
  const timezone = optionalText(row.timezone)
  const notes = optionalText(row.notes)
  const contactName = optionalText(row.contactName)
  const contactEmail = optionalText(row.contactEmail)
  const contactPhone = optionalText(row.contactPhone)
  const questionnaireStep = optionalText(row.questionnaireStep)
  const createdAt = optionalIso(row.createdAt)
  const updatedAt = optionalIso(row.updatedAt)
  if ([
    preferredTimeWindow, timezone, notes, contactName, contactEmail, contactPhone,
    questionnaireStep, createdAt, updatedAt,
  ].includes(undefined)) return null
  return {
    subscriptionId: row.subscriptionId,
    customerId: row.customerId,
    businessId: row.businessId,
    onboardingRequestId: row.onboardingRequestId,
    status,
    recordVersion,
    contactMethod,
    preferredDays,
    preferredTimeWindow: preferredTimeWindow ?? null,
    timezone: timezone ?? null,
    notes: notes ?? null,
    contactName: contactName ?? null,
    contactEmail: contactEmail ?? null,
    contactPhone: contactPhone ?? null,
    questionnaireStep: questionnaireStep ?? null,
    createdAt: createdAt ?? null,
    updatedAt: updatedAt ?? null,
  }
}
