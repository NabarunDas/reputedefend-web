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
  parseAdminSetupConsultationCommand,
  parseAdminSetupConsultationView,
  type ConsultationOperation,
} from "./setup-consultation-parsers"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"

export {
  CONSULTATION_OPERATIONS,
  parseAdminSetupConsultationCommand,
  parseAdminSetupConsultationView,
  type AdminSetupConsultationCommand,
  type AdminSetupConsultationView,
  type ConsultationArrangePayload,
  type ConsultationCancelPayload,
  type ConsultationCompletePayload,
  type ConsultationContactMethod,
  type ConsultationOperation,
} from "./setup-consultation-parsers"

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

function consultationSuccessMessage(operation: ConsultationOperation): string {
  if (operation === "arrange") return "Consultation arranged. This does not confirm preferences or activate the service."
  if (operation === "reschedule") return "Consultation rescheduled."
  if (operation === "complete") return "Consultation completed. Internal notes stay internal."
  if (operation === "cancel") return "Consultation cancelled."
  return "Consultation marked as needing reschedule."
}

export async function loadAdminSetupConsultation(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup consultation is not switched on.", 403)
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!subscriptionId || !isUuid(subscriptionId)) return reply("Check the subscription before opening the consultation.", 400)
  try {
    const result = await backend().rpc<unknown>("admin_commercial_setup_consultation_v1", {
      p_token: tokenHash(token),
      p_subscription: subscriptionId,
    })
    if (result === null) return reply("Your session has ended. Please sign in again.", 401)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    const parsed = parseAdminSetupConsultationView(result)
    if (!parsed) return reply("The consultation could not be read. Reload the queue before trying again.", 503)
    return NextResponse.json(parsed, { headers: privateResponseHeaders })
  } catch {
    return reply("The consultation could not be read. Reload the queue before trying again.", 503)
  }
}

export async function adminSetupConsultationCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup consultation is not switched on.", 403)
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
    const raw = await readJson(request, 32_000)
    if ("tooLarge" in raw) return reply("That request is too large.", 413)
    if ("invalid" in raw) return reply("Please check the consultation details and try again.", 400)
    const command = parseAdminSetupConsultationCommand(raw.body)
    if (!command) return reply("Check the consultation details before continuing.", 400)
    const result = await backend().rpc<{
      status: string
      reason?: string
      recordVersion?: number
      consultationStatus?: string
      arrangedAt?: string | null
      completedAt?: string | null
      updatedAt?: string
      operation?: string
    }>("admin_commercial_setup_consultation_command_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_subscription: command.subscriptionId,
      p_operation: command.operation,
      p_expected_version: command.expectedVersion,
      p_payload: command.payload,
    })
    switch (result.status) {
      case "ok":
        return NextResponse.json({
          message: consultationSuccessMessage(command.operation),
          recordVersion: result.recordVersion,
          consultationStatus: result.consultationStatus,
          arrangedAt: result.arrangedAt ?? null,
          completedAt: result.completedAt ?? null,
          updatedAt: result.updatedAt,
          operation: result.operation ?? command.operation,
        }, { headers: privateResponseHeaders })
      case "unauthorized":
        return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required":
        return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "stale":
        return reply("This consultation has changed. Reload the queue before trying again.", 409, {
          recordVersion: result.recordVersion ?? null,
        })
      case "conflict":
        return reply("This request was already used with different details. Reload and try again.", 409)
      case "denied":
        return reply(setupAdminDeniedMessage(result.reason), 403)
      case "invalid":
        if (result.reason === "questionnaire_version") {
          return reply("The reviewed questionnaire version must match the current saved questionnaire for this subscription.", 400)
        }
        return reply("Check the consultation details before continuing.", 400)
      default:
        return reply("We couldn’t update the consultation. Reload before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t update the consultation. Reload before trying again.", 503)
  }
}
