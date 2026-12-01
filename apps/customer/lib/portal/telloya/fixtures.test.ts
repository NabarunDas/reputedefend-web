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
  it("keeps active metrics honest and omits provider refs", () => {
    const overview = telloyaOverviewFixture("active")
    expect(overview.status).toBe("active")
    expect(overview.callsHandled.state).toBe("ready")
    expect(overview.recentEnquiries).toHaveLength(2)
    expect(JSON.stringify(overview)).not.toMatch(/provider_call_ref|call_|sk_|sub_/)
    expect(telloyaCallsFixture("active")).toHaveLength(3)
    expect(telloyaEnquiriesFixture("active")[0]?.selector).toBe("enq-1001")
    expect(telloyaEnquiryDetailFixture("enq-1001")?.callbackNumber).toMatch(/^\+44/)
    expect(telloyaUsageFixture("active").overageOptIn).toBe(true)
    expect(telloyaSettingsFixture("active").billingHref).toBe("/portal/payments")
  })

  it("distinguishes empty, pending and suspended states", () => {
    expect(telloyaOverviewFixture("empty").callsHandled.state).toBe("zero")
    expect(telloyaOverviewFixture("pending").minutesRemaining.state).toBe("pending")
    expect(telloyaOverviewFixture("suspended").status).toBe("suspended")
    expect(telloyaCallsFixture("pending")).toEqual([])
    expect(telloyaUsageFixture("suspended").metricState).toBe("unavailable")
    expect(telloyaOverviewFixture("multi").locations).toHaveLength(2)
  })
})
