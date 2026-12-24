import { describe, expect, it } from "vitest"
import { countManagedServices, parseManagedTelloyaServices } from "./managed-service-counts"

describe("Telloya managed-service counts", () => {
  it("does not count an allocated number as an active service", () => {
    expect(countManagedServices([])).toEqual({ active: 0, suspended: 0 })
  })

  it("counts a live provision as one active subscription", () => {
    expect(countManagedServices([
      { subscriptionId: "sub-live", operationalStatus: "active" },
    ])).toEqual({ active: 1, suspended: 0 })
  })

  it("counts a suspended provision as one suspended subscription", () => {
    expect(countManagedServices([
      { subscriptionId: "sub-hold", operationalStatus: "suspended" },
    ])).toEqual({ active: 0, suspended: 1 })
  })

  it("counts a multi-location subscription once, as active when any location is live", () => {
    expect(countManagedServices([
      { subscriptionId: "sub-multi", operationalStatus: "active" },
      { subscriptionId: "sub-multi", operationalStatus: "suspended" },
      { subscriptionId: "sub-hold", operationalStatus: "suspended" },
    ])).toEqual({ active: 1, suspended: 1 })
  })

  it("parses managed-service rows without treating allocation as live", () => {
    expect(parseManagedTelloyaServices({
      status: "ready",
      items: [{
        subscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        reference: "VC-26-LIVE01",
        businessName: "Harbour Bakery",
        customerName: "Ada",
        operationalStatus: "active",
        locationCount: 2,
        locations: [
          { locationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", locationName: "High Street" },
          { locationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", locationName: "Harbour" },
        ],
      }],
    })).toEqual([{
      subscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      reference: "VC-26-LIVE01",
      businessName: "Harbour Bakery",
      customerName: "Ada",
      operationalStatus: "active",
      locationCount: 2,
      locations: [
        { locationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", locationName: "High Street" },
        { locationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", locationName: "Harbour" },
      ],
    }])
    expect(parseManagedTelloyaServices({ status: "unauthorized" })).toBeNull()
  })
})
