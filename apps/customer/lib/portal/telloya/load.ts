import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "@/lib/portal/config"
import { telloyaCallbackHref } from "./callback"
import { telloyaWorkspaceEnabled } from "./flag"
import { telloyaProviderLane } from "./lane"
import { formatTelloyaPeriodLabel } from "./period-label"

export { telloyaCallbackHref }
import type {
  TelloyaCallStatus,
  TelloyaCallSummary,
  TelloyaCapturedAnswer,
  TelloyaEnquiryDetail,
  TelloyaEnquiryKind,
  TelloyaEnquirySummary,
  TelloyaListPage,
  TelloyaLocationOption,
  TelloyaMetricState,
  TelloyaOverview,
  TelloyaServiceStatus,
  TelloyaSettingsView,
  TelloyaUsageView,
  TelloyaWorkspaceRead,
} from "./types"

const SERVICE_STATUSES = new Set<TelloyaServiceStatus>([
  "active", "pilot", "setup", "pending", "suspended", "ended", "unavailable",
])
const METRIC_STATES = new Set<TelloyaMetricState>(["ready", "zero", "unavailable", "pending"])
const CALL_STATUSES = new Set<TelloyaCallStatus>(["completed", "incomplete", "failed", "unavailable"])
const ENQUIRY_KINDS = new Set<TelloyaEnquiryKind>([
  "actionable_enquiry", "information", "incomplete", "failed", "unknown",
])
const ANSWER_KEY = /^[a-z][a-z0-9_]{0,47}$/
const LOCATION_SELECTOR = /^tl-[0-9a-f]{64}$/
const ENQUIRY_SELECTOR = /^te-[0-9a-f]{64}$/
const CALL_SELECTOR = /^tc-[0-9a-f]{64}$/
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const SAFE_PATH = /^\/portal\/(?:payments|messages|documents|account)$/
/** E.164-ish or UK national digits after stripping spaces/dashes/parens. */
const CALLBACK_DIGITS = /^\+?[0-9]{7,15}$/

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > max) return null
  if (/\b(?:cus|sub|si|pi|cs|pm|sk|whsec|price|call)_[A-Za-z0-9]+\b|provider_|token_hash|amount_minor/i.test(trimmed)) {
    return null
  }
  return trimmed
}

function optionalText(value: unknown, max: number): string | null {
  if (value == null) return null
  return text(value, max)
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null
}

function intOrNull(value: unknown): number | null {
  if (value == null) return null
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1_000_000) return null
  return value
}

function instant(value: unknown): string | null {
  const raw = text(value, 40)
  if (!raw || !ISO_INSTANT.test(raw)) return null
  const parsed = Date.parse(raw)
  if (!Number.isFinite(parsed)) return null
  return raw
}

function serviceStatus(value: unknown): TelloyaServiceStatus | null {
  return typeof value === "string" && SERVICE_STATUSES.has(value as TelloyaServiceStatus)
    ? value as TelloyaServiceStatus
    : null
}

function metricState(value: unknown): TelloyaMetricState | null {
  return typeof value === "string" && METRIC_STATES.has(value as TelloyaMetricState)
    ? value as TelloyaMetricState
    : null
}

function callStatus(value: unknown): TelloyaCallStatus | null {
  return typeof value === "string" && CALL_STATUSES.has(value as TelloyaCallStatus)
    ? value as TelloyaCallStatus
    : null
}

function parseLocation(value: unknown): TelloyaLocationOption | null {
  const row = asRecord(value)
  if (!row) return null
  const selector = text(row.selector, 70)
  const name = text(row.name, 200)
  const businessName = text(row.businessName, 200)
  if (!selector || !LOCATION_SELECTOR.test(selector) || !name || !businessName) return null
  return { selector, name, businessName }
}

function grammarLabel(label: string, value: number | null): string {
  if (value !== 1) return label
  return label.replace(/\b1 calls\b/, "1 call").replace(/\b1 enquiries\b/, "1 enquiry")
}

