import { describe, expect, it } from "vitest"
import { commercialBillingCopy, type CommercialBillingSubscription } from "./commercial-billing"

const billing: CommercialBillingSubscription = {
  offerRef: "VC-26-HBRBK2",
  product: "Telloya",
  planTier: "Basic",
  businessName: "Harbour Bakery",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  state: "ACTIVE",
  requestedCancelAtPeriodEnd: false,
  cancelAtPeriodEnd: false,
  periodStart: "2026-12-02T18:44:33.000Z",
  periodEnd: "2027-01-02T18:44:33.000Z",
}

describe("commercialBillingCopy", () => {
  it("emails a cancellation request for an active billing subscription without implying live answering", () => {
    const copy = commercialBillingCopy(billing)
    expect(copy.title).toBe("Subscription active")
    expect(copy.detail).toMatch(/does not show whether the receptionist is answering live calls/)
    expect(copy.action).toBe("email")
    expect(copy.actionLabel).toBe("Request cancellation")
    expect(copy.actionHref).toBe("mailto:contact@profilerelaunch.com")
  })

  it("emails support for past-due and paused billing, and keeps already-requested cancellation on Messages", () => {
    const pastDue = commercialBillingCopy({ ...billing, state: "PAST_DUE" })
    expect(pastDue.title).toBe("Payment needs attention")
    expect(pastDue.action).toBe("email")
    expect(pastDue.actionHref).toBe("mailto:contact@profilerelaunch.com")
    expect(pastDue.detail).toMatch(/request only/)

    const requested = commercialBillingCopy({
      ...billing,
      state: "PAST_DUE",
      requestedCancelAtPeriodEnd: true,
    })
    expect(requested.action).toBe("messages")
    expect(requested.actionLabel).toBe("View messages")
    expect(requested.actionHref).toBeNull()

    const paused = commercialBillingCopy({ ...billing, state: "PAUSED" })
    expect(paused.title).toBe("Subscription paused")
    expect(paused.action).toBe("email")
    expect(paused.actionHref).toBe("mailto:contact@profilerelaunch.com")
    expect(paused.detail).toMatch(/billing subscription/)
  })

  it("hides support actions once cancellation is confirmed or the subscription has ended", () => {
    expect(commercialBillingCopy({
      ...billing,
      state: "CANCEL_AT_PERIOD_END",
      cancelAtPeriodEnd: true,
    }).action).toBeNull()
    expect(commercialBillingCopy({ ...billing, state: "CANCELED" }).action).toBeNull()
    expect(commercialBillingCopy({ ...billing, state: "ENDED" }).action).toBeNull()
  })
})
