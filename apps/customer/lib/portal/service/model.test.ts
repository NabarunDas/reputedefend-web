import { describe, expect, it } from "vitest"
import { acceptedQuotePaymentFacts } from "./model"
import type { ServiceQuote } from "./parse"
import type { PaymentOrder } from "@/lib/portal/payments/parse"

function quote(overrides: Partial<ServiceQuote> = {}): ServiceQuote {
  return {
    reference: "QT-26-ABCDEF",
    serviceName: "Managed Review",
    scope: "Scope",
    exclusions: "Exclusions",
    successDefinition: "Success",
    standardAmountMinor: 14900,
    discountAmountMinor: 0,
    quotedAmountMinor: 14900,
    taxAmountMinor: 0,
    totalAmountMinor: 14900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    paymentTiming: "After verified success",
    validUntil: "2026-11-01T12:00:00.000Z",
    termsReference: "Terms",
    serviceCode: "MANAGED_REVIEW",
    paymentModel: "SUCCESS_FEE",
    commercialAgreementVersion: null,
    commercialAgreementHash: null,
    commercialAgreementBody: null,
    commercialAgreementReady: false,
    status: "accepted",
    orderReference: "SO-26-ABCDEF",
    acceptedAt: "2026-10-02T12:00:00.000Z",
    paymentNext: null,
    canAccept: false,
    ...overrides,
  }
}

function order(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    orderRef: "SO-26-ABCDEF",
    serviceName: "Managed Review",
    amountMinor: 14900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    paymentModel: "SUCCESS_FEE",
    paymentMethodSaved: false,
    consent: null,
    consentOfferText: null,
    obligations: [{
      kind: "success_fee",
      state: "DUE",
      amountMinor: 14900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      invoice: null,
    }],
    receipts: [],
    ...overrides,
  }
}

describe("acceptedQuotePaymentFacts", () => {
  it("does not invent an amount due when payments are unavailable", () => {
    expect(acceptedQuotePaymentFacts(quote(), null, false)).toMatchObject({
      amountDueLabel: null,
      amountDueValue: null,
      paymentsUnknown: true,
    })
    expect(acceptedQuotePaymentFacts(quote({ paymentModel: "UPFRONT", totalAmountMinor: 29900 }), null, true)).toMatchObject({
      amountDueLabel: null,
      amountDueValue: null,
      paymentsUnknown: true,
    })
  })

  it("shows payable today £0.00 for an unearned success fee", () => {
    expect(acceptedQuotePaymentFacts(quote(), order(), true)).toEqual({
      amountDueLabel: "Payable today",
      amountDueValue: "£0.00",
      paymentDue: "No",
      conditional: "Success fee payable only after the contractually defined and verified successful removal. No automatic card charge. Google makes the final platform decision.",
      paymentsUnknown: false,
    })
  })

  it("shows amount due today when a success-fee invoice is issued", () => {
    expect(acceptedQuotePaymentFacts(quote(), order({
      obligations: [{
        kind: "success_fee",
        state: "DUE",
        amountMinor: 14900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: { status: "ISSUED", hostedAvailable: true },
      }],
    }), true)).toMatchObject({
      amountDueLabel: "Amount due today",
      amountDueValue: "£149.00",
      paymentDue: "Yes",
      paymentsUnknown: false,
    })
  })

  it("shows paid, pending, failed and voided states from the recorded obligation", () => {
    expect(acceptedQuotePaymentFacts(quote({ paymentModel: "UPFRONT" }), order({
      paymentModel: "UPFRONT",
      obligations: [{
        kind: "upfront",
        state: "PAID",
        amountMinor: 29900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: { status: "PAID", hostedAvailable: false },
      }],
      receipts: [{
        selector: `rc-${"ab".repeat(32)}`,
        amountMinor: 29900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        paidAt: "2026-10-03T12:00:00.000Z",
      }],
    }), true)).toMatchObject({
      amountDueLabel: "Amount paid",
      amountDueValue: "£299.00",
      paymentDue: "No",
      paymentsUnknown: false,
    })
    expect(acceptedQuotePaymentFacts(quote({ paymentModel: "UPFRONT" }), order({
      paymentModel: "UPFRONT",
      obligations: [{
        kind: "upfront",
        state: "COLLECTING",
        amountMinor: 29900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: { status: "ISSUED", hostedAvailable: true },
      }],
    }), true)).toMatchObject({
      paymentDue: "Payment pending",
      amountDueValue: "£299.00",
    })
    expect(acceptedQuotePaymentFacts(quote({ paymentModel: "UPFRONT" }), order({
      paymentModel: "UPFRONT",
      obligations: [{
        kind: "upfront",
        state: "FAILED",
        amountMinor: 29900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: { status: "ISSUED", hostedAvailable: true },
      }],
    }), true)).toMatchObject({
      amountDueLabel: "Amount due today",
      amountDueValue: "£299.00",
      paymentDue: "Payment was not completed",
    })
    expect(acceptedQuotePaymentFacts(quote(), order({
      obligations: [{
        kind: "success_fee",
        state: "FAILED",
        amountMinor: 14900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: null,
      }],
    }), true)).toMatchObject({
      amountDueLabel: null,
      amountDueValue: null,
      paymentDue: "Payment was not completed",
    })
    expect(acceptedQuotePaymentFacts(quote(), order({
      obligations: [{
        kind: "success_fee",
        state: "VOID",
        amountMinor: 14900,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: { status: "VOID", hostedAvailable: false },
      }],
    }), true)).toMatchObject({
      amountDueLabel: null,
      paymentDue: "Invoice voided. No charge is due.",
    })
  })
})
