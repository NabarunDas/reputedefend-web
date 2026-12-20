import { describe, expect, it } from "vitest"
import {
  commercialPaymentReturnResumeHref,
  commercialPaymentReturnView,
  requestedCheckoutSessionId,
  requestedCommercialResult,
  requestedOfferRef,
} from "./commercial-return-view"
import type { CommercialPaymentConfirmation } from "./commercial-confirmation"

const pending: CommercialPaymentConfirmation = {
  status: "pending",
  offerRef: "VC-26-W6WUPJ",
  product: "Telloya",
  businessName: "Harbour Bakery",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  subscriptionState: "PAYMENT_PENDING",
  checkoutMatched: true,
  checkoutStarted: true,
  paidAt: null,
  periodStart: null,
  periodEnd: null,
  transactionRef: null,
  providerTransactionRef: null,
  receiptSelector: null,
  setupEligible: false,
  paymentScope: null,
  message: "We're checking your payment. Your payment is not yet confirmed in your account, and your service hasn't started. If you completed Checkout, please don't start another payment while verification is in progress.",
}

const verified: CommercialPaymentConfirmation = {
  ...pending,
  status: "verified",
  subscriptionState: "ACTIVE",
  paidAt: "2026-12-02T18:40:00.000Z",
  periodStart: "2026-12-02T18:40:00.000Z",
  periodEnd: "2027-01-02T18:40:00.000Z",
  transactionRef: "CM-26-ABCDEF",
  receiptSelector: `cm-${"ab".repeat(32)}`,
  setupEligible: true,
  paymentScope: "initial_settlement",
  message: "Your subscription payment has been confirmed in your account.",
}

describe("commercial payment return selectors", () => {
  it("accepts offer and checkout correlation only", () => {
    expect(requestedOfferRef({ offer: "VC-26-W6WUPJ" })).toBe("VC-26-W6WUPJ")
    expect(requestedOfferRef({ offer: "SO-26-GHHRGY" })).toBeNull()
    expect(requestedCheckoutSessionId({ checkout: "cs_test_abc_12345678" })).toBe("cs_test_abc_12345678")
    expect(requestedCheckoutSessionId({ checkout: "evt_secret" })).toBeNull()
    expect(requestedCommercialResult({ result: "cancelled" })).toBe("cancelled")
    expect(commercialPaymentReturnResumeHref("VC-26-W6WUPJ", "cs_test_abc_12345678", "success")).toBe(
      "/pay/return?offer=VC-26-W6WUPJ&checkout=cs_test_abc_12345678&result=success&resume=1",
    )
  })
})

describe("commercial payment return view", () => {
  it("shows pending verification without claiming payment", () => {
    const view = commercialPaymentReturnView({ status: "ready", confirmation: pending }, "VC-26-W6WUPJ", "success")
    expect(view.tone).toBe("pending")
    expect(view.refresh).toBe(true)
    expect(view.heading).toMatch(/being confirmed/i)
    expect(view.paragraphs.join(" ")).toMatch(/don't start another payment/i)
    expect(view.paragraphs.join(" ")).not.toMatch(/payment successful|£49|cs_|evt_/i)
    expect(view.autoAdvanceHref).toBeNull()
    expect(view.links.some(link => link.href === "/portal/onboarding?product=telloya")).toBe(true)
    expect(view.links.some(link => link.href === "/portal/onboarding/offer/VC-26-W6WUPJ?product=telloya")).toBe(true)
  })

  it("shows cancelled soft hint without inventing settlement", () => {
    const view = commercialPaymentReturnView({ status: "ready", confirmation: pending }, "VC-26-W6WUPJ", "cancelled")
    expect(view.tone).toBe("failed")
    expect(view.heading).toMatch(/not completed/i)
    expect(view.paragraphs.join(" ")).toMatch(/cancelled/i)
    expect(view.refresh).toBe(true)
  })

  it("shows verified settlement facts and setup progression", () => {
    const view = commercialPaymentReturnView({
      status: "ready",
      confirmation: { ...verified, providerTransactionRef: "in_1TestInvoiceRef" },
    }, "VC-26-W6WUPJ", "success")
    expect(view.tone).toBe("paid")
    expect(view.amountLabel).toMatch(/£49/)
    expect(view.transactionRef).toBe("CM-26-ABCDEF")
    expect(view.facts.some(fact => fact.label === "Payment reference" && fact.value === "CM-26-ABCDEF")).toBe(true)
    expect(view.facts.some(fact => fact.label === "Stripe transaction reference" && fact.value === "in_1TestInvoiceRef")).toBe(true)
    expect(view.facts.some(fact => fact.label === "Confirmed in your account")).toBe(true)
    expect(view.facts.some(fact => fact.label === "Payment date" || fact.label === "Transaction reference")).toBe(false)
    expect(view.autoAdvanceHref).toBe("/portal/onboarding/setup")
    expect(view.links.some(link => link.href.includes("commercial-receipt"))).toBe(true)
    expect(view.links.some(link => link.href === "/portal/onboarding/setup")).toBe(true)
    expect(view.refresh).toBe(false)
  })

  it("hides unauthorized or unavailable commercial returns", () => {
    expect(commercialPaymentReturnView({ status: "unavailable" }, "VC-26-W6WUPJ", "success").tone).toBe("unavailable")
    expect(commercialPaymentReturnView({ status: "unauthenticated" }, "VC-26-W6WUPJ", null).links[0]?.href).toBe("/login")
  })
})
