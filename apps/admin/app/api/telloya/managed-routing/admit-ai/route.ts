import { NextRequest, NextResponse } from "next/server"
import { backend } from "@/lib/auth/backend"
import { inboundAdmissionEnabled } from "@/lib/commercial/inbound-admission-flag"
import {
  asteriskAdmitReservationPayload,
  parseManagedRoutingAdmitRequest,
  presentAsteriskAdmit,
} from "@/lib/commercial/managed-routing-asterisk"
import {
  managedRoutingIngestEnabled,
  managedRoutingIngestSecret,
  verifyManagedRoutingIngestSignature,
} from "@/lib/commercial/managed-routing-ingest"
import { commercialProviderLane } from "@/lib/commercial/provider-lane"
import type { InboundReservationResult } from "@/lib/commercial/inbound-admission"

export const runtime = "nodejs"

function reply(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status })
}

export async function POST(request: NextRequest) {
  if (!managedRoutingIngestEnabled()) {
    return reply({ ok: false, admitted: false, admitAi: false, message: "Managed routing is not enabled." }, 503)
  }
  const secret = managedRoutingIngestSecret()
  if (!secret) {
    return reply({ ok: false, admitted: false, admitAi: false, message: "Managed routing is not configured." }, 503)
  }
  if (!inboundAdmissionEnabled()) {
    return reply({
      ok: false,
      admitted: false,
      admitAi: false,
      message: "Inbound admission is closed.",
      reason: "admission_disabled",
    }, 503)
  }
  const lane = commercialProviderLane()
  if (!lane) {
    return reply({
      ok: false,
      admitted: false,
      admitAi: false,
      message: "Provider lane is closed.",
      reason: "unavailable",
    }, 503)
  }
  const signature = request.headers.get("x-telloya-routing-signature") ?? ""
  const body = await request.text()
  if (!verifyManagedRoutingIngestSignature({ body, signature, secret })) {
    return reply({ ok: false, admitted: false, admitAi: false, message: "Signature rejected." }, 401)
  }
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(body)
  } catch {
    return reply({ ok: false, admitted: false, admitAi: false, message: "Invalid JSON." }, 400)
  }
  const parsed = parseManagedRoutingAdmitRequest(parsedJson)
  if (!parsed) {
    return reply({ ok: false, admitted: false, admitAi: false, message: "Invalid admission request." }, 400)
  }
  const payload = asteriskAdmitReservationPayload({
    environment: lane,
    numberE164: parsed.numberE164,
    callId: parsed.callId,
    fromNumber: parsed.fromNumber,
    nowMs: Date.now(),
  })
  try {
    const assigned = await backend().rpc<string | null>("telloya_managed_assigned_subscription_v1", {
      p_number_e164: parsed.numberE164,
    })
    if (!assigned) {
      return reply({
        ok: false,
        admitted: false,
        admitAi: false,
        message: "Number is not a managed business number.",
        reason: "not_managed_number",
      }, 403)
    }
    const reserved = await backend().rpc<InboundReservationResult>("commercial_operational_reserve_inbound_v1", {
      p_payload: payload,
    })
    const presented = presentAsteriskAdmit({ reserved, fromNumber: parsed.fromNumber })
    return reply({
      ok: presented.ok,
      admitted: presented.admitted,
      admitAi: presented.admitAi,
      reason: presented.reason,
      admissionId: presented.admissionId,
      agentId: presented.agentId,
      agentVersion: presented.agentVersion,
      controlledTest: presented.controlledTest,
      billable: presented.billable,
      ...(presented.message ? { message: presented.message } : {}),
    }, presented.httpStatus)
  } catch {
    return reply({
      ok: false,
      admitted: false,
      admitAi: false,
      message: "AI admission is unavailable.",
      reason: "unavailable",
    }, 503)
  }
}
