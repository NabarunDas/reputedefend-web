import { describe, expect, it } from "vitest"
import { classifyTelloyaProduct, telloyaOpportunityStage } from "./telloya-opportunities"

describe("Telloya opportunity ownership", () => {
  it("keeps a non-Telloya enquiry out of the pipeline", () => {
    expect(classifyTelloyaProduct("homepage", "telloya")).toBeNull()
    expect(classifyTelloyaProduct("contact", null)).toBeNull()
  })

  it("does not infer Telloya from a missing product", () => {
    expect(classifyTelloyaProduct("telloya", "")).toBe("unclassified")
    expect(classifyTelloyaProduct("telloya", null)).toBe("unclassified")
    expect(classifyTelloyaProduct("telloya", "complete")).toBe("complete")
    expect(classifyTelloyaProduct("telloya", "Telloya")).toBe("telloya")
  })

  it("does not treat an unread demonstration as unbooked", () => {
    const stage = telloyaOpportunityStage({
      product: "telloya",
      snapshot: { source: "telloya" },
      demo: "unavailable",
      offer: "none",
    })
    expect(stage.stage).toBe("Demonstration status unavailable")
    expect(stage.next).toMatch(/not treated as unbooked/i)
  })

  it("keeps the pre-sale demonstration ahead of the offer", () => {
    const stage = telloyaOpportunityStage({
      product: "telloya",
      snapshot: { source: "telloya", requestIntent: "personalised-demo" },
      demo: "BOOKED",
      offer: "none",
      payment: "none",
      setup: "none",
    })
    expect(stage.stage).toBe("Demo")
    expect(stage.next).toMatch(/demonstration/i)
  })
})
