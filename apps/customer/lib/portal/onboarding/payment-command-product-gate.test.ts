/**
 * ADMIN-TY-R9-04A: product-aware Stripe gates on the real Portal payment route.
 * Telloya TEST needs independent D10; Complete keeps lane-governed TEST/LIVE.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  providerMode: "stripe_test" as "stripe_test" | "stripe_live" | "fake",
  checkoutCreates: 0,
  priceAmounts: [] as number[],
}))

vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

vi.mock("../../../../../lib/payments/lane-agreement", async original => {
  const actual = await original<typeof import("../../../../../lib/payments/lane-agreement")>()
  return {
    ...actual,
    guardExternalPayment: async () => ({
      configured: mocks.providerMode === "stripe_live",
      mode: mocks.providerMode === "stripe_live" ? "stripe_live" as const : "stripe_test" as const,
      expectedLivemode: mocks.providerMode === "stripe_live",
    }),
  }
})

vi.mock("../../../../../lib/payments", async original => {
  const actual = await original<typeof import("../../../../../lib/payments")>()
  const fake = await import("../../../../../lib/payments/fake")
  return {
    ...actual,
    paymentProviderWithLane: () => {
      const provider = fake.createFakePaymentProvider()
      const createRecurringPrice = provider.createRecurringPrice.bind(provider)
      const createSubscriptionCheckout = provider.createSubscriptionCheckout.bind(provider)
      const retrieveCheckout = provider.retrieveCheckout.bind(provider)
      provider.createRecurringPrice = async input => {
        mocks.priceAmounts.push(input.amountMinor)
        return createRecurringPrice(input)
      }
      provider.createSubscriptionCheckout = async input => {
        mocks.checkoutCreates += 1
        const created = await createSubscriptionCheckout(input)
        const live = mocks.providerMode === "stripe_live"
        return { ...created, livemode: live }
      }
      provider.retrieveCheckout = async id => {
        const found = await retrieveCheckout(id)
        if (!found) return null
        return { ...found, livemode: mocks.providerMode === "stripe_live" }
      }
      return Object.assign(provider, { mode: mocks.providerMode })
    },
  }
})

import { portalCommercialPaymentCommand } from "./payment-command"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const token = "c".repeat(64)
const selector = "VC-26-AB2347"

const basePrepared = {
  status: "success",
  existing: false,
  providerOperationId: "77777777-7777-4777-8777-777777777777",
  priceOperationId: "66666666-6666-4666-8666-666666666666",
  idempotencyKey: "99999999-9999-4999-8999-999999999999",
  priceIdempotencyKey: "88888888-8888-4888-8888-888888888888",
  stripeCustomerId: null,
  stripePriceId: null,
  stripeProductId: null,
  checkoutSessionId: null,
  amountMinor: 8899,
  currency: "GBP",
  cadence: "MONTH",
  customerId: "22222222-2222-4222-8222-222222222222",
  commercialSubscriptionId: "44444444-4444-4444-8444-444444444444",
  acceptanceId: "55555555-5555-4555-8555-555555555555",
  taxBehaviour: "NOT_APPLICABLE",
  guardQuantity: 1,
  guardChargeMinor: 999,
  overageOptIn: false,
  overageCapMinor: null,
  productName: "Telloya" as "Telloya" | "Complete",
  providerOperationStatus: "PENDING",
}

function req(body: unknown) {
  return new NextRequest(`${origin}/api/portal/onboarding/payment`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${portalSessionCookieName()}=${token}`,
    },
    body: JSON.stringify(body),
  })
}

function enableLanePayments() {
  vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkeyxx")
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_placeholdernotarealsecret")
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_COMMERCIAL_CHECKOUT_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED", "")
  mocks.providerMode = "stripe_test"
  mocks.checkoutCreates = 0
  mocks.priceAmounts.length = 0
  mocks.rpc.mockReset()
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === "customer_portal_commercial_payment_prepare_v1") return { ...basePrepared }
    if (name === "payment_prepare_customer_v1") {
      return {
        status: "success",
        providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }
    }
    if (name === "payment_record_customer_map_v1") return { status: "success", stripeCustomerId: "cus_commercialtest1" }
    if (name === "commercial_payment_record_price_v1") return { status: "success" }
    if (name === "commercial_payment_record_checkout_v1") return { status: "success", activated: false }
    if (name === "payment_lane_status_v1") {
      return {
        status: "ready",
        expectedLivemode: mocks.providerMode === "stripe_live",
        supabaseProjectRef: "local",
        evidenceBucket: "local",
      }
    }
    return null
  })
})

afterEach(() => vi.unstubAllEnvs())

describe("portal commercial payment product gates (R9-04A)", () => {
  it("refuses Telloya Stripe TEST without D10 even when generic payments/checkout are on", async () => {
    enableLanePayments()
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body).toMatchObject({
      message: expect.stringMatching(/couldn.t start secure payment|Nothing has been paid/i),
    })
    expect(mocks.checkoutCreates).toBe(0)
    expect(mocks.priceAmounts).toEqual([])
    expect(JSON.stringify(body)).not.toMatch(/cus_|price_|cs_/)
  })

  it("refuses Telloya LIVE unconditionally", async () => {
    enableLanePayments()
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_live")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_placeholdernotarealkeyxx")
    vi.stubEnv("STRIPE_LIVE_ACTIVATION", "enabled")
    mocks.providerMode = "stripe_live"
    // Local lane cannot resolve stripe_live; force provider path via preview+mock.
    // The mocked paymentProviderWithLane still returns stripe_live mode.
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkeyxx")
    mocks.providerMode = "stripe_live"
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(503)
    expect(mocks.checkoutCreates).toBe(0)
  })

  it("allows Complete on lane Stripe TEST without Telloya D10", async () => {
    enableLanePayments()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_commercial_payment_prepare_v1") {
        return { ...basePrepared, productName: "Complete", amountMinor: 8900, guardQuantity: 2, guardChargeMinor: 1998 }
      }
      if (name === "payment_prepare_customer_v1") {
        return {
          status: "success",
          providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        }
      }
      if (name === "payment_record_customer_map_v1") return { status: "success", stripeCustomerId: "cus_commercialtest1" }
      if (name === "commercial_payment_record_price_v1") return { status: "success" }
      if (name === "commercial_payment_record_checkout_v1") return { status: "success", activated: false }
      return null
    })
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.status).toBe("ok")
    expect(body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/sub\//)
    expect(body.message).toMatch(/does not record a payment/)
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.priceAmounts).toEqual([8900])
  })

  it("allows Complete on lane Stripe LIVE without enabling Telloya", async () => {
    enableLanePayments()
    mocks.providerMode = "stripe_live"
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_commercial_payment_prepare_v1") {
        return { ...basePrepared, productName: "Complete", amountMinor: 8900, guardQuantity: 2, guardChargeMinor: 1998 }
      }
      if (name === "payment_prepare_customer_v1") {
        return {
          status: "success",
          providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        }
      }
      if (name === "payment_record_customer_map_v1") return { status: "success", stripeCustomerId: "cus_commercialtest1" }
      if (name === "commercial_payment_record_price_v1") return { status: "success" }
      if (name === "commercial_payment_record_checkout_v1") return { status: "success", activated: false }
      return null
    })
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(200)
    expect(mocks.checkoutCreates).toBe(1)
  })

  it("ignores browser productName and uses backend preparation product", async () => {
    enableLanePayments()
    const forged = await portalCommercialPaymentCommand(req({
      selector,
      productName: "Complete",
      amountMinor: 1,
    }))
    expect(forged.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("keeps Telloya D10 off when the env flag is missing or false", async () => {
    enableLanePayments()
    for (const value of ["", "false", "1", "TRUE"]) {
      vi.stubEnv("TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED", value)
      mocks.checkoutCreates = 0
      const response = await portalCommercialPaymentCommand(req({ selector }))
      expect(response.status).toBe(503)
      expect(mocks.checkoutCreates).toBe(0)
    }
  })

  it("opens Telloya Stripe TEST only when D10 is exactly true", async () => {
    enableLanePayments()
    vi.stubEnv("TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED", "true")
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.status).toBe("ok")
    expect(body.message).toMatch(/does not record a payment/)
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.priceAmounts).toEqual([8899])
  })
})
