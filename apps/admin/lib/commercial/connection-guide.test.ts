import { describe, expect, it } from "vitest"
import type { ConnectionLocation, SetupQueueItem } from "./setup-queue"
import { blockerLink, buildConnectionGuide } from "./connection-guide"

const high = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"
const dock = "d2d2d2d2-d2d2-42d2-82d2-d2d2d2d2d2d2"

function location(overrides: Partial<ConnectionLocation> = {}): ConnectionLocation {
  return {
    locationId: high,
    locationName: "High Street",
    configurationVersion: 1,
    receptionistName: "Alex",
    agentRef: "agent_test",
    businessNumber: null,
    allocatedNumber: "+441632960111",
    providerBinding: null,
    acceptanceStatus: "accepted",
    forwardingStatus: "not_recorded",
    forwardingMode: "UNANSWERED",
    instructionText: null,
    verificationStatus: "pending",
    verificationVersion: 0,
    failureReason: null,
    routingVerified: false,
    callProcessing: "not_recorded",
    releaseId: null,
    releaseReady: false,
    releaseBlockers: ["business_number"],
    ...overrides,
  }
}

function item(locations: ConnectionLocation[], carriers: { locationId: string; carrierName: string | null; status?: "needed" | "draft" | "review" | "shared" }[] = []): SetupQueueItem {
  return {
    reference: "VC-26-W6WUPJ",
    connectionProgress: {
      verifiedCount: 0,
      locationCount: locations.length,
      forwardingEvidence: "unavailable",
      dependency: "Forwarding is not verified.",
      locations,
    },
    forwardingProgress: {
      sharedCount: carriers.filter(carrier => carrier.status === "shared").length,
      reviewCount: 0,
      draftCount: 0,
      locationCount: locations.length,
      locations: locations.map(place => {
        const carrier = carriers.find(entry => entry.locationId === place.locationId)
        return {
          locationId: place.locationId,
          locationName: place.locationName,
          status: carrier?.status ?? "needed",
          instructionVersion: 1,
          allocationId: null,
          allocationVersion: 1,
          configurationVersion: 1,
          preferenceVersion: 1,
          provisionVersion: 1,
          agentRef: null,
          e164: place.allocatedNumber,
          forwardingMode: "UNANSWERED",
          carrierKnown: !!carrier?.carrierName,
          carrierName: carrier?.carrierName ?? null,
          customerTelephone: place.businessNumber,
          instructionText: place.instructionText,
          instructionRevision: null,
          attestation: null,
          sharedAt: null,
        }
      }),
    },
  } as SetupQueueItem
}

const sharedInstruction = "Forward unanswered calls from +441242555010 to +441632960111. If this controlled test fails, turn forwarding off with the telephone provider so calls return to the business number. This note does not enable live answering."