function parseMetric(value: unknown): TelloyaOverview["callsHandled"] | null {
  const row = asRecord(value)
  if (!row) return null
  const state = metricState(row.state)
  const rawLabel = text(row.label, 200)
  if (!state || !rawLabel) return null
  const metricValue = row.value == null ? null : intOrNull(row.value)
  if (row.value != null && metricValue == null) return null
  const label = grammarLabel(rawLabel, metricValue)
  if (label.length > 200) return null
  return { state, value: metricValue, label }
}

function parseEnquirySummary(value: unknown): TelloyaEnquirySummary | null {
  const row = asRecord(value)
  if (!row) return null
  const selector = text(row.selector, 70)
  const createdAt = instant(row.createdAt)
  const locationName = text(row.locationName, 200)
  const incomplete = bool(row.incomplete)
  if (!selector || !ENQUIRY_SELECTOR.test(selector) || !createdAt || !locationName || incomplete == null) return null
  const reviewStatus = row.reviewStatus == null
    ? null
    : row.reviewStatus === "new" || row.reviewStatus === "reviewed" || row.reviewStatus === "resolved"
      ? row.reviewStatus
      : undefined
  if (reviewStatus === undefined) return null
  const reviewNote = row.reviewNote == null ? null : text(row.reviewNote, 500)
  if (row.reviewNote != null && reviewNote == null) return null
  return {
    selector,
    createdAt,
    callerName: optionalText(row.callerName, 200),
    serviceRequested: optionalText(row.serviceRequested, 200),
    incomplete,
    locationName,
    summaryPreview: optionalText(row.summaryPreview, 280),
    reviewStatus,
    reviewNote,
  }
}

function parseCall(value: unknown): TelloyaCallSummary | null {
  const row = asRecord(value)
  if (!row) return null
  const selector = text(row.selector, 70)
  const occurredAt = instant(row.occurredAt)
  const locationName = text(row.locationName, 200)
  const status = callStatus(row.status)
  const statusLabel = text(row.statusLabel, 80)
  if (!selector || !CALL_SELECTOR.test(selector) || !occurredAt || !locationName || !status || !statusLabel) return null
  const durationSeconds = row.durationSeconds == null ? null : intOrNull(row.durationSeconds)
  if (row.durationSeconds != null && durationSeconds == null) return null
  return { selector, occurredAt, durationSeconds, locationName, status, statusLabel }
}

function parseOverview(value: unknown): TelloyaOverview | null {
  const row = asRecord(value)
  if (!row) return null
  const asOf = instant(row.asOf)
  const status = serviceStatus(row.status)
  const statusLabel = text(row.statusLabel, 80)
  const businessName = text(row.businessName, 200)
  if (!asOf || !status || !statusLabel || !businessName) return null
  if (!Array.isArray(row.locations) || !Array.isArray(row.recentEnquiries)) return null
  const locations: TelloyaLocationOption[] = []
  for (const item of row.locations) {
    const parsed = parseLocation(item)
    if (!parsed) return null
    locations.push(parsed)
  }
  const recentEnquiries: TelloyaEnquirySummary[] = []
  for (const item of row.recentEnquiries) {
    const parsed = parseEnquirySummary(item)
    if (!parsed) return null
    recentEnquiries.push(parsed)
  }
  const callsHandled = parseMetric(row.callsHandled)
  const enquiriesCaptured = parseMetric(row.enquiriesCaptured)
  const minutesRemaining = parseMetric(row.minutesRemaining)
  if (!callsHandled || !enquiriesCaptured || !minutesRemaining) return null
  const selected = row.selectedLocationSelector == null
    ? null
    : text(row.selectedLocationSelector, 70)
  if (selected != null && !LOCATION_SELECTOR.test(selected)) return null
  let activity: TelloyaOverview["activity"] = null
  if (Array.isArray(row.activity)) {
    if (row.activity.length > 14) return null
    const points: { label: string; calls: number }[] = []
    for (const item of row.activity) {
      const point = asRecord(item)
      const label = point ? text(point.label, 12) : null
      const calls = point ? intOrNull(point.calls) : null
      if (!label || calls == null || calls < 0 || calls > 100000) return null
      points.push({ label, calls })
    }
    activity = points
  }
  return {
    asOf,
    status,
    statusLabel,
    nextAction: optionalText(row.nextAction, 400),
    businessName,
    receptionistName: optionalText(row.receptionistName, 80),
    locations,
    selectedLocationSelector: selected,
    planLabel: optionalText(row.planLabel, 120),
    callsHandled,
    enquiriesCaptured,
    minutesRemaining,
    recentEnquiries,
    periodLabel: optionalText(row.periodLabel, 80),
    activity,
  }
}

