import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, isProductionAdminEnvironment, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import {
  renderTelloyaActivationConfirmation,
  telloyaActivationDashboardHref,
  telloyaActivationFingerprint,
  telloyaActivationStateFromPreview,
} from "../../../../lib/email/telloya-activation"
import { telloyaEmailHtmlForBrowserPreview } from "../../../../lib/email/telloya-inline-logo"
import { isDevSupabaseHostname } from "../../../../lib/supabase/projects"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

const operations = new Set(["evaluate", "suspend", "recover", "release", "welcome", "welcome_queue", "grant", "revoke", "expire"])

const managedUnverifiedRequirement = {
  id: "managed_connection",
  label: "Managed routing verification",
  status: "outstanding",
  explanation: "Managed Business Number verification is outstanding. A forwarding test is not a substitute. Live answering stays off.",
}

const managedUnverifiedNextAction = "Complete managed routing verification. Do not record a forwarding test as a substitute. Live answering stays off."

function evaluateReport(result: Record<string, unknown>, extras: Record<string, unknown> = {}) {
  const requirements = Array.isArray(result.requirements) && result.requirements.length > 0
    ? result.requirements as Array<{ id?: string; label?: string; status?: string; explanation?: string }>
    : [managedUnverifiedRequirement]
  const managed = requirements.find(item => item.id === "managed_connection" && item.status === "outstanding")
  const outstanding = managed ?? requirements.find(item => item.status === "outstanding")
  const nextAction = typeof result.nextAction === "string"
    ? result.nextAction
    : managed
      ? managedUnverifiedNextAction
      : outstanding?.explanation ?? "Live activation stays closed."
  return {
    message: "Live activation stays closed. The receptionist is not answering calls.",
    status: "closed",
    live: false,
    activationPermitted: false,
    queued: false,
    delivered: false,
    nextAction,
    requirements,
    ...extras,
  }
}

