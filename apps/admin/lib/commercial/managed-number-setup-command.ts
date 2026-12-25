import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import { normaliseUkE164 } from "./managed-routing-http"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

const routingDenyMessages: Record<string, string> = {
  not_managed_number: "This subscription is not a Managed Business Number agreement.",
  not_configured: "Save a configured assigned Managed Business Number and destination mobile before verifying the provider or opening a routing test. Live answering stays off.",
  receptionist_unrecorded: "Record the receptionist configuration for this location, including the Retell agent reference, before verifying the VoIPline/Asterisk provider.",
  provider_admission_unverified: "Provider admission is not verified for this dedicated Managed Business Number. Record VoIPline/Asterisk verification against that DID. Do not allocate a separate Retell conversation-test number for this customer.",
  owner_binding: "This dedicated number is not bound to this customer, location, business, and recorded receptionist. Complete Managed Business Number provider verification.",
  agent_unverified: "The recorded receptionist agent or published version is missing. Record the receptionist configuration, then verify the published version against this DID.",
  agent_mismatch: "The attested agent does not match the recorded receptionist for this location.",
  version_required: "Enter the published Retell agent version for this receptionist. Version 0 is not a published configuration.",
  did_mismatch: "The attested DID does not match the configured Managed Business Number.",
  asterisk_context: "Inbound context must be voipline-inbound-test, matching the working Asterisk host.",
  canonical_extension: "Canonical extension must be the national digits of the configured DID, without a leading plus.",
  voipline_endpoint: "Outbound endpoint must be voipline-outbound.",
  retell_endpoint: "Retell SIP endpoint must be retell-rd.",
  owner_conflict: "Another customer already owns this telephone number. Do not overwrite that binding.",
  session_open: "A managed routing test window is already open for this location. Wait for it to expire or finish.",
  caller_is_assigned: "The authorised caller cannot be the dedicated managed number.",
  approval_required: "Confirm VoIPline/Asterisk verification before recording it. This does not turn live answering on.",
  incomplete_evidence: "Controlled routing tests are not complete for this dedicated number. Live answering stays off.",
  stale_binding: "The recorded routing evidence is not for the current verified number, mobile, agent, and published version. Live answering stays off.",
  suspended: "This location is suspended. Demonstration readiness is not changed. Live answering stays off.",
  live: "This service is already live. Demonstration readiness is not changed.",
  already_confirmed: "The customer has already accepted this receptionist. Demonstration readiness is not changed.",
  entitlement: "This location is not eligible for Managed Business Number demonstration readiness.",
  observation_unlinked: "Link the observation to a completed controlled call on this dedicated DID.",
  identity_mismatch: "The observed caller identity does not match the authorised caller for this controlled test.",
  audio_not_two_way: "Two-way audio is not confirmed from the observed controlled call. Duration and carrier seconds are not proof.",
  retell_not_answered: "A successful Retell connection was not observed on this controlled call. no_answer, an attempted fallback, and mobile-leg duration are not proof Retell answered.",
  facet_call_mismatch: "That observation does not belong on this call. Confirm AI answered on the unanswered mobile call that fell back to Retell, and confirm caller identity and two-way audio on the accepted mobile conversation.",
}

function routingDenyReply(result: Record<string, unknown> | null, fallback: string) {
  const reason = typeof result?.reason === "string" ? result.reason : ""
  const message = typeof result?.message === "string" && result.message.trim()
    ? result.message
    : routingDenyMessages[reason] ?? fallback
  const extra: Record<string, unknown> = {}
  if (Array.isArray(result?.missingPrerequisites)) extra.missingPrerequisites = result.missingPrerequisites
  if (reason) extra.reason = reason
  return reply(message, reason === "session_open" ? 409 : 403, extra)
}

function gate(request: NextRequest, write: boolean) {
  if (!commercialSetupQueueEnabled()) return reply("Managed number setup is not switched on.", 403)
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  if (write) {
    const originMessage = adminCommandOriginError(
      request.headers.get("origin"),
      request.nextUrl.origin,
      config,
      "Reload this page and try again.",
    )
    if (originMessage) return reply(originMessage, 403)
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  }
  const token = request.cookies.get(sessionCookie)?.value
  if (!validToken(token)) return reply("Please sign in again.", 401)
  return { token }
}

export async function loadManagedNumberSetup(request: NextRequest) {
  const auth = gate(request, false)
  if (auth instanceof NextResponse) return auth
  const subscriptionId = request.nextUrl.searchParams.get("subscriptionId")
  if (!isUuid(subscriptionId)) return reply("Check the customer before opening managed number setup.", 400)
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_number_setup_v1", {
      p_token: tokenHash(auth.token),
      p_subscription: subscriptionId,
    })
    if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
    if (result?.status === "denied") return reply("This subscription is not a Managed Business Number agreement.", 403)
    if (result?.status !== "ready") return reply("Managed number setup is unavailable.", 503)
    return NextResponse.json(result, { headers: privateResponseHeaders })
  } catch {
    return reply("Managed number setup is unavailable until the source-only migration is applied.", 503)
  }
}

