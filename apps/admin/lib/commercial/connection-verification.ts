import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { parseDeniedStatus, setupAdminDeniedMessage } from "./setup-admin-denied"
import { readDevImportedNumber } from "./direct-number-configuration"
import { preparationFieldErrors, preparationMessages } from "./connection-preparation"
import { providerConnectionAssistance } from "../../../customer/lib/portal/telloya/call-forwarding-help"
import { providerByName, providerLineType, verifiedServiceGuidance } from "../../../telloya/lib/call-forwarding/preparation-contract"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import {
  previewTestNotice,
  queueAndDispatchTestNotice,
  resumeQueuedTestNotice,
  testNoticeLifecycle,
  testNoticeLifecycleLabel,
  type TestNoticeLifecycle,
} from "./test-notice-command"
import { telloyaEmailHtmlForBrowserPreview } from "../../../../lib/email/telloya-inline-logo"

const reply = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers: privateResponseHeaders })

function fieldsReply(fields: Record<string, string>, status = 400) {
  const message = Object.values(fields)[0] ?? "Check the connection details and try again."
  return NextResponse.json({ message, fields }, { status, headers: privateResponseHeaders })
}

function guard(request: NextRequest, closed: string) {
  if (!commercialSetupQueueEnabled()) return reply(closed, 403)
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

async function readJson(request: NextRequest) {
  try {
    return { body: await request.json() as Record<string, unknown> }
  } catch {
    return { invalid: true as const }
  }
}

export async function adminConnectionVerification(request: NextRequest) {
  const gate = guard(request, "Telephone connection verification is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Check the connection details and try again.", 400)
  const body = raw.body
  if (body.operation !== "confirm_forwarding" && body.operation !== "record_outcome") return reply("Check the connection details and try again.", 400)
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the connection details and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || typeof body.configurationVersion !== "number" || typeof body.verificationVersion !== "number") {
    return reply("Check the connection details and try again.", 400)
  }
  const payload: Record<string, unknown> = {
    operation: body.operation,
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
    verificationVersion: body.verificationVersion,
  }
  if (body.operation === "record_outcome") {
    if (body.outcome !== "failed" && body.outcome !== "passed") return reply("Check the connection details and try again.", 400)
    if (typeof body.providerCallRef !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.providerCallRef)) return reply("Check the connection details and try again.", 400)
    payload.outcome = body.outcome
    payload.providerCallRef = body.providerCallRef
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_connection_verification_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: payload,
    })
    if (result.status === "ok" && body.operation === "confirm_forwarding") {
      return NextResponse.json({ message: "The customer’s forwarding confirmation is recorded. It is not a technical verification, and the receptionist is not answering live calls.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "ok") {
      return NextResponse.json({ message: "The failed connection is recorded against the provider call. The receptionist is not answering live calls.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "denied" && result.reason === "forwarding_evidence_unavailable") {
      return reply("A passed connection cannot be recorded. Provider records do not show that a call to the customer’s own number was forwarded.", 403)
    }
    if (result.status === "denied" && result.reason === "call_not_for_this_test") {
      return reply("That provider call is not the controlled test for this location and configuration, so it cannot be recorded against this connection.", 403)
    }
    if (result.status === "denied" && result.reason === "call_not_recorded") {
      return reply("That controlled test has no recorded provider call, so it cannot verify or fail the connection.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This connection check has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the connection details and try again.", 400)
  } catch {
    return reply("The connection check could not be recorded. Reload the customer before trying again.", 503)
  }
}

export async function adminActivation(request: NextRequest) {
  const gate = guard(request, "Activation is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Activation stays closed.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || typeof body.subscriptionVersion !== "number") return reply("Activation stays closed.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_activation_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
    })
    if (result.status === "closed") {
      return reply("Live activation stays closed. The receptionist is not answering calls.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Activation stays closed.", 403)
  } catch {
    return reply("Activation stays closed. Reload the customer before trying again.", 503)
  }
}

export async function adminRetryReviewNotice(request: NextRequest) {
  const gate = guard(request, "The review notice cannot be queued.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("The review notice could not be queued.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || typeof body.subscriptionVersion !== "number") return reply("The review notice could not be queued.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_retry_review_notice_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
    })
    if (result.status === "ok" && result.notification === "queued") {
      return NextResponse.json({ message: "A replacement review notice is queued. The mail provider has not been called.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "ok" && result.notification === "already_recorded") {
      return NextResponse.json({ message: "The existing review notice is already recorded. Another one was not queued.", ...result }, { headers: privateResponseHeaders })
    }
    if (result.notification === "template_approval_required") {
      return reply("Approve SETUP_RECEPTIONIST_REVIEW in communication settings before a replacement notice can be queued.", 403)
    }
    if (result.notification === "recipient_not_allowed") {
      return reply("This recipient is not on the development mail allowlist, so no replacement notice was queued.", 403)
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This review notice has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("The review notice could not be queued.", 400)
  } catch {
    return reply("The review notice could not be queued. Reload the customer before trying again.", 503)
  }
}

export async function adminReleaseConnectionTest(request: NextRequest) {
  const gate = guard(request, "Telephone connection verification is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Check the connection release and try again.", 400)
  const body = raw.body
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the connection release and try again.", 400)
  if (typeof body.subscriptionVersion !== "number" || !Number.isInteger(body.subscriptionVersion) || body.subscriptionVersion < 1) {
    return reply("Check the connection release and try again.", 400)
  }
  if (typeof body.configurationVersion !== "number" || !Number.isInteger(body.configurationVersion) || body.configurationVersion < 1) {
    return reply("Check the connection release and try again.", 400)
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("admin_commercial_release_connection_test_v1", {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: {
        locationId: body.locationId,
        configurationVersion: body.configurationVersion,
      },
    })
    if (result.status === "ok") {
      return NextResponse.json({
        message: result.alreadyRecorded === true
          ? "This allocation and instruction are already released. The number was not released again. This is not a technical check, and live answering stays off."
          : "The answering number is released for a controlled test. This is not a technical check, and live answering stays off.",
        ...result,
      }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    const denied = parseDeniedStatus(result)
    if (denied?.reason === "test_admission") {
      return reply("A forwarded connection test is not available. The answering number stays hidden, and forwarding is not verified.", 403)
    }
    if (denied?.reason === "not_ready") {
      return reply("The answering number stays hidden. Record the business number and a revert instruction, then match payment, acceptance, and the current internal test.", 403)
    }
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the connection release and try again.", 400)
  } catch {
    return reply("The answering number could not be released. Reload the customer before trying again.", 503)
  }
}

export async function adminTelephoneTest(request: NextRequest) {
  const gate = guard(request, "Telephone connection verification is not switched on.")
  if (gate instanceof NextResponse) return gate
  const raw = await readJson(request)
  if ("invalid" in raw) return reply("Check the telephone test and try again.", 400)
  const body = raw.body
  const operation = body.operation
  if (
    operation !== "record_preparation"
    && operation !== "share_connection_guide"
    && operation !== "save_preparation_draft"
    && operation !== "read_preparation_draft"
    && operation !== "open_session"
    && operation !== "open_direct_session"
    && operation !== "record_provider_configuration"
    && operation !== "record_result"
    && operation !== "reconcile_binding"
    && operation !== "preview_test_notice"
    && operation !== "prepare_test_notice"
    && operation !== "resume_test_notice"
  ) {
    return reply("Check the telephone test and try again.", 400)
  }
  if (!isUuid(body.subscriptionId) || !isUuid(body.locationId)) return reply("Check the telephone test and try again.", 400)
  const subscriptionId = body.subscriptionId
  const locationId = body.locationId
  if (operation === "read_preparation_draft") {
    if (typeof body.configurationVersion !== "number" || !Number.isInteger(body.configurationVersion) || body.configurationVersion < 1) {
      return reply("Check the connection details and try again.", 400)
    }
    try {
      const result = await backend().rpc<Record<string, unknown>>("admin_commercial_read_connection_preparation_draft_v1", {
        p_token: tokenHash(gate.token),
        p_subscription: subscriptionId,
        p_location: locationId,
        p_configuration: body.configurationVersion,
      })
      if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (result.status !== "ok") return reply("The draft could not be loaded. The answering number was not released, and forwarding is not verified.", 400)
      return NextResponse.json({
        message: "The saved draft is shown. The answering number was not released, and forwarding is not verified.",
        ...result,
      }, { headers: privateResponseHeaders })
    } catch {
      return reply("The draft could not be loaded. The answering number was not released, and forwarding is not verified.", 503)
    }
  }
  if (operation === "preview_test_notice" || operation === "prepare_test_notice" || operation === "resume_test_notice") {
    try {
      const expected = (() => {
        const summaryId = body.summaryId
        const templateVersion = body.templateVersion
        const contentFingerprint = body.contentFingerprint
        if (!isUuid(summaryId) || typeof templateVersion !== "number" || !Number.isInteger(templateVersion) || typeof contentFingerprint !== "string" || !/^[0-9a-f]{64}$/.test(contentFingerprint)) return null
        return { locationId, summaryId, templateVersion, contentFingerprint }
      })()
      if ((operation === "prepare_test_notice" || operation === "resume_test_notice") && !expected) {
        return reply("Preview this summary again before queueing it. Nothing was queued.", 409)
      }
      const result = operation === "prepare_test_notice" && expected
        ? { row: await queueAndDispatchTestNotice(gate.token, gate.key, subscriptionId, expected), rendered: null, fingerprint: null }
        : operation === "resume_test_notice" && expected
          ? { row: await resumeQueuedTestNotice(gate.token, gate.key, subscriptionId, expected), rendered: null, fingerprint: null }
          : await previewTestNotice(gate.token, body.subscriptionId, body.locationId, isUuid(body.summaryId) ? body.summaryId : undefined)
      const row = result.row
      const rendered = result.rendered
      if (row.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
      if (row.status === "ready" && operation === "preview_test_notice") {
        const template = row.templateStatus === "APPROVED" ? `Template approved, version ${String(row.templateVersion ?? "")}` : "Template draft — not send-ready"
        const allowlist = row.recipientAllowlisted === true ? "Recipient is the verified customer email" : "Recipient is not the verified customer email"
        const dispatch = row.dispatchReady === true ? "DEV dispatch is not paused" : "DEV dispatch is paused — queueing is still allowed, sending is not"
        const draft = typeof row.newerDraftVersion === "number" ? ` A newer draft, version ${row.newerDraftVersion}, is not the queued snapshot.` : ""
        const lifecycle = testNoticeLifecycle(row.noticeStatus)
        return NextResponse.json({
          message: rendered
            ? `Preview only. Nothing was sent. ${template}. ${allowlist}. ${dispatch}.${draft}`
            : `This summary is not a verified successful direct test, so the success notice is not offered. Nothing was sent. ${template}. ${allowlist}. ${dispatch}.`,
          html: rendered ? telloyaEmailHtmlForBrowserPreview(rendered.html) : null,
          subject: rendered?.subject ?? null,
          recipient: row.recipient ?? null,
          recipientAllowlisted: row.recipientAllowlisted === true,
          dispatchReady: row.dispatchReady === true,
          templateStatus: row.templateStatus ?? null,
          templateVersion: row.templateVersion ?? null,
          contentFingerprint: result.fingerprint,
          successfulDirect: row.successfulDirect === true,
          customerRead: row.customerRead === true,
          noticeStatus: row.noticeStatus ?? null,
          noticeLifecycle: lifecycle,
          noticeLabel: testNoticeLifecycleLabel(lifecycle),
          resumeEligible: lifecycle === "queued",
          summaryId: row.summaryId ?? null,
          locationId: row.locationId ?? body.locationId,
          subscriptionId: row.subscriptionId ?? body.subscriptionId,
          queued: lifecycle === "queued" || lifecycle === "submitted" || lifecycle === "delivered" || lifecycle === "unknown",
          delivered: lifecycle === "delivered",
        }, { headers: privateResponseHeaders })
      }
      if (row.status === "queued" || row.status === "replay") {
        const lifecycle = (typeof row.noticeLifecycle === "string"
          ? row.noticeLifecycle
          : testNoticeLifecycle(row.deliveryStatus ?? row.noticeStatus)) as TestNoticeLifecycle
        const dispatch = typeof row.dispatch === "string" ? row.dispatch : "skipped"
        const message = lifecycle === "submitted"
          ? "Provider accepted the test notice. That is not delivered."
          : lifecycle === "delivered"
            ? "The test notice was delivered."
            : lifecycle === "failed"
              ? "The test notice failed. Another notice was not queued."
              : lifecycle === "unknown"
                ? "Provider acceptance is unknown. The stored notice was not sent again."
                : dispatch === "skipped" && row.status === "replay"
                  ? "This summary already has a notice. Another one was not queued."
                  : "The controlled-test notice is queued. Queued is not delivered."
        return NextResponse.json({
          message,
          ...row,
          summaryId: expected?.summaryId ?? null,
          locationId,
          subscriptionId,
          noticeLifecycle: lifecycle,
          noticeLabel: testNoticeLifecycleLabel(lifecycle),
          resumeEligible: lifecycle === "queued",
          queued: true,
          delivered: lifecycle === "delivered",
        }, { headers: privateResponseHeaders })
      }
      if (row.reason === "not_queued") {
        return reply("There is no queued test notice for this summary. Nothing was sent.", 409)
      }
      if (row.reason === "acceptance_unknown") {
        return reply("Provider acceptance is unknown. The stored notice was not sent again.", 409)
      }
      if (row.status === "skipped_draft_template" || row.reason === "draft_template") {
        return reply("The test summary template is still a draft. Nothing was queued.", 403)
      }
      if (row.reason === "recipient_not_allowlisted" || row.reason === "recipient_unverified") {
        return reply("The customer address is not a verified recipient for this account. Nothing was queued.", 403)
      }
      if (row.reason === "not_successful_direct_test") {
        return reply("The success notice is only for a verified successful controlled direct test. Nothing was queued.", 403)
      }
      if (row.reason === "summary_not_read") {
        return reply("The customer has not opened this summary yet. Nothing was queued.", 403)
      }
      if (row.reason === "preview_stale") {
        return reply("This preview no longer matches the summary. Preview it again. Nothing was queued.", 409)
      }
      if (row.reason === "dispatch_inactive" || row.reason === "mail_paused") {
        return reply("DEV mail dispatch is paused, so this notice was not sent. Queued mail stays queued.", 403)
      }
      if (row.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      return reply("The test notice could not be prepared. Nothing was sent.", 400)
    } catch {
      return reply("The test notice could not be prepared. Nothing was sent.", 503)
    }
  }
  if (typeof body.subscriptionVersion !== "number" || !Number.isInteger(body.subscriptionVersion) || body.subscriptionVersion < 1) {
    return reply("Check the telephone test and try again.", 400)
  }
  if (body.send === true) {
    return reply("Sharing a guide does not release the answering number. Nothing was released, and forwarding is not verified.", 403)
  }
  const preparationOperation = operation
  const rpcName = preparationOperation === "record_preparation" || preparationOperation === "share_connection_guide" || operation === "save_preparation_draft"
    ? "admin_commercial_save_connection_preparation_v1"
    : operation === "open_session" || operation === "open_direct_session"
      ? "admin_commercial_open_telephone_test_v1"
      : operation === "record_provider_configuration"
        ? "admin_commercial_record_provider_configuration_v1"
        : operation === "reconcile_binding"
          ? "admin_commercial_reconcile_voice_binding_v1"
          : "admin_commercial_record_telephone_test_v1"
  const payload: Record<string, unknown> = { locationId: body.locationId }
  if (operation === "share_connection_guide") {
    const carrierName = typeof body.carrierName === "string" ? body.carrierName.trim() : ""
    const known = providerByName(carrierName)
    const lineType = known ? providerLineType(known.slug) : body.lineType
    const errors = preparationFieldErrors({
      carrierName,
      customerTelephone: body.customerTelephone,
      lineType,
      allocatedNumber: typeof body.allocatedNumber === "string" ? body.allocatedNumber : null,
    }, "draft")
    if (!carrierName) errors.carrierName = "Choose the customer's telephone provider."
    if (typeof body.customerTelephone !== "string" || body.customerTelephone.trim().length === 0) {
      errors.customerTelephone = preparationMessages.customerTelephone
    }
    if (!lineType) errors.lineType = "Choose landline, mobile, or business telephone system."
    if (known && (typeof body.serviceName !== "string" || body.serviceName.trim().length === 0)) {
      errors.serviceName = "Choose the customer's service."
    }
    if (body.draftVersion != null && (typeof body.draftVersion !== "number" || !Number.isInteger(body.draftVersion) || body.draftVersion < 1)) {
      errors.draftVersion = preparationMessages.draftConflict
    }
    if (Object.keys(errors).length > 0) return fieldsReply(errors)
    payload.mode = "share"
    payload.configurationVersion = body.configurationVersion
    payload.carrierName = known?.name ?? carrierName
    payload.customerTelephone = typeof body.customerTelephone === "string" ? body.customerTelephone.trim() : ""
    payload.lineType = lineType
    if (known) payload.catalogueSlug = known.slug
    if (typeof body.serviceName === "string" && body.serviceName.trim()) payload.serviceName = body.serviceName.trim()
    if (typeof body.draftVersion === "number") payload.draftVersion = body.draftVersion
  }
  if (preparationOperation === "record_preparation" || operation === "save_preparation_draft") {
    const mode = preparationOperation === "record_preparation" ? "record" : "draft"
    const errors = preparationFieldErrors({
      carrierName: body.carrierName,
      customerTelephone: body.customerTelephone,
      lineType: body.lineType,
      activationText: body.activationText,
      restorationText: body.restorationText,
      providerConfirmed: mode === "draft" ? true : body.providerConfirmed,
      restorationConfirmed: mode === "draft" ? true : body.restorationConfirmed,
      allocatedNumber: typeof body.allocatedNumber === "string" ? body.allocatedNumber : null,
    }, mode)
    if (mode === "record" && body.provider !== "twilio") {
      errors.carrierName = preparationMessages.carrierNamePlatform
    }
    if (mode === "record" && body.revertRecorded !== true) {
      errors.restorationConfirmed = preparationMessages.restorationConfirmed
    }
    const carrierName = typeof body.carrierName === "string" ? body.carrierName.trim() : ""
    const catalogueService = typeof body.serviceName === "string" ? body.serviceName.trim() : ""
    const knownProvider = providerByName(carrierName)
    const catalogueGuidance = body.evidenceBasis === "catalogue" && knownProvider
      ? verifiedServiceGuidance(knownProvider.slug, catalogueService)
      : null
    if (mode === "record" && body.evidenceBasis === "catalogue") {
      if (body.accountAttested !== true || !catalogueGuidance || body.catalogueSlug !== catalogueGuidance.slug) {
        errors.serviceName = "Choose the published service that matches this provider."
      } else if (body.lineType !== catalogueGuidance.lineType) {
        errors.lineType = "That service uses a different line type. The recorded type was not replaced."
      }
    }
    if (mode === "record" && body.evidenceBasis !== "assisted" && body.evidenceBasis !== "catalogue" && providerConnectionAssistance(carrierName).standing !== "confirmed") {
      errors.carrierName = preparationMessages.planUnconfirmed
    }
    if (body.draftVersion != null && (typeof body.draftVersion !== "number" || !Number.isInteger(body.draftVersion) || body.draftVersion < 1)) {
      errors.draftVersion = preparationMessages.draftConflict
    }
    if (Object.keys(errors).length > 0) return fieldsReply(errors)
    payload.mode = mode
    payload.configurationVersion = body.configurationVersion
    payload.carrierName = carrierName
    payload.customerTelephone = typeof body.customerTelephone === "string" ? body.customerTelephone.trim() : ""
    payload.activationText = typeof body.activationText === "string" ? body.activationText.trim() : ""
    payload.restorationText = typeof body.restorationText === "string" ? body.restorationText.trim() : ""
    payload.lineType = body.lineType ?? ""
    if (mode === "draft") payload.draftVersion = typeof body.draftVersion === "number" ? body.draftVersion : null
    if (mode === "record") {
      payload.provider = "twilio"
      payload.planStanding = "confirmed"
      payload.providerConfirmed = body.providerConfirmed === true
      payload.restorationConfirmed = body.restorationConfirmed === true
      payload.revertRecorded = body.revertRecorded === true
      if (body.evidenceBasis === "assisted") payload.evidenceBasis = "assisted"
      if (body.evidenceBasis === "catalogue" && body.accountAttested === true && catalogueGuidance && body.catalogueSlug === catalogueGuidance.slug && body.lineType === catalogueGuidance.lineType) {
        payload.evidenceBasis = "catalogue"
        payload.accountAttested = true
        payload.catalogueSlug = catalogueGuidance.slug
        payload.serviceName = catalogueGuidance.serviceName
        payload.lineType = catalogueGuidance.lineType
      }
    }
  }
  if (operation === "open_session") payload.approvedCaller = body.approvedCaller
  if (operation === "open_direct_session") {
    payload.approvedCaller = body.approvedCaller
    payload.intent = "direct"
    payload.authorizeDirectTest = true
  }
  if (operation === "record_provider_configuration") {
    if (typeof body.e164 !== "string" || typeof body.agentRef !== "string" || typeof body.trunkName !== "string") {
      return reply("Check the telephone test and try again.", 400)
    }
    if (typeof body.agentVersion !== "number" || !Number.isInteger(body.agentVersion) || body.agentVersion < 0) {
      return reply("Check the telephone test and try again.", 400)
    }
    const read = await readDevImportedNumber({ e164: body.e164, agentRef: body.agentRef, agentVersion: body.agentVersion })
    if (read.availability !== "safe") {
      const message = read.reason === "default_inbound_agent"
        ? "This number still has a default inbound agent. Remove it before recording the DEV configuration. No call was placed."
        : "The provider configuration read is not safe for a DEV test. No call was placed."
      return reply(message, 403)
    }
    payload.approveProviderConfiguration = true
    payload.backupRoutingDisabled = body.backupRoutingDisabled === true
    payload.diversionIsTrunkDid = body.diversionIsTrunkDid === true
    payload.trunkName = body.trunkName
    payload.agentVersion = body.agentVersion
    payload.providerRead = read.providerRead
  }
  if (operation === "record_result") {
    payload.sessionId = body.sessionId
    payload.operation = body.result
    payload.providerCallRef = body.providerCallRef
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>(rpcName, {
      p_token: tokenHash(gate.token),
      p_request: gate.key,
      p_subscription: body.subscriptionId,
      p_version: body.subscriptionVersion,
      p_payload: payload,
    })
    if (result.status === "ok") {
      const message = operation === "share_connection_guide"
        ? "The provider guide is in the customer portal. The answering number was not included, nothing was emailed, and forwarding is not verified."
        : operation === "record_preparation"
        ? "The assisted connection instructions are recorded. This does not release the answering number, mark forwarding as verified, or turn answering on."
        : operation === "save_preparation_draft"
          ? "The draft is saved for this location. The answering number was not released, and forwarding is not verified."
        : operation === "open_session"
          ? "A 30-minute test window is open. No call was placed."
          : operation === "open_direct_session"
            ? "A 30-minute direct reachability window is open. No call was placed, and this does not prove forwarding."
            : operation === "record_provider_configuration"
              ? "The DEV provider configuration read is recorded. Live answering stays off."
          : operation === "reconcile_binding"
            ? "An inactive binding was registered from the existing number owner. Live routing stays off."
            : result.outcome === "passed"
              ? "Forwarding evidence is recorded for this test. Live answering stays off."
              : "The test result is recorded. Live answering stays off."
      return NextResponse.json({ message, ...result }, { headers: privateResponseHeaders })
    }
    if (result.status === "unauthorized") return reply("Your session has ended. Please sign in again.", 401)
    if (result.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result.status === "conflict" && result.reason === "draft") return reply(preparationMessages.draftConflict, 409)
    if (result.status === "conflict") return reply("This subscription has changed. Reload the customer before trying again.", 409)
    if (result.reason === "routing_only") {
      return reply("That call reached the answering number only. It does not show the business number forwarded it.", 403)
    }
    if (result.reason === "call_not_recorded") {
      return reply("No correlated call is recorded for that reference.", 403)
    }
    if (result.reason === "forwarding_evidence_unavailable" || result.reason === "expired") {
      return reply("Forwarding from the business number is not shown for this test. The result stays pending.", 403)
    }
    if (operation === "share_connection_guide" && (result.reason === "setup" || result.reason === "operation" || result.status === "denied")) {
      return reply("The provider guide was not shared. The answering number was not released, and forwarding is not verified.", 403)
    }
    if ((preparationOperation === "record_preparation" || preparationOperation === "share_connection_guide" || operation === "save_preparation_draft") && typeof result.field === "string") {
      const field = result.field
      const message = result.reason === "length"
        ? preparationMessages.instructionLength
        : field === "customerTelephone"
          ? preparationMessages.customerTelephoneDistinct
          : field === "carrierName"
            ? preparationMessages.carrierNamePlatform
            : field === "lineType"
              ? preparationMessages.lineType
              : field === "activationText"
                ? preparationMessages.activationTextPreliminary
                : field === "restorationText"
                  ? preparationMessages.restorationTextPreliminary
                  : "Check the connection details and try again."
      return fieldsReply({ [field]: message })
    }
    if ((preparationOperation === "record_preparation" || operation === "save_preparation_draft") && (result.reason === "setup" || result.status === "denied")) {
      return reply("These details could not be saved. The answering number was not released, and forwarding is not verified.", 403)
    }
    if (result.reason === "not_ready" || result.reason === "setup") {
      return reply("Record the business number and release the answering number before opening a test. No call was placed.", 403)
    }
    const denied = parseDeniedStatus(result)
    if (denied) return reply(setupAdminDeniedMessage(denied.reason), 403)
    return reply("Check the telephone test and try again.", 400)
  } catch {
    return reply("The telephone test could not be recorded. Reload the customer before trying again.", 503)
  }
}
