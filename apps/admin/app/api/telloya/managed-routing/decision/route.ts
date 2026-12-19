import { NextRequest, NextResponse } from "next/server"
import { backend } from "@/lib/auth/backend"
import {
  managedRoutingIngestEnabled,
  managedRoutingIngestSecret,
  verifyManagedRoutingIngestSignature,
} from "@/lib/commercial/managed-routing-ingest"

export const runtime = "nodejs"

function reply(message: string, status: number) {
  return NextResponse.json({ ok: false, message }, { status })
}

export async function POST(request: NextRequest) {
  if (!managedRoutingIngestEnabled()) return reply("Managed routing decision is not enabled.", 503)
  const secret = managedRoutingIngestSecret()
  if (!secret) return reply("Managed routing decision is not configured.", 503)
  const signature = request.headers.get("x-telloya-routing-signature") ?? ""
  const body = await request.text()
  if (!verifyManagedRoutingIngestSignature({ body, signature, secret })) {
    return reply("Signature rejected.", 401)
  }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(body) as Record<string, unknown>
  } catch {
    return reply("Invalid JSON.", 400)
  }
  if (typeof parsed.numberE164 !== "string" || !/^\+[1-9]\d{7,14}$/.test(parsed.numberE164)) {
    return reply("Invalid decision request.", 400)
  }
  if (typeof parsed.callId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(parsed.callId)) {
    return reply("Invalid decision request.", 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_decision_v1", {
      p_number_e164: parsed.numberE164,
      p_call_id: parsed.callId,
      p_reserve_minutes: typeof parsed.reserveMinutes === "number" ? parsed.reserveMinutes : 1,
    })
    if (result?.status === "ready") {
      return NextResponse.json({
        ok: true,
        decision: result.decision,
        disconnectConnectedCall: false,
        usedMinutes: result.usedMinutes,
        reservedMinutes: result.reservedMinutes,
        includedMinutes: result.includedMinutes,
        destinationMobileE164: result.destinationMobileE164,
      })
    }
    if (result?.status === "denied") return reply("Number is not a managed business number.", 403)
    return reply("Decision was not available.", 400)
  } catch {
    return reply("Managed routing decision is unavailable.", 503)
  }
}
