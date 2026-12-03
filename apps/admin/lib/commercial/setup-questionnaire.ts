import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import {
  parseAdminSetupQuestionnaire,
  parseAdminSetupQuestionnaireSavePayload,
} from "./setup-questionnaire-parsers"

export {
  parseAdminSetupQuestionnaire,
  parseAdminSetupQuestionnaireSavePayload,
  type AdminSetupQuestionnaireEvent,
  type AdminSetupQuestionnaireSavePayload,
  type AdminSetupQuestionnaireView,
} from "./setup-questionnaire-parsers"

const reply = (message: string, status: number, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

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

export async function loadAdminSetupQuestionnaire(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup questionnaire is not switched on.", 403)
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!subscriptionId || !isUuid(subscriptionId)) return reply("Check the subscription before opening the questionnaire.", 400)
  try {
    const result = await backend().rpc<unknown>("admin_commercial_setup_questionnaire_v1", {
      p_token: tokenHash(token),
      p_subscription: subscriptionId,
    })
    if (result === null) return reply("Your session has ended. Please sign in again.", 401)
    const parsed = parseAdminSetupQuestionnaire(result)
    if (!parsed) return reply("The questionnaire could not be read. Reload the queue before trying again.", 503)
    return NextResponse.json(parsed, { headers: privateResponseHeaders })
  } catch {
    return reply("The questionnaire could not be read. Reload the queue before trying again.", 503)
  }
}

export async function adminSetupQuestionnaireCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup questionnaire is not switched on.", 403)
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
    if ("invalid" in raw) return reply("Please check the questionnaire and try again.", 400)
    const command = parseAdminSetupQuestionnaireSavePayload(raw.body)
    if (!command) return reply("Check the questionnaire before saving.", 400)
    const result = await backend().rpc<{
      status: string
      reason?: string
      recordVersion?: number
      draftStatus?: string
      currentStep?: string
      updatedAt?: string
      operation?: string
    }>("admin_commercial_setup_questionnaire_command_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_subscription: command.subscriptionId,
      p_expected_version: command.expectedVersion,
      p_current_step: command.currentStep,
      p_answers: command.answers,
      p_uncertainty: command.uncertainty,
      p_location_overrides: command.locationOverrides,
    })
    switch (result.status) {
      case "ok":
        return NextResponse.json({
          message: "Questionnaire draft saved. This does not confirm preferences or activate the service.",
          recordVersion: result.recordVersion,
          draftStatus: result.draftStatus,
          currentStep: result.currentStep,
          updatedAt: result.updatedAt,
          operation: result.operation ?? "admin_save",
        }, { headers: privateResponseHeaders })
      case "unauthorized":
        return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required":
        return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "stale":
        return reply("This questionnaire has changed. Reload it before trying again.", 409, {
          recordVersion: result.recordVersion ?? null,
        })
      case "conflict":
        return reply("This request was already used with different details. Reload and try again.", 409)
      case "denied":
        if (result.reason === "subscription") return reply("This subscription is not available for questionnaire edits.", 403)
        if (result.reason === "onboarding") return reply("Setup onboarding is not available for this subscription.", 403)
        return reply("The questionnaire cannot be saved for this subscription.", 403)
      case "invalid":
        if (result.reason === "location") return reply("Location overrides must use authorised selected locations only.", 400)
        return reply("Check the questionnaire before saving.", 400)
      default:
        return reply("We couldn’t save the questionnaire. Reload before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t save the questionnaire. Reload before trying again.", 503)
  }
}
