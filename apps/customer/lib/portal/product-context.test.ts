import { describe, expect, it } from "vitest"
import { telloyaJourneyHref, withProductContext } from "./product-context"

describe("telloyaJourneyHref", () => {
  it("marks Telloya onboarding and offer URLs without rewriting shared or Complete paths", () => {
    expect(telloyaJourneyHref("/portal/onboarding")).toBe("/portal/onboarding?product=telloya")
    expect(telloyaJourneyHref("/portal/onboarding/offer/VC-26-W6WUPJ")).toBe("/portal/onboarding/offer/VC-26-W6WUPJ?product=telloya")
    expect(telloyaJourneyHref("/portal/onboarding/offer/VC-26-W6WUPJ?product=telloya")).toBe("/portal/onboarding/offer/VC-26-W6WUPJ?product=telloya")
    expect(telloyaJourneyHref("/portal/onboarding/setup")).toBe("/portal/onboarding/setup")
    expect(telloyaJourneyHref("/portal/messages")).toBe("/portal/messages")
    expect(withProductContext("/portal/messages", "telloya")).toBe("/portal/messages?product=telloya")
  })
})
