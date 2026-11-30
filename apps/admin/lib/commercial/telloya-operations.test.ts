import { describe, expect, it } from "vitest"
import {
  confirmTelloyaCancelAtPeriodEnd,
  requestTelloyaCancellation,
  telloyaServiceView,
  telloyaVoiceAllowed,
} from "./telloya-operations"
import type { TelloyaOfferVersion } from "./telloya-offer"

const offer = {
  planCode: "growth",
  includedMinutes: 300,
  guardLocations: 2,
} as TelloyaOfferVersion

describe("Telloya subscription operations", () => {
  it("shows the agreed plan without presenting simulated usage as real", () => {
    const view = telloyaServiceView({ offer, billing: "initial_paid", renewalDate: "2026-12-12" })
    expect(view.planLabel).toBe("growth")
    expect(view.includedMinutes).toBe("300 minutes each month")
    expect(view.guardLocations).toBe("2 agreed locations")
    expect(view.invoice).toBe("Paid")
    expect(view.usage).toBe("Call usage is not available in this preview.")
    expect(view.service).toBe("Preparing your receptionist")
    expect(telloyaVoiceAllowed("initial_paid")).toBe(false)
    expect(telloyaVoiceAllowed("cancelled")).toBe(false)
  })

  it("records a cancellation request separately from provider-confirmed period-end cancel", () => {
    expect(requestTelloyaCancellation("initial_paid")).toEqual({ result: "recorded", billing: "cancellation_requested" })
    expect(requestTelloyaCancellation("cancelled").result).toBe("closed")
    expect(confirmTelloyaCancelAtPeriodEnd("cancellation_requested")).toEqual({ result: "confirmed", billing: "cancel_at_period_end" })
    expect(telloyaServiceView({ offer, billing: "cancellation_requested", renewalDate: "2026-12-12" }).service).toBe("Cancellation requested")
    expect(telloyaServiceView({ offer, billing: "cancel_at_period_end", renewalDate: "2026-12-12" }).service).toBe("Ends at period end")
    expect(telloyaServiceView({ offer, billing: "past_due", renewalDate: null }).service).toBe("Payment needs attention")
    expect(telloyaServiceView({ offer, billing: "failed", renewalDate: null }).refund).toMatch(/does not promise a pro-rata refund/)
    expect(telloyaServiceView({ offer: null, billing: "none", renewalDate: null }).planLabel).toBe("Plan to be confirmed")
    expect(telloyaVoiceAllowed("recurring_paid")).toBe(false)
  })
})
