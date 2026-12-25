import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  billableRoutingMinutes,
  managedRoutingIngestEnabled,
  managedRoutingIngestSecret,
  parseManagedRoutingUsageEvent,
  verifyManagedRoutingIngestSignature,
} from "./managed-routing-ingest"

const secret = "a".repeat(32)

describe("managed routing ingest contract", () => {
  it("fails closed unless the ingest flag is exactly true", () => {
    expect(managedRoutingIngestEnabled({})).toBe(false)
    expect(managedRoutingIngestEnabled({ TELLOYA_MANAGED_ROUTING_INGEST_ENABLED: "TRUE" })).toBe(false)
    expect(managedRoutingIngestEnabled({ TELLOYA_MANAGED_ROUTING_INGEST_ENABLED: "true" })).toBe(true)
  })

  it("rejects short HMAC secrets", () => {
    expect(managedRoutingIngestSecret({ TELLOYA_MANAGED_ROUTING_INGEST_SECRET: "short" })).toBeNull()
    expect(managedRoutingIngestSecret({ TELLOYA_MANAGED_ROUTING_INGEST_SECRET: secret })).toBe(secret)
  })

  it("verifies a hex HMAC and rejects a mismatch", () => {
    const body = '{"eventId":"evt_1"}'
    const signature = createHmac("sha256", secret).update(body).digest("hex")
    expect(verifyManagedRoutingIngestSignature({ body, signature, secret })).toBe(true)
    expect(verifyManagedRoutingIngestSignature({ body, signature: "0".repeat(64), secret })).toBe(false)
  })

  it("parses a usage event and ceils carrier seconds independently of AI minutes", () => {
    const event = parseManagedRoutingUsageEvent({
      eventId: "evt_abc-1234",
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      numberE164: "+447700900123",
      billableSeconds: 61,
      startedAt: "2026-12-18T10:00:00.000Z",
      endedAt: "2026-12-18T10:01:01.000Z",
    })
    expect(event?.billableSeconds).toBe(61)
    expect(event?.carrierBillableSeconds).toBe(61)
    expect(event?.controlledTest).toBe(false)
    expect(event?.retellConnected).toBe(false)
    expect(billableRoutingMinutes(61)).toBe(2)
    expect(parseManagedRoutingUsageEvent({ ...event, billableSeconds: -1 })).toBeNull()
  })

  it("zeros customer allowance on a controlled-test event while keeping carrier seconds", () => {
    const event = parseManagedRoutingUsageEvent({
      eventId: "evt_ctrl-1234",
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      numberE164: "+447700900123",
      billableSeconds: 40,
      carrierBillableSeconds: 40,
      controlledTest: true,
      outcome: "accepted",
      startedAt: "2026-12-18T10:00:00.000Z",
      endedAt: "2026-12-18T10:00:40.000Z",
    })
    expect(event).toMatchObject({
      billableSeconds: 0,
      carrierBillableSeconds: 40,
      controlledTest: true,
      outcome: "accepted",
      retellConnected: false,
    })
  })

  it("preserves boolean retellConnected and rejects a non-boolean value", () => {
    const base = {
      eventId: "evt_retell-1234",
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      numberE164: "+447700900123",
      billableSeconds: 25,
      carrierBillableSeconds: 25,
      controlledTest: true,
      outcome: "ai",
      startedAt: "2026-12-18T10:00:00.000Z",
      endedAt: "2026-12-18T10:00:25.000Z",
      callId: "call_retell_01",
    }
    expect(parseManagedRoutingUsageEvent({ ...base, retellConnected: true })?.retellConnected).toBe(true)
    expect(parseManagedRoutingUsageEvent({ ...base, retellConnected: false })?.retellConnected).toBe(false)
    expect(parseManagedRoutingUsageEvent({ ...base, retellConnected: "true" })).toBeNull()
    expect(parseManagedRoutingUsageEvent({ ...base, retellConnected: 1 })).toBeNull()
  })
})