function guard(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Telloya activation controls are not switched on. Live answering stays off.", 403)
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(
    request.headers.get("origin"),
    request.nextUrl.origin,
    config,
    "Reload this page and try again.",
  )
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  return { token, key }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

/** Trusted DEV operational lane: deployment env plus verified DEV database hostname. Body.environment is not evidence. */
export function telloyaDevOperationalLane(): boolean {
  if (isProductionAdminEnvironment()) return false
  const config = authConfig()
  if (!config) return false
  try {
    const hostname = new URL(config.url).hostname
    // Tests use example.supabase.co only after authConfig() already matched NODE_ENV=test.
    return isDevSupabaseHostname(hostname) || hostname === "example.supabase.co"
  } catch {
    return false
  }
}

const wrongEnvironment = () => reply(
  "DEV operational commands are not available in this environment. Live answering stays off.",
  403,
  { reason: "wrong_environment", live: false, activationPermitted: false },
)

export async function adminTelloyaActivation(request: NextRequest) {
  const gate = guard(request)
  if (gate instanceof NextResponse) return gate
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Activation stays closed.", 400)
  }
  if (typeof body.operation !== "string" || !operations.has(body.operation)) return reply("Activation stays closed.", 400)
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Activation stays closed.", 400)
  if (typeof body.subscriptionVersion !== "number" || !Number.isInteger(body.subscriptionVersion) || body.subscriptionVersion < 1) {
    return reply("Activation stays closed.", 400)
  }
  const environment = body.environment === "production" ? "production" : "dev"
  const operation = body.operation
  try {
    if (operation === "grant" || operation === "revoke" || operation === "expire") {
      if (!telloyaDevOperationalLane()) return wrongEnvironment()
      const result = await backend().rpc<Record<string, unknown>>("admin_telloya_dev_operational_grant_v1", {
        p_token: tokenHash(gate.token),
        p_request: gate.key,
        p_subscription: body.subscriptionId,
        p_location: body.locationId,
        p_version: body.subscriptionVersion,
        p_operation: operation,
        p_payload: {
          admissionMode: "direct_dial",
          note: text(body.note),
          expiresAt: text(body.expiresAt),
          authorisedFromE164: text(body.authorisedFromE164),
        },
      })
      if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
      if (result.status === "invalid") return reply("The DEV grant request is not valid. Nothing was granted.", 400, result)
      if (result.status === "granted") {
        return NextResponse.json({
          message: "A bounded DEV operational grant is recorded. This is authorised direct-dial testing, not verified production forwarding.",
          ...result,
          live: false,
        }, { headers: privateResponseHeaders })
      }
      if (result.status === "revoked") {
        return NextResponse.json({
          message: "The DEV operational grant is revoked. New calls are not admitted. An admitted call can still finish.",
          ...result,
          live: false,
        }, { headers: privateResponseHeaders })
      }
      if (result.status === "expired") {
        return NextResponse.json({
          message: "The DEV operational grant is expired. New calls are not admitted. An admitted call can still finish.",
          ...result,
          live: false,
        }, { headers: privateResponseHeaders })
      }
      return reply("The DEV operational grant was not changed.", 403, { ...result, live: false })
    }

    if (operation === "welcome" || operation === "welcome_queue") {
      const preview = await backend().rpc<Record<string, unknown>>("admin_telloya_activation_command_v1", {
        p_token: tokenHash(gate.token),
        p_request: operation === "welcome" ? gate.key : crypto.randomUUID(),
        p_subscription: body.subscriptionId,
        p_location: body.locationId,
        p_version: body.subscriptionVersion,
        p_environment: environment,
        p_operation: "welcome",
        p_payload: {},
      })
      if (preview.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (preview.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (preview.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
      if (preview.status === "denied") {
        const reason = preview.reason === "recipient_unverified"
          ? "The activation note was not prepared. This customer has no verified email for the account on the subscription."
          : "Activation stays closed."
        return reply(reason, 403, { live: false, activationPermitted: false, queued: false, delivered: false })
      }
      const lane = telloyaDevOperationalLane() ? "dev" : "production"
      const live = preview.live === true
      const activationState = telloyaActivationStateFromPreview({
        lane,
        live,
        activationState: text(preview.activationState),
      })
      const rendered = preview.status === "draft" || preview.templateStatus === "APPROVED"
        ? renderTelloyaActivationConfirmation({
          customerName: text(preview.customerName),
          businessName: text(preview.businessName) ?? "",
          locationName: text(preview.locationName) ?? "",
          receptionistName: text(preview.receptionistName),
          recipient: text(preview.recipient) ?? "",
          templateSubject: text(preview.templateSubject) ?? "",
          templateBody: text(preview.templateBody) ?? "",
          templateVersion: typeof preview.templateVersion === "number" ? preview.templateVersion : 0,
          dashboardHref: telloyaActivationDashboardHref(lane),
          lane,
          activationState,
        })
        : null
      if (operation === "welcome") {
        if (!rendered) return reply("The activation note could not be prepared. Nothing was sent.", 403, { queued: false, delivered: false, live: false })
        return NextResponse.json({
          message: activationState === "dev_testing"
            ? "This is a preview of the DEV operational testing note. It was not queued and it was not sent. This is authorised DEV operational testing, not verified production forwarding."
            : activationState === "production"
              ? "This is a preview of the live-on activation note. It was not queued and it was not sent."
              : "This is a preview of the draft activation note. It was not queued and it was not sent. Live answering stays off.",
          ...preview,
          html: telloyaEmailHtmlForBrowserPreview(rendered.html),
          text: rendered.text,
          subject: rendered.subject,
          queued: false,
          delivered: false,
          live,
          activationPermitted: live,
        }, { headers: privateResponseHeaders })
      }
      if (preview.templateStatus !== "APPROVED" || !rendered) {
        return reply("The activation template is still a draft, so nothing was queued or sent.", 403, {
          status: "skipped_draft_template",
          templateStatus: preview.templateStatus ?? "DRAFT",
          queued: false,
          delivered: false,
          live: false,
          activationPermitted: false,
        })
      }
      const fingerprint = telloyaActivationFingerprint({
        templateVersion: typeof preview.templateVersion === "number" ? preview.templateVersion : 0,
        subscriptionId: String(body.subscriptionId),
        locationId: String(body.locationId),
        recipient: text(preview.recipient) ?? "",
        html: rendered.html,
        text: rendered.text,
      })
      const queued = await backend().rpc<Record<string, unknown>>("admin_telloya_activation_command_v1", {
        p_token: tokenHash(gate.token),
        p_request: gate.key,
        p_subscription: body.subscriptionId,
        p_location: body.locationId,
        p_version: body.subscriptionVersion,
        p_environment: environment,
        p_operation: "welcome_queue",
        p_payload: {
          renderedHtml: rendered.html,
          renderedText: rendered.text,
          contentFingerprint: fingerprint,
        },
      })
      if (queued.status === "queued" || queued.status === "replay") {
        return NextResponse.json({
          message: queued.live === true
            ? "The approved live-on activation note is queued. Queued is not delivered, and no mail provider was called."
            : "The approved activation note is queued. Queued is not delivered, and no mail provider was called.",
          ...queued,
          delivered: false,
        }, { headers: privateResponseHeaders })
      }
      if (queued.status === "denied" && queued.reason === "service_inactive") {
        return reply("The activation note was not queued because this location is not live. Nothing was sent.", 403, { ...queued, delivered: false, live: false })
      }
      return reply("The activation note was not queued. Nothing was sent.", 403, { ...queued, delivered: false, live: false })
    }

    if (operation === "release" || operation === "evaluate") {
      if (operation === "release" && environment === "dev" && !telloyaDevOperationalLane()) {
        return wrongEnvironment()
      }
      try {
        const blocked = await backend().rpc<boolean>("telloya_managed_activation_blocked_v1", {
          p_subscription: body.subscriptionId,
        })
        if (blocked === true && operation === "release") {
          return reply(
            "Managed Business Number verification is outstanding. Do not record a forwarding test as a substitute. Live answering stays off.",
            403,
            { live: false, activationPermitted: false, reason: "managed_connection_unverified" },
          )
        }
        if (blocked !== true && blocked !== false) {
          return reply(
            "Managed Business Number verification could not be confirmed. Live answering stays off.",
            503,
            { live: false, activationPermitted: false, reason: "managed_connection_unverified" },
          )
        }
      } catch {
        return reply(
          "Managed Business Number verification could not be confirmed. Live answering stays off.",
          503,
          { live: false, activationPermitted: false, reason: "managed_connection_unverified" },
        )
      }
    }

    const result = await backend().rpc<Record<string, unknown>>("admin_telloya_activation_command_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_location: body.locationId,
      p_version: body.subscriptionVersion,
      p_environment: environment,
      p_operation: operation,
      p_payload: {},
    })
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    if (result.status === "denied" && result.reason === "managed_connection_unverified") {
      if (operation === "evaluate") {
        return NextResponse.json(evaluateReport(result, { reason: "managed_connection_unverified" }), {
          headers: privateResponseHeaders,
        })
      }
      return reply(
        "Managed Business Number verification is outstanding. Do not record a forwarding test as a substitute. Live answering stays off.",
        403,
        { ...result, live: false, activationPermitted: false },
      )
    }
    if (result.status === "denied" && (result.reason === "live_constraint_present" || result.reason === "prerequisites_outstanding")) {
      const listed = Array.isArray(result.requirements)
        ? result.requirements as Array<{ id?: string; status?: string; explanation?: string }>
        : []
      const outstanding = listed.find(item => item.status === "outstanding")
      const fallback = result.reason === "live_constraint_present"
        ? "A customer release cannot be opened while live activation is constrained. Nothing was released."
        : "A customer release cannot be opened while readiness requirements are outstanding. Nothing was released."
      const explanation = text(result.nextAction)
        ?? text(outstanding?.explanation)
        ?? fallback
      return reply(explanation, 403, {
        ...result,
        live: false,
        activationPermitted: false,
        unmetRequirement: result.unmetRequirement ?? outstanding?.id ?? null,
      })
    }
    if (result.status === "live" || result.live === true) {
      return NextResponse.json({
        message: "This location is live for authorised DEV operational testing. Verified production forwarding is not in place.",
        ...result,
        live: true,
        activationPermitted: true,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "suspended") {
      return NextResponse.json({
        message: "This location is suspended. A new customer call is not admitted. An admitted call can still finish. Live answering stays off.",
        ...result,
        live: false,
        activationPermitted: false,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "closed") {
      if (operation === "evaluate") {
        return NextResponse.json({
          ...result,
          ...evaluateReport(result),
        }, { headers: privateResponseHeaders })
      }
      return NextResponse.json({
        message: operation === "recover"
          ? "Suspension is cleared and any open customer release for this location is revoked. Live answering stays off."
          : "Live activation stays closed. The receptionist is not answering calls.",
        ...result,
        live: false,
        activationPermitted: false,
      }, { headers: privateResponseHeaders })
    }
    return reply("Activation stays closed.", 403, { live: false, activationPermitted: false })
  } catch {
    return reply("Activation stays closed. Reload the customer before trying again.", 503)
  }
}
