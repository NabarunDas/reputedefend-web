import "server-only"
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { INBOUND_RETELL_REJECT, admitInboundCall, inboundFailClosedProviderConfiguration, type InboundReservationResult } from "./inbound-admission"
import { commercialProviderLane } from "./provider-lane"
import { retellVoiceWebhookEnabled } from "./retell-webhook-flag"
import { privateResponseHeaders } from "../access"
import { backend } from "../auth/backend"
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
    forwardedFrom: input.call.forwardingSource === "provider_call_field" ? input.call.forwardedFrom ?? null : null,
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
  }
}

export async function handleRetellWebhook(
  request: NextRequest,
  env: Record<string, string | undefined> = process.env,
): Promise<NextResponse> {
  if (!retellVoiceWebhookEnabled(env.TELLOYA_VOICE_WEBHOOK_ENABLED)) {
    return json({ status: "closed" }, 404)
  }
  const lane = commercialProviderLane()
  if (!lane) return json({ status: "closed" }, 404)
  const apiKey = lane === "production" ? env.TELLOYA_RETELL_PRODUCTION_API_KEY : env.TELLOYA_RETELL_DEV_API_KEY
  if (!apiKey) return json({ status: "closed" }, 404)

  const body = await readRawBody(request)
  if ("tooLarge" in body) return json({ status: "invalid" }, 413)
  const raw = body.raw
  const nowMs = Date.now()
  const signature = request.headers.get(RETELL_SIGNATURE_HEADER)
  const verified = verifyRetellSignature({
    rawBody: raw,
    apiKey,
    signature,
    nowMs,
  })
  if (!verified) return json({ status: "unauthorized" }, 401)

  const hash = createHash("sha256").update(raw, "utf8").digest("hex")

  if (inboundEvent(raw)) {
    const toNumber = inboundToNumber(raw)
    let providerConfiguration: "UNVERIFIED" | "VERIFIED" = inboundFailClosedProviderConfiguration
    if (lane === "dev" && env.TELLOYA_INBOUND_ADMISSION_ENABLED === "true" && toNumber) {
      try {
        const decision = await backend().rpc<{ verified?: boolean }>("commercial_telephone_admission_decision_v1", { p_e164: toNumber })
        if (decision?.verified === true) providerConfiguration = "VERIFIED"
      } catch {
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
        if (lane !== "dev") return { status: "denied", reason: "wrong_lane" }
        const reserved = await backend().rpc<InboundReservationResult>("commercial_telephone_reserve_inbound_v1", { p_payload: payload })
        return reserved ?? { status: "denied", reason: "database_unavailable" }
      },
    })
    try {
      await backend().rpc("telloya_operational_diagnostic_v1", {
        p_environment: lane,
        p_event_type: "call_inbound",
        p_call_ref: "inbound",
        p_hash: hash,
        p_reason: admitted.outcome.replace(/[^a-z0-9_]/g, "_").slice(0, 64) || "inbound_rejected",
      })
    } catch {
      // Diagnostics are best-effort. The reject response is the durable contract.
    }
    return NextResponse.json(admitted.body ?? INBOUND_RETELL_REJECT, {
      status: 200,
      headers: privateResponseHeaders,
    })
  }

  const projected = projectRetellEvent(raw)
  if (!projected.ok) {
    try {
      await backend().rpc("telloya_operational_diagnostic_v1", {
        p_environment: lane,
        p_event_type: "call_ended",
        p_call_ref: projected.callId ?? "invalid",
        p_hash: hash,
        p_reason: "rejected_schema",
      })
    } catch {
      // Durable invalid payloads are not retried.
    }
    return empty(204)
  }

  const payload = ingestPayload({
    environment: lane,
    hash,
    nowIso: new Date(nowMs).toISOString(),
    call: projected.projected,
  })

  let result: OperationalIngestResult
  try {
    result = await backend().rpc<OperationalIngestResult>("telloya_operational_ingest_event_v1", {
      p_event: payload,
    })
  } catch {
    return json({ status: "unavailable" }, 503)
  }

  const outcome = result?.outcome
  if (outcome === "rejected") return empty(204)
  if (outcome === "unknown_binding" || outcome === "conflict" || outcome === "duplicate" || outcome === "accepted") {
    await queueAndDispatchEnquiryNotification(result, devCustomerPortalOrigin(env))
    return empty(204)
  }
  return json({ status: "unavailable" }, 503)
}