function parseCapturedAnswers(value: unknown): TelloyaCapturedAnswer[] | null {
  if (value == null) return []
  if (!Array.isArray(value) || value.length > 8) return null
  const answers: TelloyaCapturedAnswer[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row) return null
    const key = optionalText(row.key, 48)
    const answer = optionalText(row.value, 280)
    if (!key || !ANSWER_KEY.test(key) || !answer) return null
    const label = optionalText(row.label, 80) ?? key.replaceAll("_", " ")
    answers.push({ key, label, value: answer })
  }
  return answers
}

function parseEnquiryKind(value: unknown): TelloyaEnquiryKind | null {
  return typeof value === "string" && ENQUIRY_KINDS.has(value as TelloyaEnquiryKind)
    ? value as TelloyaEnquiryKind
    : null
}

function parseEnquiryDetail(value: unknown): TelloyaEnquiryDetail | null {
  const summary = parseEnquirySummary(value)
  if (!summary) return null
  const row = asRecord(value)
  if (!row) return null
  const callbackNumber = optionalText(row.callbackNumber, 40)
  if (callbackNumber != null && !CALLBACK_DIGITS.test(callbackNumber.replace(/[\s()-]/g, ""))) return null
  const capturedAnswers = parseCapturedAnswers(row.capturedAnswers)
  if (!capturedAnswers) return null
  const enquiryKind = row.enquiryKind == null ? null : parseEnquiryKind(row.enquiryKind)
  if (row.enquiryKind != null && enquiryKind == null) return null
  const followUpRequested = row.followUpRequested == null ? null : bool(row.followUpRequested)
  if (row.followUpRequested != null && followUpRequested == null) return null
  const captureComplete = row.captureComplete == null ? null : bool(row.captureComplete)
  if (row.captureComplete != null && captureComplete == null) return null
  const analysisPending = row.analysisPending == null ? null : bool(row.analysisPending)
  if (row.analysisPending != null && analysisPending == null) return null
  return {
    ...summary,
    callbackNumber,
    jobLocation: optionalText(row.jobLocation, 200),
    callbackWindow: optionalText(row.callbackWindow, 120),
    summary: optionalText(row.summary, 4000),
    enquiryKind,
    followUpRequested,
    captureComplete,
    analysisPending,
    capturedAnswers,
  }
}

