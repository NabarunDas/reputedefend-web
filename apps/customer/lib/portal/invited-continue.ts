/**
 * Server-validated destination after authentication.
 *
 * The client may only follow `/portal` or one allowlisted Customer Portal
 * path whose selector matches a host-only continue token. Anything else
 * falls back to `/portal`. Invitation continue is bound to the redeemed
 * invitation's onboarding request. Returning-customer continue is bound to a
 * proxy-set token, then re-checked against that customer's records. The
 * cookie never stores a URL or a client-supplied path.
 */
import { OFFER_REF } from "./onboarding/offer-types"
import type { OnboardingRequestView } from "./onboarding/types"
import { telloyaJourneyHref } from "./product-context"

export const INVITED_CONTINUE_PORTAL = "/portal"

const OFFER_CONTINUE = /^\/portal\/onboarding\/offer\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\?product=telloya)?$/
const ENQUIRY_CONTINUE = /^\/portal\/telloya\/enquiries\/(te-[0-9a-f]{64})$/
const TELLOYA_HOME = "/portal/telloya"
const TELLOYA_CALLS = "/portal/telloya/calls"
const TELLOYA_ENQUIRIES = "/portal/telloya/enquiries"
const TELLOYA_USAGE = "/portal/telloya/usage"
const SETUP_HOME = "/portal/onboarding/setup"
const PAYMENTS_HOME = "/portal/payments"
const RECOVERY_HOME = "/portal/recovery"
const CASE_REF = /^(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const CASE_CONTINUE = /^\/portal\/cases\/((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\/(service|payments|documents))?$/
const SETUP_CONNECTION = /^\/portal\/onboarding\/setup\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})\/connection$/
const SETUP_RECEPTIONIST = /^\/portal\/onboarding\/setup\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})\/receptionist$/
const ENQUIRY_SELECTOR = /^te-[0-9a-f]{64}$/
const CONTINUE_TOKEN = /^(?:VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}|te-[0-9a-f]{64}|telloya(?:-(?:calls|enquiries|usage))?|payments|setup(?:-(?:conn|rx)-VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})?|recovery|case-(?:(?:svc|pay|doc)-)?(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})$/

export type PortalContinueKind =
  | "offer"
  | "enquiry"
  | "telloya"
  | "setup"
  | "payments"
  | "recovery"
  | "case"

export type PortalContinueToken = {
  kind: PortalContinueKind
  value: string
  path: string
}

function offerPath(ref: string, product?: string | null): string {
  const path = `/portal/onboarding/offer/${ref}`
  return product === "Telloya" ? telloyaJourneyHref(path) : path
}

export function invitedContinuePath(value: unknown): string {
  if (typeof value !== "string") return INVITED_CONTINUE_PORTAL
  if (value === INVITED_CONTINUE_PORTAL) return value
  if (value === TELLOYA_HOME || value === TELLOYA_CALLS || value === TELLOYA_ENQUIRIES || value === TELLOYA_USAGE) {
    return value
  }
  if (value === SETUP_HOME || value === PAYMENTS_HOME || value === RECOVERY_HOME) return value
  const casePath = CASE_CONTINUE.exec(value)
  if (casePath && CASE_REF.test(casePath[1])) return value
  const offer = OFFER_CONTINUE.exec(value)
  if (offer && OFFER_REF.test(offer[1])) return value
  const enquiry = ENQUIRY_CONTINUE.exec(value)
  if (enquiry) return value
  const connection = SETUP_CONNECTION.exec(value)
  if (connection && OFFER_REF.test(connection[1])) return value
  const receptionist = SETUP_RECEPTIONIST.exec(value)
  if (receptionist && OFFER_REF.test(receptionist[1])) return value
  return INVITED_CONTINUE_PORTAL
}

export function offerContinueRefFromPath(pathname: string): string | null {
  const match = OFFER_CONTINUE.exec(pathname)
  if (!match || !OFFER_REF.test(match[1])) return null
  return match[1]
}

export function offerContinuePathFromRef(value: unknown, product?: string | null): string {
  if (typeof value !== "string" || !OFFER_REF.test(value)) return INVITED_CONTINUE_PORTAL
  return offerPath(value, product)
}

