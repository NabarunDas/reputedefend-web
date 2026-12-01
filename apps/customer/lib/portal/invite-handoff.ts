import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import {
  clearInviteHandoffOnResponse,
  readInviteHandoffFromRequest,
  resolveInviteOfferReturnPath,
} from "@/lib/portal/invite-return"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { portalSessionFromToken } from "@/lib/portal/session"

function redirect(request: NextRequest, pathname: string) {
  const destination = request.nextUrl.clone()
  destination.pathname = pathname
  destination.search = ""
  const response = NextResponse.redirect(destination, 303)
  for (const [key, value] of Object.entries(privateResponseHeaders)) response.headers.set(key, value)
  return response
}

/**
 * Consumes the invitation handoff cookie on a Route Handler response and
 * redirects to the exact eligible offer path when the just-completed invitation
 * plus the authenticated session resolve exactly one authorized offer.
 * Otherwise falls back to My Products. Cookie mutation never runs in a Server Component.
 */
export async function continueInviteHandoff(request: NextRequest) {
  if (!portalAvailable() || !productsHubEnabled()) {
    return clearInviteHandoffOnResponse(redirect(request, "/"))
  }
  const invitationHash = readInviteHandoffFromRequest(request)
  const token = request.cookies.get(portalSessionCookieName())?.value
  const session = await portalSessionFromToken(token)
  if (!session) {
    return clearInviteHandoffOnResponse(redirect(request, "/login"))
  }
  const response = redirect(
    request,
    invitationHash ? (await resolveInviteOfferReturnPath()) ?? "/portal/products" : "/portal/products",
  )
  return clearInviteHandoffOnResponse(response)
}
