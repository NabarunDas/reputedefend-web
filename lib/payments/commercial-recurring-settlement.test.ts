import { describe, expect, it } from "vitest"
import {
  assessCommercialSettlement,
  type CheckoutFacts,
  type InvoiceFacts,
  type PreparationFacts,
  type ReceiptFacts,
  type SubscriptionFacts,
} from "./commercial-settlement"
import {
  assessCommercialRecurringSettlement,
  isRecurringCommercialInvoice,
  recurringActionFor,
} from "./commercial-recurring-settlement"

const periodStart = "2026-11-01T00:00:00.000Z"
const periodEnd = "2027-01-01T00:00:00.000Z"
const renewalStart = "2027-01-01T00:00:00.000Z"
const renewalEnd = "2027-02-01T00:00:00.000Z"
const customerId = "6f0c1a20-1c3e-4a7b-9d11-0a1b2c3d4e5f"
const commercialSubscriptionId = "7a1d2b30-2d4f-4b8c-8e22-1b2c3d4e5f60"
const acceptanceId = "8b2e3c40-3e50-4c9d-9f33-2c3d4e5f6071"
const checkoutOperationId = "9c3f4d50-4f61-4d0e-a044-3d4e5f607182"
const sessionId = "cs_test_a1B2c3D4e5F6g7H8i9J0k1L2"
const stripeCustomerId = "cus_NffrFeUfNV2Hib"
const stripeSubscriptionId = "sub_1P2abcDEF3ghiJKL"
const stripePriceId = "price_1P2abcDEF3ghiJKL"
const invoiceId = "in_1P2abcDEF3ghiJKL"
const eventId = "evt_1P2abcDEF3ghiJKL"

const commercialMetadata = {
  customerId,
  commercialSubscriptionId,
  acceptanceId,
  providerOperationId: checkoutOperationId,
}

function preparation(overrides: Partial<PreparationFacts> = {}): PreparationFacts {
  return {
    productCode: "TELLOYA",
    checkoutSessionId: sessionId,
    stripePriceId,
    stripeCustomerId,
    customerId,
    commercialSubscriptionId,
    acceptanceId,
    checkoutOperationId,
    amountMinor: 7900,
    currency: "GBP",
    cadence: "MONTH",
    taxBehaviour: "NOT_APPLICABLE",
    guardQuantity: 0,
    livemode: false,
    subscriptionState: "ACTIVE",
    stripeSubscriptionId,
    cancelAtPeriodEnd: false,
    evidence: [{ eventId: "evt_initial0001", periodStart, periodEnd }],
    ...overrides,
  }
}

function checkout(overrides: Partial<CheckoutFacts> = {}): CheckoutFacts {
  return {
    id: sessionId,
    mode: "subscription",
    status: "complete",
    paymentStatus: "paid",
    customerId: stripeCustomerId,
    livemode: false,
    metadata: { ...commercialMetadata },
    subscriptionId: stripeSubscriptionId,
    ...overrides,
  }
}

function invoice(overrides: Partial<InvoiceFacts> = {}): InvoiceFacts {
  return {
    id: invoiceId,
    status: "paid",
    customerId: stripeCustomerId,
    amountDueMinor: 7900,
    amountPaidMinor: 7900,
    currency: "gbp",
    livemode: false,
    metadata: {},
    subscriptionId: stripeSubscriptionId,
    priceId: stripePriceId,
    quantity: 1,
    periodStart: renewalStart,
    periodEnd: renewalEnd,
    subscriptionStatus: "active",
    discountMinor: 0,
    taxMinor: 0,
    automaticTax: false,
    trial: false,
    refunded: false,
    disputed: false,
    lineCount: 1,
    billingReason: "subscription_cycle",
    ...overrides,
  }
}

function receipt(overrides: Partial<ReceiptFacts> = {}): ReceiptFacts {
  return {
    received: true,
    eventId,
    eventType: "invoice.paid",
    objectId: invoiceId,
    livemode: false,
    ...overrides,
  }
}

function subscription(overrides: Partial<SubscriptionFacts> = {}): SubscriptionFacts {
  return {
    id: stripeSubscriptionId,
    customerId: stripeCustomerId,
    priceId: stripePriceId,
    quantity: 1,
    livemode: false,
    status: "active",
    currentPeriodStart: renewalStart,
    currentPeriodEnd: renewalEnd,
    cancelAtPeriodEnd: false,
    scheduleId: null,
    metadata: { ...commercialMetadata },
    ...overrides,
  }
}

function assess(overrides: Partial<Parameters<typeof assessCommercialRecurringSettlement>[0]> = {}) {
  const prep = overrides.preparation === undefined ? preparation() : overrides.preparation
  const route = prep?.productCode === "COMPLETE" ? "complete" as const : "telloya" as const
  return assessCommercialRecurringSettlement({
    enabled: true,
    route,
    eventType: "invoice.paid",
    receipt: receipt(),
    preparation: prep,
    checkout: checkout(),
    invoice: invoice(),
    subscription: subscription(),
    ...overrides,
  })
}

