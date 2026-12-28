import "server-only"
import {
  authorizationExpiresLabel,
  authorizationPortalUrl,
  renderAuthorizationRequest,
  type AuthorizationRequestKind,
} from "../../../../lib/email/authorization-request"
import { confirmedReplyMailbox } from "./brand-email"
import { mailFromAddress } from "./mail"

export type DraftAuthorizationResult = {
  status: string
  id?: string
  version?: number
  lifecycle?: string
  replay?: boolean
  reason?: string
}

export function authorizationRequestKindFromAgreement(kind: string): AuthorizationRequestKind | null {
  if (kind === "SERVICE_AGREEMENT" || kind === "CASE_MANAGEMENT_PERMISSION") return kind
  return null
}

export function renderIssuedAuthorizationRequest(input: {
  kind: AuthorizationRequestKind
  caseRef: string
  businessName: string
  locationName?: string | null
  origin: string
  expiresAt: string
  isolated?: boolean
}): { subject: string; html: string; text: string; portalUrl: string } | null {
  const replyTo = confirmedReplyMailbox()
  const expiresLabel = authorizationExpiresLabel(input.expiresAt)
  const portalUrl = authorizationPortalUrl(input.origin, input.caseRef)
  if (!replyTo || !expiresLabel || !portalUrl) return null
  const rendered = renderAuthorizationRequest({
    kind: input.kind,
    caseRef: input.caseRef,
    businessName: input.businessName,
    locationName: input.locationName,
    portalUrl,
    replyTo,
    expiresLabel,
    isolated: input.isolated === true,
  })
  if (!rendered) return null
  return { ...rendered, portalUrl }
}

export async function draftAuthorizationRequest(input: {
  rpc: { rpc<T>(name: string, args: Record<string, unknown>): Promise<T> }
  tokenHash: string
  requestId: string
  caseId: string
  actionId: string
  kind: AuthorizationRequestKind
  caseRef: string
  businessName: string
  locationName?: string | null
  origin: string
  expiresAt: string
  isolated?: boolean
}): Promise<DraftAuthorizationResult | null> {
  const rendered = renderIssuedAuthorizationRequest({
    kind: input.kind,
    caseRef: input.caseRef,
    businessName: input.businessName,
    locationName: input.locationName,
    origin: input.origin,
    expiresAt: input.expiresAt,
    isolated: input.isolated === true,
  })
  if (!rendered) return null
  return input.rpc.rpc<DraftAuthorizationResult>("admin_draft_authorization_request_v1", {
    p_token: input.tokenHash,
    p_request: input.requestId,
    p_payload: {
      caseId: input.caseId,
      actionId: input.actionId,
      kind: input.kind,
      customerOrigin: input.origin,
      subject: rendered.subject,
      bodyText: rendered.text,
      bodyHtml: rendered.html,
      fromAddress: mailFromAddress(),
      replyTo: confirmedReplyMailbox(),
    },
  })
}
