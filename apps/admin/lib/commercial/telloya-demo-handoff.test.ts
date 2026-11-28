import { describe, expect, it } from "vitest"
import {
  parseTelloyaDemoHandoff,
  telloyaAuthorityEvidenceText,
  telloyaDemoDerivedRequestId,
  telloyaMembershipVersion,
} from "./telloya-demo-handoff"
import { mapDraftTierToCataloguePresence } from "./telloya-offer-draft"

describe("Telloya demo handoff helpers", () => {
  it("requires location and representative fields only for COMPLETED", () => {
    expect(parseTelloyaDemoHandoff({}, "BOOKED")).toBeUndefined()
    expect(parseTelloyaDemoHandoff({
      locationName: "London workshop",
      country: "United Kingdom",
      representativeName: "Alex",
      representativeRole: "Owner",
    }, "COMPLETED")).toEqual({
      locationName: "London workshop",
      country: "United Kingdom",
      representativeName: "Alex",
      representativeRole: "Owner",
      authorityAttested: false,
      authorityEvidence: "",
    })
    expect(parseTelloyaDemoHandoff({
      locationName: "London workshop",
      country: "United Kingdom",
      representativeName: "Alex",
      representativeRole: "Owner",
      authorityAttested: true,
      authorityEvidence: "short",
    }, "COMPLETED")).toBeNull()
  })

  it("derives stable child request ids and membership versions", () => {
    const a = telloyaDemoDerivedRequestId("33333333-3333-4333-8333-333333333333", "create_location")
    const b = telloyaDemoDerivedRequestId("33333333-3333-4333-8333-333333333333", "create_location")
    const c = telloyaDemoDerivedRequestId("33333333-3333-4333-8333-333333333333", "membership_verified")
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(telloyaMembershipVersion(
      [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", membershipVersion: 2 }],
      "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    )).toBe(2)
    expect(telloyaAuthorityEvidenceText({
      locationName: "London",
      country: "United Kingdom",
      representativeName: "Alex Owner",
      representativeRole: "Director",
      authorityAttested: true,
      authorityEvidence: "Confirmed during the completed demonstration.",
    })).toContain("Alex Owner (Director)")
  })

  it("treats location-blocked catalogue rows as present for messaging", () => {
    const plan = {
      tierCode: "GROWTH",
      offerable: false,
      unavailableReason: "locations" as const,
      amountMinor: 7900,
      includedMinutes: 300,
    }
    expect(mapDraftTierToCataloguePresence([plan], "growth")).toEqual({ ...plan, offerable: true })
    expect(mapDraftTierToCataloguePresence([plan], "basic")).toBeNull()
  })
})
