import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { mapSetupPreferenceToCommercial } from "./adopt-setup-preferences-map"
import { commercialConfirmPreferencesEnabled } from "./confirm-preferences-flag"
import { parseAdminPreferenceReview } from "./setup-preference-review-parsers"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"

const reply = (message: string, status: number, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

function gapText(items: { label?: string; path?: string; locationName?: string }[]): string {
  return items
    .map(item => {
      const field = item.label || item.path
      if (!field) return ""
      return item.locationName ? `${item.locationName}: ${field}` : field
    })
    .filter(Boolean)
    .join(", ")
}

function missingMessage(missing: { label?: string; path?: string; locationName?: string }[]): string {
  const labels = gapText(missing)
  if (!labels) {
    return "The confirmed preferences are missing a required fact. Do not invent greeting, hours, or contact details."
  }
  return `These confirmed preferences cannot be recorded yet. Still needed: ${labels}. Do not invent greeting, hours, or contact details.`
}

function text(value: unknown, minimum: number, maximum: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed !== value || trimmed.length < minimum || trimmed.length > maximum) return null
  return trimmed
}

export async function adoptSetupPreferencesCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled() || !commercialConfirmPreferencesEnabled()) {
    return reply("Adopt confirmed preferences is not switched on.", 403)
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
    try { body = JSON.parse(raw) } catch { return reply("Check the location before adopting the confirmed preferences.", 400) }
    if (!body || typeof body !== "object") return reply("Check the location before adopting the confirmed preferences.", 400)
    const input = body as Record<string, unknown>
    if (typeof input.subscriptionId !== "string" || !isUuid(input.subscriptionId)) {
      return reply("Check the location before adopting the confirmed preferences.", 400)
    }
    if (input.recordConfirmed === true) {
      const result = await backend().rpc<{
        status: string
        reason?: string
        recorded?: { locationName?: string; locationId?: string; result?: string }[]
        missing?: { label?: string; path?: string; locationName?: string }[]
        outstanding?: { label?: string; path?: string; locationName?: string }[]
        conflicts?: { locationName?: string; label?: string }[]
      }>("admin_commercial_record_confirmed_preferences_v1", {
        p_token: tokenHash(token),
        p_request: key,
        p_subscription: input.subscriptionId,
      })
      const outstanding = Array.isArray(result.outstanding) ? result.outstanding : []
      const missing = Array.isArray(result.missing) ? result.missing : []
      const outstandingNote = gapText(outstanding)
      const recordedNames = (Array.isArray(result.recorded) ? result.recorded : [])
        .map(item => item.locationName || item.locationId)
        .filter((name): name is string => Boolean(name))
      const partial = result.status === "partial" || ((result.status === "recorded" || result.status === "already_recorded") && missing.length > 0)
      if (partial) {
        const recordedNote = recordedNames.length > 0
          ? `Recorded for ${recordedNames.join(", ")}.`
          : "No authorised location was recorded."
        const missingNote = gapText(missing) || "a location could not be recorded"
        return reply(
          `${recordedNote} Not recorded: ${missingNote}.${outstandingNote ? ` Still to collect: ${outstandingNote}.` : ""} The receptionist is not live.`,
          409,
          { missing, outstanding, recorded: result.recorded ?? [] },
        )
      }
      switch (result.status) {
        case "recorded":
        case "already_recorded":
          return reply(`The confirmed customer preferences are recorded for the authorised locations. The receptionist is not live.${outstandingNote ? ` Still to collect: ${outstandingNote}.` : ""}`, 200, { outstanding })
        case "unauthorized": return reply("Your session has ended. Please sign in again.", 401)
        case "reauth_required": return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
        case "exception":
          return reply(missingMessage(missing), 409, { missing })
        case "conflict": {
          const names = (Array.isArray(result.conflicts) ? result.conflicts : [])
            .map(item => item.locationName)
            .filter((name): name is string => Boolean(name))
          const where = names.length > 0 ? ` for ${names.join(", ")}` : ""
          return reply(`A recorded preference already differs from this confirmed snapshot${where}. It was left unchanged.`, 409)
        }
        case "denied":
          return reply("These confirmed preferences cannot be recorded for this subscription.", 403)
        default:
          return reply("We couldn’t record the confirmed preferences. Reload the customer before trying again.", 503)
      }
    }
    if (typeof input.locationId !== "string" || !isUuid(input.locationId)) {
      return reply("Check the location before adopting the confirmed preferences.", 400)
    }
    if (typeof input.preferenceVersion !== "number" || !Number.isInteger(input.preferenceVersion) || input.preferenceVersion < 0) {
      return reply("Check the location before adopting the confirmed preferences.", 400)
    }
    const attestation = text(input.attestation, 20, 500)
    if (!attestation) return reply("Write a staff attestation of 20 to 500 characters describing that these SETUP-04 preferences are adopted without a second customer confirmation.", 400)

    const reviewResult = await backend().rpc<unknown>("admin_commercial_setup_preference_review_v1", {
      p_token: tokenHash(token),
      p_subscription: input.subscriptionId,
    })
    const review = parseAdminPreferenceReview(reviewResult)
    if (!review?.review || review.review.status !== "confirmed") {
      return reply("Confirm the SETUP-04 preference review before adopting it into commercial configuration.", 403)
    }
    const mapped = mapSetupPreferenceToCommercial(
      review.review.answers,
      input.locationId,
      review.review.locationOverrides,
    )
    if (!mapped.ok) {
      return reply(missingMessage(mapped.missing), 409, { missing: mapped.missing })
    }

    const result = await backend().rpc<{ status: string; reason?: string }>("admin_commercial_adopt_setup_preferences_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_subscription: input.subscriptionId,
      p_expected_version: input.preferenceVersion,
      p_payload: {
        locationId: input.locationId,
        attestation,
        preferences: mapped.preferences,
      },
    })
    switch (result.status) {
      case "success": return reply("The confirmed SETUP-04 preferences are recorded for this location. The receptionist is not live.", 200)
      case "unauthorized": return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required": return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "conflict":
        if (result.reason === "version") return reply("This configuration has changed. Reload the queue before trying again.", 409)
        return reply("This request was already used with different details. Reload the queue and start again.", 409)
      case "denied":
        if (result.reason === "unconfirmed") return reply("Confirm the SETUP-04 preference review before adopting it into commercial configuration.", 403)
        if (result.reason === "incomplete_preferences") return reply(missingMessage([]), 409)
        return reply("The confirmed preferences cannot be adopted for this subscription.", 403)
      case "invalid": return reply("Check the location before adopting the confirmed preferences.", 400)
      default: return reply("We couldn’t adopt the confirmed preferences. Reload the queue before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t adopt the confirmed preferences. Reload the queue before trying again.", 503)
  }
}
