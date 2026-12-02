import { describe, expect, it } from "vitest"
import { createFakePaymentProvider } from "../../../../lib/payments/fake"
import type { CommercialCheckoutPreparation } from "../../../../lib/payments/commercial-checkout-initiation"
import { emptyTelloyaBilling, prepareTelloyaCheckout, startTelloyaCheckout } from "./telloya-checkout"
import { acceptTelloyaOffer } from "./telloya-offer-delivery"
import { prepareTelloyaOffer, sendTelloyaOffer } from "./telloya-offer"
import {
  initiateTelloyaCommercialCheckout,
  telloyaCheckoutPlanAmountAllowed,
  telloyaCommercialCheckoutReturnState,
} from "./telloya-checkout-initiation"
import { telloyaProposedMonthlyMinor } from "./telloya-catalogue-proposal"

const origin = "https://customer.profilerelaunch.com"

function prep(amountMinor: number, guardQuantity: number, guardChargeMinor: number): CommercialCheckoutPreparation {
  return {
    providerOperationId: "77777777-7777-4777-8777-777777777777",
    priceOperationId: "66666666-6666-4666-8666-666666666666",
    idempotencyKey: "99999999-9999-4999-8999-999999999999",
    priceIdempotencyKey: "88888888-8888-4888-8888-888888888888",
    customerId: "22222222-2222-4222-8222-222222222222",
    commercialSubscriptionId: "44444444-4444-4444-8444-444444444444",
    acceptanceId: "55555555-5555-4555-8555-555555555555",
    amountMinor,
    currency: "GBP",
    cadence: "MONTH",
    productName: "Telloya",
    taxBehaviour: "NOT_APPLICABLE",
    guardQuantity,
    guardChargeMinor,
    overageOptIn: false,
    stripeCustomerId: null,
    stripePriceId: null,
    stripeProductId: null,
    checkoutSessionId: null,
    providerOperationStatus: "PENDING",
  }
}

function planGate(overrides: Partial<Parameters<typeof telloyaCheckoutPlanAmountAllowed>[0]> = {}) {
  return {
    tier: "GROWTH" as const,
    guardLocations: 1,
    amountMinor: 8899,
    guardChargeMinor: 999,
    agreementStatus: "APPROVED",
    agreementHash: "agreement-hash",
    taxApproval: "APPROVED",
    offerStatus: "ACCEPTED",
    pendingAmendment: false,
    businessAuthorityVerified: true,
    customerMatches: true,
    fixture: false,
    ...overrides,
  }
}

function hooks(provider = createFakePaymentProvider()) {
  const customers = new Map<string, string>()
  const checkouts = new Map<string, string>()
  return {
    provider,
    origin,
    offerRef: "VC-26-AB2347",
    telloyaStripeTestCheckoutAuthorized: false as boolean | undefined,
    ensureStripeCustomer: async (customerId: string) => {
      const existing = customers.get(customerId)
      if (existing) return existing
      await provider.createCustomer({ idempotencyKey: `c-${customerId}`, customerId })
      const id = `cus_${customerId.replace(/-/g, "").slice(0, 14)}`
      customers.set(customerId, id)
      return id
    },
    recordPrice: async () => true,
    recordCheckout: async (operationId: string, sessionId: string) => {
      checkouts.set(operationId, sessionId)
      return { ok: true, activated: false }
    },
    _checkouts: checkouts,
  }
}

