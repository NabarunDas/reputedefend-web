import type { CapturedAnswer, EnquiryKind, ProjectedAnalysis, ProjectedCall, RetellEventName, ValidationIssue } from "./types"
import { ENQUIRY_KINDS, RETELL_EVENTS } from "./types"

export type ProjectResult =
  | { ok: true; projected: ProjectedCall; callId: string }
  | { ok: false; issues: ValidationIssue[]; callId: string | null }

const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/
const REASON_PATTERN = /^[a-z0-9_]{1,64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function normaliseTelephone(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 40) return null
  let compact = trimmed.replace(/[\s()-]/g, "")
  if (compact.startsWith("00")) compact = `+${compact.slice(2)}`
  if (/^07\d{9}$/.test(compact)) compact = `+44${compact.slice(1)}`
  else if (/^44\d{9,13}$/.test(compact)) compact = `+${compact}`
  if (!/^\+[1-9]\d{7,14}$/.test(compact) || compact.length > 16) return null
  return compact
}

function boundedText(value: unknown, max: number): { value: string | null; rejected: boolean } {
  if (value == null) return { value: null, rejected: false }
  if (typeof value !== "string") return { value: null, rejected: true }
  const trimmed = value.trim()
  if (!trimmed) return { value: null, rejected: false }
  if (trimmed.length > max) return { value: null, rejected: true }
  return { value: trimmed, rejected: false }
}

function readCallId(call: unknown): string | null {
  if (!isRecord(call) || typeof call.call_id !== "string") return null
  if (call.call_id.length > 128) return null
  if (!CALL_ID_PATTERN.test(call.call_id)) return null
  return call.call_id
}

function durationFrom(call: Record<string, unknown>): { seconds: number | null; endedAtMs: number | null } {
  const start = call.start_timestamp
  const end = call.end_timestamp
  if (typeof start !== "number" || typeof end !== "number") return { seconds: null, endedAtMs: null }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    return { seconds: null, endedAtMs: null }
  }
  return { seconds: Math.floor((end - start) / 1000), endedAtMs: end }
}

function disconnectionFrom(call: Record<string, unknown>): string | null {
  if (typeof call.disconnection_reason !== "string") return null
  return REASON_PATTERN.test(call.disconnection_reason) ? call.disconnection_reason : null
}

const STANDARD_ANALYSIS_KEYS = new Set([
  "caller_name",
  "callback_number",
  "service_requested",
  "job_location",
  "callback_window",
  "summary",
  "enquiry_classification",
  "follow_up_requested",
  "information_capture_complete",
])

const CUSTOM_KEY = /^[a-z][a-z0-9_]{0,47}$/

function booleanFrom(value: unknown): boolean | null {
  if (typeof value === "boolean") return value
  if (value === "true" || value === "yes") return true
  if (value === "false" || value === "no") return false
  return null
}

function enquiryKindFrom(value: unknown): EnquiryKind | null {
  if (typeof value !== "string") return null
  return ENQUIRY_KINDS.includes(value as EnquiryKind) ? value as EnquiryKind : null
}

function capturedAnswersFrom(custom: Record<string, unknown>): CapturedAnswer[] {
  const answers: CapturedAnswer[] = []
  for (const [key, raw] of Object.entries(custom)) {
    if (STANDARD_ANALYSIS_KEYS.has(key)) continue
    if (!CUSTOM_KEY.test(key)) continue
    const bounded = boundedText(raw, 280)
    if (!bounded.value) continue
    answers.push({ key, value: bounded.value })
    if (answers.length >= 8) break
  }
  return answers
}

function agentVersionFrom(call: Record<string, unknown>): number | "unverified" | undefined {
  if (!Object.prototype.hasOwnProperty.call(call, "agent_version")) return undefined
  const value = call.agent_version
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 999_999_999) return value
  return "unverified"
}

function admissionRefFrom(call: Record<string, unknown>): string | null {
  if (!isRecord(call.metadata)) return null
  const value = call.metadata.admission_id
  return typeof value === "string" && /^adm_[0-9a-f]{32}$/.test(value) ? value : null
}

