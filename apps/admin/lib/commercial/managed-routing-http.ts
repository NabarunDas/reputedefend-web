/**
 * HTTP presentation of Managed Business Number routing for the Asterisk PBX.
 * Caller identity is required before any mobile or AI dial. The admit RPC
 * fail-closes ordinary Twilio numbers that are not managed assigned numbers.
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

export function normaliseUkE164(presented: string | null | undefined): string | null {
  const raw = (presented ?? "").trim()
  if (E164.test(raw)) return raw
  const kept = raw.replace(/[^\d+]/g, "")
  if (E164.test(kept)) return kept
  const digits = raw.replace(/\D/g, "")
  if (/^0[1-9]\d{8,9}$/.test(digits)) return `+44${digits.slice(1)}`
  if (/^44[1-9]\d{8,9}$/.test(digits)) return `+${digits}`
  if (/^0044[1-9]\d{8,9}$/.test(digits)) return `+44${digits.slice(4)}`
  return null
}

export type ParsedManagedRoutingDecisionRequest = {
  numberE164: string
  callId: string
  reserveMinutes: number
  purpose: ManagedRoutingPurpose
  fromNumber: string | null
  withheld: boolean
}

export function parseManagedRoutingDecisionRequest(value: unknown): ParsedManagedRoutingDecisionRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.numberE164 !== "string") return null
  if (typeof row.callId !== "string" || !CALL_ID.test(row.callId)) return null
  const reserveMinutes = row.reserveMinutes == null ? 1 : row.reserveMinutes
  if (typeof reserveMinutes !== "number" || !Number.isInteger(reserveMinutes) || reserveMinutes < 1 || reserveMinutes > 180) {
    return null
  }
  const purpose = row.purpose == null ? "operational" : row.purpose
  if (purpose !== "operational" && purpose !== "controlled_setup") return null
  const withheld = row.withheld === true
  const numberE164 = normaliseUkE164(row.numberE164)
  if (!numberE164) return null
  let fromNumber: string | null = null
  if (!withheld) {
    if (typeof row.fromNumber !== "string") return null
    fromNumber = normaliseUkE164(row.fromNumber)
    if (!fromNumber) return null
  }
  return {
    numberE164,
    callId: row.callId,
    reserveMinutes,
    purpose,
    fromNumber,
    withheld,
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
  controlledTest: boolean
  usedMinutes: number | null
  reservedMinutes: number | null
  includedMinutes: number | null
  usedSeconds: number | null
  reservedSeconds: number | null
  includedSeconds: number | null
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
    controlledTest: false,
    usedMinutes: null,
    reservedMinutes: null,
    includedMinutes: null,
    usedSeconds: null,
    reservedSeconds: null,
    includedSeconds: null,
  }
}

/**
 * Map the admit or decision RPC result to the PBX contract.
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
  const usedSeconds = integer(rpc.usedSeconds)
  const reservedSeconds = integer(rpc.reservedSeconds)
  const includedSeconds = integer(rpc.includedSeconds)
  const controlledTest = rpc.controlledTest === true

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
    usedSeconds,
    reservedSeconds,
    includedSeconds,
    subscriptionId,
    disconnectConnectedCall: false as const,
    controlledTest,
  }

  if (rpc.action === "ring_mobile" && destination) {
    return {
      ok: true,
      httpStatus: 200,
      action: "ring_mobile",
      decision: "ring_mobile",
      reason: reason ?? "allowance_available",
      destinationMobileE164: destination,
      admitAi: false,
      consumeRoutingAllowance: rpc.consumeRoutingAllowance === true,
      ...base,
    }
  }
  if (rpc.action === "ai_receptionist") {
    if (rpc.admitAi === true && reason != null && (ROUTING_EXHAUSTED_REASONS as readonly string[]).includes(reason)) {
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
  if (rpc.action === "unavailable") {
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
      controlledTest: true,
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
    controlledTest: presented.controlledTest,
    usedMinutes: presented.usedMinutes,
    reservedMinutes: presented.reservedMinutes,
    includedMinutes: presented.includedMinutes,
    usedSeconds: presented.usedSeconds,
    reservedSeconds: presented.reservedSeconds,
    includedSeconds: presented.includedSeconds,
  }
}
