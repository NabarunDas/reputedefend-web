import { describe, expect, it } from "vitest"
import { createFakePaymentProvider } from "./fake"
import {
  commercialCheckoutPreparationOk,
  commercialCheckoutProviderAllowed,
  commercialPaymentReturnUrl,
  initiateCommercialCheckout,
  type CommercialCheckoutPreparation,
} from "./commercial-checkout-initiation"
import { disabledPaymentProvider, type PaymentProvider } from "./provider"

const origin = "https://customer.profilerelaunch.com"
const basePrep = (): CommercialCheckoutPreparation => ({
  providerOperationId: "77777777-7777-4777-8777-777777777777",
  priceOperationId: "66666666-6666-4666-8666-666666666666",
  idempotencyKey: "99999999-9999-4999-8999-999999999999",
  priceIdempotencyKey: "88888888-8888-4888-8888-888888888888",
  customerId: "22222222-2222-4222-8222-222222222222",
  commercialSubscriptionId: "44444444-4444-4444-8444-444444444444",
  acceptanceId: "55555555-5555-4555-8555-555555555555",
  amountMinor: 8899,
  currency: "GBP",
  cadence: "MONTH",
  productName: "Telloya",
  taxBehaviour: "NOT_APPLICABLE",
  guardQuantity: 1,
  guardChargeMinor: 999,
  overageOptIn: false,
  stripeCustomerId: null,
  stripePriceId: null,
  stripeProductId: null,
  checkoutSessionId: null,
  providerOperationStatus: "PENDING",
})

function deps(provider: PaymentProvider, overrides: Partial<Parameters<typeof initiateCommercialCheckout>[1]> = {}) {
  const customers = new Map<string, string>()
  const prices = new Map<string, { priceId: string; productId: string }>()
  const checkouts = new Map<string, string>()
  return {
    provider,
    origin,
    offerRef: "VC-26-AB2347",
    telloyaStripeTestCheckoutAuthorized: false,
    ensureStripeCustomer: async (customerId: string) => {
      const existing = customers.get(customerId)
      if (existing) return existing
      await provider.createCustomer({
        idempotencyKey: `cust-${customerId}`,
        customerId,
      })
      // Map to a durable Stripe-shaped id (fake provider uses cus_test_ with underscores).
      const id = `cus_${customerId.replace(/-/g, "").slice(0, 14)}`
      customers.set(customerId, id)
      return id
    },
    recordPrice: async (operationId: string, priceId: string, productId: string) => {
      prices.set(operationId, { priceId, productId })
      return true
    },
    recordCheckout: async (operationId: string, sessionId: string) => {
      checkouts.set(operationId, sessionId)
      return { ok: true, activated: false }
    },
    ...overrides,
    _prices: prices,
    _checkouts: checkouts,
  }
}

