import { isUuid } from "../records/model"
import { isIanaTimeZone } from "./setup-timezone"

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
  if (!arrangedTimezone || !isIanaTimeZone(arrangedTimezone)) return null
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

export type AdminSetupConsultationEvent = {
  operation: string
  fromVersion: number | null
  toVersion: number | null
  beforeStatus: string | null
  afterStatus: string | null
  createdAt: string
}

export type AdminSetupConsultationView = {
  subscriptionId: string
  customerId: string
  businessId: string
  onboardingRequestId: string
  status: "none" | "to_arrange" | "requested" | "arranged" | "completed" | "cancelled" | "reschedule_required"
  recordVersion: number
  arrangedAt: string | null
  arrangedTimezone: string | null
  contactMethod: ConsultationContactMethod | null
  meetingDetails: string | null
  customerNotes: string | null
  internalNotes: string | null
  outstandingInformation: string | null
  agreedNextActions: string | null
  reviewedQuestionnaireVersion: number | null
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  updatedAt: string | null
  events: AdminSetupConsultationEvent[]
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

function optionalPositiveInt(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return undefined
  return value
}

export function parseAdminSetupConsultationView(value: unknown): AdminSetupConsultationView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.subscriptionId !== "string" || !isUuid(row.subscriptionId)) return null
  if (typeof row.customerId !== "string" || !isUuid(row.customerId)) return null
  if (typeof row.businessId !== "string" || !isUuid(row.businessId)) return null
  if (typeof row.onboardingRequestId !== "string" || !isUuid(row.onboardingRequestId)) return null
  const statuses = [
    "to_arrange", "requested", "arranged", "completed", "cancelled", "reschedule_required",
  ] as const
  const status = row.status === null || row.status === undefined
    ? "none"
    : (statuses as readonly string[]).includes(row.status as string)
      ? row.status as AdminSetupConsultationView["status"]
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
    : row.contactMethod === "telephone" || row.contactMethod === "video" || row.contactMethod === "either"
      ? row.contactMethod
      : undefined
  if (contactMethod === undefined) return null
  const arrangedAt = optionalIso(row.arrangedAt)
  const arrangedTimezone = optionalText(row.arrangedTimezone)
  const meetingDetails = optionalText(row.meetingDetails)
  const customerNotes = optionalText(row.customerNotes)
  const internalNotes = optionalText(row.internalNotes)
  const outstandingInformation = optionalText(row.outstandingInformation)
  const agreedNextActions = optionalText(row.agreedNextActions)
  const reviewedQuestionnaireVersion = optionalPositiveInt(row.reviewedQuestionnaireVersion)
  const completedAt = optionalIso(row.completedAt)
  const cancelledAt = optionalIso(row.cancelledAt)
  const cancelReason = optionalText(row.cancelReason)
  const updatedAt = optionalIso(row.updatedAt)
  if ([
    arrangedAt, arrangedTimezone, meetingDetails, customerNotes, internalNotes,
    outstandingInformation, agreedNextActions, reviewedQuestionnaireVersion,
    completedAt, cancelledAt, cancelReason, updatedAt,
  ].includes(undefined)) return null
  if (!Array.isArray(row.events)) return null
  const events: AdminSetupConsultationEvent[] = []
  for (const entry of row.events) {
    if (!entry || typeof entry !== "object") return null
    const event = entry as Record<string, unknown>
    if (typeof event.operation !== "string") return null
    if (event.fromVersion !== null && (typeof event.fromVersion !== "number" || !Number.isInteger(event.fromVersion))) return null
    if (event.toVersion !== null && (typeof event.toVersion !== "number" || !Number.isInteger(event.toVersion))) return null
    if (event.beforeStatus !== null && typeof event.beforeStatus !== "string") return null
    if (event.afterStatus !== null && typeof event.afterStatus !== "string") return null
    if (typeof event.createdAt !== "string" || Number.isNaN(new Date(event.createdAt).getTime())) return null
    events.push({
      operation: event.operation,
      fromVersion: event.fromVersion as number | null,
      toVersion: event.toVersion as number | null,
      beforeStatus: event.beforeStatus as string | null,
      afterStatus: event.afterStatus as string | null,
      createdAt: event.createdAt,
    })
  }
  return {
    subscriptionId: row.subscriptionId,
    customerId: row.customerId,
    businessId: row.businessId,
    onboardingRequestId: row.onboardingRequestId,
    status,
    recordVersion,
    arrangedAt: arrangedAt ?? null,
    arrangedTimezone: arrangedTimezone ?? null,
    contactMethod,
    meetingDetails: meetingDetails ?? null,
    customerNotes: customerNotes ?? null,
    internalNotes: internalNotes ?? null,
    outstandingInformation: outstandingInformation ?? null,
    agreedNextActions: agreedNextActions ?? null,
    reviewedQuestionnaireVersion: reviewedQuestionnaireVersion ?? null,
    completedAt: completedAt ?? null,
    cancelledAt: cancelledAt ?? null,
    cancelReason: cancelReason ?? null,
    updatedAt: updatedAt ?? null,
    events,
  }
}