function analysisFrom(call: Record<string, unknown>, event: RetellEventName): ProjectedAnalysis | null {
  if (event !== "call_analyzed") return null
  const raw = call.call_analysis
  const custom = isRecord(raw) && isRecord(raw.custom_analysis_data) ? raw.custom_analysis_data : {}
  const providerSummary = isRecord(raw) ? boundedText(raw.call_summary, 600).value : null
  return {
    callerName: boundedText(custom.caller_name, 120).value,
    callbackNumber: normaliseTelephone(custom.callback_number),
    serviceRequested: boundedText(custom.service_requested, 280).value,
    jobLocation: boundedText(custom.job_location, 280).value,
    callbackWindow: boundedText(custom.callback_window, 120).value,
    summary: boundedText(custom.summary, 600).value ?? providerSummary,
    enquiryKind: enquiryKindFrom(custom.enquiry_classification),
    followUpRequested: booleanFrom(custom.follow_up_requested),
    captureComplete: booleanFrom(custom.information_capture_complete),
    capturedAnswers: capturedAnswersFrom(custom),
  }
}

const DIVERSION_REASONS = new Set([
  "unknown",
  "user-busy",
  "no-answer",
  "unavailable",
  "unconditional",
  "time-of-day",
  "do-not-disturb",
  "deflection",
  "follow-me",
  "out-of-service",
  "away",
])

function headerText(headers: Record<string, unknown>, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name && typeof value === "string" && value.trim()) return value
  }
  return null
}

