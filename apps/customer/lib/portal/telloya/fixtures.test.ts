import { describe, expect, it } from "vitest"
import {
  telloyaCallsFixture,
  telloyaEnquiriesFixture,
  telloyaEnquiryDetailFixture,
  telloyaOverviewFixture,
  telloyaSettingsFixture,
  telloyaUsageFixture,
} from "./fixtures"

describe("telloya workspace fixtures", () => {
  it("scopes active metrics to the selected location", () => {
    const workshop = telloyaOverviewFixture("active", "loc-workshop")
    expect(workshop.status).toBe("active")
    expect(workshop.selectedLocationSelector).toBe("loc-workshop")
    expect(workshop.callsHandled.value).toBe(2)
    expect(workshop.callsHandled.label).toBe("2 calls this period")
    expect(workshop.enquiriesCaptured.value).toBe(1)
    expect(workshop.enquiriesCaptured.label).toBe("1 enquiry this period")
    expect(workshop.recentEnquiries).toHaveLength(1)
    expect(workshop.recentEnquiries.every(item => item.locationName === "Workshop")).toBe(true)
    expect(workshop.nextAction).toBe("No incomplete enquiry captures for this location.")
    expect(JSON.stringify(workshop)).not.toMatch(/provider_call_ref|call_|sk_|sub_/)

    const depot = telloyaOverviewFixture("active", "loc-depot")
    expect(depot.callsHandled.value).toBe(1)
    expect(depot.callsHandled.label).toBe("1 call this period")
    expect(depot.enquiriesCaptured.value).toBe(1)
    expect(depot.enquiriesCaptured.label).toBe("1 enquiry this period")
    expect(depot.recentEnquiries.every(item => item.locationName === "Depot")).toBe(true)
    expect(depot.nextAction).toBe("Review the incomplete enquiry capture at Depot.")
    expect(telloyaCallsFixture("active", "loc-workshop")).toHaveLength(2)
    expect(telloyaCallsFixture("active", "loc-depot")).toHaveLength(1)
    expect(telloyaEnquiriesFixture("active", "loc-workshop")[0]?.selector).toBe("enq-1001")
    expect(telloyaEnquiryDetailFixture("enq-1001")?.callbackNumber).toMatch(/^\+44/)
    expect(telloyaUsageFixture("active").overageOptIn).toBe(true)
    expect(telloyaSettingsFixture("active").forwardingStatus).toMatch(/not verified/i)
    expect(telloyaSettingsFixture("pending").forwardingStatus).toMatch(/not active/i)
  })

  it("distinguishes empty, pending and suspended states", () => {
    expect(telloyaOverviewFixture("empty").callsHandled.state).toBe("zero")
    expect(telloyaOverviewFixture("pending").minutesRemaining.state).toBe("pending")
    expect(telloyaOverviewFixture("suspended").status).toBe("suspended")
    expect(telloyaOverviewFixture("suspended").nextAction).toMatch(/New calls are paused/)
    expect(telloyaOverviewFixture("suspended").callsHandled.value).toBe(2)
    expect(telloyaCallsFixture("pending")).toEqual([])
    expect(telloyaCallsFixture("suspended")).toHaveLength(3)
    expect(telloyaEnquiriesFixture("suspended")).toHaveLength(2)
    expect(telloyaUsageFixture("suspended").metricState).toBe("ready")
    expect(telloyaUsageFixture("suspended").usedMinutes).toBe(26)
    expect(telloyaOverviewFixture("multi").locations).toHaveLength(2)
  })
})
