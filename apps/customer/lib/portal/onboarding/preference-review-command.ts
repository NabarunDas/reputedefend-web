import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Preference review is not available right now."
const STALE = "This review is out of date. Refresh it and try again. Your current preferences have not been overwritten."
const INVALID = "Please check the form and try again."
const RETRY = "We couldn't save that just now. Please try again shortly."

const reply = (message: string, http = 401, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status: http, headers: privateResponseHeaders })

function gapLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map(item => {
    if (!item || typeof item !== "object") return ""
    const row = item as { label?: unknown; path?: unknown; locationName?: unknown }
    const field = typeof row.label === "string" && row.label.trim()
      ? row.label.trim()
      : typeof row.path === "string" ? row.path : ""
    const location = typeof row.locationName === "string" ? row.locationName.trim() : ""
    if (location && field) return `${location}: ${field}`
    return field || location
  }).filter(Boolean)
}

export function confirmMessage(adoption: unknown): string {
  const row = adoption && typeof adoption === "object"
    ? adoption as { status?: unknown; missing?: unknown; outstanding?: unknown; recorded?: unknown; conflicts?: unknown }
    : {}
  const outstanding = gapLabels(row.outstanding)
  const missing = gapLabels(row.missing)
  const recorded = gapLabels(row.recorded)
  const conflicts = gapLabels(row.conflicts)
  const outstandingNote = outstanding.length > 0 ? ` Still to collect: ${outstanding.join(", ")}.` : ""
  const missingNote = missing.length > 0 ? ` Not recorded: ${missing.join(", ")}.` : ""
  const recordedNote = recorded.length > 0 ? ` Recorded for ${recorded.join(", ")}.` : ""
  if (row.status === "partial" || (missing.length > 0 && (row.status === "recorded" || row.status === "already_recorded"))) {
    return `Your preferences are confirmed.${recordedNote}${missingNote}${outstandingNote} Your receptionist is not operational yet.`
  }
  if (row.status === "exception") {
    return `Your preferences are confirmed, but they could not be recorded for every location yet.${missingNote} Nothing else was added. Your receptionist is not operational yet.`
  }
  if (row.status === "conflict") {
    const where = conflicts.length > 0 ? ` (${conflicts.join(", ")})` : ""
    return `Your preferences are confirmed. An existing location record differs from this snapshot${where}, so it was left unchanged. Your receptionist is not operational yet.`
  }
  return `Your preferences are confirmed and recorded for your locations.${outstandingNote} Technical setup comes next — your receptionist is not operational yet.`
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
      return null
    }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try {
    return JSON.parse(raw || "{}") as Record<string, unknown>
  } catch {
    return null
  }
}

export async function setupPreferenceReviewCommand(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (request.method !== "POST") return reply("Method not allowed.", 405)
  if (!customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)) {
    return reply("This request could not be verified.", 403)
  }
  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)
  const body = await readJson(request, 16_000)
  if (!body) return reply(INVALID, 400)
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(INVALID, 400)
  if (body.operation !== "confirm" && body.operation !== "request_changes") return reply(INVALID, 400)
  if (typeof body.expectedReviewVersion !== "number" || !Number.isInteger(body.expectedReviewVersion) || body.expectedReviewVersion < 1) {
    return reply(INVALID, 400)
  }
  const notes = body.operation === "request_changes"
    ? (typeof body.notes === "string" ? body.notes.trim() : "")
    : ""
  if (body.operation === "request_changes" && (notes.length < 1 || notes.length > 4000)) {
    return reply("Please describe what needs adjusting.", 400)
  }
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_setup_preference_review_command_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_selector: body.selector,
      p_operation: body.operation,
      p_expected_review_version: body.expectedReviewVersion,
      p_payload: body.operation === "request_changes" ? { notes } : {},
    })
    if (row == null) return reply(SIGN_IN)
    const status = typeof row.status === "string" ? row.status : ""
    if (status === "ok") {
      return NextResponse.json({
        message: body.operation === "confirm"
          ? confirmMessage(row.adoption)
          : "Your change request is with the setup team. This review is unchanged until a revised version is ready.",
        reviewVersion: row.reviewVersion,
        recordVersion: row.recordVersion,
        reviewStatus: row.reviewStatus,
        confirmedAt: row.confirmedAt ?? null,
        readinessStatus: row.readinessStatus ?? null,
      }, { headers: privateResponseHeaders })
    }
    if (status === "stale") return reply(STALE, 409, { reviewVersion: row.reviewVersion ?? null })
    if (status === "conflict") return reply("This request was already used with different details. Refresh and try again.", 409)
    if (status === "forbidden" || status === "denied") return reply("This setup is not available.", 403)
    if (status === "active") return reply("Your Telloya service is already active.", 403)
    if (status === "invalid") return reply(INVALID, 400)
    return reply(RETRY, 503)
  } catch {
    return reply(RETRY, 503)
  }
}
