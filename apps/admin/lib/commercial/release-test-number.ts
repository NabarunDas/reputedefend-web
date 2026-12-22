import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { backend, tokenHash, validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { adminCommandOriginError } from "../auth/command-origin"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { commercialProviderLane } from "./provider-lane"
import { commercialReleaseTestNumberEnabled } from "./release-test-number-flag"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"

const reply = (message: string, status: number) => NextResponse.json({ message }, { status, headers: privateResponseHeaders })

type ReleasePayload = {
  locationId: string
  allocationVersion: number
  provisionVersion: number
  e164: string
  environment: "dev"
  reason: string
  staffConfirmed: true
  confirmRelease: true
}

function text(value: unknown, minimum: number, maximum: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed !== value || trimmed.length < minimum || trimmed.length > maximum) return null
  return trimmed
}

function payload(value: unknown): { subscriptionId: string; version: number; payload: ReleasePayload } | null {
  if (!value || typeof value !== "object") return null
  const body = value as Record<string, unknown>
  if (typeof body.subscriptionId !== "string" || !isUuid(body.subscriptionId)) return null
  if (typeof body.version !== "number" || !Number.isInteger(body.version) || body.version < 1) return null
  if (typeof body.locationId !== "string" || !isUuid(body.locationId)) return null
  if (typeof body.allocationVersion !== "number" || !Number.isInteger(body.allocationVersion) || body.allocationVersion < 1) return null
  if (typeof body.provisionVersion !== "number" || !Number.isInteger(body.provisionVersion) || body.provisionVersion < 1) return null
  if (body.environment !== "dev") return null
  if (body.staffConfirmed !== true || body.confirmRelease !== true) return null
  const e164 = text(body.e164, 9, 16)
  const reason = text(body.reason, 20, 500)
  if (!e164 || !/^\+[1-9][0-9]{7,14}$/.test(e164) || !reason) return null
  return {
    subscriptionId: body.subscriptionId,
    version: body.version,
    payload: {
      locationId: body.locationId,
      allocationVersion: body.allocationVersion,
      provisionVersion: body.provisionVersion,
      e164,
      environment: "dev",
      reason,
      staffConfirmed: true,
      confirmRelease: true,
    },
  }
}

function denied(reason: string | undefined): string {
  if (reason === "live") return "This location is live, so the test number cannot be released."
  if (reason === "routing") return "This number still has active routing, so it cannot be released."
  if (reason === "environment") return "Only a DEV test number can be released here."
  if (reason === "number") return "That telephone number is not the current allocation for this location."
  if (reason === "setup") return "This location is not ready for a test-number release."
  if (reason === "subscription") return "This subscription cannot release a test number."
  if (reason === "customer") return "That subscription does not belong to this customer and business."
  return "The test number cannot be released for this subscription."
}

export async function releaseTestNumberCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled() || !commercialReleaseTestNumberEnabled()) {
    return reply("Release test number is not switched on.", 403)
  }
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(request.headers.get("origin"), request.nextUrl.origin, config, "Reload this page and try again.")
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  const lane = commercialProviderLane()
  if (lane !== "dev") return reply("Test numbers can only be released on the DEV lane.", 403)
  try {
    const reader = request.body?.getReader()
    const decoder = new TextDecoder()
    let raw = ""
    let size = 0
    if (reader) for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 8192) { await reader.cancel(); return reply("That request is too large.", 413) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let body: unknown
    try { body = JSON.parse(raw) } catch { return reply("Confirm the number and the audit reason before releasing it.", 400) }
    const command = payload(body)
    if (!command) return reply("Confirm the number and the audit reason before releasing it.", 400)
    const result = await backend().rpc<{ status: string; reason?: string }>("admin_commercial_release_test_number_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_subscription: command.subscriptionId,
      p_version: command.version,
      p_payload: command.payload,
    })
    switch (result.status) {
      case "success": return reply("The DEV test number is released. Historical records stay. Register it against another DEV customer with the existing allocation command. The number was not deleted at the provider.", 200)
      case "unauthorized": return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required": return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "conflict":
        if (result.reason === "version") return reply("This allocation has changed. Reload the queue before trying again.", 409)
        return reply("This request was already used with different details. Reload the queue and start again.", 409)
      case "denied": return reply(denied(result.reason), 403)
      case "invalid": return reply("Confirm the number and the audit reason before releasing it.", 400)
      default: return reply("We couldn’t release the test number. Reload the queue before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t release the test number. Reload the queue before trying again.", 503)
  }
}
