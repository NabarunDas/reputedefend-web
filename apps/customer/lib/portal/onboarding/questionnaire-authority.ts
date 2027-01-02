import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { portalSessionFromToken } from "@/lib/portal/session"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import {
  QUESTIONNAIRE_IDENTITY_BINDING,
  questionnaireIdentityBinding,
  sameQuestionnaireIdentityBinding,
} from "./questionnaire-identity-binding"

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Setup questions are not available right now."
const FORBIDDEN = "This setup is not available for editing."
const ACTIVE = "Your Telloya service is already active. Initial setup questions are not needed."
const UNAVAILABLE = "We couldn't open this setup just now."
const RETRY = "We couldn't confirm this setup just now. Please try again shortly."
const INVALID = "Please check your answers and try again."
const IDENTITY = "This sign-in does not match the customer who started these answers."

const reply = (message: string, http: number, extra?: Record<string, unknown>) =>
  NextResponse.json({ message, ...extra }, { status: http, headers: privateResponseHeaders })

export async function questionnaireAuthorityGet(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, portalAvailable() ? 403 : 404)
  if (request.method !== "GET" && request.method !== "HEAD") return reply("Method not allowed.", 405)

  const params = request.nextUrl.searchParams
  const names = new Set(params.keys())
  if (names.size !== 2 || !names.has("selector") || !names.has("binding")) return reply(INVALID, 400)
  const selector = params.get("selector") ?? ""
  const binding = params.get("binding") ?? ""
  if (!OFFER_REF.test(selector) || !QUESTIONNAIRE_IDENTITY_BINDING.test(binding)) return reply(INVALID, 400)

  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN, 401)

  try {
    const session = await portalSessionFromToken(token)
    if (!session) return reply(SIGN_IN, 401)
    const expected = questionnaireIdentityBinding({
      customerId: session.customerId,
      authUserId: session.authUserId,
      reference: selector,
    })
    if (!expected) return reply(RETRY, 503, { status: "unknown" })
    if (!sameQuestionnaireIdentityBinding(binding, expected)) {
      return reply(IDENTITY, 403, { status: "forbidden" })
    }

    const row = await backend().rpc<unknown>("customer_portal_setup_questionnaire_v1", {
      p_token_hash: tokenHash(token),
      p_selector: selector,
    })
    if (row == null) return reply(SIGN_IN, 401)
    if (!row || typeof row !== "object" || Array.isArray(row)) return reply(UNAVAILABLE, 403, { status: "unavailable" })
    const body = row as Record<string, unknown>
    if (body.status === "forbidden") return reply(FORBIDDEN, 403, { status: "forbidden" })
    if (body.status === "active") return reply(ACTIVE, 403, { status: "active" })
    if (body.status === "unavailable") return reply(UNAVAILABLE, 403, { status: "unavailable" })
    if (body.status !== "ready") return reply(UNAVAILABLE, 403, { status: "unavailable" })
    if (typeof body.reference !== "string" || body.reference !== selector) {
      return reply(UNAVAILABLE, 403, { status: "unavailable" })
    }
    return NextResponse.json({ status: "ready", reference: body.reference }, { headers: privateResponseHeaders })
  } catch {
    return reply(RETRY, 503, { status: "unknown" })
  }
}
