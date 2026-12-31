import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"

const PREACTIVATION = new Set<HandoverSubscription["operationalStatus"]>([
  "not_started",
  "setup_started",
  "awaiting_verification",
])

type UsageEntitlementRow = Pick<HandoverSubscription, "product" | "financialStatus" | "operationalStatus">

export type TelloyaUsageAuthorizationProof =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "ready"; subscriptions: readonly UsageEntitlementRow[] }

/** Browser location query is untrusted. Any non-empty value is an explicit selector. */
export function explicitTelloyaLocationSelector(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0
}

/**
 * Paid Telloya or Complete still in setup. Financial verification is required;
 * awaiting payment or an ended/active/suspended row is not a setup fallback.
 */
export function ownsPaidTelloyaPreactivation(subscriptions: readonly UsageEntitlementRow[]): boolean {
  return subscriptions.some(subscription =>
    (subscription.product === "Telloya" || subscription.product === "Complete")
    && subscription.financialStatus === "verified"
    && PREACTIVATION.has(subscription.operationalStatus),
  )
}

export type TelloyaUsageUnauthorizedDecision = "setup" | "products" | "unavailable" | "login"

/**
 * Unauthorized usage is not itself a setup state. Setup is shown only when a
 * session-scoped handover proves an owned paid pre-activation subscription and
 * the browser did not supply a location selector.
 */
export function telloyaUsageUnauthorizedDecision(input: {
  locationSelector: string | null | undefined
  proof: TelloyaUsageAuthorizationProof
}): TelloyaUsageUnauthorizedDecision {
  if (explicitTelloyaLocationSelector(input.locationSelector)) return "products"
  if (input.proof.status === "unauthenticated") return "login"
  if (input.proof.status === "unavailable") return "unavailable"
  if (ownsPaidTelloyaPreactivation(input.proof.subscriptions)) return "setup"
  return "products"
}
