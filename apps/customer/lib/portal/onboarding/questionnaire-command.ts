import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import {
  isQuestionnaireStep,
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
} from "./questionnaire-types"

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Setup questions are not available right now."
const STALE = "This page is out of date. Refresh it and try again. Your answers have not been overwritten."
const INVALID = "Please check your answers and try again."
const FORBIDDEN = "This setup is not available for editing."
const ACTIVE = "Your Telloya service is already active. Initial setup questions are not needed."
const RETRY = "We couldn't save your answers just now. Please try again shortly."
const UNAVAILABLE = "We couldn't open this setup just now."

const reply = (message: string, http = 401, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status: http, headers: privateResponseHeaders })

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

function originOk(request: NextRequest) {
  return customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)
}

export async function setupQuestionnaireCommand(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (request.method !== "POST") return reply("Method not allowed.", 405)
  if (!originOk(request)) return reply("This request could not be verified.", 403)

  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)

  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)

  const body = await readJson(request, 64_000)
  if (!body) return reply(INVALID, 400)

  const keys = ["selector", "operation", "expectedVersion", "currentStep", "answers", "uncertainty", "locationOverrides"]
  if (Object.keys(body).length !== keys.length || keys.some(name => !Object.hasOwn(body, name))) {
    return reply(INVALID, 400)
  }
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(INVALID, 400)
  if (body.operation !== "save" && body.operation !== "submit") return reply(INVALID, 400)
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return reply(INVALID, 400)
  }
  if (!isQuestionnaireStep(body.currentStep)) return reply(INVALID, 400)
  const answers = parseQuestionnaireAnswers(body.answers)
  const uncertainty = parseQuestionnaireUncertainty(body.uncertainty)
  if (!answers || !uncertainty) return reply(INVALID, 400)
  // Empty array means “do not edit location overrides” (UI disables them in SETUP-02).
  // Non-empty arrays are validated against the shared override contract; membership is enforced in SQL.
  const locationOverrides = parseQuestionnaireLocationOverrides(body.locationOverrides)
  if (!locationOverrides) return reply(INVALID, 400)

  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_setup_questionnaire_command_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_selector: body.selector,
      p_operation: body.operation,
      p_expected_version: body.expectedVersion,
      p_current_step: body.currentStep,
      p_answers: answers,
      p_uncertainty: uncertainty,
      p_location_overrides: locationOverrides,
    })
    if (row == null) return reply(SIGN_IN)
    const status = typeof row.status === "string" ? row.status : ""
    if (status === "ok") {
      return NextResponse.json({
        message: body.operation === "submit"
          ? "Thank you. We'll review your answers with you during your setup consultation."
          : "Saved.",
        recordVersion: row.recordVersion,
        draftStatus: row.draftStatus,
        currentStep: row.currentStep,
        submittedAt: row.submittedAt ?? null,
        updatedAt: row.updatedAt,
      }, { headers: privateResponseHeaders })
    }
    if (status === "stale") return reply(STALE, 409, { recordVersion: row.recordVersion ?? null })
    if (status === "conflict") return reply(STALE, 409)
    if (status === "forbidden") return reply(FORBIDDEN, 403)
    if (status === "active") return reply(ACTIVE, 403)
    if (status === "invalid") return reply(INVALID, 400)
    if (status === "unavailable") return reply(UNAVAILABLE, 503)
    return reply(RETRY, 503)
  } catch {
    return reply(RETRY, 503)
  }
}
