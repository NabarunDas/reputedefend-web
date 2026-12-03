import { isUuid } from "../records/model"

export const CONSULTATION_OPERATIONS = [
  "arrange",
  "reschedule",
  "complete",
  "cancel",
  "mark_reschedule_required",
] as const

export type ConsultationOperation = (typeof CONSULTATION_OPERATIONS)[number]
export type ConsultationContactMethod = "telephone" | "video" | "either"

export type ConsultationArrangePayload = {
  arrangedAt: string
  arrangedTimezone: string
  contactMethod: ConsultationContactMethod
  meetingDetails: string | null
  customerNotes: string | null
}

export type ConsultationCompletePayload = {
  reviewedQuestionnaireVersion: number
  outstandingInformation: string | null
  agreedNextActions: string | null
  internalNotes: string | null
}

export type ConsultationCancelPayload = {
  cancelReason: string
}

export type AdminSetupConsultationCommand = {
  subscriptionId: string
  expectedVersion: number
  operation: ConsultationOperation
  payload: ConsultationArrangePayload | ConsultationCompletePayload | ConsultationCancelPayload | Record<string, never>
}

function text(value: unknown, maximum: number): string | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value !== "string") return undefined
  if (value.length > maximum) return undefined
  return value
}

function requiredText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > maximum) return null
  return trimmed
}

function arrangePayload(value: unknown): ConsultationArrangePayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.arrangedAt !== "string" || Number.isNaN(new Date(row.arrangedAt).getTime())) return null
  const arrangedTimezone = requiredText(row.arrangedTimezone, 64)
  if (!arrangedTimezone) return null
  if (row.contactMethod !== "telephone" && row.contactMethod !== "video" && row.contactMethod !== "either") return null
  const meetingDetails = text(row.meetingDetails, 2000)
  const customerNotes = text(row.customerNotes, 2000)
  if (meetingDetails === undefined || customerNotes === undefined) return null
  return {
    arrangedAt: row.arrangedAt,
    arrangedTimezone,
    contactMethod: row.contactMethod,
    meetingDetails,
    customerNotes,
  }
}

function completePayload(value: unknown): ConsultationCompletePayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (
    typeof row.reviewedQuestionnaireVersion !== "number"
    || !Number.isInteger(row.reviewedQuestionnaireVersion)
    || row.reviewedQuestionnaireVersion < 1
  ) return null
  const outstandingInformation = text(row.outstandingInformation, 4000)
  const agreedNextActions = text(row.agreedNextActions, 4000)
  const internalNotes = text(row.internalNotes, 4000)
  if (outstandingInformation === undefined || agreedNextActions === undefined || internalNotes === undefined) return null
  return {
    reviewedQuestionnaireVersion: row.reviewedQuestionnaireVersion,
    outstandingInformation,
    agreedNextActions,
    internalNotes,
  }
}

function cancelPayload(value: unknown): ConsultationCancelPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const cancelReason = requiredText(row.cancelReason, 1000)
  if (!cancelReason) return null
  return { cancelReason }
}

export function parseAdminSetupConsultationCommand(value: unknown): AdminSetupConsultationCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (typeof body.subscriptionId !== "string" || !isUuid(body.subscriptionId)) return null
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) return null
  if (typeof body.operation !== "string" || !(CONSULTATION_OPERATIONS as readonly string[]).includes(body.operation)) return null
  const operation = body.operation as ConsultationOperation
  if (operation === "arrange" || operation === "reschedule") {
    const payload = arrangePayload(body.payload)
    if (!payload) return null
    return { subscriptionId: body.subscriptionId, expectedVersion: body.expectedVersion, operation, payload }
  }
  if (operation === "complete") {
    const payload = completePayload(body.payload)
    if (!payload) return null
    return { subscriptionId: body.subscriptionId, expectedVersion: body.expectedVersion, operation, payload }
  }
  if (operation === "cancel") {
    const payload = cancelPayload(body.payload)
    if (!payload) return null
    return { subscriptionId: body.subscriptionId, expectedVersion: body.expectedVersion, operation, payload }
  }
  if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) return null
  return {
    subscriptionId: body.subscriptionId,
    expectedVersion: body.expectedVersion,
    operation,
    payload: {},
  }
}
