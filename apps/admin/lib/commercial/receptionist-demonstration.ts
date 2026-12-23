import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { composeTelloyaReceptionistReviewEmail } from "../../../../lib/email/telloya-receptionist-review"
import { dispatchQueuedTelloyaReceptionistReviewMail } from "../communications/central-dispatch"
import { devCustomerPortalOrigin } from "../communications/dev-lane"
import { demonstrationCommandPayload } from "./receptionist-demonstration-payload"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"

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
    return { body: JSON.parse(raw || "{}") as Record<string, unknown> }
  } catch {
    return { invalid: true as const }
  }
}

function guard(request: NextRequest) {
  if (!commercialSetupQueueEnabled()) return reply("Customer demonstration is not switched on.", 403)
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

export async function adminReceptionistDemonstration(request: NextRequest) {
  const gate = guard(request)
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request, 8_000)
  if ("tooLarge" in raw) return reply("That request is too large.", 413)
  if ("invalid" in raw) return reply("Check the demonstration details and try again.", 400)
  const body = raw.body
  const operation = body.operation
  if (operation !== "arrange" && operation !== "complete" && operation !== "request_approval") {
    return reply("Check the demonstration details and try again.", 400)
  }
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the demonstration details and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || typeof body.configurationVersion !== "number" || typeof body.demonstrationVersion !== "number") {
    return reply("Check the demonstration details and try again.", 400)
  }
  const payload = demonstrationCommandPayload({
    operation,
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
    demonstrationVersion: body.demonstrationVersion,
    arrangedFor: body.arrangedFor,
    staffNote: body.staffNote,
  })
  if (!payload) return reply("Check the demonstration details and try again.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_receptionist_demonstration_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: payload,
    })
    if (result.status === "ok") {
      let dispatch: string | undefined
      if (operation === "request_approval" && result.notification === "queued") {
        try {
          const noticeId = await backend().rpc<string | null>("admin_receptionist_review_notice_id_v1", {
            p_subscription: body.subscriptionId,
          })
          if (isUuid(noticeId)) {
            try {
              await attachBrandedReceptionistReviewMail(noticeId)
            } catch {
              // Unlocked stubs are not claimed. Dispatch still uses the queued notice.
            }
            dispatch = await dispatchQueuedTelloyaReceptionistReviewMail(noticeId)
          }
        } catch {
          dispatch = "unavailable"
        }
      }
      const message = operation === "arrange"
        ? "Demonstration arranged. This does not start a call or ask the customer to approve it yet."
        : operation === "complete"
          ? "Demonstration recorded. Ask the customer to approve this receptionist when you are ready."
          : result.notification === "queued"
            ? dispatch === "accepted"
              ? "The review notice was submitted through the existing development mail path. Queued is not delivered."
              : dispatch === "disabled"
                ? "The review notice is queued for the allowlisted development recipient. Automatic dispatch is not open on this deployment."
                : "The review notice is queued for the allowlisted development recipient. The mail provider has not confirmed delivery."
            : result.notification === "already_queued"
              ? "The review notice is already queued for this demonstration. A second notice was not created."
              : result.notification === "already_decided"
              ? "This receptionist has already been reviewed for this configuration. A further approval notice was not queued."
              : result.notification === "recipient_not_allowed"
              ? "The customer can review this receptionist in Setup Centre. This recipient is not on the development mail allowlist, so no email was queued."
              : "The customer can review this receptionist in Setup Centre. Approve SETUP_RECEPTIONIST_REVIEW in communication settings before a development notice can be queued."
      return NextResponse.json({ message, ...result, ...(dispatch ? { dispatch } : {}) }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This demonstration has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the demonstration details and try again.", 400)
  } catch {
    return reply("The demonstration could not be recorded. Reload the customer before trying again.", 503)
  }
}

