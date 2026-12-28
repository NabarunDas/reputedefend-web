/**
 * Fail-closed DEV operations. Production resource identity wins over labels.
 *
 * Callers pass observed values they already read. This module does not read
 * process.env, so it does not enlarge the environment contract.
 */

import {
  identifiesProductionProjectRef,
  refuseDevOperation,
  type ObservedResources,
} from "./resources"

export { refuseDevOperation }

/** History kind or VERCEL_ENV that claims a DEV (or unlabeled) operation. */
export function claimsDevOperation(observed: ObservedResources): boolean {
  if (observed.environmentKind === "production") return false
  if (observed.vercelEnv === "production") return false
  return true
}

/**
 * A labeled DEV/canonical_dev/preview operation that still names a Production
 * project, bucket, role, or live Stripe key must refuse.
 */
export function labeledDevOperationHitsProduction(observed: ObservedResources): boolean {
  const labelIsDev =
    observed.environmentKind === "canonical_dev"
    || observed.environmentKind === "legacy_dev"
    || observed.environmentKind === "local_rehearsal"
    || observed.vercelEnv === "preview"
    || observed.vercelEnv === "development"
    || observed.vercelEnv === undefined
    || observed.vercelEnv === ""
  return labelIsDev && refuseDevOperation(observed) !== null
}

export function productionProjectRefBlocksDevApply(projectRef: string | undefined): boolean {
  return identifiesProductionProjectRef(projectRef)
}