function parseUsage(value: unknown): TelloyaUsageView | null {
  const row = asRecord(value)
  if (!row) return null
  const asOf = instant(row.asOf)
  const formattedPeriod = formatTelloyaPeriodLabel(
    typeof row.periodStart === "string" ? row.periodStart : null,
    typeof row.periodEnd === "string" ? row.periodEnd : null,
  )
  const periodLabel = formattedPeriod ?? text(row.periodLabel, 80)
  const metricStateValue = metricState(row.metricState)
  if (!asOf || !periodLabel || !metricStateValue) return null
  if (!Array.isArray(row.notes)) return null
  const notes: string[] = []
  for (const note of row.notes) {
    const parsed = text(note, 400)
    if (!parsed) return null
    notes.push(parsed)
  }
  const overageOptIn = row.overageOptIn == null ? null : bool(row.overageOptIn)
  if (row.overageOptIn != null && overageOptIn == null) return null
  const connectionMethod = row.connectionMethod === "managed_business_number" || row.connectionMethod === "existing_forwarding" || row.connectionMethod === "unknown"
    ? row.connectionMethod
    : undefined
  return {
    asOf,
    periodLabel,
    includedMinutes: intOrNull(row.includedMinutes),
    usedMinutes: intOrNull(row.usedMinutes),
    remainingMinutes: intOrNull(row.remainingMinutes),
    includedSeconds: intOrNull(row.includedSeconds),
    usedSeconds: intOrNull(row.usedSeconds),
    remainingSeconds: intOrNull(row.remainingSeconds),
    metricState: metricStateValue,
    overageOptIn,
    overageRateMinor: intOrNull(row.overageRateMinor),
    overageCapMinor: intOrNull(row.overageCapMinor),
    notes,
    ...(connectionMethod
      ? {
          connectionMethod,
          managedNumberDisplay: optionalText(row.managedNumberDisplay, 32),
          managedNumberStatus: row.managedNumberStatus === "pending" || row.managedNumberStatus === "configured" || row.managedNumberStatus === "connected"
            ? row.managedNumberStatus
            : null,
          routingIncludedMinutes: intOrNull(row.routingIncludedMinutes),
          routingUsedMinutes: metricStateValue === "pending" ? null : intOrNull(row.routingUsedMinutes),
          routingRemainingMinutes: metricStateValue === "pending" ? null : intOrNull(row.routingRemainingMinutes),
          routingIncludedSeconds: intOrNull(row.routingIncludedSeconds),
          routingUsedSeconds: metricStateValue === "pending" ? null : intOrNull(row.routingUsedSeconds),
          routingRemainingSeconds: metricStateValue === "pending" ? null : intOrNull(row.routingRemainingSeconds),
          routingPeriodEnd: optionalText(row.routingPeriodEnd, 40),
          destinationMobileMasked: optionalText(row.destinationMobileMasked, 24),
        }
      : {}),
  }
}

function parseSettings(value: unknown): TelloyaSettingsView | null {
  const row = asRecord(value)
  if (!row) return null
  const asOf = instant(row.asOf)
  const status = serviceStatus(row.status)
  const statusLabel = text(row.statusLabel, 80)
  const businessName = text(row.businessName, 200)
  const billingHref = text(row.billingHref, 40)
  const supportHref = text(row.supportHref, 40)
  if (!asOf || !status || !statusLabel || !businessName || !billingHref || !supportHref) return null
  if (!SAFE_PATH.test(billingHref) || !SAFE_PATH.test(supportHref)) return null
  if (!Array.isArray(row.locations) || !Array.isArray(row.receptionistCapabilities) || !Array.isArray(row.notes)) return null
  const locations: TelloyaLocationOption[] = []
  for (const item of row.locations) {
    const parsed = parseLocation(item)
    if (!parsed) return null
    locations.push(parsed)
  }
  const receptionistCapabilities: string[] = []
  for (const item of row.receptionistCapabilities) {
    const parsed = text(item, 200)
    if (!parsed) return null
    receptionistCapabilities.push(parsed)
  }
  const notes: string[] = []
  for (const note of row.notes) {
    const parsed = text(note, 400)
    if (!parsed) return null
    notes.push(parsed)
  }
  return {
    asOf,
    status,
    statusLabel,
    planLabel: optionalText(row.planLabel, 120),
    businessName,
    locations,
    forwardingStatus: optionalText(row.forwardingStatus, 240),
    receptionistName: optionalText(row.receptionistName, 80),
    published: parsePublished(row.published),
    receptionistCapabilities,
    billingHref,
    supportHref,
    notes,
  }
}

function parsePublished(value: unknown): TelloyaSettingsView["published"] {
  if (value == null) return null
  const row = asRecord(value)
  if (!row) return null
  const greeting = text(row.greeting, 400)
  const voice = text(row.voice, 40)
  const language = text(row.language, 80)
  const accent = text(row.accent, 80)
  const hoursNote = text(row.hoursNote, 400)
  if (!greeting || !voice || !language || !accent || !hoursNote) return null
  return { greeting, voice, language, accent, hoursNote }
}