describe("commercial recurring settlement", () => {
  it("verifies a subscription_cycle renewal and keeps initial settlement closed to renewals", () => {
    const renewed = assess()
    expect(renewed).toMatchObject({ status: "verified", reason: "renewal_paid", route: "telloya" })
    expect(recurringActionFor(renewed)).toBe("renewal_paid")
    expect(assessCommercialSettlement({
      enabled: true,
      route: "telloya",
      eventType: "invoice.paid",
      receipt: receipt(),
      preparation: preparation({ subscriptionState: "PAYMENT_PENDING", stripeSubscriptionId: null, evidence: [] }),
      checkout: checkout(),
      invoice: invoice({ billingReason: "subscription_cycle", periodStart, periodEnd }),
      subscription: subscription({ currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    })).toMatchObject({ status: "unsupported", reason: "billing_arrangement" })
    expect(isRecurringCommercialInvoice({
      eventType: "invoice.paid",
      billingReason: "subscription_cycle",
      subscriptionState: "ACTIVE",
    })).toBe(true)
  })

  it("accepts Growth + Guard totals 8899 and 9898 on renewals", () => {
    expect(assess({
      preparation: preparation({ amountMinor: 8899, guardQuantity: 1 }),
      invoice: invoice({ amountDueMinor: 8899, amountPaidMinor: 8899 }),
    })).toMatchObject({ status: "verified", reason: "renewal_paid" })
    expect(assess({
      preparation: preparation({ amountMinor: 9898, guardQuantity: 2 }),
      invoice: invoice({ amountDueMinor: 9898, amountPaidMinor: 9898 }),
    })).toMatchObject({ status: "verified", reason: "renewal_paid" })
  })

  it("records a verified payment failure without treating it as paid", () => {
    const failed = assess({
      eventType: "invoice.payment_failed",
      receipt: receipt({ eventType: "invoice.payment_failed" }),
      invoice: invoice({ status: "open", amountPaidMinor: 0, billingReason: "subscription_cycle" }),
      subscription: subscription({ status: "past_due" }),
    })
    expect(failed).toMatchObject({ status: "verified", reason: "payment_failed" })
    expect(recurringActionFor(failed)).toBe("payment_failed")
  })

  it("confirms cancel-at-period-end and terminal deletion separately from a pending request", () => {
    const cape = assess({
      eventType: "customer.subscription.updated",
      receipt: receipt({ eventType: "customer.subscription.updated", objectId: stripeSubscriptionId }),
      checkout: null,
      invoice: null,
      subscription: subscription({ cancelAtPeriodEnd: true }),
    })
    expect(cape).toMatchObject({ status: "verified", reason: "cancel_at_period_end" })
    const deleted = assess({
      eventType: "customer.subscription.deleted",
      receipt: receipt({ eventType: "customer.subscription.deleted", objectId: stripeSubscriptionId }),
      checkout: null,
      invoice: null,
      subscription: subscription({ status: "canceled", cancelAtPeriodEnd: false }),
    })
    expect(deleted).toMatchObject({ status: "verified", reason: "subscription_canceled" })
  })

  it("rejects duplicates, overlaps, amount and Guard mismatches, and spoofed identity", () => {
    expect(assess({
      invoice: invoice({ periodStart, periodEnd }),
      subscription: subscription({ currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    })).toMatchObject({ status: "mismatch", reason: "prior_settlement" })
    expect(assess({
      receipt: receipt({ eventId: "evt_initial0001" }),
      invoice: invoice({ periodStart, periodEnd }),
      subscription: subscription({ currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    })).toMatchObject({ status: "already_processed", reason: "duplicate_evidence" })
    expect(assess({ invoice: invoice({ amountPaidMinor: 1, amountDueMinor: 1 }) })).toMatchObject({
      status: "mismatch", reason: "amount",
    })
    expect(assess({
      preparation: preparation({ amountMinor: 8899, guardQuantity: 1 }),
      invoice: invoice({ amountDueMinor: 9898, amountPaidMinor: 9898 }),
    })).toMatchObject({ status: "mismatch", reason: "amount" })
    expect(assess({ invoice: invoice({ currency: "usd" }) })).toMatchObject({ status: "mismatch", reason: "currency" })
    expect(assess({ invoice: invoice({ taxMinor: 100 }) })).toMatchObject({ status: "unsupported", reason: "tax" })
    expect(assess({
      subscription: subscription({ metadata: { ...commercialMetadata, customerId: "00000000-0000-4000-8000-000000000099" } }),
    })).toMatchObject({ status: "mismatch", reason: "metadata_customer" })
    expect(assess({
      preparation: preparation({ subscriptionState: "PAYMENT_PENDING", evidence: [] }),
    })).toMatchObject({ status: "mismatch", reason: "subscription_state" })
  })

  it("does not open voice or treat subscription_create as a renewal", () => {
    expect(assess({
      invoice: invoice({ billingReason: "subscription_create" }),
    })).toMatchObject({ status: "unsupported", reason: "billing_arrangement" })
    expect(isRecurringCommercialInvoice({
      eventType: "invoice.paid",
      billingReason: "subscription_create",
      subscriptionState: "PAYMENT_PENDING",
    })).toBe(false)
  })
})
