import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { backend, tokenHash, validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import { devAdminOutgoingMailLane, devCustomerPortalOrigin } from "./dev-lane"
import { communicationsSendEnabled, sendDisabledReason } from "./gate"
import { deriveCommunicationActionId, prepareCommunicationAccessLink } from "./link"
import { confirmedReplyMailbox } from "./brand-email"
import { mailFromAddress } from "./mail"
import {
  authorizationRequestKindFromAgreement,
  draftAuthorizationRequest,
} from "./authorization-request-draft"
import { agreementUsesIsolatedOperationalWording } from "../authorization/operational-templates"
import { loadIsolatedDispatchDecision, loadOperationalIsolatedDecision } from "../dev-qa/operational-isolated"
import type { CaseAuthorization } from "../authorization/model"
import type { CaseDetail } from "../cases/model"

const reply = (message: string, status = 200, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

async function readJson(request: NextRequest): Promise<{ body: unknown } | NextResponse> {
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = "", size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 16384) { await reader.cancel(); return reply("That request is too large.", 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return { body: JSON.parse(raw || "{}") } } catch { return reply("Please check the form and try again.", 400) }
}

function mapStatus(status: string | undefined): number {
  switch (status) {
    case "success": return 200
    case "unauthorized": return 401
    case "conflict": return 409
    case "denied": return 403
    case "invalid": return 400
    default: return 503
  }
}

const messages: Record<string, string> = {
  draft: "The communication was drafted. It has not been sent.",
  draft_authorization: "The authorization request was drafted for review. It has not been sent.",
  review: "The communication was marked reviewed.",
  queue: "The communication was queued for the durable email worker.",
  cancel: "The communication was cancelled.",
  resend_draft: "A replacement communication was drafted for the newly verified address.",
}

function reconcileMessage(deliveryStatus: string | undefined): string {
  if (deliveryStatus === "DELIVERED") {
    return "Provider delivery evidence already on record was applied. This action did not mark the message delivered."
  }
  return "Provider acceptance was recorded. Delivery is not confirmed, and the message was not sent again."
}

export async function communicationsCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const requestOrigin = request.nextUrl.origin
  if (request.headers.get("origin") !== requestOrigin || !config.allowedOrigins.includes(requestOrigin)) {
    return reply("Reload this page and try again.", 403)
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  try {
    const parsed = await readJson(request)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.body
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as { operation?: unknown }).operation !== "string") {
      return reply("Check the fields before saving.", 400)
    }
    const operation = (body as { operation: string }).operation
    if (!["draft", "draft_authorization", "review", "queue", "cancel", "resend_draft", "reconcile_acceptance"].includes(operation)) return reply("Check the fields before saving.", 400)
    if (operation === "draft_authorization") {
      const bodyRecord = body as Record<string, unknown>
      if (!isUuid(bodyRecord.caseId) || !isUuid(bodyRecord.actionId)) return reply("Check the fields before saving.", 400)
      if (!config.customerOrigin) return reply("The customer site origin is not configured.", 503)
      const loaded = await backend().rpc<CaseAuthorization | { missing: true } | null>("admin_case_authorization_v1", {
        p_token: tokenHash(token),
        p_case: bodyRecord.caseId,
      })
      if (loaded == null) return reply("Your session has ended. Please sign in again.", 401)
      if ("missing" in loaded) return reply("That communication cannot be changed that way.", 403)
      const action = loaded.actions.find(item => item.id === bodyRecord.actionId)
      const version = action?.agreementVersionId
        ? loaded.agreements.find(item => item.id === action.agreementVersionId)
        : null
      const kind = authorizationRequestKindFromAgreement(version?.kind || "")
      if (!action || action.status !== "OPEN" || !kind) return reply("That communication cannot be changed that way.", 403)
      const isolated = agreementUsesIsolatedOperationalWording(version)
      if (isolated) {
        const isolatedDecision = await loadOperationalIsolatedDecision({
          rpc: backend(),
          tokenHash: tokenHash(token),
          caseId: bodyRecord.caseId,
          authorization: loaded,
        })
        if (!isolatedDecision.allowed) {
          return reply("That authorization request cannot be drafted for this recipient.", 403)
        }
      }
      const detail = await backend().rpc<CaseDetail | { missing: true } | null>("admin_case_detail_v1", {
        p_token: tokenHash(token),
        p_id: bodyRecord.caseId,
        p_before: null,
      })
      if (detail == null) return reply("Your session has ended. Please sign in again.", 401)
      if (!detail || "missing" in detail) return reply("That communication cannot be changed that way.", 403)
      const drafted = await draftAuthorizationRequest({
        rpc: backend(),
        tokenHash: tokenHash(token),
        requestId: key,
        caseId: bodyRecord.caseId,
        actionId: action.id,
        kind,
        caseRef: loaded.reference,
        businessName: detail.business,
        origin: config.customerOrigin,
        expiresAt: action.expiresAt,
        isolated,
      })
      if (drafted?.status === "success" && drafted.id) {
        return reply(messages.draft_authorization, 200, { id: drafted.id, version: drafted.version, replay: drafted.replay === true })
      }
      if (drafted?.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (drafted?.status === "conflict") return reply("That communication changed. Reload the page and try again.", 409)
      if (drafted?.status === "denied") return reply("That authorization request cannot be drafted.", 403)
      return reply("We couldn’t save that communication.", mapStatus(drafted?.status))
    }
    if (operation === "reconcile_acceptance") {
      const bodyRecord = body as Record<string, unknown>
      const version = bodyRecord.version
      const providerMessageId = bodyRecord.providerMessageId
      const reason = bodyRecord.reason
      if (!isUuid(bodyRecord.caseId) || !isUuid(bodyRecord.communicationId)) return reply("Check the fields before saving.", 400)
      if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return reply("Check the fields before saving.", 400)
      if (typeof providerMessageId !== "string" || providerMessageId.trim().length < 1 || providerMessageId.trim().length > 200) {
        return reply("Check the fields before saving.", 400)
      }
      if (typeof reason !== "string" || reason.trim().length < 10 || reason.trim().length > 500) return reply("Check the fields before saving.", 400)
      const reconciled = await backend().rpc<{ status?: string; deliveryStatus?: string }>("admin_communication_reconcile_acceptance_v1", {
        p_token: tokenHash(token),
        p_request: key,
        p_case: bodyRecord.caseId,
        p_communication: bodyRecord.communicationId,
        p_version: version,
        p_provider_message_id: providerMessageId.trim(),
        p_reason: reason.trim(),
      })
      if (reconciled?.status === "success") return reply(reconcileMessage(reconciled.deliveryStatus), 200)
      if (reconciled?.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (reconciled?.status === "conflict") return reply("That communication changed. Reload the page and try again.", 409)
      if (reconciled?.status === "denied") return reply("That message cannot be reconciled this way. Delivery cannot be marked from here, and another send is not offered.", 403)
      return reply("We couldn’t record that provider acceptance.", mapStatus(reconciled?.status))
    }
    const payload: Record<string, unknown> = { ...(body as Record<string, unknown>) }
    // These reach SQL as uuid parameters and the case and evidence-request
    // references are typed by hand, so a typo has to read as a field problem
    // rather than a database fault.
    for (const field of ["caseId", "communicationId", "evidenceRequestId"] as const) {
      if (field in payload && !isUuid(payload[field])) return reply("Check the fields before saving.", 400)
    }
    delete payload.operation
    delete payload.version
    delete payload.actionId
    delete payload.secretHash
    delete payload.linkKeyVersion
    delete payload.from
    delete payload.fromAddress
    delete payload.sender
    delete payload.senderAddress
    delete payload.replyTo
    delete payload.reply_to
    delete payload.replyToAddress
    delete payload.reply_to_address
    delete payload.serverReplyTo
    delete payload.server_reply_to
    // Draft and review use the server snapshot. A browser subject, body or
    // recipient is not a wording edit. Queue still receives those fields so a
    // changed snapshot is refused.
    if (operation === "draft" || operation === "resend_draft" || operation === "review") {
      delete payload.subject
      delete payload.bodyText
      delete payload.bodyHtml
      delete payload.html
      delete payload.recipient
    }
    if (operation === "draft" || operation === "resend_draft") {
      payload.customerOrigin = config.customerOrigin
      if (operation === "draft" && payload.templateKey === "EVIDENCE_REQUEST" && !config.customerOrigin) {
        return reply("The customer site origin is not configured.", 503)
      }
      if (operation === "draft" && payload.templateKey === "EVIDENCE_REQUEST" && devAdminOutgoingMailLane() && config.customerOrigin !== devCustomerPortalOrigin()) {
        return reply("The customer site origin must be the development customer portal.", 503)
      }
      const mailbox = confirmedReplyMailbox()
      if (mailbox) payload.serverReplyTo = mailbox
      if (payload.templateKey === "EVIDENCE_REQUEST" || operation === "resend_draft") {
        const actionId = deriveCommunicationActionId(key)
        const prepared = prepareCommunicationAccessLink(actionId)
        if (payload.templateKey === "EVIDENCE_REQUEST" && !prepared) {
          return reply("The secure upload link secret is not configured.", 503)
        }
        if (prepared) {
          payload.actionId = actionId
          payload.secretHash = prepared.tokenHash
          payload.linkKeyVersion = prepared.version
        }
      }
    }
    if (operation === "review") {
      const from = mailFromAddress()
      if (!from) return reply("The outbound sender address is not configured.", 503)
      payload.fromAddress = from
    }
    if (operation === "queue") {
      if (!communicationsSendEnabled()) return reply(sendDisabledReason(), 403)
      if (!config.customerOrigin) return reply("The customer site origin is not configured.", 503)
      const communicationId = payload.communicationId
      if (typeof communicationId !== "string" || !isUuid(communicationId)) {
        return reply("That communication cannot be queued until its records can be confirmed.", 403)
      }
      const isolated = await loadIsolatedDispatchDecision({
        rpc: backend(),
        tokenHash: tokenHash(token),
        communicationId,
        caseId: typeof payload.caseId === "string" && isUuid(payload.caseId) ? payload.caseId : null,
      })
      if (!isolated.allowed) {
        return reply(
          isolated.outcome === "isolated"
            ? "That authorization request cannot be dispatched to this recipient."
            : "That communication cannot be queued until its records can be confirmed.",
          403,
        )
      }
      payload.sendEnabled = true
      payload.customerOrigin = config.customerOrigin
    }
    const version = (body as { version?: unknown }).version
    if (["review", "queue", "cancel"].includes(operation) && (typeof version !== "number" || !Number.isInteger(version) || version < 1)) {
      return reply("Check the fields before saving.", 400)
    }
    const result = await backend().rpc<{ status?: string }>("admin_communication_command_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_operation: operation,
      p_payload: payload,
      p_version: typeof version === "number" ? version : null,
    })
    if (result?.status === "success") return reply(messages[operation], 200)
    if (result?.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result?.status === "conflict") return reply("That communication changed. Reload the page and try again.", 409)
    if (result?.status === "denied") return reply("That communication cannot be changed that way.", 403)
    return reply("We couldn’t save that communication.", mapStatus(result?.status))
  } catch {
    return reply("We couldn’t confirm the change. Reload the page before trying again.", 503)
  }
}
