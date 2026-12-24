import { describe, expect, it } from "vitest"
import { setupServiceLabel } from "./telloya-service-status"

describe("Telloya service labels", () => {
  it("labels a LIVE provision as authorised DEV testing, not production live answering", () => {
    expect(setupServiceLabel({
      operationalStatus: "active",
      checklist: [],
    })).toBe("Active for DEV testing")
  })

  it("keeps suspended distinct from DEV testing", () => {
    expect(setupServiceLabel({
      operationalStatus: "suspended",
      checklist: [],
    })).toBe("Suspended")
  })
})
