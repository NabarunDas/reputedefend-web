import { NextRequest, NextResponse } from "next/server"
import { backend } from "@/lib/auth/backend"
import {
  billableRoutingMinutes,
  managedRoutingIngestEnabled,
  managedRoutingIngestSecret,
  parseManagedRoutingUsageEvent,
  verifyManagedRoutingIngestSignature,
} from "@/lib/commercial/managed-routing-ingest"

export const runtime = "nodejs"

function reply(message: string, status: number) {
  return NextResponse.json({ ok: false, message }, { status })
}

export async function POST(request: NextRequest) {
  if (!managedRoutingIngestEnabled()) return reply("Managed routing ingest is not enabled.", 503)
  const secret = managedRoutingIngestSecret()
  if (!secret) return reply("Managed routing ingest is not configured.", 503)
  const signature = request.headers.get("x-telloya-routing-signature") ?? ""
  const body = await request.text()
  if (!verifyManagedRoutingIngestSignature({ body, signature, secret })) {
    return reply("Signature rejected.", 401)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return reply("Invalid JSON.", 400)
  }
  const event = parseManagedRoutingUsageEvent(parsed)
  if (!event) return reply("Invalid usage event.", 400)
  const periodStart = request.headers.get("x-telloya-period-start")
  const periodEnd = request.headers.get("x-telloya-period-end")
  if (!periodStart || !periodEnd || Number.isNaN(Date.parse(periodStart)) || Number.isNaN(Date.parse(periodEnd))) {
    return reply("Billing period headers are required.", 400)
  }
  try {
    const result = await backend().rpc<{ status?: string; duplicate?: boolean; minutes?: number }>(
      "telloya_managed_routing_ingest_v1",
      {
        p_event_id: event.eventId,
        p_subscription: event.subscriptionId,
        p_number_e164: event.numberE164,
        p_billable_seconds: event.billableSeconds,
        p_started_at: event.startedAt,
        p_ended_at: event.endedAt,
        p_period_start: periodStart,
        p_period_end: periodEnd,
      },
    )
    if (result?.status === "success") {
      return NextResponse.json({
        ok: true,
        duplicate: result.duplicate === true,
        minutes: result.minutes ?? billableRoutingMinutes(event.billableSeconds),
      })
    }
    if (result?.status === "conflict") return reply("Event conflict.", 409)
    if (result?.status === "denied") return reply("Subscription is not a managed number.", 403)
    return reply("Usage was not recorded.", 400)
  } catch {
    return reply("Usage ingest is unavailable.", 503)
  }
}
