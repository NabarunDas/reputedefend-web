import { describe, expect, it } from "vitest"
import { parseSetupHandover } from "./handover-parse"

const locationId = "11111111-1111-4111-8111-111111111111"
const secondLocationId = "22222222-2222-4222-8222-222222222222"
const answeringNumber = "+441632960010"
const otherNumber = "+441632960011"
const notice = "Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection."
const guide = "Follow the published EE EE Business guide. Keep the original settings and restore them yourself. Do not change call forwarding until Telloya confirms the connection is ready."

function checklist() {
  return ["payment", "preferences", "agent", "number", "test", "activation"].map(key => ({
    key,
    label: key,
    state: "planned",
  }))
}

function forwardingLocation(overrides: Record<string, unknown> = {}) {
  return {
    locationId,
    locationName: "High Street",
    status: "shared",
    e164: answeringNumber,
    forwardingMode: "UNANSWERED",
    forwardingLabel: "Unanswered calls",
    carrierKnown: true,
    carrierName: "EE",
    instruction: guide,
    instructionVersion: 1,
    notice,
    ...overrides,
  }
}

function payload(overrides: Record<string, unknown> = {}, forwarding: Record<string, unknown> | null = null) {
  return {
    subscriptions: [{
      reference: "VC-26-W6WUPJ",
      businessName: "North Yard",
      product: "Telloya",
      plan: "Basic",
      locations: [{ locationId, locationName: "High Street" }],
      guard: {
        included: false,
        status: "not_subscribed",
        quantity: 0,
        monitoringActive: false,
        assignment: "not_applicable",
        locations: [],
      },
      financialStatus: "verified",
      paymentScope: "initial_settlement",
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: "2027-01-01T00:00:00.000Z",
      operationalStatus: "awaiting_verification",
      customerDisplay: "Setup in progress",
      message: null,
      paymentConfirmedAt: "2026-11-02T00:00:00.000Z",
      checklist: checklist(),
      servicePreferences: null,
      serviceConfiguration: null,
      serviceAllocation: null,
      serviceForwarding: forwarding,
      serviceTest: null,
      ...overrides,
    }],
  }
}

