import { describe, expect, it } from "vitest"
import { confirmMessage } from "./preference-review-command"

describe("confirmed preference adoption message", () => {
  it("names recorded locations and the fields that were not recorded", () => {
    const message = confirmMessage({
      status: "partial",
      recorded: [{ locationName: "High Street", result: "recorded" }],
      missing: [{ locationName: "Dock", label: "Opening hours", path: "hours.openingHours", reason: "missing" }],
      outstanding: [{ locationName: "High Street", label: "Approved direct contact", reason: "outstanding" }],
    })
    expect(message).toContain("Recorded for High Street")
    expect(message).toContain("Not recorded: Dock: Opening hours")
    expect(message).toContain("Still to collect: High Street: Approved direct contact")
    expect(message).not.toContain("recorded for your locations")
  })

  it("leaves a conflicting location unchanged", () => {
    const message = confirmMessage({
      status: "conflict",
      conflicts: [{ locationName: "Dock", label: "Existing preferences differ" }],
    })
    expect(message).toContain("left unchanged")
    expect(message).toContain("Dock")
  })
})
