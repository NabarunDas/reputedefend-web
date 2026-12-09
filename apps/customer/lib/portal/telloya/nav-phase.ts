import type { CommercialProjection, CommercialStatus } from "@/lib/portal/products/present"

/** What the Telloya navigation may offer. Unknown means the entitlement read did not answer. */
export type TelloyaNavPhase = "operational" | "setup" | "history" | "unknown"

const OPERATIONAL = new Set<CommercialStatus>(["active", "pilot"])
const HISTORY = new Set<CommercialStatus>(["suspended", "expired", "cancelled"])
const SETUP = new Set<CommercialStatus>(["setup", "pending", "ready_for_provider"])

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
