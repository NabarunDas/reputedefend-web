import { describe, expect, it } from "vitest"
import { setupServiceLabel } from "./telloya-service-status"

describe("Telloya service labels", () => {
  it("labels a LIVE provision as authorised DEV testing, not production live answering", () => {
    expect(setupServiceLabel({
      operationalStatus: "active",
      checklist: [],
      providerLane: "dev",
    })).toBe("Active for DEV testing")
  })

  it("labels a production-lane LIVE provision as Active", () => {
    expect(setupServiceLabel({
      operationalStatus: "active",
      checklist: [],
      providerLane: "production",
    })).toBe("Active")
  })

  it("keeps suspended distinct from DEV testing", () => {
    expect(setupServiceLabel({
      operationalStatus: "suspended",
      checklist: [],
    })).toBe("Suspended")
  })
})
