import "server-only"
import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { INBOUND_RETELL_REJECT, admitInboundCall, inboundFailClosedProviderConfiguration } from "./inbound-admission"
import { commercialProviderLane } from "./provider-lane"
import { retellVoiceWebhookEnabled } from "./retell-webhook-flag"
import { privateResponseHeaders } from "../access"
import { backend } from "../auth/backend"
import { dispatchQueuedTelloyaEnquiryMail } from "../communications/central-dispatch"
import { devCustomerPortalOrigin } from "../communications/dev-lane"
import { isUuid } from "../records/model"
import { composeTelloyaEnquiryEmail } from "../../../../lib/email/telloya-enquiry"
import { classifyEnquiry, composeSummary, leadIsIncomplete, statusForAnalysis } from "../../../telloya/lib/voice/lead"
import { RETELL_SIGNATURE_HEADER, type ProjectedCall } from "../../../telloya/lib/voice/types"
import { projectRetellEvent } from "../../../telloya/lib/voice/validate"
import { verifyRetellSignature } from "../../../telloya/lib/voice/signature"

const MAX_BODY = 65536
const FALLBACK = "No caller details were collected."

export type OperationalIngestResult = {
  outcome?: string
  leadId?: string | null
  communicationId?: string | null
  notificationStatus?: string | null
  usageStatus?: string | null
  callScope?: string | null
}

type EnquiryMailContext = {
  status?: string
  businessName?: string
  locationName?: string | null
  callTimeLabel?: string
  callerName?: string | null
  callbackNumber?: string | null
  serviceRequested?: string | null
  jobLocation?: string | null
  callbackWindow?: string | null
  summary?: string
  followUpRequested?: boolean | null
  incomplete?: boolean
  enquirySelector?: string
  additionalAnswers?: Array<{ label?: string; value?: string }>
  communicationId?: string | null
}

type EnquiryQueueResult = {
  status?: string
  communicationId?: string
  deliveryStatus?: string | null
}

function enquiryMailOrigin(env: Record<string, string | undefined>): string | null {
  const configured = env.CUSTOMER_ORIGIN?.trim() ?? ""
  if (/^https:\/\/[A-Za-z0-9.-]+$/.test(configured)) return configured
  return devCustomerPortalOrigin(env)
}

function additionalAnswerRows(value: EnquiryMailContext["additionalAnswers"]): { label: string; value: string }[] {
  if (!Array.isArray(value)) return []
  const rows: { label: string; value: string }[] = []
  for (const item of value) {
    if (!item || typeof item.label !== "string" || typeof item.value !== "string") continue
    const label = item.label.trim()
    const answer = item.value.trim()
    if (!label || !answer) continue
    rows.push({ label, value: answer })
  }
  return rows
}

async function queueAndDispatchEnquiryNotification(
  result: OperationalIngestResult | null | undefined,
  env: Record<string, string | undefined>,
): Promise<void> {
  if (!result || (result.outcome !== "accepted" && result.outcome !== "duplicate")) return
  const origin = enquiryMailOrigin(env)
  if (!origin) return
  let communicationId = typeof result.communicationId === "string" && isUuid(result.communicationId)
    ? result.communicationId
    : null
  const status = result.notificationStatus ?? ""
  try {
    if (status === "pending" && typeof result.leadId === "string" && isUuid(result.leadId)) {
      const context = await backend().rpc<EnquiryMailContext>("telloya_enquiry_mail_context_v1", {
        p_lead: result.leadId,
      })
      if (context?.status === "ready" && typeof context.enquirySelector === "string") {
        const composed = composeTelloyaEnquiryEmail({
          businessName: context.businessName ?? "",
          locationName: context.locationName ?? null,
          callTimeLabel: context.callTimeLabel ?? "",
          callerName: context.callerName ?? null,
          callbackNumber: context.callbackNumber ?? null,
          serviceRequested: context.serviceRequested ?? null,
          jobLocation: context.jobLocation ?? null,
          callbackWindow: context.callbackWindow ?? null,
          summary: context.summary ?? "No caller details were collected.",
          followUpRequested: context.followUpRequested ?? null,
          incomplete: context.incomplete === true,
          enquiryHref: `${origin}/portal/telloya/enquiries/${context.enquirySelector}`,
          additionalAnswers: additionalAnswerRows(context.additionalAnswers),
        })
        if (composed) {
          const queued = await backend().rpc<EnquiryQueueResult>("telloya_enquiry_queue_mail_v1", {
            p_lead: result.leadId,
            p_origin: origin,
            p_subject: composed.subject,
            p_text: composed.text,
            p_html: composed.html,
          })
          if (
            (queued?.status === "queued" || queued?.status === "replay")
            && typeof queued.communicationId === "string"
            && isUuid(queued.communicationId)
          ) {
            communicationId = queued.communicationId
          }
        }
      } else if (typeof context?.communicationId === "string" && isUuid(context.communicationId)) {
        communicationId = context.communicationId
      }
    }
    if (communicationId && (status === "pending" || status === "queued")) {
      await dispatchQueuedTelloyaEnquiryMail(communicationId)
    }
  } catch {
    // Enquiry rows stay. Mail retry uses the existing outbox, worker, or a later duplicate webhook.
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
    const admitted = await admitInboundCall({
      enabledFlag: env.TELLOYA_INBOUND_ADMISSION_ENABLED,
      environment: lane,
      apiKey,
      nowMs,
      rawBody: raw,
      signatureHeader: signature,
      providerConfiguration: inboundFailClosedProviderConfiguration,
      reserve: async () => ({ status: "denied", reason: "launch_blocked" }),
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
    await queueAndDispatchEnquiryNotification(result, env)
    return empty(204)
  }
  return json({ status: "unavailable" }, 503)
}
