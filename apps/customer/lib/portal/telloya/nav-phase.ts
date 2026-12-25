import type { CommercialProjection, CommercialStatus } from "@/lib/portal/products/present"

/** What the Telloya navigation may offer. Unknown means the entitlement read did not answer. */
export type TelloyaNavPhase = "operational" | "setup" | "history" | "unknown"

const OPERATIONAL = new Set<CommercialStatus>(["active", "pilot"])
const HISTORY = new Set<CommercialStatus>(["suspended", "expired", "cancelled"])
const SETUP = new Set<CommercialStatus>(["setup", "pending", "ready_for_provider"])
const PHASE_RANK: Record<TelloyaNavPhase, number> = {
  operational: 3,
  history: 2,
  setup: 1,
  unknown: 0,
}

/**
 * Navigation follows the commercial entitlement, not the page URL.
 * A live or pilot location wins, so a mixed subscription keeps the operational workspace.
 * Suspended, expired and cancelled services keep history reachable.
 */
export function telloyaNavPhaseFromCommercial(
  projection: CommercialProjection | "unauthenticated" | "unavailable",
): TelloyaNavPhase {
  if (projection === "unauthenticated" || projection === "unavailable") return "unknown"
  if (projection.reads.telloya !== "ok") return "unknown"
  const statuses = projection.businesses.flatMap(business => [
    business.telloya.status,
    ...business.telloya.locations.map(location => location.status),
  ])
  if (statuses.some(status => OPERATIONAL.has(status))) return "operational"
  if (statuses.some(status => HISTORY.has(status))) return "history"
  if (statuses.some(status => SETUP.has(status))) return "setup"
  return "unknown"
}

/** A failed commercial read is not a confirmed lack of Telloya. Unauthenticated and a successful empty read are known. */
export function telloyaNavEntitlementKnown(
  projection: CommercialProjection | "unauthenticated" | "unavailable",
): boolean {
  if (projection === "unavailable") return false
  if (projection === "unauthenticated") return true
  return projection.reads.telloya === "ok"
}

export function telloyaNavPhaseFromHandover(
  subscriptions: readonly {
    operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
    financialStatus: "awaiting_payment" | "verified" | "unverified"
  }[],
): TelloyaNavPhase {
  if (subscriptions.some(subscription => subscription.operationalStatus === "active")) return "operational"
  if (subscriptions.some(subscription => subscription.operationalStatus === "suspended")) return "history"
  if (subscriptions.some(subscription => subscription.financialStatus === "verified")) return "setup"
  return "unknown"
}

export function preferTelloyaNavPhase(...phases: TelloyaNavPhase[]): TelloyaNavPhase {
  return phases.reduce<TelloyaNavPhase>(
    (best, phase) => (PHASE_RANK[phase] > PHASE_RANK[best] ? phase : best),
    "unknown",
  )
}
