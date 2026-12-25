/**
 * Application-side Managed Business Number routing decision.
 *
 * This does not place a live call. Asterisk/SIP remains outside this
 * repository. The decision is: ring the destination mobile while routing
 * allowance remains in eligible seconds; otherwise send the caller to the
 * AI receptionist. An already connected human call is never torn down
 * because allowance is exhausted.
 */

export type ManagedRoutingDecision = "ring_mobile" | "ai_receptionist"

export type ManagedRoutingEntitlement = {
  connectionMethod: "existing_forwarding" | "managed_business_number" | "unknown"
  routingIncludedMinutes: number
  routingUsedMinutes: number
  reservedMinutes: number
  routingIncludedSeconds?: number
  routingUsedSeconds?: number
  reservedSeconds?: number
  connectedHumanCall: boolean
  aiAdmissionAllowed: boolean
}

function secondsOrMinutes(seconds: number | undefined, minutes: number): number {
  return seconds != null ? seconds : minutes * 60
}

export function decideManagedRouting(input: ManagedRoutingEntitlement): {
  decision: ManagedRoutingDecision
  reason: string
} {
  if (input.connectionMethod !== "managed_business_number") {
    return { decision: "ai_receptionist", reason: "not_managed_number" }
  }
  if (input.connectedHumanCall) {
    return { decision: "ring_mobile", reason: "connected_call_continues" }
  }
  const included = secondsOrMinutes(input.routingIncludedSeconds, input.routingIncludedMinutes)
  const used = secondsOrMinutes(input.routingUsedSeconds, input.routingUsedMinutes)
  const reserved = secondsOrMinutes(input.reservedSeconds, input.reservedMinutes)
  const committed = used + Math.max(0, reserved)
  if (committed < included) {
    return { decision: "ring_mobile", reason: "allowance_available" }
  }
  return {
    decision: "ai_receptionist",
    reason: input.aiAdmissionAllowed ? "routing_exhausted_ai_available" : "routing_exhausted_follow_ai_policy",
  }
}

export function routingWarningThresholds(included: number): { warn: number; exhausted: number } {
  return {
    warn: Math.floor(included * 0.8),
    exhausted: included,
  }
}
