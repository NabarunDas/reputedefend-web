/**
 * Server-validated destination after authentication.
 *
 * The client may only follow `/portal` or one offer path whose selector
 * matches the issued public reference. Anything else falls back to `/portal`.
 * Invitation continue is bound to the redeemed invitation's onboarding
 * request. Returning-customer continue is bound to a proxy-set offer
 * reference, then re-checked against that customer's eligible offers.
 */
import { OFFER_REF } from "./onboarding/offer-types"
import type { OnboardingRequestView } from "./onboarding/types"
import { telloyaJourneyHref } from "./product-context"

export const INVITED_CONTINUE_PORTAL = "/portal"

const OFFER_CONTINUE = /^\/portal\/onboarding\/offer\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\?product=telloya)?$/

export function invitedContinuePath(value: unknown): string {
  if (typeof value !== "string") return INVITED_CONTINUE_PORTAL
  if (value === INVITED_CONTINUE_PORTAL) return value
  const match = OFFER_CONTINUE.exec(value)
  if (!match || !OFFER_REF.test(match[1])) return INVITED_CONTINUE_PORTAL
  return value
}

export function offerContinueRefFromPath(pathname: string): string | null {
  const match = OFFER_CONTINUE.exec(pathname)
  if (!match || !OFFER_REF.test(match[1])) return null
  return match[1]
}

export function offerContinuePathFromRef(value: unknown, product?: string | null): string {
  if (typeof value !== "string" || !OFFER_REF.test(value)) return INVITED_CONTINUE_PORTAL
  const path = `/portal/onboarding/offer/${value}`
  return product === "Telloya" ? telloyaJourneyHref(path) : path
}

/** The eligible offer for one known public reference, not whichever single offer exists. */
export function invitedContinueFromInvitation(
  requests: readonly OnboardingRequestView[],
  offerRef: string | null,
): string {
  if (!offerRef || !OFFER_REF.test(offerRef)) return INVITED_CONTINUE_PORTAL
  const match = requests.find(request =>
    request.offerState === "eligible"
    && request.offerRef === offerRef
  )
  if (!match?.offerRef) return INVITED_CONTINUE_PORTAL
  return offerContinuePathFromRef(match.offerRef, match.product)
}
