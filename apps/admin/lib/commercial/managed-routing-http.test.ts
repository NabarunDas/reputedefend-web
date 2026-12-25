import { describe, expect, it } from "vitest"
import {
  decisionHttpBody,
  parseManagedRoutingDecisionRequest,
  presentManagedRoutingDecision,
} from "./managed-routing-http"

const subscriptionId = "11111111-1111-4111-8111-111111111111"
const destination = "+447700900444"

describe("managed routing HTTP contract", () => {
  it("parses the PBX decision request including purpose", () => {
    expect(parseManagedRoutingDecisionRequest({
      numberE164: "+441632960444",
      callId: "call_abc12345",
      fromNumber: "+447700900111",
    })).toEqual({
      numberE164: "+441632960444",
      callId: "call_abc12345",
      reserveMinutes: 1,
      purpose: "operational",
      fromNumber: "+447700900111",
      withheld: false,
    })
    expect(parseManagedRoutingDecisionRequest({
      numberE164: "+441632960444",
      callId: "call_abc12345",
    })).toBeNull()
    expect(parseManagedRoutingDecisionRequest({
      numberE164: "01632",
      callId: "call_abc12345",
      fromNumber: "+447700900111",
    })).toBeNull()
    expect(parseManagedRoutingDecisionRequest({
      numberE164: "01632960444",
      callId: "call_abc12345",
      fromNumber: "07700900111",
    })).toEqual({
      numberE164: "+441632960444",
      callId: "call_abc12345",
      reserveMinutes: 1,
      purpose: "operational",
      fromNumber: "+447700900111",
      withheld: false,
    })
  })

  it("exposes subscriptionId and reason on an authorised mobile ring", () => {
    const presented = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ring_mobile",
        reason: "allowance_available",
        subscriptionId,
        destinationMobileE164: destination,
        usedMinutes: 10,
        reservedMinutes: 1,
        includedMinutes: 1000,
        usedSeconds: 601,
        reservedSeconds: 15,
        includedSeconds: 60_000,
        disconnectConnectedCall: false,
      },
    })
    expect(presented).toMatchObject({
      ok: true,
      action: "ring_mobile",
      reason: "allowance_available",
      subscriptionId,
      destinationMobileE164: destination,
      admitAi: false,
      disconnectConnectedCall: false,
      usedSeconds: 601,
      reservedSeconds: 15,
      includedSeconds: 60_000,
    })
    expect(decisionHttpBody(presented)).toMatchObject({
      subscriptionId,
      usedSeconds: 601,
      reservedSeconds: 15,
      includedSeconds: 60_000,
    })
  })

  it("does not invent usedSeconds from minute-only RPC data", () => {
    const presented = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ring_mobile",
        reason: "allowance_available",
        subscriptionId,
        destinationMobileE164: destination,
        usedMinutes: 10,
        reservedMinutes: 1,
        includedMinutes: 1000,
      },
    })
    expect(presented.usedSeconds).toBeNull()
    expect(presented.reservedSeconds).toBeNull()
    expect(presented.includedSeconds).toBeNull()
    expect(presented.usedMinutes).toBe(10)
  })

  it("allows AI only when routing allowance is exhausted", () => {
    const presented = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ai_receptionist",
        reason: "routing_exhausted_ai_available",
        subscriptionId,
        usedMinutes: 1000,
        reservedMinutes: 0,
        includedMinutes: 1000,
      },
    })
    expect(presented).toMatchObject({
      ok: true,
      action: "ai_receptionist",
      admitAi: true,
      destinationMobileE164: null,
    })
  })

  it("fails closed for suspended, unpaid, unreleased and unverified services", () => {
    for (const reason of ["suspended", "not_active", "not_released", "connection_unverified"]) {
      const presented = presentManagedRoutingDecision({
        purpose: "operational",
        rpc: {
          status: "ready",
          decision: "ai_receptionist",
          reason,
          subscriptionId,
          destinationMobileE164: destination,
        },
      })
      expect(presented).toMatchObject({
        action: "unavailable",
        admitAi: false,
        destinationMobileE164: null,
        subscriptionId,
      })
    }
  })

  it("does not treat an unknown number as permission to start AI", () => {
    expect(presentManagedRoutingDecision({
      purpose: "operational",
      rpc: { status: "denied", reason: "not_managed_number", decision: "ai_receptionist" },
    })).toMatchObject({ ok: false, httpStatus: 403, admitAi: false, action: "unavailable" })
  })

  it("rings a verified unreleased destination only for a controlled setup purpose", () => {
    const operational = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ai_receptionist",
        reason: "not_released",
        subscriptionId,
        destinationMobileE164: destination,
      },
    })
    expect(operational.action).toBe("unavailable")
    const setup = presentManagedRoutingDecision({
      purpose: "controlled_setup",
      rpc: {
        status: "ready",
        decision: "ai_receptionist",
        reason: "not_released",
        subscriptionId,
        destinationMobileE164: destination,
      },
    })
    expect(setup).toMatchObject({
      action: "ring_mobile",
      reason: "controlled_setup",
      destinationMobileE164: destination,
      consumeRoutingAllowance: false,
      admitAi: false,
    })
  })

  it("never asks the PBX to tear down a connected human call", () => {
    const presented = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ring_mobile",
        reason: "connected_call_continues",
        subscriptionId,
        destinationMobileE164: destination,
      },
    })
    expect(presented.disconnectConnectedCall).toBe(false)
    expect(presented.consumeRoutingAllowance).toBe(false)
  })
})
