import { describe, expect, it } from "vitest"
import { decideManagedRouting, routingWarningThresholds } from "./managed-routing-decision"

const base = {
  connectionMethod: "managed_business_number" as const,
  routingIncludedMinutes: 1000,
  routingUsedMinutes: 0,
  reservedMinutes: 0,
  connectedHumanCall: false,
  aiAdmissionAllowed: true,
}

describe("managed routing decision", () => {
  it("rings the mobile while allowance remains", () => {
    expect(decideManagedRouting(base).decision).toBe("ring_mobile")
    expect(decideManagedRouting({ ...base, routingUsedMinutes: 999 }).decision).toBe("ring_mobile")
  })

  it("sends later calls to AI when allowance is exhausted, without routing overage", () => {
    const result = decideManagedRouting({
      ...base,
      routingUsedMinutes: 1000,
      routingUsedSeconds: 60_000,
      routingIncludedSeconds: 60_000,
    })
    expect(result.decision).toBe("ai_receptionist")
    expect(result.reason).toBe("routing_exhausted_ai_available")
  })

  it("does not claim exhaustion from minute-only totals at the included boundary", () => {
    expect(decideManagedRouting({ ...base, routingUsedMinutes: 1000 }).decision).toBe("ring_mobile")
    expect(decideManagedRouting({ ...base, routingUsedMinutes: 1001 }).decision).toBe("ai_receptionist")
  })

  it("counts reserved concurrent minutes before authorising another mobile ring", () => {
    expect(decideManagedRouting({ ...base, routingUsedMinutes: 990, reservedMinutes: 20 }).decision).toBe("ai_receptionist")
  })

  it("does not disconnect an already connected human call", () => {
    expect(decideManagedRouting({
      ...base,
      routingUsedMinutes: 1000,
      connectedHumanCall: true,
    }).decision).toBe("ring_mobile")
  })

  it("does not apply to existing-number forwarding", () => {
    expect(decideManagedRouting({ ...base, connectionMethod: "existing_forwarding" }).decision).toBe("ai_receptionist")
  })

  it("warns at 80 percent and 100 percent of included seconds", () => {
    expect(routingWarningThresholds(1000)).toEqual({ warn: 800, exhausted: 1000 })
    expect(routingWarningThresholds(60_000)).toEqual({ warn: 48_000, exhausted: 60_000 })
  })

  it("admits a short remaining allowance without rounding it up to a whole minute", () => {
    expect(decideManagedRouting({
      ...base,
      routingUsedSeconds: 59_985,
      routingIncludedSeconds: 60_000,
      reservedSeconds: 0,
    }).decision).toBe("ring_mobile")
    expect(decideManagedRouting({
      ...base,
      routingUsedSeconds: 60_000,
      routingIncludedSeconds: 60_000,
      reservedSeconds: 0,
    }).decision).toBe("ai_receptionist")
  })
})