describe("Telloya checkout plan amount gates", () => {
  it("accepts Basic/Growth/Pro with Guard totals including £88.99 and £98.98", () => {
    expect(telloyaProposedMonthlyMinor("BASIC", 0)).toBe(4900)
    expect(telloyaProposedMonthlyMinor("GROWTH", 0)).toBe(7900)
    expect(telloyaProposedMonthlyMinor("PRO", 0)).toBe(12000)
    expect(telloyaProposedMonthlyMinor("GROWTH", 1)).toBe(8899)
    expect(telloyaProposedMonthlyMinor("GROWTH", 2)).toBe(9898)
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ tier: "BASIC", amountMinor: 4900, guardLocations: 0, guardChargeMinor: 0 })).ok).toBe(true)
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ tier: "GROWTH", amountMinor: 8899, guardLocations: 1, guardChargeMinor: 999 })).ok).toBe(true)
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ tier: "GROWTH", amountMinor: 9898, guardLocations: 2, guardChargeMinor: 1998 })).ok).toBe(true)
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ tier: "PRO", amountMinor: 12999, guardLocations: 1, guardChargeMinor: 999 })).ok).toBe(true)
  })

  it("accepts approved Custom only and refuses tampered or unapproved amounts", () => {
    expect(telloyaCheckoutPlanAmountAllowed(planGate({
      tier: "CUSTOM",
      approvedCustomBaseMinor: 15000,
      amountMinor: 15999,
      guardLocations: 1,
      guardChargeMinor: 999,
    })).ok).toBe(true)
    expect(telloyaCheckoutPlanAmountAllowed(planGate({
      tier: "CUSTOM",
      approvedCustomBaseMinor: null,
      amountMinor: 15000,
      guardLocations: 0,
      guardChargeMinor: 0,
    }))).toEqual({ ok: false, reason: "custom_unapproved" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ amountMinor: 8900 }))).toEqual({ ok: false, reason: "amount_mismatch" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ guardChargeMinor: 1000 }))).toEqual({ ok: false, reason: "guard_charge_mismatch" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ taxApproval: "UNAPPROVED" }))).toEqual({ ok: false, reason: "tax_unapproved" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ agreementStatus: "DRAFT", agreementHash: null }))).toEqual({ ok: false, reason: "agreement_unapproved" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ pendingAmendment: true }))).toEqual({ ok: false, reason: "amendment_pending" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ customerMatches: false }))).toEqual({ ok: false, reason: "customer_mismatch" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ businessAuthorityVerified: false }))).toEqual({ ok: false, reason: "authority_unverified" })
    expect(telloyaCheckoutPlanAmountAllowed(planGate({ offerStatus: "OFFERED" }))).toEqual({ ok: false, reason: "offer_not_accepted" })
  })
})

