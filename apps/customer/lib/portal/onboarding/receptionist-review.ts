import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"

export { receptionistReviewState } from "./receptionist-review-copy"

export type ReceptionistFaq = { question: string; answer: string }

export type ReceptionistSnapshot = {
  greeting: string | null
  voice: string | null
  recordedVoice: string | null
  personality: string | null
  language: string | null
  accent: string | null
  hours: string | null
  hoursNote: string | null
  outOfHours: string | null
  callerFields: string[]
  services: string[]
  faqs: ReceptionistFaq[]
  handling: string | null
  callback: string | null
  urgent: string | null
  notifications: string | null
  missing: string[]
  complete: boolean
}

export type ReceptionistReviewLocation = {
  locationId: string
  locationName: string
  configurationVersion: number
  internalQa: "passed" | "needed"
  demonstrationStatus: "not_arranged" | "arranged" | "completed" | "approval_requested"
  arrangedFor: string | null
  acceptanceStatus: "awaiting" | "accepted" | "changes_requested"
  acceptanceComment: string | null
  provisionState: string | null
  snapshotAttestationId: string | null
  approvalCycleSeq: number | null
  receptionistName: string | null
  snapshot: ReceptionistSnapshot | null
}

export type ReceptionistConnectionMethod = "existing_forwarding" | "managed_business_number" | "unknown"

export type ReceptionistReview =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | {
      status: "ready"
      reference: string
      businessName: string
      product: string
      locations: ReceptionistReviewLocation[]
      connectionMethod: ReceptionistConnectionMethod
    }

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Receptionist review is not available right now."

function reply(message: string, http = 401) {
  return NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })
}

function snapshotText(value: unknown, max: number) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max) return null
  return trimmed
}

function textList(value: unknown, max: number) {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    const text = snapshotText(item, max)
    return text ? [text] : []
  }).slice(0, 12)
}

function faqList(value: unknown): ReceptionistFaq[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    if (!item || typeof item !== "object") return []
    const row = item as Record<string, unknown>
    const question = snapshotText(row.question, 200)
    const answer = snapshotText(row.answer, 400)
    return question && answer ? [{ question, answer }] : []
  }).slice(0, 12)
}

function parseSnapshot(value: unknown): ReceptionistSnapshot | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  const missing = Array.isArray(row.missing)
    ? row.missing.filter((item): item is string => typeof item === "string").slice(0, 20)
    : []
  return {
    greeting: snapshotText(row.greeting, 500),
    voice: snapshotText(row.voice, 40),
    recordedVoice: snapshotText(row.recordedVoice, 80),
    personality: snapshotText(row.personality, 80),
    language: snapshotText(row.language, 40),
    accent: snapshotText(row.accent, 80),
    hours: snapshotText(row.hours, 500),
    hoursNote: snapshotText(row.hoursNote, 500),
    outOfHours: snapshotText(row.outOfHours, 500),
    callerFields: textList(row.callerFields, 80),
    services: textList(row.services, 80),
    faqs: faqList(row.faqs),
    handling: snapshotText(row.handling, 800),
    callback: snapshotText(row.callback, 500),
    urgent: snapshotText(row.urgent, 500),
    notifications: snapshotText(row.notifications, 200),
    missing,
    complete: row.complete === true && missing.length === 0,
  }
}

function parseLocation(value: unknown): ReceptionistReviewLocation | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.locationId !== "string" || typeof row.locationName !== "string") return null
  if (typeof row.configurationVersion !== "number") return null
  if (row.internalQa !== "passed" && row.internalQa !== "needed") return null
  if (row.demonstrationStatus !== "not_arranged" && row.demonstrationStatus !== "arranged" && row.demonstrationStatus !== "completed" && row.demonstrationStatus !== "approval_requested") return null
  if (row.acceptanceStatus !== "awaiting" && row.acceptanceStatus !== "accepted" && row.acceptanceStatus !== "changes_requested") return null
  return {
    locationId: row.locationId,
    locationName: row.locationName,
    configurationVersion: row.configurationVersion,
    internalQa: row.internalQa,
    demonstrationStatus: row.demonstrationStatus,
    arrangedFor: typeof row.arrangedFor === "string" ? row.arrangedFor : null,
    acceptanceStatus: row.acceptanceStatus,
    acceptanceComment: typeof row.acceptanceComment === "string" ? row.acceptanceComment : null,
    provisionState: typeof row.provisionState === "string" && row.provisionState.trim() ? row.provisionState : null,
    snapshotAttestationId: typeof row.snapshotAttestationId === "string" && /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(row.snapshotAttestationId)
      ? row.snapshotAttestationId
      : null,
    approvalCycleSeq: typeof row.approvalCycleSeq === "number" && Number.isInteger(row.approvalCycleSeq) && row.approvalCycleSeq > 0
      ? row.approvalCycleSeq
      : typeof row.approvalCycleSeq === "string" && /^[1-9][0-9]*$/.test(row.approvalCycleSeq)
        ? Number(row.approvalCycleSeq)
        : null,
    receptionistName: typeof row.receptionistName === "string" && row.receptionistName.trim() ? row.receptionistName.trim() : null,
    snapshot: parseSnapshot(row.snapshot),
  }
}

