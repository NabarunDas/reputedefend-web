import { describe, expect, it } from "vitest"
import type { CommercialProjection } from "@/lib/portal/products/present"
import { telloyaNavPhaseFromCommercial } from "./nav-phase"

function projection(status: CommercialProjection["businesses"][number]["telloya"]["status"]): CommercialProjection {
  return {
    reads: { telloya: "ok", guard: "ok" },
    businesses: [{
      businessName: "ABC Plumbing",
      telloya: { status, locations: [{ locationName: "Workshop", status, nextStep: null }] },
      guard: { status: "not_subscribed", locations: [] },
    }],
  }
}

describe("Telloya navigation phase", () => {
  it("keeps a live or pilot service on the operational workspace", () => {
    expect(telloyaNavPhaseFromCommercial(projection("active"))).toBe("operational")
    expect(telloyaNavPhaseFromCommercial(projection("pilot"))).toBe("operational")
  })

  it("keeps setup and payment states on the setup navigation", () => {
    expect(telloyaNavPhaseFromCommercial(projection("setup"))).toBe("setup")
    expect(telloyaNavPhaseFromCommercial(projection("pending"))).toBe("setup")
    expect(telloyaNavPhaseFromCommercial(projection("ready_for_provider"))).toBe("setup")
  })

  it("keeps ended services able to open history", () => {
    expect(telloyaNavPhaseFromCommercial(projection("suspended"))).toBe("history")
    expect(telloyaNavPhaseFromCommercial(projection("expired"))).toBe("history")
    expect(telloyaNavPhaseFromCommercial(projection("cancelled"))).toBe("history")
  })

  it("does not invent a phase when the read is missing", () => {
    expect(telloyaNavPhaseFromCommercial("unauthenticated")).toBe("unknown")
    expect(telloyaNavPhaseFromCommercial("unavailable")).toBe("unknown")
    expect(telloyaNavPhaseFromCommercial({
      reads: { telloya: "unavailable", guard: "ok" },
      businesses: [],
    })).toBe("unknown")
  })

  it("prefers the operational workspace when one location is live", () => {
    const mixed = projection("setup")
    mixed.businesses[0].telloya.locations.push({ locationName: "Depot", status: "active", nextStep: null })
    expect(telloyaNavPhaseFromCommercial(mixed)).toBe("operational")
  })
})