export async function adminRevisePublishedConfiguration(request: NextRequest) {
  const gate = guard(request)
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request, 8_000)
  if ("tooLarge" in raw) return reply("That request is too large.", 413)
  if ("invalid" in raw) return reply("Check the configuration details and try again.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the configuration details and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || typeof body.configurationVersion !== "number" || typeof body.provisionVersion !== "number") {
    return reply("Check the configuration details and try again.", 400)
  }
  if (typeof body.agentRef !== "string" || typeof body.revision !== "string" || typeof body.attestation !== "string" || body.staffConfirmed !== true) {
    return reply("Record the provider console change, including the attestation, before publishing the next configuration.", 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_revise_published_configuration_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: {
        locationId: body.locationId,
        configurationVersion: body.configurationVersion,
        provisionVersion: body.provisionVersion,
        agentRef: body.agentRef,
        revision: body.revision,
        attestation: body.attestation,
        staffConfirmed: true,
      },
    })
    if (result.status === "ok") {
      return NextResponse.json({
        message: "The next configuration version is recorded. The telephone number is unchanged. This version needs its own controlled test before the customer reviews it again.",
        ...result,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This configuration has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Record the provider console change before publishing the next configuration.", 400)
  } catch {
    return reply("The configuration could not be recorded. Reload the customer before trying again.", 503)
  }
}

type ReceptionistReviewMailContext = {
  status?: string
  locked?: boolean
  customerName?: string | null
  businessName?: string | null
  locationName?: string | null
  publicRef?: string | null
}

async function attachBrandedReceptionistReviewMail(communicationId: string): Promise<void> {
  const origin = devCustomerPortalOrigin()
  if (!origin) return
  const context = await backend().rpc<ReceptionistReviewMailContext>("admin_receptionist_review_mail_context_v1", {
    p_communication: communicationId,
  })
  if (context?.status !== "ready" || context.locked === true) return
  if (typeof context.publicRef !== "string" || typeof context.businessName !== "string") return
  const composed = composeTelloyaReceptionistReviewEmail({
    customerName: context.customerName ?? null,
    businessName: context.businessName,
    locationName: context.locationName ?? null,
    reviewHref: `${origin}/portal/onboarding/setup/${context.publicRef}/receptionist`,
  })
  if (!composed) return
  await backend().rpc("admin_receptionist_review_mail_attach_v1", {
    p_communication: communicationId,
    p_origin: origin,
    p_subject: composed.subject,
    p_text: composed.text,
    p_html: composed.html,
  })
}

function exactText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string" || value !== value.trim()) return null
  if (value.length < min || value.length > max) return null
  return value
}

function snapshotPayload(body: Record<string, unknown>) {
  if (!isUuid(body.locationId)) return null
  if (typeof body.configurationVersion !== "number" || !Number.isInteger(body.configurationVersion) || body.configurationVersion < 1) return null
  const personality = exactText(body.personality, 2, 80)
  const notifications = exactText(body.notifications, 8, 200)
  const attestation = exactText(body.attestation, 20, 500)
  if (!personality || !notifications || notifications.includes("@") || !attestation) return null
  if (!Array.isArray(body.services) || body.services.length > 12 || !Array.isArray(body.faqs) || body.faqs.length > 12) return null
  const services: string[] = []
  for (const item of body.services) {
    const service = exactText(item, 2, 80)
    if (!service || services.includes(service)) return null
    services.push(service)
  }
  const faqs: { question: string; answer: string }[] = []
  for (const item of body.faqs) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const row = item as Record<string, unknown>
    const question = exactText(row.question, 8, 200)
    const answer = exactText(row.answer, 8, 400)
    if (!question || !answer) return null
    faqs.push({ question, answer })
  }
  return {
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
    personality,
    services,
    faqs,
    notifications,
    attestation,
  }
}

export async function adminReceptionistSnapshot(request: NextRequest) {
  const gate = guard(request)
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request, 12_000)
  if ("tooLarge" in raw) return reply("That request is too large.", 413)
  if ("invalid" in raw) return reply("Check the receptionist snapshot and try again.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || typeof body.subscriptionVersion !== "number") {
    return reply("Check the receptionist snapshot and try again.", 400)
  }
  const payload = snapshotPayload(body)
  if (!payload) return reply("Record the personality, notification summary, and attestation. Leave services or approved answers empty only when none were published. Do not include an email address.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_receptionist_snapshot_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: payload,
    })
    if (result.status === "ok") {
      return NextResponse.json({
        message: result.alreadyRecorded === true
          ? "This configuration version already has a published snapshot. It was not recorded again."
          : "The receptionist snapshot is published for this configuration. The customer can approve it when every required detail is present.",
        ...result,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied?.reason === "version") return reply("This is not the current published configuration. Reload the customer before publishing the snapshot.", 409)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the receptionist snapshot and try again.", 400)
  } catch {
    return reply("The receptionist snapshot could not be published. Reload the customer before trying again.", 503)
  }
}
