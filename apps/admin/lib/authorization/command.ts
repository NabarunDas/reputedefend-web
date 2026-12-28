import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { backend, newToken, tokenHash, validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { adminCommandOriginError } from "../auth/command-origin"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import { authorizationArgs, managerArgs, type ManagerVerifyArgs } from "./validation"
import {
  clientCaseRefMatchesTarget,
  currentManagedJourneyEnvironment,
  isSimulatedEvidence,
  managedJourneySimulationGate,
  operationalDevIsolatedGate,
  recordCaseScopedSimulation,
  SIMULATED_STATUS,
  SIMULATION_CONTROL,
  simulatedManagerEvidence,
  simulatedVerifyMessage,
  simulationTargetMatchesFixture,
  type SimulationTarget,
} from "../dev-qa/managed-journey"
import { meadowWordingForbidden, unapprovedDraftWording, issuableTemplate, isDevIsolatedTemplateRequest, renderOperationalTemplate, agreementUsesIsolatedOperationalWording } from "./operational-templates"
import { loadOperationalIsolatedDecision } from "../dev-qa/operational-isolated"
import { draftAuthorizationRequest, authorizationRequestKindFromAgreement } from "../communications/authorization-request-draft"
import type { CaseDetail } from "../cases/model"
import { authorizationOperations, managerOperations, LOST_LINK_NOTE, type AuthorizationOperation, type ManagerOperation, type CaseAuthorization } from "./model"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

async function readJson(request: NextRequest, limit = 65536): Promise<{ body: unknown } | NextResponse> {
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = "", size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) { await reader.cancel(); return reply("That request is too large.", 413) }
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
    case "reauth_required": return 403
    default: return 503
  }
}

function commandMessage(status: string | undefined): string {
  if (status === "unauthorized") return "Your session has ended. Please sign in again."
  if (status === "conflict") return "That record is not available. Reload the case before trying again."
  if (status === "denied") return "That action is not allowed until the required authority checks are current."
  if (status === "invalid") return "Check the fields before saving."
  if (status === "reauth_required") return ADMIN_RECENT_SIGN_IN_MESSAGE
  return "The authorisation record could not be updated."
}

function issuesCustomerLink(operation: AuthorizationOperation) {
  return operation === "create_agreement_action" || operation === "create_revocation_action" || operation === "create_case_access_action"
}

function actionLink(origin: string, id: string, secret: string) {
  return `${origin}/action/${id}#t=${secret}`
}

