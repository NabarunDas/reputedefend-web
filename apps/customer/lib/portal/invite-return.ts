import "server-only"
import { cookies } from "next/headers"
import { commercialOfferReadEnabled, onboardingStatusReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadOnboardingStatus } from "@/lib/portal/onboarding/load"
import { portalCookieOptions, portalInviteHandoffCookieName } from "@/lib/portal/config"

const OFFER_REF = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/

/**
 * After invited OTP succeeds, a short-lived server cookie marks that this
 * session may take a single eligible Telloya offer return. The offer path is
 * chosen only from the session-scoped onboarding read — never from the client.
 */
export async function consumeInviteHandoffCookie(): Promise<boolean> {
  const jar = await cookies()
  const handoff = jar.get(portalInviteHandoffCookieName())
  if (handoff?.value !== "1") return false
  jar.set(portalInviteHandoffCookieName(), "", { ...portalCookieOptions(), maxAge: 0 })
  return true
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
