import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import type { SetupReceptionistReviewInput } from "./setup-centre"

export type ReceptionistSnapshot = {
  greeting: string
  voice: string
  language: string
  accent: string
  hoursNote: string
  outOfHours: string
  callback: string
  urgent: string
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
  receptionistName: string | null
  snapshot: ReceptionistSnapshot | null
}

export type ReceptionistReview =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | {
      status: "ready"
      reference: string
      businessName: string
      product: string
      locations: ReceptionistReviewLocation[]
    }

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Receptionist review is not available right now."

function reply(message: string, http = 401) {
  return NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })
}

export function receptionistReviewState(locations: readonly ReceptionistReviewLocation[]): SetupReceptionistReviewInput["state"] {
  if (locations.some(location => location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "approval_requested")) return "approval_requested"
  if (locations.some(location => location.acceptanceStatus === "changes_requested")) return "changes_requested"
  if (locations.length > 0 && locations.every(location => location.acceptanceStatus === "accepted")) return "accepted"
  if (locations.some(location => location.internalQa === "passed")) return "preparing"
  return "none"
}

function snapshotText(value: unknown, max: number) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max) return null
  return trimmed
}

function parseSnapshot(value: unknown): ReceptionistSnapshot | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  const greeting = snapshotText(row.greeting, 500)
  const voice = snapshotText(row.voice, 40)
  const language = snapshotText(row.language, 40)
  const accent = snapshotText(row.accent, 80)
  const hoursNote = snapshotText(row.hoursNote, 500)
  const outOfHours = snapshotText(row.outOfHours, 500)
  const callback = snapshotText(row.callback, 500)
  const urgent = snapshotText(row.urgent, 500)
  if (!greeting || !voice || !language || !accent || !hoursNote || !outOfHours || !callback || !urgent) return null
  return { greeting, voice, language, accent, hoursNote, outOfHours, callback, urgent }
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
    return {
      status: "ready",
      reference,
      businessName: typeof row.businessName === "string" ? row.businessName : "Your business",
      product: typeof row.product === "string" ? row.product : "Telloya",
      locations: locations as ReceptionistReviewLocation[],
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
  if (body.comment !== undefined && typeof body.comment !== "string") return reply("Please check the form and try again.", 400)
  const comment = typeof body.comment === "string" ? body.comment.trim() : ""
  if (body.decision === "changes_requested" && comment.length < 12) return reply("Please describe the changes you want.", 400)
  if (comment.length > 2000) return reply("Please check the form and try again.", 400)
  const payload: Record<string, unknown> = {
    reference: body.reference,
    locationId: body.locationId,
    configurationVersion: body.configurationVersion,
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