export async function authorizationCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(request.headers.get("origin"), request.nextUrl.origin, config, "Reload this page and try again.")
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  try {
    const parsed = await readJson(request)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.body
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as { operation?: unknown }).operation !== "string"
      || !authorizationOperations.includes((body as { operation: AuthorizationOperation }).operation)) {
      return reply("Check the fields before saving.", 400)
    }
    const operation = (body as { operation: AuthorizationOperation }).operation
    const args = authorizationArgs(operation, body)
    if (!args) return reply("Check the fields before saving.", 400)
    const customerOrigin = issuesCustomerLink(operation) ? config.customerOrigin : null
    if (issuesCustomerLink(operation) && !customerOrigin) return reply("The workspace is unavailable. Please try again shortly.", 503)
    let issuedTitle = "title" in args ? args.title : ""
    let issuedBody = "bodyText" in args ? args.bodyText : ""
    let issuedScope = "scopeText" in args ? args.scopeText : ""
    if (operation === "create_agreement_action" && "bodyText" in args) {
      if (!args.templateId || !args.templateVersion) {
        return reply("Approved template identity and version are required.", 403)
      }
      const loadedCase = await backend().rpc<CaseAuthorization | { missing: true } | null>("admin_case_authorization_v1", {
        p_token: tokenHash(token),
        p_case: args.caseId,
      })
      if (loadedCase == null) return reply("Please sign in again.", 401)
      if ("missing" in loadedCase) return reply("The case could not be confirmed.", 403)
      const wantsIsolated = isDevIsolatedTemplateRequest(args.templateId, args.templateVersion, args.kind)
      let allowDevIsolated = false
      if (wantsIsolated && operationalDevIsolatedGate(currentManagedJourneyEnvironment(loadedCase.reference)).allowed) {
        const isolatedDecision = await loadOperationalIsolatedDecision({
          rpc: backend(),
          tokenHash: tokenHash(token),
          caseId: args.caseId,
          authorization: loadedCase,
        })
        allowDevIsolated = isolatedDecision.allowed
      }
      const template = issuableTemplate(args.templateId, args.templateVersion, args.kind, allowDevIsolated)
      if (!template) {
        return reply("That template is not an approved operative version and cannot be issued.", 403)
      }
      const detail = await backend().rpc<CaseDetail | { missing: true } | null>("admin_case_detail_v1", {
        p_token: tokenHash(token),
        p_id: args.caseId,
        p_before: null,
      })
      if (detail == null) return reply("Please sign in again.", 401)
      if (!detail || "missing" in detail) return reply("The case could not be confirmed.", 403)
      const rendered = renderOperationalTemplate(template, {
        caseRef: loadedCase.reference,
        businessName: detail.business,
        locationName: null,
      })
      const wording = `${rendered.title}\n${rendered.body}\n${rendered.scope}`
      if (unapprovedDraftWording(wording) || meadowWordingForbidden(wording)) {
        return reply("Draft templates are for owner review only and cannot be issued as customer acceptance actions.", 403)
      }
      issuedTitle = rendered.title
      issuedBody = rendered.body
      issuedScope = rendered.scope
    }
    const secret = issuesCustomerLink(operation) ? newToken() : ""
    const payload = operation === "create_agreement_action" && "bodyText" in args ? {
      kind: args.kind, title: issuedTitle, bodyText: issuedBody, scopeText: issuedScope, expiresAt: args.expiresAt, secretHash: tokenHash(secret),
    } : operation === "revoke_action" && "actionId" in args && "reason" in args && !("authorizationId" in args) ? {
      actionId: args.actionId, reason: args.reason, confirmed: true,
    } : operation === "create_revocation_action" && "authorizationId" in args && "expiresAt" in args ? {
      authorizationId: args.authorizationId, expiresAt: args.expiresAt, secretHash: tokenHash(secret),
    } : operation === "create_case_access_action" && "expiresAt" in args && !("authorizationId" in args) && !("bodyText" in args) ? {
      expiresAt: args.expiresAt, secretHash: tokenHash(secret),
    } : "authorizationId" in args && "recordVersion" in args ? {
      authorizationId: args.authorizationId, reason: args.reason, confirmed: true, recordVersion: args.recordVersion,
    } : {}
    const result = await backend().rpc<{
      status: string; id?: string; replay?: boolean; expiresAt?: string; agreementVersionId?: string
      versionNumber?: number; actionStatus?: string; authorizationStatus?: string; recordVersion?: number
    }>("admin_authorization_command_v1", {
      p_token: tokenHash(token), p_request: key, p_case: args.caseId, p_operation: operation, p_data: payload,
    })
    if (result.status !== "success") return reply(commandMessage(result.status), mapStatus(result.status))
    const issued = issuesCustomerLink(operation) && result.replay !== true && result.id && customerOrigin
    const extra: Record<string, unknown> = issued
      ? { id: result.id, actionUrl: actionLink(customerOrigin!, result.id!, secret), expiresAt: result.expiresAt, versionNumber: result.versionNumber }
      : { id: result.id, actionStatus: result.actionStatus, authorizationStatus: result.authorizationStatus, recordVersion: result.recordVersion }
    if (issued && operation === "create_agreement_action" && "kind" in args && result.id && result.expiresAt) {
      const kind = authorizationRequestKindFromAgreement(args.kind)
      const loadedCase = await backend().rpc<CaseAuthorization | { missing: true } | null>("admin_case_authorization_v1", {
        p_token: tokenHash(token),
        p_case: args.caseId,
      })
      const detail = await backend().rpc<CaseDetail | { missing: true } | null>("admin_case_detail_v1", {
        p_token: tokenHash(token),
        p_id: args.caseId,
        p_before: null,
      })
      if (kind && loadedCase && !("missing" in loadedCase) && detail && !("missing" in detail)) {
        const issuedVersion = result.agreementVersionId
          ? loadedCase.agreements.find(item => item.id === result.agreementVersionId)
          : null
        const drafted = await draftAuthorizationRequest({
          rpc: backend(),
          tokenHash: tokenHash(token),
          requestId: crypto.randomUUID(),
          caseId: args.caseId,
          actionId: result.id,
          kind,
          caseRef: loadedCase.reference,
          businessName: detail.business,
          origin: customerOrigin!,
          expiresAt: result.expiresAt,
          isolated: agreementUsesIsolatedOperationalWording(issuedVersion),
        })
        if (drafted?.status === "success" && drafted.id) extra.communicationId = drafted.id
      }
    }
    return reply(
      issued
        ? extra.communicationId
          ? `The secure customer action is ready and the authorization request is drafted for review. ${LOST_LINK_NOTE}`
          : `The secure customer action is ready. ${LOST_LINK_NOTE}`
        : issuesCustomerLink(operation)
          ? "This action was already created. The secret cannot be shown again. Revoke it and create a new action if the link was lost."
        : "The authorisation record has been updated. This does not change the case stage or take payment.",
      200,
      extra,
    )
  } catch {
    return reply("We couldn’t confirm the change. Reload the case before trying again.", 503)
  }
}