export function portalContinueTokenFromPath(pathname: string): string | null {
  const offer = offerContinueRefFromPath(pathname)
  if (offer) return offer
  const enquiry = ENQUIRY_CONTINUE.exec(pathname)
  if (enquiry) return enquiry[1]
  if (pathname === TELLOYA_HOME) return "telloya"
  if (pathname === TELLOYA_CALLS) return "telloya-calls"
  if (pathname === TELLOYA_ENQUIRIES) return "telloya-enquiries"
  if (pathname === TELLOYA_USAGE) return "telloya-usage"
  if (pathname === PAYMENTS_HOME) return "payments"
  if (pathname === RECOVERY_HOME) return "recovery"
  const casePath = CASE_CONTINUE.exec(pathname)
  if (casePath && CASE_REF.test(casePath[1])) {
    const suffix = casePath[2]
    if (suffix === "service") return `case-svc-${casePath[1]}`
    if (suffix === "payments") return `case-pay-${casePath[1]}`
    if (suffix === "documents") return `case-doc-${casePath[1]}`
    return `case-${casePath[1]}`
  }
  if (pathname === SETUP_HOME) return "setup"
  const connection = SETUP_CONNECTION.exec(pathname)
  if (connection && OFFER_REF.test(connection[1])) return `setup-conn-${connection[1]}`
  const receptionist = SETUP_RECEPTIONIST.exec(pathname)
  if (receptionist && OFFER_REF.test(receptionist[1])) return `setup-rx-${receptionist[1]}`
  return null
}

export function parsePortalContinueToken(value: unknown): PortalContinueToken | null {
  if (typeof value !== "string" || !CONTINUE_TOKEN.test(value)) return null
  if (OFFER_REF.test(value)) {
    return { kind: "offer", value, path: offerPath(value) }
  }
  if (ENQUIRY_SELECTOR.test(value)) {
    return { kind: "enquiry", value, path: `/portal/telloya/enquiries/${value}` }
  }
  if (value === "telloya") return { kind: "telloya", value, path: TELLOYA_HOME }
  if (value === "telloya-calls") return { kind: "telloya", value, path: TELLOYA_CALLS }
  if (value === "telloya-enquiries") return { kind: "telloya", value, path: TELLOYA_ENQUIRIES }
  if (value === "telloya-usage") return { kind: "telloya", value, path: TELLOYA_USAGE }
  if (value === "payments") return { kind: "payments", value, path: PAYMENTS_HOME }
  if (value === "recovery") return { kind: "recovery", value, path: RECOVERY_HOME }
  if (value.startsWith("case-")) {
    const rest = value.slice("case-".length)
    let suffix = ""
    let ref = rest
    if (rest.startsWith("svc-")) {
      suffix = "service"
      ref = rest.slice("svc-".length)
    } else if (rest.startsWith("pay-")) {
      suffix = "payments"
      ref = rest.slice("pay-".length)
    } else if (rest.startsWith("doc-")) {
      suffix = "documents"
      ref = rest.slice("doc-".length)
    }
    if (!CASE_REF.test(ref)) return null
    return { kind: "case", value, path: suffix ? `/portal/cases/${ref}/${suffix}` : `/portal/cases/${ref}` }
  }
  if (value === "setup") return { kind: "setup", value, path: SETUP_HOME }
  if (value.startsWith("setup-conn-")) {
    const ref = value.slice("setup-conn-".length)
    if (!OFFER_REF.test(ref)) return null
    return { kind: "setup", value, path: `/portal/onboarding/setup/${ref}/connection` }
  }
  if (value.startsWith("setup-rx-")) {
    const ref = value.slice("setup-rx-".length)
    if (!OFFER_REF.test(ref)) return null
    return { kind: "setup", value, path: `/portal/onboarding/setup/${ref}/receptionist` }
  }
  return null
}

export function portalContinuePathFromToken(value: unknown): string {
  return parsePortalContinueToken(value)?.path ?? INVITED_CONTINUE_PORTAL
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

/**
 * A continue token may only resume when the enquiry RPC proves ownership.
 * `unavailable` without `service_not_active` includes read_failed before a
 * tenant match, so it is not treated as owned.
 */
/** A case continue token may only resume when the case RPC proves ownership. */
export function caseOwned(row: unknown): boolean {
  if (!row || typeof row !== "object") return false
  return (row as { found?: unknown }).found === true
}

export function enquiryOwned(row: unknown): boolean {
  if (!row || typeof row !== "object") return false
  const payload = row as Record<string, unknown>
  if (payload.status === "ready") return payload.enquiry != null
  return payload.status === "unavailable" && payload.reason === "service_not_active"
}

export function setupContinueFromInvitation(
  requests: readonly OnboardingRequestView[],
  offerRef: string,
  suffix: "connection" | "receptionist" | "home",
): string {
  if (!OFFER_REF.test(offerRef)) return INVITED_CONTINUE_PORTAL
  const match = requests.find(request => request.offerRef === offerRef)
  if (!match?.offerRef) return INVITED_CONTINUE_PORTAL
  if (suffix === "home") return SETUP_HOME
  return `/portal/onboarding/setup/${match.offerRef}/${suffix}`
}
