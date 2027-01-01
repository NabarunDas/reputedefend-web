import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { telloyaProviderLane } from "@/lib/portal/telloya/lane"
import { isUuid } from "@/lib/uuid"

const SELECTOR = /^te-[0-9a-f]{64}$/

function reply(message: string, http = 401) {
  return NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })
}

export async function POST(request: NextRequest) {
  if (!portalAvailable() || !telloyaWorkspaceEnabled()) return reply("Enquiry follow-up is not available right now.", 403)
  if (!customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)) {
    return reply("This request could not be verified.", 403)
  }
  const environment = telloyaProviderLane()
  if (!environment) return reply("Enquiry follow-up is not available right now.", 403)
  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply("Sign in again to continue.")
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Please check the form and try again.", 400)
  }
  const note = typeof body.note === "string" ? body.note.trim() : ""
  if (typeof body.selector !== "string" || !SELECTOR.test(body.selector)) return reply("Please check the form and try again.", 400)
  if (body.status !== "reviewed" && body.status !== "resolved") return reply("Please check the form and try again.", 400)
  if (note.length > 500) return reply("The note is too long.", 400)
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_telloya_enquiry_review_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_environment: environment,
      p_payload: { selector: body.selector, status: body.status, note },
    })
    if (row == null) return reply("Sign in again to continue.")
    if (row.status === "ok") {
      if (row.reviewStatus !== "reviewed" && row.reviewStatus !== "resolved") {
        return reply("We couldn’t save that just now. Please try again shortly.", 503)
      }
      return NextResponse.json({
        message: row.reviewStatus === "resolved"
          ? "Marked resolved. This does not book a visit."
          : "Marked reviewed. This does not book a visit.",
        reviewStatus: row.reviewStatus,
      }, { headers: privateResponseHeaders })
    }
    if (row.status === "conflict") return reply("This follow-up has changed. Refresh the page and try again.", 409)
    if (row.status === "invalid") return reply("Please check the form and try again.", 400)
    if (row.status === "denied" || row.status === "unauthorized") return reply("This enquiry is not available for your account.", 403)
    return reply("We couldn’t save that just now. Please try again shortly.", 503)
  } catch {
    return reply("We couldn’t save that just now. Please try again shortly.", 503)
  }
}