describe("commercial checkout initiation adapter", () => {
  it("creates one fake Checkout for the reserved amount and never activates payment", async () => {
    const provider = createFakePaymentProvider()
    const hooks = deps(provider)
    const result = await initiateCommercialCheckout(basePrep(), hooks)
    expect(result).toMatchObject({ status: "ready", reused: false })
    if (result.status !== "ready") throw new Error("expected ready")
    expect(result.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/sub\//)
    expect(hooks._checkouts.size).toBe(1)
    expect(hooks._prices.size).toBe(1)
    expect(commercialPaymentReturnUrl(origin, "VC-26-AB2347", "success")).toBe(
      "https://customer.profilerelaunch.com/pay/return?offer=VC-26-AB2347&checkout={CHECKOUT_SESSION_ID}&result=success",
    )
    expect(commercialPaymentReturnUrl(origin, "VC-26-AB2347", "cancelled")).toContain("result=cancelled")
    expect(commercialPaymentReturnUrl(origin, "pi_secret", "success")).toBe(`${origin}/pay/return`)
  })

  it("reuses an open Checkout on retry and refuses live mode", async () => {
    const provider = createFakePaymentProvider()
    const hooks = deps(provider)
    const first = await initiateCommercialCheckout(basePrep(), hooks)
    expect(first.status).toBe("ready")
    if (first.status !== "ready") throw new Error("expected ready")
    const sessionId = [...hooks._checkouts.values()][0]
    const priceId = [...hooks._prices.values()][0].priceId
    const customerId = await hooks.ensureStripeCustomer(basePrep().customerId)
    const again = await initiateCommercialCheckout({
      ...basePrep(),
      stripeCustomerId: customerId,
      stripePriceId: priceId,
      checkoutSessionId: sessionId,
    }, hooks)
    expect(again).toMatchObject({ status: "ready", reused: true, checkoutUrl: first.checkoutUrl })
    expect(hooks._checkouts.size).toBe(1)

    expect(commercialCheckoutProviderAllowed({ mode: "stripe_live" }, { productName: "Telloya" })).toEqual({
      ok: false,
      reason: "live_mode_refused",
    })
    expect(commercialCheckoutProviderAllowed({ mode: "stripe_test" }, { productName: "Telloya" })).toEqual({
      ok: false,
      reason: "stripe_test_network_unauthorised",
    })
    expect(commercialCheckoutProviderAllowed(
      { mode: "stripe_test" },
      { productName: "Telloya", telloyaStripeTestCheckoutAuthorized: true },
    )).toEqual({ ok: true })
    expect(commercialCheckoutProviderAllowed({ mode: "stripe_test" }, { productName: "Complete" })).toEqual({ ok: true })
    expect(commercialCheckoutProviderAllowed({ mode: "stripe_live" }, { productName: "Complete" })).toEqual({ ok: true })
    expect(commercialCheckoutProviderAllowed(disabledPaymentProvider(), { productName: "Complete" })).toEqual({
      ok: false,
      reason: "provider_disabled",
    })
  })

  it("refuses invalid preparation, tax, and disabled providers", async () => {
    expect(commercialCheckoutPreparationOk({ ...basePrep(), taxBehaviour: "EXCLUSIVE" as "NOT_APPLICABLE" })).toBe(false)
    expect(commercialCheckoutPreparationOk({ ...basePrep(), amountMinor: 0 })).toBe(false)
    expect(commercialCheckoutPreparationOk({ ...basePrep(), currency: "USD" as "GBP" })).toBe(false)
    const provider = createFakePaymentProvider()
    const refused = await initiateCommercialCheckout(
      { ...basePrep(), taxBehaviour: "EXCLUSIVE" as "NOT_APPLICABLE" },
      deps(provider),
    )
    expect(refused).toEqual({ status: "refused", reason: "preparation_invalid" })
    const network = await initiateCommercialCheckout(basePrep(), deps({ mode: "stripe_test" } as PaymentProvider))
    expect(network).toEqual({ status: "refused", reason: "stripe_test_network_unauthorised" })
  })

  it("returns confirming when the operation already succeeded and on complete sessions", async () => {
    const provider = createFakePaymentProvider()
    const hooks = deps(provider)
    const succeeded = await initiateCommercialCheckout({
      ...basePrep(),
      providerOperationStatus: "SUCCEEDED",
    }, hooks)
    expect(succeeded.status).toBe("confirming")
    if (succeeded.status !== "confirming") throw new Error("expected confirming")
    expect(succeeded.message).toMatch(/We're checking your payment/)
    expect(succeeded.message).not.toMatch(/Nothing has been paid/)

    const opened = await initiateCommercialCheckout(basePrep(), hooks)
    expect(opened.status).toBe("ready")
    const sessionId = [...hooks._checkouts.values()][0]
    const priceId = [...hooks._prices.values()][0].priceId
    const customerId = await hooks.ensureStripeCustomer(basePrep().customerId)
    const stored = (provider as ReturnType<typeof createFakePaymentProvider>).objects.get(sessionId) as {
      status: string
      paymentStatus: string | null
    }
    stored.status = "complete"
    stored.paymentStatus = "paid"
    const complete = await initiateCommercialCheckout({
      ...basePrep(),
      stripeCustomerId: customerId,
      stripePriceId: priceId,
      checkoutSessionId: sessionId,
    }, hooks)
    expect(complete.status).toBe("confirming")
  })

  it("is concurrent-safe for identical preparation keys on the fake provider", async () => {
    const provider = createFakePaymentProvider()
    const hooks = deps(provider)
    const prep = basePrep()
    const [a, b] = await Promise.all([
      initiateCommercialCheckout(prep, hooks),
      initiateCommercialCheckout(prep, hooks),
    ])
    expect(a.status).toBe("ready")
    expect(b.status).toBe("ready")
    if (a.status !== "ready" || b.status !== "ready") throw new Error("expected ready")
    expect(a.checkoutUrl).toBe(b.checkoutUrl)
    expect(hooks._checkouts.size).toBe(1)
  })

  it("refuses provider timeout, malformed Checkout URL, activated record, and price mismatch", async () => {
    const timeoutBase = createFakePaymentProvider()
    const timeoutProvider: PaymentProvider = Object.assign(timeoutBase, {
      createRecurringPrice: async () => {
        throw new Error("provider timeout")
      },
    })
    expect(await initiateCommercialCheckout(basePrep(), deps(timeoutProvider))).toEqual({
      status: "refused",
      reason: "provider_error",
    })

    const urlBase = createFakePaymentProvider()
    const createCheckout = urlBase.createSubscriptionCheckout.bind(urlBase)
    const badUrlProvider: PaymentProvider = Object.assign(urlBase, {
      createSubscriptionCheckout: async (input: Parameters<PaymentProvider["createSubscriptionCheckout"]>[0]) => {
        const created = await createCheckout(input)
        return { ...created, url: "https://evil.example/pay" }
      },
    })
    expect(await initiateCommercialCheckout(basePrep(), deps(badUrlProvider))).toEqual({
      status: "refused",
      reason: "checkout_url_rejected",
    })

    const activated = deps(createFakePaymentProvider(), {
      recordCheckout: async () => ({ ok: true, activated: true }),
    })
    expect(await initiateCommercialCheckout(basePrep(), activated)).toEqual({
      status: "refused",
      reason: "checkout_activated",
    })

    const priceBase = createFakePaymentProvider()
    const mismatchPrice: PaymentProvider = Object.assign(priceBase, {
      createRecurringPrice: async (input: Parameters<PaymentProvider["createRecurringPrice"]>[0]) => ({
        productId: "prod_mismatchprice01",
        priceId: "price_mismatchprice01",
        amountMinor: input.amountMinor + 1,
        livemode: false as const,
      }),
    })
    expect(await initiateCommercialCheckout(basePrep(), deps(mismatchPrice))).toEqual({
      status: "refused",
      reason: "price_mismatch",
    })
  })
})