export async function managerAccessCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(request.headers.get("origin"), request.nextUrl.origin, config, "Reload this page and try again.")
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  try {
    const parsed = await readJson(request, 4096)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.body
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as { operation?: unknown }).operation !== "string"
      || !managerOperations.includes((body as { operation: ManagerOperation }).operation)) {
      return reply("Check the fields before saving.", 400)
    }
    const operation = (body as { operation: ManagerOperation }).operation
    const args = managerArgs(operation, body)
    if (!args) return reply("Check the fields before saving.", 400)
    const evidence = operation === "verify" && "evidence" in args ? args.evidence : ""
    if (operation === "verify" && "simulated" in args && args.simulated === true) {
      return simulatedManagerAccess(token as string, args)
    }
    if (operation === "verify" && isSimulatedEvidence(evidence)) {
      return reply("Simulated evidence cannot be recorded as genuine Google verification.", 403)
    }
    const payload = operation === "verify" && "accessLevel" in args
      ? { accessLevel: args.accessLevel, evidence, confirmed: true, recordVersion: args.recordVersion }
      : { reason: "reason" in args ? args.reason : "", confirmed: true, recordVersion: args.recordVersion }
    const result = await backend().rpc<{ status: string; id?: string; managerStatus?: string; recordVersion?: number }>("admin_manager_access_command_v1", {
      p_token: tokenHash(token), p_request: key, p_case: args.caseId, p_operation: operation, p_data: payload,
    })
    if (result.status !== "success") return reply(commandMessage(result.status), mapStatus(result.status))
    return reply(
      operation === "verify"
        ? "Google Manager access is recorded as verified. This is not customer permission, payment or a workflow transition."
        : "Google Manager access has been revoked. Managed readiness now requires a new verification.",
      200,
      { id: result.id, managerStatus: result.managerStatus, recordVersion: result.recordVersion, simulated: false },
    )
  } catch {
    return reply("We couldn’t confirm the change. Reload the case before trying again.", 503)
  }
}

function targetFromAuthorization(row: CaseAuthorization): SimulationTarget {
  return {
    caseId: row.caseId,
    reference: row.reference,
    customerId: row.customerId,
    businessId: row.businessId,
    locationId: row.locationId,
    track: row.track,
  }
}

async function simulatedManagerAccess(token: string, args: ManagerVerifyArgs) {
  const loaded = await backend().rpc<CaseAuthorization | { missing: true } | null>("admin_case_authorization_v1", {
    p_token: tokenHash(token),
    p_case: args.caseId,
  })
  if (loaded == null) return reply("Please sign in again.", 401)
  if ("missing" in loaded) return reply("The case could not be confirmed.", 403)
  const target = targetFromAuthorization(loaded)
  if (target.caseId !== args.caseId) return reply("The requested fixture does not match the case being updated.", 403)
  const identity = clientCaseRefMatchesTarget(args.caseRef, target)
  if (!identity.allowed) return reply(identity.reason, 403)
  const fixture = simulationTargetMatchesFixture(target)
  if (!fixture.allowed) return reply(fixture.reason, 403)
  const gate = managedJourneySimulationGate(currentManagedJourneyEnvironment(target.reference))
  if (!gate.allowed) return reply(gate.reason, 403)
  const labelled = simulatedManagerEvidence(args.evidence)
  if (!labelled) return reply("Check the fields before saving.", 400)
  recordCaseScopedSimulation({
    caseId: target.caseId,
    reference: target.reference,
    customerId: target.customerId,
    businessId: target.businessId,
    locationId: target.locationId,
    note: labelled,
    recordedAt: new Date().toISOString(),
    provenance: SIMULATION_CONTROL,
  })
  return reply(simulatedVerifyMessage(), 200, {
    id: target.caseId,
    managerStatus: SIMULATED_STATUS,
    recordVersion: args.recordVersion,
    simulated: true,
    provenance: SIMULATION_CONTROL,
  })
}