describe("the connection guide", () => {
  it("keeps an outstanding location on the first admin action", () => {
    const guide = buildConnectionGuide(item([location()], [{ locationId: high, carrierName: "EE", status: "shared" }]), high)
    expect(guide?.next.id).toBe("line")
    expect(guide?.next.owner).toBe("admin")
    expect(guide?.next.href).toBeNull()
    expect(guide?.steps.every(step => step.href == null || !step.href.includes("stage=forwarding"))).toBe(true)
    expect(guide?.completedCount).toBe(0)
    expect(guide?.outstandingCount).toBeGreaterThan(1)
    expect(guide?.groups.find(group => group.owner === "admin")?.steps.map(step => step.id)).toContain("line")
    expect(guide?.steps.find(step => step.id === "evidence")?.state).not.toBe("complete")
  })

  it("does not treat a subscription-wide evidence flag as a verified forwarded call", () => {
    const fixture = item([
      location({
        businessNumber: "+441242555010",
        forwardingStatus: "shared",
        instructionText: sharedInstruction,
        releaseId: "a033a000-0000-4000-8000-000000000044",
        verificationStatus: "forwarding_confirmed",
      }),
    ], [{ locationId: high, carrierName: "EE", status: "shared" }])
    if (fixture.connectionProgress) fixture.connectionProgress.forwardingEvidence = "recorded" as "unavailable"
    const guide = buildConnectionGuide(fixture, high)
    expect(guide?.steps.find(step => step.id === "evidence")?.state).not.toBe("complete")
    expect(guide?.next.id).toBe("evidence")
  })

  it("keeps verified forwarding outstanding after the customer confirms", () => {
    const guide = buildConnectionGuide(item([
      location({
        businessNumber: "+441242555010",
        forwardingStatus: "shared",
        instructionText: sharedInstruction,
        releaseId: "a033a000-0000-4000-8000-000000000044",
        releaseReady: false,
        releaseBlockers: [],
        verificationStatus: "forwarding_confirmed",
        directTest: {
          sessionId: "a033a000-0000-4000-8000-0000000000d1",
          status: "recorded",
          expiresAt: null,
          approvedCaller: "+447700900111",
          agentVersion: 1,
          intent: "DIRECT_REACHABILITY",
        },
      }),
    ], [{ locationId: high, carrierName: "EE", status: "shared" }]), high)
    expect(guide?.steps.find(step => step.id === "line")?.state).toBe("complete")
    expect(guide?.steps.find(step => step.id === "instructions")?.state).toBe("complete")
    expect(guide?.steps.find(step => step.id === "instructions")?.detail).toMatch(/not a verified connection/)
    expect(guide?.steps.find(step => step.id === "customer")?.state).toBe("complete")
    expect(guide?.customerConfirmed).toBe(true)
    expect(guide?.directTestRetained).toBe(true)
    expect(guide?.next.id).toBe("evidence")
    expect(guide?.next.detail).toMatch(/physical test stays deferred/)
    expect(guide?.next.detail).toMatch(/marks forwarding as verified/)
    expect(guide?.steps.find(step => step.id === "readiness")?.state).toBe("upcoming")
  })

  it("does not treat a guide acknowledgement as forwarding confirmation", () => {
    const guide = buildConnectionGuide(item([
      location({
        businessNumber: "+441242555010",
        forwardingStatus: "shared",
        instructionText: "Follow the published EE guide. Keep the original settings.",
        releaseId: null,
        verificationStatus: "pending",
        guideAcknowledged: true,
      }),
    ], [{ locationId: high, carrierName: "EE", status: "shared" }]), high)
    expect(guide?.steps.find(step => step.id === "customer")?.state).not.toBe("complete")
    expect(guide?.customerConfirmed).toBe(false)
    expect(guide?.steps.find(step => step.id === "customer")?.detail).toMatch(/answering number stays hidden/)
    expect(guide?.steps.find(step => step.id === "customer")?.detail).toMatch(/forwarding is not confirmed/)
  })

  it("shows connection assistance for an unsupported provider", () => {
    const guide = buildConnectionGuide(item([
      location({ businessNumber: "+441242555010", forwardingStatus: "shared", instructionText: sharedInstruction }),
    ], [{ locationId: high, carrierName: "giffgaff", status: "shared" }]), high)
    expect(guide?.assistance).toBe(true)
    expect(guide?.next.id).toBe("assistance")
    expect(guide?.next.detail).toMatch(/not suitable for standard call forwarding/)
    expect(guide?.next.detail).toMatch(/does not offer managed telephony/)
    expect(guide?.helpHref).toMatch(/\/call-forwarding\/giffgaff$/)
    expect(guide?.steps.some(step => step.id === "share")).toBe(false)
  })

  it("routes an unverified provider and a handset guide to assistance", () => {
    const o2 = buildConnectionGuide(item([
      location({ businessNumber: "+441242555010" }),
    ], [{ locationId: high, carrierName: "O2", status: "shared" }]), high)
    expect(o2?.next.id).toBe("assistance")
    expect(o2?.next.detail).toMatch(/not verified/)
    expect(o2?.steps.some(step => step.id === "share")).toBe(false)
    const handset = buildConnectionGuide(item([
      location({ businessNumber: "+441242555010" }),
    ], [{ locationId: high, carrierName: "iPhone", status: "shared" }]), high)
    expect(handset?.next.id).toBe("assistance")
    expect(handset?.next.detail).toMatch(/handset guide/)
    expect(handset?.next.detail).not.toMatch(/VoIP|voip/)
    const unknown = buildConnectionGuide(item([
      location(),
    ], [{ locationId: high, carrierName: "constructor", status: "shared" }]), high)
    expect(unknown?.next.id).toBe("assistance")
    expect(unknown?.next.detail).toMatch(/not a published telephone provider/)
  })

  it("links restoration to the connection record and leaves a completed payment step unlinked", () => {
    const fixture = item([location({ releaseBlockers: ["unsafe_instruction", "payment"] })], [{ locationId: high, carrierName: "EE", status: "shared" }])
    Object.assign(fixture, {
      checklist: [],
      nextAction: "Telephone connection verification",
      financialStatus: "verified",
      operationalStatus: "setup_started",
      setupFilter: "ready",
    })
    expect(blockerLink(fixture, "unsafe_instruction").href).toContain("#connection-record")
    expect(blockerLink(fixture, "unsafe_instruction").href).not.toContain("stage=forwarding")
    expect(blockerLink(fixture, "provider_admission").href).toContain("#provider-read")
    expect(blockerLink(fixture, "payment").href).toBeNull()
  })

  it("names the other outstanding location", () => {
    const guide = buildConnectionGuide(item([
      location(),
      location({ locationId: dock, locationName: "Dock" }),
    ]), high)
    expect(guide?.otherLocations).toEqual([{ locationId: dock, locationName: "Dock", outstanding: true }])
  })
})
