import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "@/lib/admin/reauth-copy"
import { backend, tokenHash, validToken } from "@/lib/auth/backend"
import { adminCommandOriginError } from "@/lib/auth/command-origin"
import { authConfig, sessionCookie } from "@/lib/auth/config"
import { isUuid } from "@/lib/records/model"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"

export const runtime = "nodejs"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

function gate(request: NextRequest, write: boolean) {
  if (!commercialSetupQueueEnabled()) return reply("Managed number setup is not switched on.", 403)
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  if (write) {
    const originMessage = adminCommandOriginError(
      request.headers.get("origin"),
      request.nextUrl.origin,
      config,
      "Reload this page and try again.",
    )
    if (originMessage) return reply(originMessage, 403)
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  }
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  return { token }
}

export async function GET(request: NextRequest) {
  const auth = gate(request, false)
  if (auth instanceof NextResponse) return auth
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!isUuid(subscriptionId)) return reply("Check the customer before opening managed number setup.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_number_setup_v1", {
      p_token: tokenHash(auth.token),
      p_subscription: subscriptionId,
    })
    if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
    if (result?.status === "denied") return reply("This subscription is not a Managed Business Number agreement.", 403)
    if (result?.status !== "ready") return reply("Managed number setup is unavailable.", 503)
    return NextResponse.json(result, { headers: privateResponseHeaders })
  } catch {
    return reply("Managed number setup is unavailable until the source-only migration is applied.", 503)
  }
}

export async function POST(request: NextRequest) {
  const auth = gate(request, true)
  if (auth instanceof NextResponse) return auth
  const key = request.headers.get("idempotency-key")
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Check the managed number details and try again.", 400)
  }
  if (!isUuid(body.subscriptionId) || !Number.isInteger(body.expectedVersion) || (body.expectedVersion as number) < 0) {
    return reply("Check the managed number details and try again.", 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_number_setup_command_v1", {
      p_token: tokenHash(auth.token),
      p_request: key,
      p_subscription: body.subscriptionId,
      p_expected_version: body.expectedVersion,
      p_payload: {
        preferredDiallingArea: typeof body.preferredDiallingArea === "string" ? body.preferredDiallingArea : "",
        destinationMobileE164: typeof body.destinationMobileE164 === "string" ? body.destinationMobileE164 : null,
        assignedNumberE164: typeof body.assignedNumberE164 === "string" ? body.assignedNumberE164 : null,
        providerAllocationRef: typeof body.providerAllocationRef === "string" ? body.providerAllocationRef : "",
        configurationStatus: body.configurationStatus === "configured" ? "configured" : "pending",
        testResult: body.testResult === "passed" || body.testResult === "failed" ? body.testResult : "pending",
      },
    })
    if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
    if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
    if (result?.status === "denied" && result.reason === "verification_incomplete") {
      return reply("A passed managed routing test needs a configured assigned number and destination mobile. Do not record a forwarding test.", 403)
    }
    if (result?.status === "denied") return reply("This subscription is not a Managed Business Number agreement.", 403)
    if (result?.status !== "success") return reply("Check the managed number details and try again.", 400)
    return NextResponse.json({
      message: "The managed number record was saved. The service is not live.",
      recordVersion: result.recordVersion,
      status: "ready",
    }, { headers: privateResponseHeaders })
  } catch {
    return reply("Managed number setup is unavailable until the source-only migration is applied.", 503)
  }
}
