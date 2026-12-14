/**
 * Who can move the telephone connection. A saved guide, a hidden number,
 * an unsupported provider, a pending check, or a verified test is not a
 * customer action. The customer can act only by completing missing details
 * or confirming a current supported release.
 */

import type { ConnectionEvidence } from "./handover-parse"
import type { ConnectionPosture } from "./setup-centre"
import { providerConnectionAssistance } from "@/lib/portal/telloya/call-forwarding-help"

export type ConnectionOwnershipLocation = {
  stage: string
  guideShared?: boolean
  e164: string | null
  releaseId: string | null
  carrierName: string | null
  checkStatus?: "not_started" | "pending" | "failed" | "verified"
}

function recordedCarrierNeedsAssistance(location: ConnectionOwnershipLocation): boolean {
  if (!location.carrierName?.trim()) return false
  const assistance = providerConnectionAssistance(location.carrierName)
  return assistance.unsupported || assistance.needsAssistance
}

export function customerCanPerformConnectionAction(location: ConnectionOwnershipLocation): boolean {
  if (recordedCarrierNeedsAssistance(location)) return false
  if (location.checkStatus === "verified" || location.checkStatus === "pending") return false
  if (location.stage === "confirmed" || location.stage === "guide_acknowledged") return false
  if (location.guideShared && !location.e164) return false
  if (location.releaseId && location.e164) return true
  if (!location.e164 && !location.releaseId && (location.stage === "waiting_for_telloya" || location.stage === "before_acceptance")) {
    return true
  }
  return false
}

/**
 * One owner for every location on the subscription. A customer action on any
 * location keeps the step with the customer. Assistance applies only when no
 * location still has an action the customer can perform.
 */
export function connectionPostureForLocations(
  status: string,
  locations: readonly ConnectionOwnershipLocation[],
): ConnectionPosture {
  if (status !== "ready") return "waiting_telloya"
  if (locations.some(customerCanPerformConnectionAction)) return "configure"
  if (locations.some(recordedCarrierNeedsAssistance)) return "assistance"
  if (locations.some(location => location.stage === "confirmed" || location.checkStatus === "pending" || location.checkStatus === "verified")) {
    return "awaiting_verification"
  }
  return "waiting_telloya"
}

export function handoverSetupOwner(
  locations: readonly { connectionEvidence?: ConnectionEvidence; carrierName: string | null }[],
): "customer" | "telloya" {
  if (locations.length === 0) return "customer"
  const customer = locations.some(location => {
    const evidence = location.connectionEvidence
    if (evidence == null || evidence === "none") return true
    if (evidence === "released") return !providerConnectionAssistance(location.carrierName).needsAssistance
    return false
  })
  return customer ? "customer" : "telloya"
}