describe("Telloya commercial Checkout initiation", () => {
  it("keeps the operational stub closed and return route verifying-only", () => {
    const draft = prepareTelloyaOffer([], {
      demoStatus: "COMPLETED",
      businessAuthorityVerified: true,
      exceptionRequested: false,
      planCode: "growth",
      planStatus: "APPROVED",
      planVersionId: "22222222-2222-4222-8222-222222222222",
      amountPence: 7900,
      includedMinutes: 300,
      guardLocations: 1,
      voiceLocations: 1,
      phoneNumbers: 1,
      overageOptIn: false,
      overageCapPence: null,
      fixture: false,
    })
    const sent = sendTelloyaOffer(draft.versions, { agreementStatus: "APPROVED", taxApproval: "APPROVED" })
    const accepted = acceptTelloyaOffer({
      versions: sent.versions,
      amendments: [],
      version: 1,
      identityVerified: true,
      businessMatches: true,
      agreementHash: "agreement-hash",
      recurringConsent: true,
    })
    const offer = accepted.versions[0]!
    const prepared = prepareTelloyaCheckout(offer, {
      agreementStatus: "APPROVED",
      agreementHash: "agreement-hash",
      taxApproval: "APPROVED",
    })
    expect(startTelloyaCheckout(emptyTelloyaBilling(), prepared.intent!).result).toBe("not_created")
    expect(telloyaCommercialCheckoutReturnState()).toEqual({
      state: "verifying",
      message: "We're checking your payment. Your payment is not yet confirmed in your account, and your service hasn't started. If you completed Checkout, please don't start another payment while verification is in progress.",
    })
    expect(telloyaCommercialCheckoutReturnState().message).not.toMatch(/Nothing has been paid/)
  })

  it("creates fake Checkout for Growth + one Guard and Growth + two Guards", async () => {
    for (const [locations, amount, charge] of [[1, 8899, 999], [2, 9898, 1998]] as const) {
      const provider = createFakePaymentProvider()
      const result = await initiateTelloyaCommercialCheckout({
        preparation: prep(amount, locations, charge),
        plan: planGate({ guardLocations: locations, amountMinor: amount, guardChargeMinor: charge }),
        deps: hooks(provider),
      })
      expect(result.status).toBe("ready")
      if (result.status !== "ready") throw new Error("expected ready")
      expect(result.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/sub\//)
      expect(result.billing.state).toBe("verifying")
    }
  })

  it("creates fake Checkout for Basic, Pro, and approved Custom", async () => {
    const cases = [
      { tier: "BASIC" as const, amount: 4900, locations: 0, charge: 0 },
      { tier: "PRO" as const, amount: 12999, locations: 1, charge: 999 },
    ]
    for (const row of cases) {
      const result = await initiateTelloyaCommercialCheckout({
        preparation: prep(row.amount, row.locations, row.charge),
        plan: planGate({
          tier: row.tier,
          amountMinor: row.amount,
          guardLocations: row.locations,
          guardChargeMinor: row.charge,
        }),
        deps: hooks(),
      })
      expect(result.status).toBe("ready")
    }
    const custom = await initiateTelloyaCommercialCheckout({
      preparation: prep(15999, 1, 999),
      plan: planGate({
        tier: "CUSTOM",
        approvedCustomBaseMinor: 15000,
        amountMinor: 15999,
        guardLocations: 1,
        guardChargeMinor: 999,
      }),
      deps: hooks(),
    })
    expect(custom.status).toBe("ready")
  })

  it("refuses Stripe TEST network without D10 authorisation and refuses amount/Guard tamper", async () => {
    const unauthorised = await initiateTelloyaCommercialCheckout({
      preparation: prep(8899, 1, 999),
      plan: planGate(),
      deps: { ...hooks({ mode: "stripe_test" } as ReturnType<typeof createFakePaymentProvider>), provider: { mode: "stripe_test" } as ReturnType<typeof createFakePaymentProvider> },
    })
    expect(unauthorised).toMatchObject({ status: "refused", reason: "stripe_test_network_unauthorised" })

    const tampered = await initiateTelloyaCommercialCheckout({
      preparation: prep(8900, 1, 999),
      plan: planGate({ amountMinor: 8899 }),
      deps: hooks(),
    })
    expect(tampered).toMatchObject({ status: "refused", reason: "preparation_amount_mismatch" })

    const wrongProduct = await initiateTelloyaCommercialCheckout({
      preparation: { ...prep(8899, 1, 999), productName: "Complete" },
      plan: planGate(),
      deps: hooks(),
    })
    expect(wrongProduct).toMatchObject({ status: "refused", reason: "product_not_telloya" })
  })

  it("reuses one Checkout across concurrent identical initiations", async () => {
    const provider = createFakePaymentProvider()
    const shared = hooks(provider)
    const input = {
      preparation: prep(8899, 1, 999),
      plan: planGate(),
      deps: shared,
    }
    const [a, b] = await Promise.all([
      initiateTelloyaCommercialCheckout(input),
      initiateTelloyaCommercialCheckout(input),
    ])
    expect(a.status).toBe("ready")
    expect(b.status).toBe("ready")
    if (a.status !== "ready" || b.status !== "ready") throw new Error("expected ready")
    expect(a.checkoutUrl).toBe(b.checkoutUrl)
    expect(shared._checkouts.size).toBe(1)
  })

  it("keeps success redirect verifying and refuses provider errors without marking paid", async () => {
    expect(telloyaCommercialCheckoutReturnState().state).toBe("verifying")
    const failing = createFakePaymentProvider()
    Object.assign(failing, {
      createRecurringPrice: async () => {
        throw new Error("stripe timeout")
      },
    })
    const refused = await initiateTelloyaCommercialCheckout({
      preparation: prep(8899, 1, 999),
      plan: planGate(),
      deps: hooks(failing),
    })
    expect(refused).toMatchObject({ status: "refused", reason: "provider_error" })
    expect(refused.billing.state).toBe("none")
  })
})