function splitHeaderList(value: string): string[] {
  const parts: string[] = []
  let current = ""
  let quoted = false
  let angled = 0
  for (const char of value) {
    if (char === "\"") quoted = !quoted
    else if (!quoted && char === "<") angled += 1
    else if (!quoted && char === ">" && angled > 0) angled -= 1
    if (char === "," && !quoted && angled === 0) {
      if (current.trim()) parts.push(current.trim())
      current = ""
      continue
    }
    current += char
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

function uriUser(entry: string): string | null {
  const match = entry.match(/<(?:sip|tel):([^@>;\s]+)/i)
  if (!match) return null
  let user = match[1]
  try {
    user = decodeURIComponent(user)
  } catch {
    return null
  }
  return normaliseTelephone(user)
}

function headerParameters(entry: string): Map<string, string> | null {
  const angle = entry.lastIndexOf(">")
  if (angle < 0) return null
  const parameters = new Map<string, string>()
  for (const part of entry.slice(angle + 1).split(";")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const separator = trimmed.indexOf("=")
    if (separator <= 0) return null
    const name = trimmed.slice(0, separator).trim().toLowerCase()
    const raw = trimmed.slice(separator + 1).trim().replace(/^"|"$/g, "")
    if (!name || !raw || parameters.has(name)) return null
    parameters.set(name, raw)
  }
  return parameters
}

function diversionOriginal(value: string): string | null {
  const entries = splitHeaderList(value).map(entry => {
    const parameters = headerParameters(entry)
    const user = uriUser(entry)
    if (!parameters || !user) return null
    const reason = parameters.get("reason")
    if (reason !== undefined && !DIVERSION_REASONS.has(reason.toLowerCase())) return null
    const counter = parameters.get("counter")
    if (counter !== undefined && !/^[1-9][0-9]?$/.test(counter)) return null
    return { user, counter: counter === undefined ? null : Number(counter) }
  })
  if (entries.length === 0 || entries.some(entry => entry === null)) return null
  const parsed = entries as { user: string; counter: number | null }[]
  const counters = parsed.map(entry => entry.counter)
  const hasCounter = counters.some(counter => counter !== null)
  const missingCounter = counters.some(counter => counter === null)
  if (hasCounter && missingCounter) return null
  if (!hasCounter) return parsed.length === 1 ? parsed[0].user : null
  const originals = parsed.filter(entry => entry.counter === 1)
  if (originals.length !== 1) return null
  return originals[0].user
}

function historyOriginal(value: string): string | null {
  const entries = splitHeaderList(value).map(entry => {
    const parameters = headerParameters(entry)
    const user = uriUser(entry)
    const index = parameters?.get("index")
    if (!parameters || !user || !index || !/^[1-9]\d*(?:\.[1-9]\d*)*$/.test(index)) return null
    return { user, index }
  })
  if (entries.length === 0 || entries.some(entry => entry === null)) return null
  const originals = (entries as { user: string; index: string }[]).filter(entry => entry.index === "1")
  if (originals.length !== 1) return null
  return originals[0].user
}

function sipOriginalNumber(call: Record<string, unknown>, toNumber: string | null): string | null {
  if (!isRecord(call.custom_sip_headers)) return null
  const headers = call.custom_sip_headers
  const diversion = headerText(headers, "diversion")
  const history = headerText(headers, "history-info")
  const diverted = diversion ? diversionOriginal(diversion) : null
  const historical = history ? historyOriginal(history) : null
  if (diversion && diverted === null) return null
  if (history && historical === null) return null
  if (diverted && historical && diverted !== historical) return null
  const original = diverted ?? historical
  if (!original || original === toNumber) return null
  return original
}

function forwardingEvidence(fieldForward: string | null, sipForward: string | null, toNumber: string | null): {
  number: string | null
  source: "provider_call_field" | "provider_sip_header" | null
} {
  const field = fieldForward && fieldForward !== toNumber ? fieldForward : null
  if (field && sipForward && field !== sipForward) return { number: null, source: null }
  if (field) return { number: field, source: "provider_call_field" }
  if (sipForward) return { number: sipForward, source: "provider_sip_header" }
  return { number: null, source: null }
}

export function projectRetellEvent(rawBody: string): ProjectResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { ok: false, issues: [{ code: "invalid_json" }], callId: null }
  }
  if (!isRecord(parsed)) return { ok: false, issues: [{ code: "invalid_json" }], callId: null }
  const callId = readCallId(parsed.call)
  const event = parsed.event
  if (!RETELL_EVENTS.includes(event as RetellEventName)) {
    return { ok: false, issues: [{ code: "unsupported_event" }], callId }
  }
  if (!isRecord(parsed.call)) return { ok: false, issues: [{ code: "missing_call" }], callId }
  const call = parsed.call
  if (typeof call.call_id !== "string" || call.call_id.length === 0) {
    return { ok: false, issues: [{ code: "missing_call_id" }], callId: null }
  }
  if (call.call_id.length > 128) return { ok: false, issues: [{ code: "call_id_too_long" }], callId: null }
  if (!callId) return { ok: false, issues: [{ code: "invalid_call_id" }], callId: null }
  const isWeb = call.call_type === "web_call"
  if (!isWeb && call.direction !== "inbound") return { ok: false, issues: [{ code: "not_inbound" }], callId }
  const toNumber = normaliseTelephone(call.to_number)
  if (!isWeb && !toNumber) return { ok: false, issues: [{ code: "missing_number" }], callId }
  if (typeof call.agent_id !== "string" || !CALL_ID_PATTERN.test(call.agent_id)) {
    return { ok: false, issues: [{ code: "missing_agent" }], callId }
  }
  const namedEvent = event as RetellEventName
  const duration = durationFrom(call)
  const agentVersion = agentVersionFrom(call)
  const fieldForward = normaliseTelephone(call.forwarded_from)
  const sipForward = sipOriginalNumber(call, toNumber)
  const forwarded = forwardingEvidence(fieldForward, sipForward, toNumber)
  return {
    ok: true,
    callId,
    projected: {
      event: namedEvent,
      callId,
      agentId: call.agent_id,
      toNumber,
      fromNumber: normaliseTelephone(call.from_number),
      forwardedFrom: forwarded.number,
      forwardingSource: forwarded.source,
      startedAt: typeof call.start_timestamp === "number" && Number.isFinite(call.start_timestamp)
        ? new Date(call.start_timestamp).toISOString()
        : null,
      callType: isWeb ? "web_call" : "phone_call",
      disconnectionReason: disconnectionFrom(call),
      durationSeconds: duration.seconds,
      endedAtMs: duration.endedAtMs,
      providerError: call.call_status === "error",
      analysis: analysisFrom(call, namedEvent),
      admissionRef: admissionRefFrom(call),
      ...(agentVersion === undefined ? {} : { agentVersion }),
    },
  }
}
