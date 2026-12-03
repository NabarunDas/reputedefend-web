import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"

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

export type SetupAssistanceRead =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "forbidden" }
  | { status: "active" }
  | {
      status: "ready"
      reference: string
      assistance: SetupAssistanceView | null
      consultation: SetupConsultationView | null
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

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Setup assistance is not available right now."
const STALE = "This page is out of date. Refresh it and try again. Your request has not been overwritten."
const INVALID = "Please check your preferences and try again."
const FORBIDDEN = "This setup is not available for editing."
const ACTIVE = "Your Telloya service is already active. Setup assistance is not needed."
const RETRY = "We couldn't save your assistance request just now. Please try again shortly."
const UNAVAILABLE = "We couldn't open this setup just now."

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

const reply = (message: string, http = 401, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status: http, headers: privateResponseHeaders })

async function readJson(request: NextRequest, limit: number) {
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ""
  let size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try {
    return JSON.parse(raw || "{}") as Record<string, unknown>
  } catch {
    return null
  }
}

function originOk(request: NextRequest) {
  return customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)
}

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

export async function loadSetupAssistance(reference: string): Promise<SetupAssistanceRead> {
  if (!commercialSetupHandoverReadEnabled()) return { status: "unavailable" }
  if (!OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_setup_assistance_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    if (row == null) return { status: "unauthenticated" }
    if (!row || typeof row !== "object" || Array.isArray(row)) return { status: "unavailable" }
    const body = row as Record<string, unknown>
    if (body.status === "forbidden" || body.status === "active" || body.status === "unavailable") {
      return { status: body.status }
    }
    if (body.status !== "ready") return { status: "unavailable" }
    if (typeof body.reference !== "string" || body.reference !== reference) return { status: "unavailable" }
    let assistance: SetupAssistanceView | null = null
    if (body.assistance != null) {
      assistance = parseSetupAssistanceView(body.assistance)
      if (!assistance) return { status: "unavailable" }
    }
    let consultation: SetupConsultationView | null = null
    if (body.consultation != null) {
      consultation = parseSetupConsultationView(body.consultation)
      if (!consultation) return { status: "unavailable" }
    }
    return {
      status: "ready",
      reference: body.reference,
      assistance,
      consultation,
    }
  } catch {
    return { status: "unavailable" }
  }
}

export async function setupAssistanceCommand(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (request.method !== "POST") return reply("Method not allowed.", 405)
  if (!originOk(request)) return reply("This request could not be verified.", 403)

  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)

  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)

  const body = await readJson(request, 16_000)
  if (!body) return reply(INVALID, 400)

  const keys = ["selector", "operation", "expectedVersion", "payload"]
  if (Object.keys(body).length !== keys.length || keys.some(name => !Object.hasOwn(body, name))) {
    return reply(INVALID, 400)
  }
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(INVALID, 400)
  if (body.operation !== "request" && body.operation !== "update") return reply(INVALID, 400)
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return reply(INVALID, 400)
  }
  const payload = parseSetupAssistancePayload(body.payload)
  if (!payload) return reply(INVALID, 400)

  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_setup_assistance_command_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_selector: body.selector,
      p_operation: body.operation,
      p_expected_version: body.expectedVersion,
      p_payload: payload,
    })
    if (row == null) return reply(SIGN_IN)
    const status = typeof row.status === "string" ? row.status : ""
    if (status === "ok") {
      const assistance = parseSetupAssistanceView(row.assistance)
      return NextResponse.json({
        message: row.alreadyOpen === true
          ? "You already have an open help request. You can update your preferences below."
          : SETUP_ASSISTANCE_CONFIRMATION,
        operation: body.operation,
        alreadyOpen: row.alreadyOpen === true,
        duplicate: row.duplicate === true,
        reference: typeof row.reference === "string" ? row.reference : body.selector,
        recordVersion: typeof row.recordVersion === "number" ? row.recordVersion : assistance?.recordVersion ?? null,
        assistanceStatus: typeof row.assistanceStatus === "string" ? row.assistanceStatus : assistance?.status ?? null,
        updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : assistance?.updatedAt ?? null,
        assistance,
      }, { headers: privateResponseHeaders })
    }
    if (status === "stale") return reply(STALE, 409, { recordVersion: row.recordVersion ?? null })
    if (status === "conflict") return reply(STALE, 409)
    if (status === "forbidden") return reply(FORBIDDEN, 403)
    if (status === "active") return reply(ACTIVE, 403)
    if (status === "invalid") return reply(INVALID, 400)
    if (status === "unavailable") return reply(UNAVAILABLE, 503)
    return reply(RETRY, 503)
  } catch {
    return reply(RETRY, 503)
  }
}