function parseListPage<T>(
  payload: Record<string, unknown>,
  key: "calls" | "enquiries",
  parseItem: (value: unknown) => T | null,
): TelloyaListPage<T> | null {
  if (payload.status !== "ready") return null
  if (!Array.isArray(payload[key])) return null
  const total = intOrNull(payload.total)
  const limit = intOrNull(payload.limit)
  const offset = intOrNull(payload.offset)
  const hasMore = bool(payload.hasMore)
  if (total == null || limit == null || offset == null || hasMore == null) return null
  if (limit < 1 || limit > 50 || offset > 100_000) return null
  const items: T[] = []
  for (const item of payload[key] as unknown[]) {
    const parsed = parseItem(item)
    if (!parsed) return null
    items.push(parsed)
  }
  return { items, total, limit, offset, hasMore }
}

function clampPage(limit?: number | null, offset?: number | null) {
  const safeLimit = typeof limit === "number" && Number.isInteger(limit)
    ? Math.min(50, Math.max(1, limit))
    : 25
  const safeOffset = typeof offset === "number" && Number.isInteger(offset) && offset >= 0
    ? Math.min(offset, 100_000)
    : 0
  return { limit: safeLimit, offset: safeOffset }
}

async function portalToken(): Promise<string | null> {
  const jar = await cookies()
  const token = jar.get(portalSessionCookieName())?.value
  return validToken(token) ? token : null
}

async function portalRpc(name: string, args: Record<string, unknown>) {
  const token = await portalToken()
  if (!token) return { kind: "unauthenticated" as const }
  if (!telloyaWorkspaceEnabled()) return { kind: "closed" as const }
  const environment = telloyaProviderLane()
  if (!environment) return { kind: "unavailable" as const, reason: "lane_unavailable" as const }
  try {
    const data = await backend().rpc<unknown>(name, {
      p_token_hash: tokenHash(token),
      p_environment: environment,
      ...args,
    })
    if (data == null) return { kind: "unauthenticated" as const }
    return { kind: "data" as const, data }
  } catch {
    return { kind: "unavailable" as const, reason: "read_failed" as const }
  }
}

function mapRpcStatus(payload: Record<string, unknown> | null): TelloyaWorkspaceRead<never> | null {
  if (!payload) return { status: "unavailable", reason: "invalid_projection" }
  if (payload.status === "unauthorized") return { status: "unauthorized" }
  if (payload.status === "unavailable") {
    return { status: "unavailable", reason: text(payload.reason, 120) ?? undefined }
  }
  return null
}

export async function loadTelloyaOverview(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaOverview>> {
  const result = await portalRpc("customer_portal_telloya_overview_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = parseOverview(payload?.data)
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaCalls(
  locationSelector?: string | null,
  paging?: { limit?: number; offset?: number },
): Promise<TelloyaWorkspaceRead<TelloyaListPage<TelloyaCallSummary>>> {
  const { limit, offset } = clampPage(paging?.limit, paging?.offset)
  const result = await portalRpc("customer_portal_telloya_calls_v1", {
    p_location_selector: locationSelector ?? null,
    p_limit: limit,
    p_offset: offset,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = payload ? parseListPage(payload, "calls", parseCall) : null
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaEnquiries(
  locationSelector?: string | null,
  paging?: { limit?: number; offset?: number },
): Promise<TelloyaWorkspaceRead<TelloyaListPage<TelloyaEnquirySummary>>> {
  const { limit, offset } = clampPage(paging?.limit, paging?.offset)
  const result = await portalRpc("customer_portal_telloya_enquiries_v1", {
    p_location_selector: locationSelector ?? null,
    p_limit: limit,
    p_offset: offset,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = payload ? parseListPage(payload, "enquiries", parseEnquirySummary) : null
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaEnquiryDetail(selector: string): Promise<TelloyaWorkspaceRead<TelloyaEnquiryDetail>> {
  if (!ENQUIRY_SELECTOR.test(selector)) return { status: "unauthorized" }
  const result = await portalRpc("customer_portal_telloya_enquiry_v1", {
    p_enquiry_selector: selector,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = parseEnquiryDetail(payload?.enquiry)
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaUsage(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaUsageView>> {
  const result = await portalRpc("customer_portal_telloya_usage_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = parseUsage(payload?.usage)
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaSettings(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaSettingsView>> {
  const result = await portalRpc("customer_portal_telloya_settings_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  const mapped = mapRpcStatus(payload)
  if (mapped) return mapped
  const data = parseSettings(payload?.settings)
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}
