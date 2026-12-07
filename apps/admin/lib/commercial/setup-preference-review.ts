import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"
import {
  parseAdminPreferenceReview,
  parsePreferenceReviewCommandPayload,
} from "./setup-preference-review-parsers"

export {
  parseAdminPreferenceReview,
  parsePreferenceReviewCommandPayload,
  type AdminPreferenceReviewView,
} from "./setup-preference-review-parsers"

const reply = (message: string, status: number, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

function blockingMessage(completeness: unknown): string {
  const blocking = completeness && typeof completeness === "object" && "blocking" in completeness
    ? (completeness as { blocking?: unknown }).blocking
    : null
  const labels = Array.isArray(blocking)
    ? blocking.map(item => {
      if (!item || typeof item !== "object") return ""
      const row = item as { label?: unknown; path?: unknown }
      return typeof row.label === "string" && row.label.trim() ? row.label.trim() : typeof row.path === "string" ? row.path : ""
    }).filter(Boolean)
    : []
  if (!labels.length) return "Blocking information is still missing. Do not invent the missing facts."
  return `Still needed before this can be published: ${labels.join(", ")}. Do not invent the missing facts.`
}

async function readJson(request: NextRequest, limit: number) {
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ""
  let size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return { tooLarge: true as const }
    }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try {
    return { body: JSON.parse(raw || "{}") as unknown }
  } catch {
    return { invalid: true as const }
  }
}

export async function loadAdminPreferenceReview(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Preference review is not switched on.", 403)
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!subscriptionId || !isUuid(subscriptionId)) return reply("Check the subscription before opening the review.", 400)
  try {
    const result = await backend().rpc<unknown>("admin_commercial_setup_preference_review_v1", {
      p_token: tokenHash(token),
      p_subscription: subscriptionId,
    })
    if (result === null) return reply("Your session has ended. Please sign in again.", 401)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    const parsed = parseAdminPreferenceReview(result)
    if (!parsed) return reply("The preference review could not be read. Reload the queue before trying again.", 503)
    return NextResponse.json(parsed, { headers: privateResponseHeaders })
  } catch {
    return reply("The preference review could not be read. Reload the queue before trying again.", 503)
  }
}

export async function adminPreferenceReviewCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Preference review is not switched on.", 403)
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(
    request.headers.get("origin"),
    request.nextUrl.origin,
    config,
    "Reload this page and try again.",
  )
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply("Reload this page and try again.", 415)
  }
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  try {
    const raw = await readJson(request, 64_000)
    if ("tooLarge" in raw) return reply("That request is too large.", 413)
    if ("invalid" in raw) return reply("Please check the review and try again.", 400)
    const command = parsePreferenceReviewCommandPayload(raw.body)
    if (!command) return reply("Check the preference review before saving.", 400)
    const result = await backend().rpc<{
      status: string
      reason?: string
      recordVersion?: number
      reviewVersion?: number
      reviewStatus?: string
      completeness?: unknown
    }>("admin_commercial_setup_preference_review_command_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_subscription: command.subscriptionId,
      p_operation: command.operation,
      p_expected_version: command.expectedVersion,
      p_payload: command.operation === "save_draft" ? {
        answers: command.answers,
        uncertainty: command.uncertainty,
        locationOverrides: command.locationOverrides,
        outstandingInformation: command.outstandingInformation,
        agreedNextActions: command.agreedNextActions,
      } : {},
    })
    switch (result.status) {
      case "ok":
        return NextResponse.json({
          message: command.operation === "publish"
            ? "Preferences are ready for customer review. This does not activate the service."
            : command.operation === "revise"
              ? "A new draft version is open. Historical change requests stay on the record."
              : "Preference review saved. This does not confirm customer preferences or activate the service.",
          recordVersion: result.recordVersion,
          reviewVersion: result.reviewVersion,
          reviewStatus: result.reviewStatus,
          completeness: result.completeness ?? null,
          operation: command.operation,
        }, { headers: privateResponseHeaders })
      case "unauthorized":
        return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required":
        return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "stale":
        return reply("This preference review has changed. Reload it before trying again.", 409, {
          recordVersion: result.recordVersion ?? null,
          reviewVersion: result.reviewVersion ?? null,
        })
      case "conflict":
        return reply("This request was already used with different details. Reload and try again.", 409)
      case "denied":
        return reply(setupAdminDeniedMessage(result.reason), 403)
      case "invalid":
        if (result.reason === "consultation") return reply("Complete the setup consultation before preparing final preferences.", 400)
        if (result.reason === "blocking") return reply(blockingMessage(result.completeness), 400, { completeness: result.completeness ?? null })
        if (result.reason === "location") return reply("Location overrides must use authorised selected locations only.", 400)
        return reply("Check the preference review before continuing.", 400)
      default:
        return reply("We couldn’t save the preference review. Reload before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t save the preference review. Reload before trying again.", 503)
  }
}