describe("setup handover parser", () => {
  it("accepts the hosted guide shape and keeps the answering number out of the customer model", () => {
    const parsed = parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation()],
    }))
    expect(parsed?.[0].financialStatus).toBe("verified")
    expect(parsed?.[0].operationalStatus).toBe("awaiting_verification")
    expect(parsed?.[0].plan).toBe("Basic")
    const location = parsed?.[0].serviceForwarding?.locations[0]
    expect(location?.connectionEvidence).toBe("guide")
    expect(location?.e164).toBeNull()
    expect(JSON.stringify(parsed)).not.toContain(answeringNumber)
  })

  it("keeps a location with no shared instruction closed", () => {
    const parsed = parseSetupHandover(payload({}, {
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [forwardingLocation({
        status: "needed",
        e164: null,
        forwardingMode: null,
        forwardingLabel: null,
        carrierKnown: null,
        carrierName: null,
        instruction: null,
        instructionVersion: null,
        notice: "Forwarding instructions are not available for this location yet. Do not enable call forwarding.",
      })],
    }))
    expect(parsed?.[0].serviceForwarding?.locations[0]).toMatchObject({
      connectionEvidence: "none",
      e164: null,
      instruction: null,
    })
  })

  it("treats a legacy shared notice as waiting and drops the embedded number", () => {
    const legacy = `Forward unanswered calls to ${answeringNumber}. ${notice}`
    const parsed = parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({ instruction: legacy, carrierKnown: false, carrierName: null })],
    }))
    expect(parsed?.[0].serviceForwarding?.locations[0]).toMatchObject({
      connectionEvidence: "waiting",
      e164: null,
      instruction: null,
    })
    expect(JSON.stringify(parsed)).not.toContain(answeringNumber)
  })

  it("rejects an arbitrary shared instruction", () => {
    expect(parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({ instruction: "Keep the number for later.", carrierKnown: false, carrierName: null })],
    }))).toBeNull()
  })

  it("keeps the answering number only for an explicit current release", () => {
    const parsed = parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({ connectionEvidence: "released" })],
    }))
    expect(parsed?.[0].serviceForwarding?.locations[0].e164).toBe(answeringNumber)
    expect(parsed?.[0].serviceForwarding?.locations[0].connectionEvidence).toBe("released")
  })

  it("does not keep a number when release evidence is missing, revoked, or expired in the projection", () => {
    const hidden = parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({ connectionEvidence: "waiting", instruction: null })],
    }))
    expect(hidden?.[0].serviceForwarding?.locations[0].e164).toBeNull()
    expect(JSON.stringify(hidden)).not.toContain(answeringNumber)
  })

  it("records a customer confirmation without calling the line live", () => {
    const parsed = parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({ connectionEvidence: "confirmed", instruction: `${guide} ${answeringNumber}` })],
    }))
    expect(parsed?.[0].operationalStatus).toBe("awaiting_verification")
    expect(parsed?.[0].serviceForwarding?.locations[0].connectionEvidence).toBe("confirmed")
    expect(JSON.stringify(parsed)).not.toMatch(/call forwarding verified|receptionist is answering calls|service activated/i)
  })

  it("keeps one released location and one unreleased location apart", () => {
    const parsed = parseSetupHandover(payload({
      locations: [
        { locationId, locationName: "High Street" },
        { locationId: secondLocationId, locationName: "Dock" },
      ],
    }, {
      state: "partial",
      sharedCount: 1,
      locationCount: 2,
      locations: [
        forwardingLocation({ connectionEvidence: "released" }),
        forwardingLocation({
          locationId: secondLocationId,
          locationName: "Dock",
          status: "needed",
          e164: null,
          forwardingMode: null,
          forwardingLabel: null,
          carrierKnown: null,
          carrierName: null,
          instruction: null,
          instructionVersion: null,
          notice: "Forwarding instructions are not available for this location yet. Do not enable call forwarding.",
        }),
      ],
    }))
    expect(parsed?.[0].serviceForwarding?.locations.map(location => location.e164)).toEqual([answeringNumber, null])
    expect(JSON.stringify(parsed)).not.toContain(otherNumber)
  })

  it("does not turn an unverified payment into a setup-complete service", () => {
    const parsed = parseSetupHandover(payload({
      financialStatus: "unverified",
      paymentScope: null,
      periodStart: null,
      periodEnd: null,
      operationalStatus: "not_started",
      paymentConfirmedAt: null,
    }, null))
    expect(parsed?.[0].financialStatus).toBe("unverified")
    expect(parsed?.[0].operationalStatus).toBe("not_started")
  })

  it("leaves an active customer on the active operational status", () => {
    const parsed = parseSetupHandover(payload({ operationalStatus: "active" }, {
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [forwardingLocation({
        status: "needed",
        e164: null,
        forwardingMode: null,
        forwardingLabel: null,
        carrierKnown: null,
        carrierName: null,
        instruction: null,
        instructionVersion: null,
        notice: "Forwarding instructions are not available for this location yet. Do not enable call forwarding.",
      })],
    }))
    expect(parsed?.[0].operationalStatus).toBe("active")
    expect(JSON.stringify(parsed)).not.toContain(answeringNumber)
  })

  it("keeps a suspended customer on the suspended operational status", () => {
    const parsed = parseSetupHandover(payload({ operationalStatus: "suspended" }, {
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [forwardingLocation({
        status: "needed",
        e164: null,
        forwardingMode: null,
        forwardingLabel: null,
        carrierKnown: null,
        carrierName: null,
        instruction: null,
        instructionVersion: null,
        notice: "Forwarding instructions are not available for this location yet. Do not enable call forwarding.",
      })],
    }))
    expect(parsed?.[0].operationalStatus).toBe("suspended")
  })

  it("rejects a released flag that points at a different number", () => {
    expect(parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [forwardingLocation({
        connectionEvidence: "released",
        instruction: `Forward unanswered calls to ${otherNumber}. ${notice}`,
      })],
    }))).toBeNull()
  })

  it("rejects the hosted Managed Business Number overlay that the previous projection emitted", () => {
    const hostedNeeded = {
      locationId,
      locationName: "High Street",
      status: "needed",
      e164: null,
      forwardingMode: null,
      forwardingLabel: null,
      carrierKnown: false,
      carrierName: null,
      instruction: null,
      instructionVersion: null,
      notice: "Telloya assigns and configures this business number. You do not need to set up call forwarding.",
      connectionEvidence: "waiting",
    }
    expect(parseSetupHandover(payload({}, {
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [hostedNeeded],
    }))).toBeNull()
    expect(parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [{
        ...hostedNeeded,
        status: "shared",
        e164: answeringNumber,
        connectionEvidence: "allocated",
      }],
    }))).toBeNull()
    expect(parseSetupHandover(payload({}, {
      state: "shared",
      sharedCount: 1,
      locationCount: 1,
      locations: [{
        ...hostedNeeded,
        status: "shared",
        e164: answeringNumber,
        connectionEvidence: "verified",
      }],
    }))).toBeNull()
  })

  it("accepts the explicit Managed Business Number contract without weakening shared forwarding", () => {
    const managed = {
      locationId,
      locationName: "High Street",
      status: "needed",
      managedNumberState: "awaiting_assignment",
      assignedNumberE164: null,
      connectionEvidence: "none",
      e164: null,
      forwardingMode: null,
      forwardingLabel: null,
      carrierKnown: null,
      carrierName: null,
      instruction: null,
      instructionVersion: null,
      notice: "Telloya assigns and configures this business number. You do not need to set up call forwarding.",
    }
    const awaiting = parseSetupHandover(payload({}, {
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [managed],
    }))
    expect(awaiting?.[0].serviceForwarding).toMatchObject({
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
    })
    expect(awaiting?.[0].checklist.find(step => step.key === "number")?.label).toBe("Managed Business Number")
    expect(awaiting?.[0].serviceForwarding?.locations[0]).toMatchObject({
      managedNumberState: "awaiting_assignment",
      assignedNumberE164: null,
      e164: null,
      carrierKnown: null,
      connectionEvidence: "none",
    })
    const assigned = parseSetupHandover(payload({}, {
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [{ ...managed, managedNumberState: "assigned", assignedNumberE164: answeringNumber }],
    }))
    expect(assigned?.[0].serviceForwarding?.locations[0]).toMatchObject({
      managedNumberState: "assigned",
      assignedNumberE164: answeringNumber,
      e164: null,
    })
    const verifying = parseSetupHandover(payload({}, {
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [{ ...managed, managedNumberState: "verifying", assignedNumberE164: answeringNumber }],
    }))
    expect(verifying?.[0].serviceForwarding?.locations[0].managedNumberState).toBe("verifying")
    const ready = parseSetupHandover(payload({}, {
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [{ ...managed, managedNumberState: "ready", assignedNumberE164: answeringNumber }],
    }))
    expect(ready?.[0].serviceForwarding?.locations[0].managedNumberState).toBe("ready")
    expect(JSON.stringify(ready)).not.toMatch(/Do not enable call forwarding yet/)
    expect(parseSetupHandover(payload({}, {
      connectionMethod: "managed_business_number",
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [{ ...managed, connectionEvidence: "confirmed" }],
    }))).toBeNull()
    expect(parseSetupHandover(payload({}, {
      state: "needed",
      sharedCount: 0,
      locationCount: 1,
      locations: [managed],
    }))).toBeNull()
  })
})
