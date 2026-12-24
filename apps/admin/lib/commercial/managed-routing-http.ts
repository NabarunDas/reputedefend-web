/**
 * HTTP presentation of Managed Business Number routing for the Asterisk PBX.
 * The database RPC still returns subscriptionId and reason. This module is the
 * contract the PBX must honour: expose those fields, fail closed on ineligible
 * routing, and never treat an ineligible subscription as permission to start AI.
 */

export type ManagedRoutingPurpose = "operational" | "controlled_setup"
export type ManagedRoutingAction = "ring_mobile" | "ai_receptionist" | "unavailable"

export const ROUTING_EXHAUSTED_REASONS = [
  "routing_exhausted_ai_available",
  "routing_exhausted_follow_ai_policy",
] as const

const E164 = /^\+[1-9]\d{7,14}$/
const CALL_ID = /^[A-Za-z0-9_-]{8,128}$/
const UUID = /^[0-9a-f-]{36}$/i

export type ParsedManagedRoutingDecisionRequest = {
  numberE164: string
  callId: string
  reserveMinutes: number
  purpose: ManagedRoutingPurpose
}

export function parseManagedRoutingDecisionRequest(value: unknown): ParsedManagedRoutingDecisionRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.numberE164 !== "string" || !E164.test(row.numberE164)) return null
  if (typeof row.callId !== "string" || !CALL_ID.test(row.callId)) return null
  const reserveMinutes = row.reserveMinutes == null ? 1 : row.reserveMinutes
  if (typeof reserveMinutes !== "number" || !Number.isInteger(reserveMinutes) || reserveMinutes < 1 || reserveMinutes > 180) {
    return null
  }
  const purpose = row.purpose == null ? "operational" : row.purpose
  if (purpose !== "operational" && purpose !== "controlled_setup") return null
  return {
    numberE164: row.numberE164,
    callId: row.callId,
    reserveMinutes,
    purpose,
  }
}

export type PresentedManagedRoutingDecision = {
  ok: boolean
  httpStatus: number
  message?: string
  action: ManagedRoutingAction
  decision: string | null
  reason: string | null
  subscriptionId: string | null
  destinationMobileE164: string | null
  admitAi: boolean
  consumeRoutingAllowance: boolean
  disconnectConnectedCall: false
  usedMinutes: number | null
  reservedMinutes: number | null
  includedMinutes: number | null
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

function integer(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null
}

function uuid(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null
}

function e164(value: unknown): string | null {
  return typeof value === "string" && E164.test(value) ? value : null
}

function closed(input: {
  httpStatus: number
  message: string
  reason: string | null
  subscriptionId?: string | null
}): PresentedManagedRoutingDecision {
  return {
    ok: false,
    httpStatus: input.httpStatus,
    message: input.message,
    action: "unavailable",
    decision: "unavailable",
    reason: input.reason,
    subscriptionId: input.subscriptionId ?? null,
    destinationMobileE164: null,
    admitAi: false,
    consumeRoutingAllowance: false,
    disconnectConnectedCall: false,
    usedMinutes: null,
    reservedMinutes: null,
    includedMinutes: null,
  }
}

/**
 * Map the RPC result to the PBX contract.
 *
 * Exhausted routing allowance may start the authorised AI receptionist.
 * Suspended, unpaid, unreleased, unverified, unknown, and API-invalid
 * results do not. A connected human call is never torn down.
 */
export function presentManagedRoutingDecision(input: {
  rpc: Record<string, unknown> | null | undefined
  purpose: ManagedRoutingPurpose
}): PresentedManagedRoutingDecision {
  const rpc = input.rpc
  if (!rpc || typeof rpc !== "object") {
    return closed({ httpStatus: 503, message: "Managed routing decision is unavailable.", reason: "unavailable" })
  }
  const reason = text(rpc.reason)
  const subscriptionId = uuid(rpc.subscriptionId)
  const destination = e164(rpc.destinationMobileE164)
  const usedMinutes = integer(rpc.usedMinutes)
  const reservedMinutes = integer(rpc.reservedMinutes)
  const includedMinutes = integer(rpc.includedMinutes)

  if (rpc.status === "denied") {
    return closed({
      httpStatus: 403,
      message: "Number is not a managed business number.",
      reason: reason ?? "not_managed_number",
      subscriptionId,
    })
  }
  if (rpc.status === "invalid") {
    return closed({ httpStatus: 400, message: "Invalid decision request.", reason: "invalid" })
  }
  if (rpc.status !== "ready") {
    return closed({ httpStatus: 400, message: "Decision was not available.", reason: reason ?? "unavailable" })
  }

  const base = {
    usedMinutes,
    reservedMinutes,
    includedMinutes,
    subscriptionId,
    disconnectConnectedCall: false as const,
  }

  if (input.purpose === "controlled_setup" && reason === "not_released" && destination) {
    return {
      ok: true,
      httpStatus: 200,
      action: "ring_mobile",
      decision: "ring_mobile",
      reason: "controlled_setup",
      destinationMobileE164: destination,
      admitAi: false,
      consumeRoutingAllowance: false,
      ...base,
    }
  }

  if (rpc.decision === "ring_mobile" && destination) {
    return {
      ok: true,
      httpStatus: 200,
      action: "ring_mobile",
      decision: "ring_mobile",
      reason: reason ?? "allowance_available",
      destinationMobileE164: destination,
      admitAi: false,
      consumeRoutingAllowance: reason !== "connected_call_continues",
      ...base,
    }
  }

  if (
    rpc.decision === "ai_receptionist"
    && reason != null
    && (ROUTING_EXHAUSTED_REASONS as readonly string[]).includes(reason)
    && input.purpose === "operational"
  ) {
    return {
      ok: true,
      httpStatus: 200,
      action: "ai_receptionist",
      decision: "ai_receptionist",
      reason,
      destinationMobileE164: null,
      admitAi: true,
      consumeRoutingAllowance: false,
      ...base,
    }
  }

  return {
    ok: true,
    httpStatus: 200,
    action: "unavailable",
    decision: "unavailable",
    reason: reason ?? "unavailable",
    destinationMobileE164: null,
    admitAi: false,
    consumeRoutingAllowance: false,
    ...base,
  }
}

export function decisionHttpBody(presented: PresentedManagedRoutingDecision): Record<string, unknown> {
  if (!presented.ok) {
    return {
      ok: false,
      message: presented.message,
      reason: presented.reason,
      action: presented.action,
      admitAi: false,
      disconnectConnectedCall: false,
      ...(presented.subscriptionId ? { subscriptionId: presented.subscriptionId } : {}),
    }
  }
  return {
    ok: true,
    action: presented.action,
    decision: presented.decision,
    reason: presented.reason,
    subscriptionId: presented.subscriptionId,
    destinationMobileE164: presented.destinationMobileE164,
    admitAi: presented.admitAi,
    consumeRoutingAllowance: presented.consumeRoutingAllowance,
    disconnectConnectedCall: false,
    usedMinutes: presented.usedMinutes,
    reservedMinutes: presented.reservedMinutes,
    includedMinutes: presented.includedMinutes,
  }
}
