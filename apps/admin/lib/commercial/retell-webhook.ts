import "server-only"
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { INBOUND_RETELL_REJECT, admitInboundCall, inboundFailClosedProviderConfiguration, type InboundReservationResult } from "./inbound-admission"
import { commercialProviderLane } from "./provider-lane"
import { retellVoiceWebhookEnabled } from "./retell-webhook-flag"
import { privateResponseHeaders } from "../access"
import { backend } from "../auth/backend"
import {
  safeCallRef,
  safeDiagnosticReason,
  safeOutcome,
  safeRpcCode,
  safeVoiceEventType,
  traceVoiceWebhook,
  type VoiceWebhookEventType,
} from "./voice-webhook-diagnostic"
import { dispatchQueuedTelloyaEnquiryMail } from "../communications/central-dispatch"
import { devCustomerPortalOrigin } from "../communications/dev-lane"
import { classifyEnquiry, composeSummary, leadIsIncomplete, statusForAnalysis } from "../../../telloya/lib/voice/lead"
import { RETELL_SIGNATURE_HEADER, type ProjectedCall } from "../../../telloya/lib/voice/types"
import { projectRetellEvent } from "../../../telloya/lib/voice/validate"
import { verifyRetellSignature } from "../../../telloya/lib/voice/signature"
import {
  queueEnquiryNotification,
  type OperationalIngestResult,
} from "./telloya-enquiry-notification"

export type { OperationalIngestResult }

const MAX_BODY = 65536
const FALLBACK = "No caller details were collected."
const INBOUND_PHONE = /^\+[1-9][0-9]{7,14}$/

function inboundToNumber(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { call_inbound?: { to_number?: unknown } }
    const value = parsed.call_inbound?.to_number
    return typeof value === "string" && INBOUND_PHONE.test(value) ? value : null
  } catch {
    return null
  }
}

async function queueAndDispatchEnquiryNotification(
  result: OperationalIngestResult | null | undefined,
  origin: string | null,
): Promise<void> {
  try {
    const communicationId = await queueEnquiryNotification(backend(), result, origin)
    const status = result?.notificationStatus ?? ""
    if (communicationId && (status === "pending" || status === "queued")) {
      await dispatchQueuedTelloyaEnquiryMail(communicationId)
    }
  } catch {
    // Enquiry rows stay. Mail retry uses the existing outbox, job worker start,
    // or a later webhook. Do not require a duplicate of the same call.
  }
}

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: privateResponseHeaders })
}

function empty(status: number) {
  return new NextResponse(null, { status, headers: privateResponseHeaders })
}


async function readRawBody(request: NextRequest): Promise<{ raw: string } | { tooLarge: true }> {
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ""
  let size = 0
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BODY) {
        await reader.cancel()
        return { tooLarge: true }
      }
      raw += decoder.decode(value, { stream: true })
    }
  }
  raw += decoder.decode()
  return { raw }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function inboundEvent(raw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) && parsed.event === "call_inbound"
  } catch {
    return false
  }
}

function capturedAnswersObject(call: ProjectedCall): Record<string, string> {
  const out: Record<string, string> = {}
  for (const answer of call.analysis?.capturedAnswers ?? []) out[answer.key] = answer.value
  return out
}

function ingestPayload(input: {
  environment: "dev" | "production"
  hash: string
  nowIso: string
  call: ProjectedCall
}): Record<string, unknown> {
  const analysis = input.call.analysis
  const providerError = input.call.providerError
  const summary = composeSummary(analysis, input.call.event === "call_started" ? "Call in progress." : input.call.event === "call_ended" ? "Awaiting analysis." : FALLBACK)
  const enquiryKind = input.call.event === "call_analyzed" ? classifyEnquiry(analysis, providerError) : null
  return {
    environment: input.environment,
    event: input.call.event,
    callId: input.call.callId,
    bodySha256: input.hash,
    toNumber: input.call.toNumber,
    fromNumber: input.call.fromNumber ?? null,
    forwardedFrom: input.call.forwardingSource === "provider_call_field" || input.call.forwardingSource === "provider_sip_header"
      ? input.call.forwardedFrom ?? null
      : null,
    forwardingSource: input.call.forwardingSource ?? null,
    startedAt: input.call.startedAt ?? null,
    agentId: input.call.agentId,
    callScope: input.call.callType === "web_call" ? "admin_web_qa" : "customer_phone",
    durationSeconds: input.call.durationSeconds,
    disconnectionReason: input.call.disconnectionReason,
    providerError,
    callerName: analysis?.callerName ?? null,
    callbackNumber: analysis?.callbackNumber ?? null,
    serviceRequested: analysis?.serviceRequested ?? null,
    jobLocation: analysis?.jobLocation ?? null,
    callbackWindow: analysis?.callbackWindow ?? null,
    summary,
    incomplete: input.call.event === "call_analyzed" ? leadIsIncomplete(analysis) : true,
    callStatus: input.call.event === "call_analyzed" ? statusForAnalysis(analysis, providerError) : "incomplete",
    finalised: input.call.event === "call_analyzed",
    finalisedBy: input.call.event === "call_analyzed" ? "analysis" : null,
    createdAt: input.nowIso,
    endedAt: input.call.endedAtMs != null ? new Date(input.call.endedAtMs).toISOString() : null,
    enquiryKind,
    followUpRequested: analysis?.followUpRequested ?? null,
    captureComplete: analysis?.captureComplete ?? null,
    capturedAnswers: capturedAnswersObject(input.call),
    analysisPending: input.call.event !== "call_analyzed",
    admissionRef: input.call.admissionRef ?? null,
    ...(input.call.agentVersion === undefined ? {} : { agentVersion: input.call.agentVersion }),
  }
}