export async function loadReceptionistReview(reference: string): Promise<ReceptionistReview> {
  if (!commercialSetupHandoverReadEnabled() || !OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_receptionist_review_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    if (row == null) return { status: "unauthenticated" }
    if (row.status !== "ready" || !Array.isArray(row.locations)) return { status: "unavailable" }
    const locations = row.locations.map(parseLocation)
    if (locations.some(location => location == null)) return { status: "unavailable" }
    const connectionMethod = row.connectionMethod === "managed_business_number"
      || row.connectionMethod === "existing_forwarding"
      || row.connectionMethod === "unknown"
      ? row.connectionMethod
      : "unknown"
    return {
      status: "ready",
      reference,
      businessName: typeof row.businessName === "string" ? row.businessName : "Your business",
      product: typeof row.product === "string" ? row.product : "Telloya",
      locations: locations as ReceptionistReviewLocation[],
      connectionMethod,
    }
  } catch {
    return { status: "unavailable" }
  }
}

export async function receptionistDecision(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (!customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)) return reply("This request could not be verified.", 403)
  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Please check the form and try again.", 400)
  }
  if (typeof body.reference !== "string" || !OFFER_REF.test(body.reference) || !isUuid(body.locationId)) return reply("Please check the form and try again.", 400)
  if (body.decision !== "accepted" && body.decision !== "changes_requested") return reply("Please check the form and try again.", 400)
  if (typeof body.configurationVersion !== "number") return reply("Please check the form and try again.", 400)
  if (!isUuid(body.snapshotAttestationId)) return reply("Please check the form and try again.", 400)
  if (typeof body.approvalCycleSeq !== "number" || !Number.isInteger(body.approvalCycleSeq) || body.approvalCycleSeq < 1) {
    return reply("Please check the form and try again.", 400)
  }
  if (body.comment !== undefined && typeof body.comment !== "string") return reply("Please check the form and try again.", 400)
  const comment = typeof body.comment === "string" ? body.comment.trim() : ""
  if (body.decision === "changes_requested" && comment.length < 12) return reply("Please describe the changes you want.", 400)
  if (comment.length > 2000) return reply("Please check the form and try again.", 400)
  const payload: Record<string, unknown> = {
    reference: body.reference,
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
    snapshotAttestationId: body.snapshotAttestationId,
    approvalCycleSeq: body.approvalCycleSeq,
    decision: body.decision,
  }
  if (comment) payload.comment = comment
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_receptionist_decision_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_payload: payload,
    })
    if (row == null) return reply(SIGN_IN)
    if (row.status === "ok" && row.decision === "accepted") {
      return NextResponse.json({ message: "Thank you. Your approval is recorded for this receptionist. It is not answering live calls yet." }, { headers: privateResponseHeaders })
    }
    if (row.status === "ok" && row.decision === "changes_requested") {
      return NextResponse.json({ message: "Your feedback is with the setup team. This receptionist stays as it is until a revised version is ready for you to review." }, { headers: privateResponseHeaders })
    }
    if (row.status === "conflict") return reply("This review has changed. Refresh the page and try again.", 409)
    if (row.status === "forbidden" || row.status === "denied" || row.status === "unavailable") return reply("This receptionist review is not available.", 403)
    if (row.status === "invalid") return reply("Please check the form and try again.", 400)
    return reply("We couldn't save that just now. Please try again shortly.", 503)
  } catch {
    return reply("We couldn't save that just now. Please try again shortly.", 503)
  }
}
