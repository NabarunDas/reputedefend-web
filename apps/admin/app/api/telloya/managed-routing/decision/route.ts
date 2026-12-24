import { NextRequest, NextResponse } from "next/server"
import { backend } from "@/lib/auth/backend"
import { inboundAdmissionEnabled } from "@/lib/commercial/inbound-admission-flag"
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
import { commercialProviderLane } from "@/lib/commercial/provider-lane"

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
  const lane = commercialProviderLane()
  if (!lane) {
    return reply({
      ok: false,
      message: "Provider lane is closed.",
      action: "unavailable",
      admitAi: false,
      reason: "unavailable",
    }, 503)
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
  if (parsed.purpose === "controlled_setup" && lane !== "dev") {
    return reply({
      ok: false,
      message: "Controlled setup is DEV only.",
      action: "unavailable",
      admitAi: false,
      reason: "controlled_setup_dev_only",
    }, 403)
  }
  try {
    const purpose = inboundAdmissionEnabled() ? parsed.purpose : "controlled_setup"
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_admit_v1", {
      p_payload: {
        environment: lane,
        numberE164: parsed.numberE164,
        callId: parsed.callId,
        fromNumber: parsed.fromNumber,
        withheld: parsed.withheld,
        purpose,
        reserveMinutes: parsed.reserveMinutes,
      },
    })
    const presented = presentManagedRoutingDecision({
      rpc: result,
      purpose: result?.controlledTest === true ? "controlled_setup" : purpose,
    })
    if (
      presented.controlledTest !== true
      && purpose === "operational"
      && !inboundAdmissionEnabled()
    ) {
      return reply({
        ok: false,
        message: "Inbound admission is closed.",
        action: "unavailable",
        admitAi: false,
        reason: "admission_disabled",
      }, 503)
    }
    return reply(decisionHttpBody(presented), presented.httpStatus)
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
