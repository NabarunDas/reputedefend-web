/**
 * Privacy-safe Retell webhook trace. The fields below are the whole record.
 * Callers must not add the body, a signature, a telephone number, an admission
 * token, a transcript, a recording URL, or a provider message.
 */
const LIFECYCLE = new Set(["call_started", "call_ended", "call_analyzed", "call_inbound"])
const SAFE_REASON = /^[a-z0-9_]{1,64}$/
const SAFE_CALL = /^[A-Za-z0-9_-]{1,128}$/
const SAFE_RPC_CODE = /^[A-Za-z0-9_]{1,32}$/
const SAFE_OUTCOME = new Set([
  "accepted",
  "duplicate",
  "unknown_binding",
  "conflict",
  "rejected",
  "replay",
  "denied",
  "unavailable",
  "closed",
  "unauthorized",
  "invalid",
])

export type VoiceWebhookEventType =
  | "call_started"
  | "call_ended"
  | "call_analyzed"
  | "call_inbound"
  | "unsupported"
  | "unparsed"

export type VoiceWebhookTrace = {
  source: "telloya_voice_webhook"
  stage: "arrival" | "signature" | "schema" | "rpc" | "response"
  eventType: VoiceWebhookEventType
  bytes: number
  httpStatus: number
  reason: string
  rpc?: "telloya_operational_ingest_event_v1" | "telloya_operational_diagnostic_v1" | "commercial_telephone_admission_decision_v1" | "commercial_operational_reserve_inbound_v1"
  rpcCode?: string
  outcome?: string
}

export function safeVoiceEventType(raw: string): VoiceWebhookEventType {
  try {
    const parsed = JSON.parse(raw) as { event?: unknown }
    if (typeof parsed.event === "string" && LIFECYCLE.has(parsed.event)) {
      return parsed.event as VoiceWebhookEventType
    }
    if (typeof parsed.event === "string") return "unsupported"
  } catch {
    return "unparsed"
  }
  return "unparsed"
}

export function safeDiagnosticReason(code: string | null | undefined): string {
  return code && SAFE_REASON.test(code) ? code : "rejected_schema"
}

const SAFE_ADMISSION_REASONS = new Set([
  "admitted",
  "admission_closed",
  "admission_disabled",
  "agent_unverified",
  "agent_version_unpinned",
  "allow_included",
  "allow_overage",
  "allowance_exhausted",
  "already_reserved",
  "attempt_already_bound",
  "conflict",
  "cross_tenant",
  "customer_scope_required",
  "database_unavailable",
  "denied",
  "direct_test",
  "excluded",
  "grant_expired",
  "grant_identity",
  "grant_number",
  "grant_required",
  "internal_admin_web_call",
  "invalid_billing_period",
  "location_release_closed",
  "location_suspended",
  "missing_event_timestamp",
  "no_open_test",
  "operational_release_closed",
  "provider_admission_unverified",
  "provider_fail_open_unverified",
  "provider_response_invalid",
  "provision_inactive",
  "rejected_payload",
  "rejected_signature",
  "replay",
  "spending_cap_exhausted",
  "subscription_absent",
  "subscription_inactive",
  "subscription_unpaid",
  "unauthorised_caller",
  "unexpected_caller",
  "unknown_admission",
  "unknown_number",
  "window_already_bound",
  "wrong_environment",
  "wrong_lane",
])

export function safeAdmissionRefusalReason(reason: string | null | undefined, outcome: string): string {
  if (reason && SAFE_ADMISSION_REASONS.has(reason)) return reason
  const outcomeCode = outcome.replace(/[^a-z0-9_]/g, "_").slice(0, 64)
  if (SAFE_ADMISSION_REASONS.has(outcomeCode)) return outcomeCode
  return "denied"
}

export function safeCallRef(value: string | null | undefined): string {
  return value && SAFE_CALL.test(value) ? value : "invalid"
}

export function safeRpcCode(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code
    : undefined
  return typeof code === "string" && SAFE_RPC_CODE.test(code) ? code : "rpc_error"
}

export function safeOutcome(value: string | null | undefined): string {
  return value && SAFE_OUTCOME.has(value) ? value : "unavailable"
}

export function traceVoiceWebhook(record: Omit<VoiceWebhookTrace, "source">): void {
  const line: VoiceWebhookTrace = {
    source: "telloya_voice_webhook",
    stage: record.stage,
    eventType: record.eventType,
    bytes: record.bytes,
    httpStatus: record.httpStatus,
    reason: safeDiagnosticReason(record.reason),
    ...(record.rpc ? { rpc: record.rpc } : {}),
    ...(record.rpcCode ? { rpcCode: safeRpcCode({ code: record.rpcCode }) } : {}),
    ...(record.outcome ? { outcome: safeOutcome(record.outcome) } : {}),
  }
  console.info(JSON.stringify(line))
}
