import "server-only"
import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { commercialOfferReadEnabled, onboardingStatusReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadOnboardingStatus } from "@/lib/portal/onboarding/load"
import { portalCookieOptions, portalInviteHandoffCookieName } from "@/lib/portal/config"

const OFFER_REF = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const INVITATION_HASH = /^[a-f0-9]{64}$/

/**
 * After invited OTP succeeds, the handoff cookie stores the just-consumed
 * invitation hash. Only that short-lived marker may attempt a single eligible
 * Telloya/Complete offer return. The offer path is chosen only from the
 * session-scoped onboarding read — never from the client — and only when
 * exactly one eligible offer exists for this authenticated session.
 */
export function inviteHandoffInvitationHash(value: string | undefined): string | null {
  if (!value || !INVITATION_HASH.test(value)) return null
  return value
}

/** Read-only check for Server Components. Must not mutate cookies. */
export async function hasInviteHandoffCookie(): Promise<boolean> {
  const jar = await cookies()
  return inviteHandoffInvitationHash(jar.get(portalInviteHandoffCookieName())?.value) !== null
}

export function readInviteHandoffFromRequest(request: NextRequest): string | null {
  return inviteHandoffInvitationHash(request.cookies.get(portalInviteHandoffCookieName())?.value)
}

export function clearInviteHandoffOnResponse(response: NextResponse): NextResponse {
  response.cookies.set(portalInviteHandoffCookieName(), "", { ...portalCookieOptions(), maxAge: 0 })
  return response
}

/**
 * Exactly one eligible Telloya/Complete offer with a concrete offerRef may be
 * returned. Multiple offers, missing flags, or failed reads fall back to My Products.
 */
export async function resolveInviteOfferReturnPath(): Promise<string | null> {
  if (!commercialOfferReadEnabled() || !onboardingStatusReadEnabled()) return null
  const onboarding = await loadOnboardingStatus()
  if (onboarding.status !== "ready") return null
  const eligible = onboarding.requests.filter(request => (
    request.offerState === "eligible"
    && typeof request.offerRef === "string"
    && OFFER_REF.test(request.offerRef)
    && (request.product === "Telloya" || request.product === "Complete")
  ))
  if (eligible.length !== 1) return null
  return `/portal/onboarding/offer/${eligible[0].offerRef}`
}