export type VoiceRpc = {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>
}

function finish(
  response: NextResponse,
  trace: { eventType: VoiceWebhookEventType; bytes: number; reason: string; outcome?: string },
) {
  traceVoiceWebhook({
    stage: "response",
    eventType: trace.eventType,
    bytes: trace.bytes,
    httpStatus: response.status,
    reason: trace.reason,
    outcome: trace.outcome ?? (response.status === 503 ? "unavailable" : safeOutcome(trace.reason)),
  })
  return response
}

export async function handleRetellWebhook(
  request: NextRequest,
  env: Record<string, string | undefined> = process.env,
  database?: VoiceRpc,
): Promise<NextResponse> {
  const store = () => database ?? backend()
  if (!retellVoiceWebhookEnabled(env.TELLOYA_VOICE_WEBHOOK_ENABLED)) {
    return finish(json({ status: "closed" }, 404), { eventType: "unparsed", bytes: 0, reason: "closed", outcome: "closed" })
  }
  const lane = commercialProviderLane()
  if (!lane) return finish(json({ status: "closed" }, 404), { eventType: "unparsed", bytes: 0, reason: "closed", outcome: "closed" })
  const apiKey = lane === "production" ? env.TELLOYA_RETELL_PRODUCTION_API_KEY : env.TELLOYA_RETELL_DEV_API_KEY
  if (!apiKey) return finish(json({ status: "closed" }, 404), { eventType: "unparsed", bytes: 0, reason: "closed", outcome: "closed" })

  const body = await readRawBody(request)
  if ("tooLarge" in body) {
    return finish(json({ status: "invalid" }, 413), { eventType: "unparsed", bytes: MAX_BODY + 1, reason: "body_too_large", outcome: "invalid" })
  }
  const raw = body.raw
  const bytes = Buffer.byteLength(raw, "utf8")
  const eventType = safeVoiceEventType(raw)
  traceVoiceWebhook({ stage: "arrival", eventType, bytes, httpStatus: 0, reason: "received" })
  const nowMs = Date.now()
  const signature = request.headers.get(RETELL_SIGNATURE_HEADER)
  const verified = verifyRetellSignature({
    rawBody: raw,
    apiKey,
    signature,
    nowMs,
  })
  if (!verified) {
    traceVoiceWebhook({ stage: "signature", eventType, bytes, httpStatus: 401, reason: "signature_rejected" })
    return finish(json({ status: "unauthorized" }, 401), { eventType, bytes, reason: "signature_rejected", outcome: "unauthorized" })
  }

  const hash = createHash("sha256").update(raw, "utf8").digest("hex")

  if (inboundEvent(raw)) {
    const toNumber = inboundToNumber(raw)
    let providerConfiguration: "UNVERIFIED" | "VERIFIED" = inboundFailClosedProviderConfiguration
    if (lane === "dev" && env.TELLOYA_INBOUND_ADMISSION_ENABLED === "true" && toNumber) {
      try {
        const decision = await store().rpc<{ verified?: boolean }>("commercial_telephone_admission_decision_v1", { p_e164: toNumber })
        if (decision?.verified === true) providerConfiguration = "VERIFIED"
      } catch (error) {
        traceVoiceWebhook({
          stage: "rpc",
          eventType: "call_inbound",
          bytes,
          httpStatus: 200,
          reason: "admission_unverified",
          rpc: "commercial_telephone_admission_decision_v1",
          rpcCode: safeRpcCode(error),
        })
        providerConfiguration = inboundFailClosedProviderConfiguration
      }
    }
    const admitted = await admitInboundCall({
      enabledFlag: env.TELLOYA_INBOUND_ADMISSION_ENABLED,
      environment: lane,
      apiKey,
      nowMs,
      rawBody: raw,
      signatureHeader: signature,
      providerConfiguration,
      reserve: async payload => {
        try {
          const reserved = await store().rpc<InboundReservationResult>("commercial_operational_reserve_inbound_v1", { p_payload: payload })
          return reserved ?? { status: "denied", reason: "database_unavailable" }
        } catch (error) {
          traceVoiceWebhook({
            stage: "rpc",
            eventType: "call_inbound",
            bytes,
            httpStatus: 503,
            reason: "reserve_unavailable",
            rpc: "commercial_operational_reserve_inbound_v1",
            rpcCode: safeRpcCode(error),
            outcome: "unavailable",
          })
          throw error
        }
      },
    })
    const inboundReason = safeDiagnosticReason(admitted.outcome.replace(/[^a-z0-9_]/g, "_").slice(0, 64) || "inbound_rejected")
    try {
      await store().rpc("telloya_operational_diagnostic_v1", {
        p_environment: lane,
        p_event_type: "call_inbound",
        p_call_ref: "inbound",
        p_hash: hash,
        p_reason: inboundReason,
      })
    } catch (error) {
      traceVoiceWebhook({
        stage: "rpc",
        eventType: "call_inbound",
        bytes,
        httpStatus: 200,
        reason: inboundReason,
        rpc: "telloya_operational_diagnostic_v1",
        rpcCode: safeRpcCode(error),
      })
    }
    return finish(NextResponse.json(admitted.body ?? INBOUND_RETELL_REJECT, {
      status: 200,
      headers: privateResponseHeaders,
    }), { eventType: "call_inbound", bytes, reason: inboundReason, outcome: admitted.outcome === "admitted" ? "accepted" : "rejected" })
  }

  const projected = projectRetellEvent(raw)
  if (!projected.ok) {
    const issue = projected.issues[0]?.code ?? "rejected_schema"
    const schemaEvent: VoiceWebhookEventType = issue === "unsupported_event"
      ? "unsupported"
      : issue === "invalid_json"
        ? "unparsed"
        : eventType === "unsupported" || eventType === "unparsed"
          ? "unparsed"
          : eventType
    const schemaReason = safeDiagnosticReason(issue)
    traceVoiceWebhook({ stage: "schema", eventType: schemaEvent, bytes, httpStatus: 204, reason: schemaReason })
    try {
      await store().rpc("telloya_operational_diagnostic_v1", {
        p_environment: lane,
        p_event_type: schemaEvent,
        p_call_ref: safeCallRef(projected.callId),
        p_hash: hash,
        p_reason: schemaReason,
      })
    } catch (error) {
      traceVoiceWebhook({
        stage: "rpc",
        eventType: schemaEvent,
        bytes,
        httpStatus: 204,
        reason: schemaReason,
        rpc: "telloya_operational_diagnostic_v1",
        rpcCode: safeRpcCode(error),
      })
    }
    return finish(empty(204), { eventType: schemaEvent, bytes, reason: schemaReason, outcome: "rejected" })
  }

  const payload = ingestPayload({
    environment: lane,
    hash,
    nowIso: new Date(nowMs).toISOString(),
    call: projected.projected,
  })

  let result: OperationalIngestResult
  try {
    result = await store().rpc<OperationalIngestResult>("telloya_operational_ingest_event_v1", {
      p_event: payload,
    })
  } catch (error) {
    traceVoiceWebhook({
      stage: "rpc",
      eventType,
      bytes,
      httpStatus: 503,
      reason: "ingest_unavailable",
      rpc: "telloya_operational_ingest_event_v1",
      rpcCode: safeRpcCode(error),
      outcome: "unavailable",
    })
    return finish(json({ status: "unavailable" }, 503), { eventType, bytes, reason: "ingest_unavailable", outcome: "unavailable" })
  }

  const outcome = safeOutcome(result?.outcome)
  if (outcome === "rejected") return finish(empty(204), { eventType, bytes, reason: "rejected", outcome })
  if (outcome === "unknown_binding" || outcome === "conflict" || outcome === "duplicate" || outcome === "accepted") {
    await queueAndDispatchEnquiryNotification(result, devCustomerPortalOrigin(env))
    return finish(empty(204), { eventType, bytes, reason: outcome, outcome })
  }
  return finish(json({ status: "unavailable" }, 503), { eventType, bytes, reason: "ingest_unavailable", outcome: "unavailable" })
}
