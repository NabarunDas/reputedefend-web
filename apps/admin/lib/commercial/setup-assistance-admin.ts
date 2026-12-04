import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import { parseAdminSetupAssistanceCommand, parseAdminSetupAssistanceView } from "./setup-assistance-parsers"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"

export {
  ASSISTANCE_DAY_LABELS,
  ASSISTANCE_OPERATIONS,
  parseAdminSetupAssistanceCommand,
  parseAdminSetupAssistanceView,
  type AdminSetupAssistanceCommand,
  type AdminSetupAssistanceView,
  type AssistanceOperation,
} from "./setup-assistance-parsers"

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

export async function loadAdminSetupAssistance(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup assistance is not switched on.", 403)
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!subscriptionId || !isUuid(subscriptionId)) return reply("Check the subscription before opening the assistance request.", 400)
  try {
    const result = await backend().rpc<unknown>("admin_commercial_setup_assistance_v1", {
      p_token: tokenHash(token),
      p_subscription: subscriptionId,
    })
    if (result === null) return reply("Your session has ended. Please sign in again.", 401)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    const parsed = parseAdminSetupAssistanceView(result)
    if (!parsed) return reply("The assistance request could not be read. Reload the queue before trying again.", 503)
    return NextResponse.json(parsed, { headers: privateResponseHeaders })
  } catch {
    return reply("The assistance request could not be read. Reload the queue before trying again.", 503)
  }
}

export async function adminSetupAssistanceCommand(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Setup assistance is not switched on.", 403)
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
    const raw = await readJson(request, 16_000)
    if ("tooLarge" in raw) return reply("That request is too large.", 413)
    if ("invalid" in raw) return reply("Please check the assistance request and try again.", 400)
    const command = parseAdminSetupAssistanceCommand(raw.body)
    if (!command) return reply("Check the assistance request before continuing.", 400)
    const result = await backend().rpc<{
      status: string
      reason?: string
      recordVersion?: number
      assistanceStatus?: string
      updatedAt?: string
      operation?: string
    }>("admin_commercial_setup_assistance_command_v1", {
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
          message: command.operation === "resolve"
            ? "Assistance request resolved. This does not confirm preferences or activate the service."
            : "Assistance request cancelled.",
          recordVersion: result.recordVersion,
          assistanceStatus: result.assistanceStatus,
          updatedAt: result.updatedAt,
          operation: result.operation ?? command.operation,
        }, { headers: privateResponseHeaders })
      case "unauthorized":
        return reply("Your session has ended. Please sign in again.", 401)
      case "reauth_required":
        return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      case "stale":
        return reply("This assistance request has changed. Reload the queue before trying again.", 409, {
          recordVersion: result.recordVersion ?? null,
        })
      case "conflict":
        return reply("This request was already used with different details. Reload and try again.", 409)
      case "denied":
        return reply(setupAdminDeniedMessage(result.reason), 403)
      case "invalid":
        return reply("Check the assistance request before continuing.", 400)
      default:
        return reply("We couldn’t update the assistance request. Reload before trying again.", 503)
    }
  } catch {
    return reply("We couldn’t update the assistance request. Reload before trying again.", 503)
  }
}
