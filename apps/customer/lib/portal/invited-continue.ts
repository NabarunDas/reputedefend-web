/**
 * Server-validated destination after invitation authentication.
 *
 * The client may only follow `/portal` or one offer path whose selector
 * matches the issued public reference. Anything else falls back to `/portal`.
 * This is not a redirect parameter from the invitation token or query string.
 */
import { OFFER_REF } from "./onboarding/offer-types"
import type { OnboardingRequestView } from "./onboarding/types"

export const INVITED_CONTINUE_PORTAL = "/portal"

const OFFER_CONTINUE = /^\/portal\/onboarding\/offer\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})$/

export function invitedContinuePath(value: unknown): string {
  if (typeof value !== "string") return INVITED_CONTINUE_PORTAL
  if (value === INVITED_CONTINUE_PORTAL) return value
  const match = OFFER_CONTINUE.exec(value)
  if (!match || !OFFER_REF.test(match[1])) return INVITED_CONTINUE_PORTAL
  return value
}

export function invitedContinueFromRequests(requests: readonly OnboardingRequestView[]): string {
  const eligible = requests.filter(request =>
    request.offerState === "eligible"
    && request.offerRef
    && OFFER_REF.test(request.offerRef)
  )
  if (eligible.length !== 1 || !eligible[0].offerRef) return INVITED_CONTINUE_PORTAL
  return `/portal/onboarding/offer/${eligible[0].offerRef}`
}
