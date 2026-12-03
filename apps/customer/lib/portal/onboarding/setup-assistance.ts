import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import {
  SETUP_ASSISTANCE_CONFIRMATION,
  parseSetupAssistancePayload,
  parseSetupAssistanceView,
  parseSetupConsultationView,
  type SetupAssistanceView,
  type SetupConsultationView,
} from "./setup-assistance-model"

export * from "./setup-assistance-model"

export type SetupAssistanceRead =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "forbidden" }
  | { status: "active" }
  | {
      status: "ready"
      reference: string
      assistance: SetupAssistanceView | null
      consultation: SetupConsultationView | null
    }

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Setup assistance is not available right now."
const STALE = "This page is out of date. Refresh it and try again. Your request has not been overwritten."
const INVALID = "Please check your preferences and try again."
const FORBIDDEN = "This setup is not available for editing."
const ACTIVE = "Your Telloya service is already active. Setup assistance is not needed."
const RETRY = "We couldn't save your assistance request just now. Please try again shortly."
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

export async function loadSetupAssistance(reference: string): Promise<SetupAssistanceRead> {
  if (!commercialSetupHandoverReadEnabled()) return { status: "unavailable" }
  if (!OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_setup_assistance_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    if (row == null) return { status: "unauthenticated" }
    if (!row || typeof row !== "object" || Array.isArray(row)) return { status: "unavailable" }
    const body = row as Record<string, unknown>
    if (body.status === "forbidden" || body.status === "active" || body.status === "unavailable") {
      return { status: body.status }
    }
    if (body.status !== "ready") return { status: "unavailable" }
    if (typeof body.reference !== "string" || body.reference !== reference) return { status: "unavailable" }
    let assistance: SetupAssistanceView | null = null
    if (body.assistance != null) {
      assistance = parseSetupAssistanceView(body.assistance)
      if (!assistance) return { status: "unavailable" }
    }
    let consultation: SetupConsultationView | null = null
    if (body.consultation != null) {
      consultation = parseSetupConsultationView(body.consultation)
      if (!consultation) return { status: "unavailable" }
    }
    return {
      status: "ready",
      reference: body.reference,
      assistance,
      consultation,
    }
  } catch {
    return { status: "unavailable" }
  }
}

export async function setupAssistanceCommand(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (request.method !== "POST") return reply("Method not allowed.", 405)
  if (!originOk(request)) return reply("This request could not be verified.", 403)

  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)

  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)

  const body = await readJson(request, 16_000)
  if (!body) return reply(INVALID, 400)

  const keys = ["selector", "operation", "expectedVersion", "payload"]
  if (Object.keys(body).length !== keys.length || keys.some(name => !Object.hasOwn(body, name))) {
    return reply(INVALID, 400)
  }
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(INVALID, 400)
  if (body.operation !== "request" && body.operation !== "update") return reply(INVALID, 400)
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return reply(INVALID, 400)
  }
  const payload = parseSetupAssistancePayload(body.payload)
  if (!payload) return reply(INVALID, 400)

  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_setup_assistance_command_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_selector: body.selector,
      p_operation: body.operation,
      p_expected_version: body.expectedVersion,
      p_payload: payload,
    })
    if (row == null) return reply(SIGN_IN)
    const status = typeof row.status === "string" ? row.status : ""
    if (status === "ok") {
      const assistance = parseSetupAssistanceView(row.assistance)
      return NextResponse.json({
        message: row.alreadyOpen === true
          ? "You already have an open help request. You can update your preferences below."
          : SETUP_ASSISTANCE_CONFIRMATION,
        operation: body.operation,
        alreadyOpen: row.alreadyOpen === true,
        duplicate: row.duplicate === true,
        reference: typeof row.reference === "string" ? row.reference : body.selector,
        recordVersion: typeof row.recordVersion === "number" ? row.recordVersion : assistance?.recordVersion ?? null,
        assistanceStatus: typeof row.assistanceStatus === "string" ? row.assistanceStatus : assistance?.status ?? null,
        updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : assistance?.updatedAt ?? null,
        assistance,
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
