import { describe, expect, it } from "vitest"
import {
  decideTelloyaLocationHandoff,
  isTelloyaDemoAuthorityEvidence,
  parseTelloyaDemoHandoff,
  telloyaAuthorityEvidenceText,
  telloyaDemoDerivedRequestId,
  telloyaMembershipVersion,
  telloyaSalesContextNorm,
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
    const evidence = telloyaAuthorityEvidenceText({
      locationName: "London",
      country: "United Kingdom",
      representativeName: "Alex Owner",
      representativeRole: "Director",
      authorityAttested: true,
      authorityEvidence: "Confirmed during the completed demonstration.",
    })
    expect(evidence).toContain("Alex Owner (Director)")
    expect(isTelloyaDemoAuthorityEvidence(evidence)).toBe(true)
    expect(isTelloyaDemoAuthorityEvidence("Awaiting business authority evidence.")).toBe(false)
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

  it("prefers confirming a unique existing location and avoids duplicate creates", () => {
    expect(telloyaSalesContextNorm("  London   Workshop ")).toBe("london workshop")
    const existing = [
      { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "London workshop", country: "United Kingdom", selected: false },
      { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", name: "Second depot", country: "United Kingdom", selected: false },
    ]
    expect(decideTelloyaLocationHandoff(existing, {
      locationName: "London workshop",
      country: "United Kingdom",
    })).toEqual({ action: "confirm", locationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" })
    expect(decideTelloyaLocationHandoff([], {
      locationName: "London workshop",
      country: "United Kingdom",
    })).toEqual({ action: "create" })
    expect(decideTelloyaLocationHandoff(existing, {
      locationName: "Brand new site",
      country: "United Kingdom",
    })).toEqual({ action: "choose", reason: "existing_unmatched" })
    expect(decideTelloyaLocationHandoff(existing, {
      locationName: "London workshop",
      country: "Ireland",
    })).toEqual({ action: "choose", reason: "country_mismatch" })
    expect(decideTelloyaLocationHandoff([
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "London workshop", country: "United Kingdom", selected: false },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "London  workshop", country: "United Kingdom", selected: false },
    ], {
      locationName: "London workshop",
      country: "United Kingdom",
    })).toEqual({ action: "choose", reason: "ambiguous" })
    expect(decideTelloyaLocationHandoff([
      { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "London workshop", country: "United Kingdom", selected: true },
    ], {
      locationName: "Other",
      country: "United Kingdom",
    })).toEqual({ action: "already_selected" })
  })
})
