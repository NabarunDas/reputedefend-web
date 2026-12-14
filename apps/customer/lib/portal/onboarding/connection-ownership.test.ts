import { describe, expect, it } from "vitest"
import {
  connectionPostureForLocations,
  customerCanPerformConnectionAction,
  handoverSetupOwner,
  type ConnectionOwnershipLocation,
} from "./connection-ownership"

function place(overrides: Partial<ConnectionOwnershipLocation> = {}): ConnectionOwnershipLocation {
  return {
    stage: "ready",
    guideShared: false,
    e164: null,
    releaseId: null,
    carrierName: "EE",
    ...overrides,
  }
}

describe("connection action ownership", () => {
  it("keeps a saved guide without a current release with Telloya", () => {
    const guide = place({ guideShared: true, stage: "ready", carrierName: "EE" })
    expect(customerCanPerformConnectionAction(guide)).toBe(false)
    expect(connectionPostureForLocations("ready", [guide])).toBe("waiting_telloya")
    expect(handoverSetupOwner([{ connectionEvidence: "guide", carrierName: "EE" }])).toBe("telloya")
  })

  it("lets the customer complete genuinely missing provider details", () => {
    const missing = place({ stage: "waiting_for_telloya", carrierName: null })
    expect(customerCanPerformConnectionAction(missing)).toBe(true)
    expect(connectionPostureForLocations("ready", [missing])).toBe("configure")
    expect(handoverSetupOwner([{ connectionEvidence: "none", carrierName: null }])).toBe("customer")
  })

  it("lets the customer confirm a current supported release", () => {
    const released = place({
      e164: "+441632960441",
      releaseId: "a033a000-0000-4000-8000-000000000044",
      carrierName: "EE",
    })
    expect(customerCanPerformConnectionAction(released)).toBe(true)
    expect(connectionPostureForLocations("ready", [released])).toBe("configure")
    expect(handoverSetupOwner([{ connectionEvidence: "released", carrierName: "EE" }])).toBe("customer")
  })

  it("does not offer forwarding after a release expires or is revoked", () => {
    const revoked = place({ guideShared: true, stage: "ready", e164: null, releaseId: null })
    expect(customerCanPerformConnectionAction(revoked)).toBe(false)
    expect(connectionPostureForLocations("ready", [revoked])).toBe("waiting_telloya")
    expect(handoverSetupOwner([{ connectionEvidence: "waiting", carrierName: "EE" }])).toBe("telloya")
    expect(connectionPostureForLocations("unavailable", [revoked])).toBe("waiting_telloya")
  })

  it("sends an unsupported carrier to assistance and does not offer forwarding", () => {
    const unsupported = place({
      carrierName: "giffgaff",
      e164: "+441632960441",
      releaseId: "a033a000-0000-4000-8000-000000000044",
    })
    expect(customerCanPerformConnectionAction(unsupported)).toBe(false)
    expect(connectionPostureForLocations("ready", [unsupported])).toBe("assistance")
    expect(handoverSetupOwner([{ connectionEvidence: "released", carrierName: "giffgaff" }])).toBe("telloya")
  })

  it("keeps a confirmation, a pending check, and a verified test with Telloya", () => {
    const confirmed = place({
      stage: "confirmed",
      e164: "+441632960441",
      releaseId: "a033a000-0000-4000-8000-000000000044",
      checkStatus: "pending",
    })
    expect(customerCanPerformConnectionAction(confirmed)).toBe(false)
    expect(connectionPostureForLocations("ready", [confirmed])).toBe("awaiting_verification")
    const verified = place({
      stage: "ready",
      e164: "+441632960441",
      releaseId: "a033a000-0000-4000-8000-000000000044",
      checkStatus: "verified",
    })
    expect(customerCanPerformConnectionAction(verified)).toBe(false)
    expect(connectionPostureForLocations("ready", [verified])).toBe("awaiting_verification")
    expect(handoverSetupOwner([{ connectionEvidence: "confirmed", carrierName: "EE" }])).toBe("telloya")
  })

  it("keeps the customer in charge when another location still has a real action", () => {
    const guide = place({ guideShared: true })
    const released = place({
      e164: "+441632960441",
      releaseId: "a033a000-0000-4000-8000-000000000044",
    })
    expect(connectionPostureForLocations("ready", [guide, released])).toBe("configure")
    expect(handoverSetupOwner([
      { connectionEvidence: "guide", carrierName: "EE" },
      { connectionEvidence: "released", carrierName: "EE" },
    ])).toBe("customer")
  })

  it("stays with Telloya when every location is only a guide", () => {
    expect(handoverSetupOwner([
      { connectionEvidence: "guide", carrierName: "EE" },
      { connectionEvidence: "waiting", carrierName: "O2" },
    ])).toBe("telloya")
  })
})
