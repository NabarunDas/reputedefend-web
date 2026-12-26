import { describe, expect, it } from "vitest"
import { amountDueTodayFromPayments } from "./model"
import type { CustomerPayments, PaymentCase, PaymentObligation, PaymentOrder } from "./parse"

function obligation(overrides: Partial<PaymentObligation> = {}): PaymentObligation {
  return {
    kind: "upfront",
    state: "DUE",
    amountMinor: 9900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    invoice: null,
    ...overrides,
  }
}

function order(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    orderRef: "SO-26-ABCDEF",
    serviceName: "Guided Relaunch",
    amountMinor: 9900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    paymentModel: "UPFRONT",
    paymentMethodSaved: false,
    consent: null,
    consentOfferText: null,
    obligations: [obligation()],
    receipts: [],
    ...overrides,
  }
}

function item(overrides: Partial<PaymentCase> = {}): PaymentCase {
  return {
    reference: "PR-26-ABCDEF",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    serviceTrack: "GUIDED",
    orders: [order()],
    actions: [],
    ...overrides,
  }
}

function payments(cases: PaymentCase[]): CustomerPayments {
  return { cases }
}

describe("amount due today from payments", () => {
  it("does not infer £0.00 when payments data is missing", () => {
    expect(amountDueTodayFromPayments(null)).toEqual({ amount: "—", due: false, known: false })
    expect(amountDueTodayFromPayments(undefined)).toEqual({ amount: "—", due: false, known: false })
  })

  it("shows £0.00 only when payments loaded and nothing is due, including uninvoiced Managed success fees", () => {
    expect(amountDueTodayFromPayments(payments([]))).toEqual({ amount: "£0.00", due: false, known: true })
    const managed = item({
      reference: "RV-26-KVCR8E",
      serviceTrack: "MANAGED",
      orders: [order({
        serviceName: "Managed Review",
        amountMinor: 19900,
        paymentModel: "SUCCESS_FEE",
        obligations: [obligation({
          kind: "success_fee",
          state: "DUE",
          amountMinor: 19900,
          invoice: null,
        })],
      })],
    })
    expect(amountDueTodayFromPayments(payments([managed]))).toEqual({ amount: "£0.00", due: false, known: true })
  })

  it("sums Guided due amounts and issued Managed invoices, including mixed accounts", () => {
    const guided = item()
    const invoiced = item({
      reference: "RV-26-KVCR8E",
      serviceTrack: "MANAGED",
      orders: [order({
        serviceName: "Managed Review",
        amountMinor: 14900,
        paymentModel: "SUCCESS_FEE",
        obligations: [obligation({
          kind: "success_fee",
          state: "DUE",
          amountMinor: 14900,
          invoice: { status: "ISSUED", hostedAvailable: true },
        })],
      })],
    })
    expect(amountDueTodayFromPayments(payments([guided]))).toEqual({ amount: "£99.00", due: true, known: true })
    expect(amountDueTodayFromPayments(payments([guided, invoiced]))).toEqual({ amount: "£248.00", due: true, known: true })
  })

  it("does not invent a total when due amounts mix currencies", () => {
    const usd = item({
      reference: "PR-26-USD001",
      orders: [order({
        currency: "USD",
        obligations: [obligation({ currency: "USD" })],
      })],
    })
    expect(amountDueTodayFromPayments(payments([item(), usd]))).toEqual({ amount: "—", due: true, known: false })
  })

  it("does not invent a total from incomplete receipt or paid-state data", () => {
    const incomplete = item({
      orders: [order({
        obligations: [obligation({ state: "PAID" })],
        receipts: [{
          selector: `rc-${"ab".repeat(32)}`,
          amountMinor: 5000,
          currency: "GBP",
          taxBehaviour: "NOT_APPLICABLE",
          taxAmountMinor: 0,
          paidAt: "2026-12-01T12:00:00.000Z",
        }],
      })],
    })
    expect(amountDueTodayFromPayments(payments([incomplete]))).toEqual({ amount: "—", due: true, known: false })
  })
})
