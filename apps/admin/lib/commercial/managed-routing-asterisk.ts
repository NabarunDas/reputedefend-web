/**
 * Asterisk SIP fallback onto the existing operational inbound admission RPC.
 * Custom register-phone-call must not invent an agent id or skip DEV grants.
 * This module builds the same reservation payload the Retell webhook uses.
 */

import { createHash } from "node:crypto"
import {
  inboundReservationFromWebhook,
  type InboundAdmissionEnvironment,
  type InboundReservationResult,
} from "./inbound-admission"
import { normaliseUkE164 } from "./managed-routing-http"

const PHONE = /^\+[1-9][0-9]{7,14}$/
const CALL_ID = /^[A-Za-z0-9_-]{8,128}$/
const ADMISSION_REF = /^adm_[0-9a-f]{32}$/

export type ParsedManagedRoutingAdmitRequest = {
  numberE164: string
  callId: string
  fromNumber: string | null
  withheld: boolean
}

export function parseManagedRoutingAdmitRequest(value: unknown): ParsedManagedRoutingAdmitRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const numberE164 = typeof row.numberE164 === "string" ? normaliseUkE164(row.numberE164) : null
  if (!numberE164 || !PHONE.test(numberE164)) return null
  if (typeof row.callId !== "string" || !CALL_ID.test(row.callId)) return null
  const withheld = row.withheld === true
  let fromNumber: string | null = null
  if (!withheld && row.fromNumber != null) {
    if (typeof row.fromNumber !== "string") return null
    fromNumber = normaliseUkE164(row.fromNumber)
    if (!fromNumber || !PHONE.test(fromNumber)) return null
  }
  return {
    numberE164,
    callId: row.callId,
    fromNumber,
    withheld,
  }
}

/**
 * Stable retry identity for one Asterisk inbound. This is not a Retell call id
 * and must not be stored as providerCallRef. The later signed webhook binds
 * the real provider call using metadata.admission_id.
 */
export function asteriskAdmitEventTimestamp(callId: string, nowMs: number): number {
  const digest = createHash("sha256").update(`telloya-asterisk-admit:${callId}`).digest()
  const hashed = digest.readUIntBE(0, 6)
  return hashed > 0 ? hashed : nowMs
}

export function asteriskAdmitReservationPayload(input: {
  environment: InboundAdmissionEnvironment
  numberE164: string
  callId: string
  fromNumber: string | null
  nowMs: number
}) {
  return inboundReservationFromWebhook({
    environment: input.environment,
    toNumber: input.numberE164,
    fromNumber: input.fromNumber,
    nowMs: input.nowMs,
    eventTimestamp: asteriskAdmitEventTimestamp(input.callId, input.nowMs),
  })
}

export type PresentedAsteriskAdmit = {
  ok: boolean
  httpStatus: number
  admitted: boolean
  admitAi: boolean
  message?: string
  reason: string | null
  admissionId: string | null
  agentId: string | null
  agentVersion: number | null
  controlledTest: boolean
  billable: boolean
  fromNumber: string | null
}

export function presentAsteriskAdmit(input: {
  reserved: InboundReservationResult | null | undefined
  fromNumber: string | null
}): PresentedAsteriskAdmit {
  const reserved = input.reserved
  if (!reserved) {
    return {
      ok: false,
      httpStatus: 503,
      admitted: false,
      admitAi: false,
      message: "AI admission is unavailable.",
      reason: "unavailable",
      admissionId: null,
      agentId: null,
      agentVersion: null,
      controlledTest: false,
      billable: false,
      fromNumber: input.fromNumber,
    }
  }
  const connectable = reserved.billable === true || reserved.controlledTest === true
  const open = connectable && (reserved.status === "admitted" || (reserved.status === "replay" && reserved.decision === "admitted"))
  const admissionId = typeof reserved.admissionRef === "string" && ADMISSION_REF.test(reserved.admissionRef)
    ? reserved.admissionRef
    : null
  const agentId = typeof reserved.agentRef === "string" && reserved.agentRef.length >= 8 ? reserved.agentRef : null
  const agentVersion = typeof reserved.agentVersion === "number" && Number.isInteger(reserved.agentVersion) && reserved.agentVersion >= 0
    ? reserved.agentVersion
    : null
  if (!open || !admissionId || !agentId) {
    return {
      ok: false,
      httpStatus: 403,
      admitted: false,
      admitAi: false,
      message: "AI receptionist is not authorised for this call.",
      reason: reserved.reason ?? "denied",
      admissionId: null,
      agentId: null,
      agentVersion: null,
      controlledTest: reserved.controlledTest === true,
      billable: false,
      fromNumber: input.fromNumber,
    }
  }
  return {
    ok: true,
    httpStatus: 200,
    admitted: true,
    admitAi: true,
    reason: reserved.reason ?? "admitted",
    admissionId,
    agentId,
    agentVersion,
    controlledTest: reserved.controlledTest === true,
    billable: reserved.billable === true,
    fromNumber: input.fromNumber,
  }
}

export function retellRegisterMetadata(admissionId: string): { admission_id: string } {
  return { admission_id: admissionId }
}
