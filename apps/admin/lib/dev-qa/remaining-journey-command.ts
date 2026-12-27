import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { backend, tokenHash, validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { adminCommandOriginError } from "../auth/command-origin"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import type { CaseDetail } from "../cases/model"
import { currentManagedJourneyEnvironment } from "./managed-journey"
import {
  REMAINING_JOURNEY_STEPS,
  remainingJourneyBlocksRealEffects,
  remainingJourneyCanRecord,
  remainingJourneyGate,
  remainingJourneyAuditWithNote,
  remainingJourneyHistory,
  remainingJourneyNote,
  type RemainingJourneyStep,
} from "./remaining-journey"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

function isRemainingStep(value: unknown): value is RemainingJourneyStep {
  return typeof value === "string" && (REMAINING_JOURNEY_STEPS as readonly string[]).includes(value)
}

export async function remainingJourneyCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(request.headers.get("origin"), request.nextUrl.origin, config, "Reload this page and try again.")
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return reply("Please check the form and try again.", 400)
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply("Check the fields before saving.", 400)
  const record = body as Record<string, unknown>
  if (!isUuid(record.caseId) || typeof record.version !== "number" || !Number.isInteger(record.version) || record.version < 1) {
    return reply("Check the fields before saving.", 400)
  }
  if (!isRemainingStep(record.step)) return reply("That isolated rehearsal step is not available.", 400)
  if (typeof record.note !== "string" || record.note.trim().length < 10 || record.note.length > 400) {
    return reply("Add a short factual rehearsal note.", 400)
  }
  if (record.confirmed !== true) return reply("Confirm this is an isolated DEV rehearsal before recording it.", 400)
  const detail = await backend().rpc<CaseDetail | { missing: true } | null>("admin_case_detail_v1", {
    p_token: tokenHash(token),
    p_id: record.caseId,
    p_before: null,
  })
  if (detail == null) return reply("Your session has ended. Please sign in again.", 401)
  if (!detail || "missing" in detail) return reply("That case could not be confirmed.", 403)
  const environment = remainingJourneyGate(currentManagedJourneyEnvironment(detail.reference))
  if (!environment.allowed) return reply(environment.reason, 403)
  const recorded = remainingJourneyHistory(detail.id, detail.events)
  const allowed = remainingJourneyCanRecord(recorded, record.step)
  if (!allowed.allowed) return reply(allowed.reason, 409)
  const note = remainingJourneyNote(record.step, record.note)
  const result = await backend().rpc<{ status: string; id?: string }>("admin_case_command_v1", {
    p_token: tokenHash(token),
    p_request: key,
    p_case: record.caseId,
    p_version: record.version,
    p_operation: "note",
    p_data: { note, visibility: "INTERNAL" },
  })
  if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
  if (result.status === "conflict") return reply("This case has changed. Reload it before trying again.", 409)
  if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
  if (result.status !== "success") return reply("The isolated rehearsal note could not be saved.", 503)
  const savedAt = new Date().toISOString()
  let audit = remainingJourneyAuditWithNote(detail.events, note, savedAt)
  const refreshed = await backend().rpc<CaseDetail | { missing: true } | null>("admin_case_detail_v1", {
    p_token: tokenHash(token),
    p_id: record.caseId,
    p_before: null,
  })
  if (refreshed && !("missing" in refreshed)) {
    audit = remainingJourneyAuditWithNote(refreshed.events, note, savedAt)
  }
  const history = remainingJourneyHistory(detail.id, audit)
  return reply(
    `Recorded ${record.step.replaceAll("_", " ")} as ${remainingJourneyBlocksRealEffects(record.step).join(" ")}`,
    200,
    { events: history, blocks: remainingJourneyBlocksRealEffects(record.step) },
  )
}
