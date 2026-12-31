import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"

const PREACTIVATION = new Set<HandoverSubscription["operationalStatus"]>([
  "not_started",
  "setup_started",
  "awaiting_verification",
])
const LOCATION_SELECTOR = /^tl-[0-9a-f]{64}$/

type UsageEntitlementRow = Pick<
  HandoverSubscription,
  "product" | "financialStatus" | "operationalStatus" | "periodStart" | "periodEnd"
>

export type TelloyaUsageAuthorizationProof =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "ready"; subscriptions: readonly UsageEntitlementRow[] }

export type TelloyaUsageLocationQuery =
  | { kind: "absent" }
  | { kind: "malformed" }
  | { kind: "selector"; value: string }

export type TelloyaUsageLocationParam = string | string[] | null | undefined

/**
 * Browser location query is untrusted. Absence is the only shape that may
 * fall back to setup. Empty, whitespace, arrays, and invalid selectors are
 * supplied and malformed.
 */
export function parseTelloyaUsageLocationQuery(
  value: TelloyaUsageLocationParam,
): TelloyaUsageLocationQuery {
  if (value === undefined || value === null) return { kind: "absent" }
  if (typeof value !== "string") return { kind: "malformed" }
  if (!LOCATION_SELECTOR.test(value)) return { kind: "malformed" }
  return { kind: "selector", value }
}

/** True when the browser supplied a location query of any shape. */
export function explicitTelloyaLocationSelector(value: TelloyaUsageLocationParam): boolean {
  return parseTelloyaUsageLocationQuery(value).kind !== "absent"
}

function currentPaidWindow(
  periodStart: string | null | undefined,
  periodEnd: string | null | undefined,
  now: Date,
): boolean {
  if (typeof periodStart !== "string" || typeof periodEnd !== "string") return false
  const startAt = Date.parse(periodStart)
  const endAt = Date.parse(periodEnd)
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) return false
  const at = now.getTime()
  return startAt <= at && at < endAt
}

/**
 * Paid Telloya or Complete still in setup, inside a current paid window.
 * Financial verification is required; awaiting payment, an ended/active/
 * suspended row, or an expired/missing/malformed/future period is not a
 * setup fallback. Time is injectable so tests stay deterministic.
 */
export function ownsPaidTelloyaPreactivation(
  subscriptions: readonly UsageEntitlementRow[],
  now: Date = new Date(),
): boolean {
  return subscriptions.some(subscription =>
    (subscription.product === "Telloya" || subscription.product === "Complete")
    && subscription.financialStatus === "verified"
    && PREACTIVATION.has(subscription.operationalStatus)
    && currentPaidWindow(subscription.periodStart, subscription.periodEnd, now),
  )
}

export type TelloyaUsageUnauthorizedDecision = "setup" | "products" | "unavailable" | "login"

/**
 * Unauthorized usage is not itself a setup state. Setup is shown only when a
 * session-scoped handover proves an owned paid pre-activation subscription
 * inside the current paid window and the browser did not supply a location
 * selector of any shape.
 */
export function telloyaUsageUnauthorizedDecision(input: {
  locationSelector: TelloyaUsageLocationParam
  proof: TelloyaUsageAuthorizationProof
  now?: Date
}): TelloyaUsageUnauthorizedDecision {
  if (explicitTelloyaLocationSelector(input.locationSelector)) return "products"
  if (input.proof.status === "unauthenticated") return "login"
  if (input.proof.status === "unavailable") return "unavailable"
  if (ownsPaidTelloyaPreactivation(input.proof.subscriptions, input.now ?? new Date())) return "setup"
  return "products"
}
