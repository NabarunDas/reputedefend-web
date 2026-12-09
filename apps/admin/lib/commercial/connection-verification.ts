import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"

const reply = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers: privateResponseHeaders })

function guard(request: NextRequest, closed: string) {
  if (!commercialSetupQueueEnabled()) return reply(closed, 403)
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(
    request.headers.get("origin"),
    request.nextUrl.origin,
    config,
    "Reload this page and try again.",
  )
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  return { token, key }
}

async function readJson(request: NextRequest) {
  try {
    return { body: await request.json() as Record<string, unknown> }
  } catch {
    return { invalid: true as const }
  }
}

export async function adminConnectionVerification(request: NextRequest) {
  const gate = guard(request, "Telephone connection verification is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Check the connection details and try again.", 400)
  const body = raw.body
  if (body.operation !== "confirm_forwarding" && body.operation !== "record_outcome") return reply("Check the connection details and try again.", 400)
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the connection details and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || typeof body.configurationVersion !== "number" || typeof body.verificationVersion !== "number") {
    return reply("Check the connection details and try again.", 400)
  }
  const payload: Record<string, unknown> = {
    operation: body.operation,
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
    verificationVersion: body.verificationVersion,
  }
  if (body.operation === "record_outcome") {
    if (body.outcome !== "failed" && body.outcome !== "passed") return reply("Check the connection details and try again.", 400)
    if (typeof body.providerCallRef !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.providerCallRef)) return reply("Check the connection details and try again.", 400)
    payload.outcome = body.outcome
    payload.providerCallRef = body.providerCallRef
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_connection_verification_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: payload,
    })
    if (result.status === "ok" && body.operation === "confirm_forwarding") {
      return NextResponse.json({ message: "The customer’s forwarding confirmation is recorded. It is not a technical verification, and the receptionist is not answering live calls.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "ok") {
      return NextResponse.json({ message: "The failed connection is recorded against the provider call. The receptionist is not answering live calls.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "denied" && result.reason === "forwarding_evidence_unavailable") {
      return reply("A passed connection cannot be recorded. Provider records do not show that a call to the customer’s own number was forwarded.", 403)
    }
    if (result.status === "denied" && result.reason === "call_not_for_this_test") {
      return reply("That provider call is not the controlled test for this location and configuration, so it cannot be recorded against this connection.", 403)
    }
    if (result.status === "denied" && result.reason === "call_not_recorded") {
      return reply("That controlled test has no recorded provider call, so it cannot verify or fail the connection.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This connection check has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the connection details and try again.", 400)
  } catch {
    return reply("The connection check could not be recorded. Reload the customer before trying again.", 503)
  }
}

export async function adminActivation(request: NextRequest) {
  const gate = guard(request, "Activation is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Activation stays closed.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || typeof body.subscriptionVersion !== "number") return reply("Activation stays closed.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_activation_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
    })
    if (result.status === "closed") {
      return reply("Live activation stays closed. The receptionist is not answering calls.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Activation stays closed.", 403)
  } catch {
    return reply("Activation stays closed. Reload the customer before trying again.", 503)
  }
}

export async function adminRetryReviewNotice(request: NextRequest) {
  const gate = guard(request, "The review notice cannot be queued.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("The review notice could not be queued.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || typeof body.subscriptionVersion !== "number") return reply("The review notice could not be queued.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_retry_review_notice_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
    })
    if (result.status === "ok" && result.notification === "queued") {
      return NextResponse.json({ message: "A replacement review notice is queued. The mail provider has not been called.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "ok" && result.notification === "already_recorded") {
      return NextResponse.json({ message: "The existing review notice is already recorded. Another one was not queued.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.notification === "template_approval_required") {
      return reply("Approve SETUP_RECEPTIONIST_REVIEW in communication settings before a replacement notice can be queued.", 403)
    }
    if (result.notification === "recipient_not_allowed") {
      return reply("This recipient is not on the development mail allowlist, so no replacement notice was queued.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This review notice has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("The review notice could not be queued.", 400)
  } catch {
    return reply("The review notice could not be queued. Reload the customer before trying again.", 503)
  }
}

export async function adminReleaseConnectionTest(request: NextRequest) {
  const gate = guard(request, "Telephone connection verification is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Check the connection release and try again.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the connection release and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || !Number.isInteger(body.subscriptionVersion) || body.subscriptionVersion < 1) {
    return reply("Check the connection release and try again.", 400)
  }
  if (typeof body.configurationVersion !== "number" || !Number.isInteger(body.configurationVersion) || body.configurationVersion < 1) {
    return reply("Check the connection release and try again.", 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_release_connection_test_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: {
        locationId: body.locationId,
        configurationVersion: body.configurationVersion,
      },
    })
    if (result.status === "ok") {
      return NextResponse.json({
        message: result.alreadyRecorded === true
          ? "This allocation and instruction are already released. The number was not released again. This is not a technical check, and live answering stays off."
          : "The answering number is released for a controlled test. This is not a technical check, and live answering stays off.",
        ...result,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied?.reason === "not_ready") {
      return reply("The answering number stays hidden. Payment, acceptance, the current internal test, and the shared number still have to match this configuration.", 403)
    }
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the connection release and try again.", 400)
  } catch {
    return reply("The answering number could not be released. Reload the customer before trying again.", 503)
  }
}
