import { describe, expect, it } from "vitest"
import { parseCommercialBillingExceptions } from "./commercial-exceptions-parse"

const payment = {
  kind: "payment_needs_attention",
  offerRef: "VC-26-HBRBK2",
  businessName: "Harbour Bakery",
  state: "PAST_DUE",
  amountMinor: 4900,
  currency: "GBP",
  periodEnd: "2027-01-02T18:44:33.000Z",
  requestedCancelAtPeriodEnd: false,
  cancelAtPeriodEnd: false,
  locationName: null,
  deadLetterCount: null,
}

describe("parseCommercialBillingExceptions", () => {
  it("accepts payment, cancellation, suspension, and reconciliation rows", () => {
    const parsed = parseCommercialBillingExceptions({
      exceptions: [
        payment,
        { ...payment, kind: "cancellation_requested", requestedCancelAtPeriodEnd: true },
        { ...payment, kind: "service_suspended", locationName: "High Street" },
        {
          kind: "reconciliation",
          offerRef: null,
          businessName: null,
          state: null,
          amountMinor: null,
          currency: null,
          periodEnd: null,
          requestedCancelAtPeriodEnd: null,
          cancelAtPeriodEnd: null,
          locationName: null,
          deadLetterCount: 2,
        },
      ],
    })
    expect(parsed?.map(item => item.kind)).toEqual([
      "payment_needs_attention",
      "cancellation_requested",
      "service_suspended",
      "reconciliation",
    ])
  })

  it("refuses a row that would look like a clear billing state", () => {
    expect(parseCommercialBillingExceptions({ exceptions: [{ ...payment, currency: "USD" }] })).toBeNull()
    expect(parseCommercialBillingExceptions({ exceptions: [{ ...payment, offerRef: null }] })).toBeNull()
    expect(parseCommercialBillingExceptions({ exceptions: [{ kind: "marked_paid" }] })).toBeNull()
  })
})
