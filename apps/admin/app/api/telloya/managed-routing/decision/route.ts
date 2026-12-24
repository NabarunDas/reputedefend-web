import { NextRequest, NextResponse } from "next/server"
import { backend } from "@/lib/auth/backend"
import {
  decisionHttpBody,
  parseManagedRoutingDecisionRequest,
  presentManagedRoutingDecision,
} from "@/lib/commercial/managed-routing-http"
import {
  managedRoutingIngestEnabled,
  managedRoutingIngestSecret,
  verifyManagedRoutingIngestSignature,
} from "@/lib/commercial/managed-routing-ingest"

export const runtime = "nodejs"

function reply(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status })
}

export async function POST(request: NextRequest) {
  if (!managedRoutingIngestEnabled()) {
    return reply({ ok: false, message: "Managed routing decision is not enabled.", action: "unavailable", admitAi: false }, 503)
  }
  const secret = managedRoutingIngestSecret()
  if (!secret) {
    return reply({ ok: false, message: "Managed routing decision is not configured.", action: "unavailable", admitAi: false }, 503)
  }
  const signature = request.headers.get("x-telloya-routing-signature") ?? ""
  const body = await request.text()
  if (!verifyManagedRoutingIngestSignature({ body, signature, secret })) {
    return reply({ ok: false, message: "Signature rejected.", action: "unavailable", admitAi: false }, 401)
  }
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(body)
  } catch {
    return reply({ ok: false, message: "Invalid JSON.", action: "unavailable", admitAi: false }, 400)
  }
  const parsed = parseManagedRoutingDecisionRequest(parsedJson)
  if (!parsed) {
    return reply({ ok: false, message: "Invalid decision request.", action: "unavailable", admitAi: false }, 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_decision_v1", {
      p_number_e164: parsed.numberE164,
      p_call_id: parsed.callId,
      p_reserve_minutes: parsed.reserveMinutes,
    })
    const presented = presentManagedRoutingDecision({ rpc: result, purpose: parsed.purpose })
    return reply(decisionHttpBody(presented), presented.httpStatus) // subscriptionId and reason are required by ingest
  } catch {
    return reply({
      ok: false,
      message: "Managed routing decision is unavailable.",
      action: "unavailable",
      admitAi: false,
      reason: "unavailable",
    }, 503)
  }
}
