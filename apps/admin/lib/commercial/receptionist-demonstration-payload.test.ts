import { describe, expect, it } from "vitest"
import { demonstrationCommandPayload } from "./receptionist-demonstration-payload"

const identity = {
  operation: "arrange" as const,
  locationId: "a033a000-0000-4000-8000-000000000021",
  configurationVersion: 1,
  demonstrationVersion: 0,
}

describe("demonstration command payload", () => {
  it("omits an absent time and note, and sends null when a time is cleared", () => {
    expect(demonstrationCommandPayload({ ...identity, staffNote: null })).toEqual({
      operation: "arrange",
      locationId: identity.locationId,
      configurationVersion: 1,
      demonstrationVersion: 0,
    })
    expect(demonstrationCommandPayload({ ...identity, arrangedFor: null, staffNote: null })).toEqual({
      operation: "arrange",
      locationId: identity.locationId,
      configurationVersion: 1,
      demonstrationVersion: 0,
      arrangedFor: null,
    })
    expect(demonstrationCommandPayload({ ...identity, arrangedFor: "" })).toMatchObject({ arrangedFor: null })
    expect(demonstrationCommandPayload({ ...identity, operation: "complete", arrangedFor: null, staffNote: "   " })).not.toHaveProperty("arrangedFor")
    expect(demonstrationCommandPayload({ ...identity, operation: "complete", staffNote: "   " })).not.toHaveProperty("staffNote")
  })

  it("keeps a supplied time and note", () => {
    expect(demonstrationCommandPayload({
      ...identity,
      arrangedFor: "2026-12-12T09:30:00.000Z",
      staffNote: " Walked through the greeting. ",
    })).toMatchObject({
      arrangedFor: "2026-12-12T09:30:00.000Z",
      staffNote: "Walked through the greeting.",
    })
  })

  it("rejects a time or note that is not usable", () => {
    expect(demonstrationCommandPayload({ ...identity, arrangedFor: "tomorrow" })).toBeNull()
    expect(demonstrationCommandPayload({ ...identity, staffNote: 12 })).toBeNull()
    expect(demonstrationCommandPayload({ ...identity, staffNote: "x".repeat(501) })).toBeNull()
  })
})
