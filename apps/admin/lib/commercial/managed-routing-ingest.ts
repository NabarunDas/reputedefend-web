/**
 * Fail-closed ingest gate for Managed Business Number carrier usage.
 * The HMAC contract is documented in docs/telloya/managed-business-number-telephony.md.
 * The same secret authenticates decision, AI admission, and usage ingest.
 * This module does not call Asterisk, VoIPline, Retell, or Twilio.
 */

import { createHmac, timingSafeEqual } from "node:crypto"
import { normaliseUkE164 } from "./managed-routing-http"

export const TELLOYA_MANAGED_ROUTING_INGEST_FLAG = "TELLOYA_MANAGED_ROUTING_INGEST_ENABLED"
export const TELLOYA_MANAGED_ROUTING_INGEST_SECRET = "TELLOYA_MANAGED_ROUTING_INGEST_SECRET"

export function managedRoutingIngestEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TELLOYA_MANAGED_ROUTING_INGEST_ENABLED?.trim() === "true"
}

export function managedRoutingIngestSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const secret = env.TELLOYA_MANAGED_ROUTING_INGEST_SECRET?.trim() ?? ""
  return secret.length >= 32 ? secret : null
}

export function verifyManagedRoutingIngestSignature(input: {
  body: string
  signature: string
  secret: string
}): boolean {
  const expected = createHmac("sha256", input.secret).update(input.body).digest("hex")
  const provided = input.signature.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(provided) || expected.length !== provided.length) return false
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided))
}

export type ManagedRoutingUsageEvent = {
  eventId: string
  subscriptionId: string
  numberE164: string
  billableSeconds: number
  carrierBillableSeconds: number
  outcome: string
  controlledTest: boolean
  retellConnected: boolean
  startedAt: string
  endedAt: string
  callId: string | null
}

export function parseManagedRoutingUsageEvent(value: unknown): ManagedRoutingUsageEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.eventId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(row.eventId)) return null
  if (typeof row.subscriptionId !== "string" || !/^[0-9a-f-]{36}$/i.test(row.subscriptionId)) return null
  const numberE164 = typeof row.numberE164 === "string" ? normaliseUkE164(row.numberE164) : null
  if (!numberE164) return null
  if (typeof row.billableSeconds !== "number" || !Number.isInteger(row.billableSeconds) || row.billableSeconds < 0 || row.billableSeconds > 86_400) return null
  let carrierBillableSeconds = row.carrierBillableSeconds
  if (carrierBillableSeconds == null) carrierBillableSeconds = row.billableSeconds
  if (typeof carrierBillableSeconds !== "number" || !Number.isInteger(carrierBillableSeconds) || carrierBillableSeconds < 0 || carrierBillableSeconds > 86_400) {
    return null
  }
  const controlledTest = row.controlledTest === true
  const billableSeconds = controlledTest ? 0 : row.billableSeconds
  let outcome = "hangup"
  if (row.outcome != null) {
    if (typeof row.outcome !== "string" || row.outcome.length < 1 || row.outcome.length > 64) return null
    outcome = row.outcome
  }
  if (typeof row.startedAt !== "string" || Number.isNaN(Date.parse(row.startedAt))) return null
  if (typeof row.endedAt !== "string" || Number.isNaN(Date.parse(row.endedAt))) return null
  if (Date.parse(row.endedAt) < Date.parse(row.startedAt)) return null
  let callId: string | null = null
  if (row.callId != null) {
    if (typeof row.callId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(row.callId)) return null
    callId = row.callId
  }
  let retellConnected = false
  if (row.retellConnected != null) {
    if (row.retellConnected !== true && row.retellConnected !== false) return null
    retellConnected = row.retellConnected === true
  }
  return {
    eventId: row.eventId,
    subscriptionId: row.subscriptionId.toLowerCase(),
    numberE164,
    billableSeconds,
    carrierBillableSeconds,
    outcome,
    controlledTest,
    retellConnected,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    callId,
  }
}

/** Whole minutes billed by the carrier. Independent of customer allowance seconds. */
export function billableRoutingMinutes(seconds: number): number {
  if (!Number.isInteger(seconds) || seconds < 0) return 0
  return Math.ceil(seconds / 60)
}

/** Eligible customer mobile-routing consumption. Partial minutes are not rounded up. */
export function customerRoutingSeconds(seconds: number): number {
  if (!Number.isInteger(seconds) || seconds < 0) return 0
  return seconds
}