export async function managedNumberSetupCommand(request: NextRequest) {
  const auth = gate(request, true)
  if (auth instanceof NextResponse) return auth
  const key = request.headers.get("idempotency-key")
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Check the managed number details and try again.", 400)
  }
  if (!isUuid(body.subscriptionId) || !Number.isInteger(body.expectedVersion) || (body.expectedVersion as number) < 0) {
    return reply("Check the managed number details and try again.", 400)
  }
  if (body.operation === "verify_provider") {
    if (!isUuid(body.locationId) || (body.expectedVersion as number) < 1) {
      return reply("Check the VoIPline/Asterisk verification and try again.", 400)
    }
    const assignedE164 = typeof body.assignedE164 === "string" ? body.assignedE164.trim() : ""
    const agentRef = typeof body.agentRef === "string" ? body.agentRef.trim() : ""
    const agentVersion = typeof body.agentVersion === "number" ? body.agentVersion : Number(body.agentVersion)
    const inboundWebhookUrl = typeof body.inboundWebhookUrl === "string" ? body.inboundWebhookUrl.trim() : ""
    const attestation = typeof body.attestation === "string" ? body.attestation.trim() : ""
    if (!assignedE164 || !agentRef || !Number.isInteger(agentVersion) || agentVersion < 1 || !inboundWebhookUrl || attestation.length < 20) {
      return reply("Check the VoIPline/Asterisk verification details and try again.", 400)
    }
    try {
      const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_verify_provider_v1", {
        p_token: tokenHash(auth.token),
        p_request: key,
        p_subscription: body.subscriptionId,
        p_expected_version: body.expectedVersion,
        p_payload: {
          locationId: body.locationId,
          assignedE164,
          agentRef,
          agentVersion,
          inboundContext: typeof body.inboundContext === "string" ? body.inboundContext.trim() : "",
          canonicalExtension: typeof body.canonicalExtension === "string" ? body.canonicalExtension.trim() : "",
          voiplineEndpoint: typeof body.voiplineEndpoint === "string" ? body.voiplineEndpoint.trim() : "",
          retellEndpoint: typeof body.retellEndpoint === "string" ? body.retellEndpoint.trim() : "",
          inboundWebhookUrl,
          attestation,
          approveProviderVerification: body.approveProviderVerification === true || body.approveProviderVerification === "true" ? "true" : "false",
        },
      })
      if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
      if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
      if (result?.status === "denied") {
        return routingDenyReply(result, "VoIPline/Asterisk verification could not be recorded. Live answering stays off.")
      }
      if (result?.status !== "ok") return reply("Check the VoIPline/Asterisk verification details and try again.", 400)
      return NextResponse.json({
        message: "VoIPline/Asterisk verification is recorded against the dedicated Managed Business Number. A 30-minute routing test can now be opened. Live answering stays off.",
        status: "ready",
        e164: result.e164,
        agentRef: result.agentRef,
        agentVersion: result.agentVersion,
        source: result.source,
        verified: result.verified,
        live: false,
      }, { headers: privateResponseHeaders })
    } catch {
      return reply("Managed routing provider verification is unavailable until the source-only migration is applied.", 503)
    }
  }
  if (body.operation === "confirm_observation") {
    if (!isUuid(body.locationId) || (body.expectedVersion as number) < 1) {
      return reply("Check the observed routing test and try again.", 400)
    }
    const callId = typeof body.callId === "string" ? body.callId.trim() : ""
    const facet = typeof body.facet === "string" ? body.facet.trim() : ""
    const attestation = typeof body.attestation === "string" ? body.attestation.trim() : ""
    if (!callId || (facet !== "ai_fallback" && facet !== "caller_identity" && facet !== "two_way_audio") || attestation.length < 20) {
      return reply("Check the observed routing test and try again.", 400)
    }
    try {
      const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_confirm_observation_v1", {
        p_token: tokenHash(auth.token),
        p_request: key,
        p_subscription: body.subscriptionId,
        p_expected_version: body.expectedVersion,
        p_payload: {
          locationId: body.locationId,
          callId,
          facet,
          observedCaller: typeof body.observedCaller === "string" ? body.observedCaller.trim() : "",
          audioObservation: typeof body.audioObservation === "string" ? body.audioObservation.trim() : "",
          retellObservation: typeof body.retellObservation === "string" ? body.retellObservation.trim() : "",
          attestation,
        },
      })
      if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
      if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
      if (result?.status === "denied") {
        return routingDenyReply(result, "The observed routing test could not be recorded. Live answering stays off.")
      }
      if (result?.status !== "ok") return reply("Check the observed routing test and try again.", 400)
      const complete = result.complete === true
      return NextResponse.json({
        message: complete
          ? "Controlled routing tests are complete for this dedicated number. Continue demonstration and approval. Do not allocate a separate Retell conversation-test number. Live answering stays off."
          : "The observed controlled routing test is recorded against this dedicated number. Live answering stays off.",
        status: "ready",
        facet: result.facet,
        callId: result.callId,
        complete,
        live: false,
      }, { headers: privateResponseHeaders })
    } catch {
      return reply("Managed routing observations are unavailable until the source-only migration is applied.", 503)
    }
  }
  if (body.operation === "reconcile_progress") {
    if (!isUuid(body.locationId) || (body.expectedVersion as number) < 1) {
      return reply("Check the managed number record and try again.", 400)
    }
    try {
      const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_reconcile_progress_v1", {
        p_token: tokenHash(auth.token),
        p_request: key,
        p_subscription: body.subscriptionId,
        p_expected_version: body.expectedVersion,
        p_payload: { locationId: body.locationId },
      })
      if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
      if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
      if (result?.status === "denied") {
        return routingDenyReply(result, "This subscription is not ready for demonstration. Live answering stays off.")
      }
      if (result?.status !== "ok") return reply("Managed number demonstration readiness could not be recorded. Live answering stays off.", 400)
      return NextResponse.json({
        message: result.advanced === true
          ? "Demonstration readiness is recorded for this dedicated number. Arrange the demonstration. Live answering stays off."
          : "Demonstration readiness is already recorded for this dedicated number. Live answering stays off.",
        status: "ready",
        provisionState: result.provisionState,
        advanced: result.advanced === true,
        live: false,
      }, { headers: privateResponseHeaders })
    } catch {
      return reply("Managed number demonstration readiness is unavailable until the source-only migration is applied.", 503)
    }
  }
  if (body.operation === "open_routing_test") {
    if (!isUuid(body.locationId) || (body.expectedVersion as number) < 1) {
      return reply("Check the managed routing test and try again.", 400)
    }
    const approvedCaller = typeof body.approvedCaller === "string" ? normaliseUkE164(body.approvedCaller) : null
    if (!approvedCaller) return reply("Enter the authorised caller in UK or E.164 form.", 400)
    try {
      const result = await backend().rpc<Record<string, unknown>>("telloya_managed_routing_open_test_v1", {
        p_token: tokenHash(auth.token),
        p_request: key,
        p_subscription: body.subscriptionId,
        p_expected_version: body.expectedVersion,
        p_payload: {
          locationId: body.locationId,
          approvedCaller,
        },
      })
      if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
      if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
      if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
      if (result?.reason === "caller_is_assigned") {
        return reply("The authorised caller cannot be the dedicated managed number.", 400)
      }
      if (result?.status === "denied") {
        return routingDenyReply(result, "This subscription is not ready for a managed routing test. Live answering stays off.")
      }
      if (result?.status !== "ok") return reply("The managed routing test could not be opened. Nothing was placed.", 400)
      return NextResponse.json({
        message: "A 30-minute managed routing test is open. Call the dedicated number from the authorised caller. This does not consume customer routing minutes, mark the test passed, or turn live answering on.",
        status: "ready",
        sessionId: result.sessionId,
        expiresAt: result.expiresAt,
        allocatedE164: result.allocatedE164,
        destinationMobileE164: result.destinationMobileE164,
        approvedCallerE164: result.approvedCallerE164,
      }, { headers: privateResponseHeaders })
    } catch {
      return reply("Managed routing tests are unavailable until the source-only migration is applied.", 503)
    }
  }
  try {
    const result = await backend().rpc<Record<string, unknown>>("telloya_managed_number_setup_command_v1", {
      p_token: tokenHash(auth.token),
      p_request: key,
      p_subscription: body.subscriptionId,
      p_expected_version: body.expectedVersion,
      p_payload: {
        preferredDiallingArea: typeof body.preferredDiallingArea === "string" ? body.preferredDiallingArea : "",
        destinationMobileE164: typeof body.destinationMobileE164 === "string" ? body.destinationMobileE164 : null,
        assignedNumberE164: typeof body.assignedNumberE164 === "string" ? body.assignedNumberE164 : null,
        providerAllocationRef: typeof body.providerAllocationRef === "string" ? body.providerAllocationRef : "",
        configurationStatus: body.configurationStatus === "configured" ? "configured" : "pending",
        testResult: body.testResult === "passed" || body.testResult === "failed" ? body.testResult : "pending",
      },
    })
    if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
    if (result?.status === "reauth_required") return reply(ADMIN_RECENT_SIGN_IN_MESSAGE, 403)
    if (result?.status === "conflict") return reply("This managed number record has changed. Reload the customer before trying again.", 409)
    if (result?.status === "denied" && result.reason === "verification_incomplete") {
      return reply("A passed managed routing test needs a configured assigned number and destination mobile. Do not record a forwarding test.", 403)
    }
    if (result?.status === "denied") return reply("This subscription is not a Managed Business Number agreement.", 403)
    if (result?.status !== "success") return reply("Check the managed number details and try again.", 400)
    return NextResponse.json({
      message: "The managed number record was saved. The service is not live.",
      recordVersion: result.recordVersion,
      status: "ready",
    }, { headers: privateResponseHeaders })
  } catch {
    return reply("Managed number setup is unavailable until the source-only migration is applied.", 503)
  }
}
