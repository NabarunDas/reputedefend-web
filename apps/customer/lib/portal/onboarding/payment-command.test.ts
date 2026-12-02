import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  priceAmounts: [] as number[],
  priceIds: [] as string[],
  checkoutCreates: 0,
  retrieves: 0,
  failPrice: false,
  failRetrieve: false,
  recordedSession: null as string | null,
  resetProvider: true,
  provider: null as {
    objects: Map<string, Record<string, unknown>>
    checkouts: number
  } | null,
}))

vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

vi.mock("../../../../../lib/payments/fake", async () => {
  const actual = await vi.importActual<typeof import("../../../../../lib/payments/fake")>("../../../../../lib/payments/fake")
  let shared: ReturnType<typeof actual.createFakePaymentProvider> | null = null
  return {
    ...actual,
    createFakePaymentProvider: () => {
      if (mocks.resetProvider || !shared) {
        mocks.resetProvider = false
        const provider = actual.createFakePaymentProvider()
        const createRecurringPrice = provider.createRecurringPrice.bind(provider)
        const createSubscriptionCheckout = provider.createSubscriptionCheckout.bind(provider)
        const retrieveCheckout = provider.retrieveCheckout.bind(provider)
        provider.createRecurringPrice = async input => {
          mocks.priceAmounts.push(input.amountMinor)
          const created = await createRecurringPrice(input)
          mocks.priceIds.push(created.priceId)
          if (mocks.failPrice) {
            mocks.failPrice = false
            throw new Error("provider timeout")
          }
          return created
        }
        provider.createSubscriptionCheckout = async input => {
          mocks.checkoutCreates += 1
          return createSubscriptionCheckout(input)
        }
        provider.retrieveCheckout = async id => {
          mocks.retrieves += 1
          if (mocks.failRetrieve) {
            mocks.failRetrieve = false
            throw new Error("provider timeout")
          }
          return retrieveCheckout(id)
        }
        shared = provider
        mocks.provider = provider
      }
      return shared
    },
  }
})

import { openCommercialCheckout, portalCommercialPaymentCommand } from "./payment-command"
import { PaymentsDisabledError, type PaymentProvider } from "../../../../../lib/payments/provider"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const token = "c".repeat(64)
const selector = "VC-26-AB2347"
const customerId = "22222222-2222-4222-8222-222222222222"
const subscriptionId = "44444444-4444-4444-8444-444444444444"
const acceptanceId = "55555555-5555-4555-8555-555555555555"
const priceOperationId = "66666666-6666-4666-8666-666666666666"
const checkoutOperationId = "77777777-7777-4777-8777-777777777777"
const priceKey = "88888888-8888-4888-8888-888888888888"
const checkoutKey = "99999999-9999-4999-8999-999999999999"

const prepared = {
  status: "success",
  existing: false,
  providerOperationId: checkoutOperationId,
  priceOperationId,
  idempotencyKey: checkoutKey,
  priceIdempotencyKey: priceKey,
  stripeCustomerId: null,
  stripePriceId: null,
  stripeProductId: null,
  checkoutSessionId: null,
  amountMinor: 8900,
  currency: "GBP",
  cadence: "MONTH",
  customerId,
  commercialSubscriptionId: subscriptionId,
  acceptanceId,
  taxBehaviour: "NOT_APPLICABLE",
  guardQuantity: 2,
  guardChargeMinor: 1998,
  overageOptIn: true,
  overageCapMinor: 2500,
  productName: "Complete",
  providerOperationStatus: "PENDING",
}

function req(body: unknown, url = `${origin}/api/portal/onboarding/payment`, headers: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      origin: new URL(url).origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${portalSessionCookieName()}=${token}`,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_COMMERCIAL_CHECKOUT_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
  mocks.priceAmounts.length = 0
  mocks.priceIds.length = 0
  mocks.checkoutCreates = 0
  mocks.retrieves = 0
  mocks.failPrice = false
  mocks.failRetrieve = false
  mocks.recordedSession = null
  mocks.resetProvider = true
  mocks.provider = null
  mocks.rpc.mockImplementation(async (name: string, args?: { p_session_id?: string }) => {
    if (name === "customer_portal_commercial_payment_prepare_v1") {
      if (!mocks.recordedSession) return prepared
      return {
        ...prepared,
        existing: true,
        checkoutSessionId: mocks.recordedSession,
        stripeCustomerId: "cus_commercialtest1",
        stripePriceId: mocks.priceIds[0] ?? null,
      }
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
    if (name === "commercial_payment_record_checkout_v1") {
      mocks.recordedSession = args?.p_session_id ?? null
      return { status: "success", activated: false }
    }
    return null
  })
})

afterEach(() => vi.unstubAllEnvs())

describe("commercial payment preparation command", () => {
  it("stays closed when checkout is off and does not call the database", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_CHECKOUT_ENABLED", "")
    expect((await portalCommercialPaymentCommand(req({ selector }))).status).toBe(404)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("accepts only the offer selector from the browser", async () => {
    const extra = await portalCommercialPaymentCommand(req({ selector, amountMinor: 1, customerId }))
    expect(extra.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
    const missing = await portalCommercialPaymentCommand(req({}))
    expect(missing.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("opens one local checkout for the accepted amount and does not treat the URL as payment", async () => {
    const response = await portalCommercialPaymentCommand(req({ selector }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(Object.keys(body).sort()).toEqual(["checkoutUrl", "message", "status"])
    expect(body.status).toBe("ok")
    expect(body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/sub\//)
    expect(body.message).toMatch(/does not record a payment/)
    expect(JSON.stringify(body)).not.toMatch(/cus_|price_|cs_|providerOperationId/)
    expect(mocks.priceAmounts).toEqual([8900])
    expect(mocks.priceIds[0]).toMatch(/^price_[A-Za-z0-9]+$/)
    const names = mocks.rpc.mock.calls.map(call => call[0])
    expect(names).toContain("customer_portal_commercial_payment_prepare_v1")
    expect(names).not.toContain("commercial_payment_evidence")
    const checkout = mocks.rpc.mock.calls.find(call => call[0] === "commercial_payment_record_checkout_v1")
    expect(checkout?.[1]).toMatchObject({ p_operation: checkoutOperationId })
    expect(checkout?.[1].p_session_id).toMatch(/^cs_[A-Za-z0-9]+$/)
  })

  it("reuses the reserved price after a provider timeout and does not activate a succeeded checkout", async () => {
    mocks.failPrice = true
    const failed = await portalCommercialPaymentCommand(req({ selector }))
    expect(failed.status).toBe(503)
    const retried = await portalCommercialPaymentCommand(req({ selector }))
    expect(retried.status).toBe(200)
    expect(mocks.priceAmounts).toEqual([8900, 8900])
    expect(mocks.priceIds[0]).toBe(mocks.priceIds[1])
    expect(mocks.priceAmounts.reduce((sum, amount) => sum + amount, 0)).toBe(17800)

    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_commercial_payment_prepare_v1") {
        return { ...prepared, providerOperationStatus: "SUCCEEDED", stripePriceId: mocks.priceIds[0] }
      }
      return { status: "success", activated: true }
    })
    const before = mocks.priceIds.length
    const confirming = await portalCommercialPaymentCommand(req({ selector }))
    expect(confirming.status).toBe(200)
    const confirmingBody = await confirming.json()
    expect(confirmingBody).toMatchObject({
      status: "confirming",
      message: "We're checking your payment. Your payment is not yet confirmed in your account, and your service hasn't started. If you completed Checkout, please don't start another payment while verification is in progress.",
    })
    expect(JSON.stringify(confirmingBody)).not.toMatch(/Nothing has been paid/)
    expect(JSON.stringify(confirmingBody)).toMatch(/don't start another payment/)
    expect(JSON.stringify(confirmingBody)).not.toMatch(/checkoutUrl|ACTIVE/)
    expect(mocks.priceIds).toHaveLength(before)
    expect(mocks.rpc.mock.calls.filter(call => call[0] === "commercial_payment_record_checkout_v1")).toHaveLength(1)
  })

  it("does not reserve a provider checkout when tax is not supported", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_commercial_payment_prepare_v1") {
        return { status: "unsupported", cadence: "MONTH", currency: "GBP", taxBehaviour: "EXCLUSIVE" }
      }
      return null
    })
    const refused = await portalCommercialPaymentCommand(req({ selector }))
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ message: expect.stringMatching(/not ready for secure payment/) })
    expect(mocks.priceAmounts).toEqual([])
    expect(mocks.checkoutCreates).toBe(0)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_portal_commercial_payment_prepare_v1"])

    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_commercial_payment_prepare_v1") return { ...prepared, taxBehaviour: "INCLUSIVE" }
      return { status: "success", activated: true }
    })
    const provider = { mode: "fake" } as PaymentProvider
    const asPrepared = (row: Record<string, unknown>) => row as unknown as Parameters<typeof openCommercialCheckout>[1]
    await expect(openCommercialCheckout(origin, asPrepared({ ...prepared, taxBehaviour: "EXCLUSIVE" }), provider, selector)).rejects.toBeInstanceOf(PaymentsDisabledError)
    await expect(openCommercialCheckout(origin, asPrepared({ ...prepared, taxBehaviour: "INCLUSIVE" }), provider, selector)).rejects.toBeInstanceOf(PaymentsDisabledError)
    mocks.rpc.mockClear()
    const blocked = await portalCommercialPaymentCommand(req({ selector }))
    expect(blocked.status).toBe(503)
    expect(mocks.priceAmounts).toEqual([])
    expect(mocks.checkoutCreates).toBe(0)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["customer_portal_commercial_payment_prepare_v1"])
  })

  it("reuses one verified open Checkout for repeated and different request keys", async () => {
    const first = await portalCommercialPaymentCommand(req({ selector }))
    const firstBody = await first.json()
    expect(first.status).toBe(200)
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.recordedSession).toMatch(/^cs_[A-Za-z0-9]+$/)
    const again = await portalCommercialPaymentCommand(req({ selector }))
    const againBody = await again.json()
    expect(again.status).toBe(200)
    expect(againBody.checkoutUrl).toBe(firstBody.checkoutUrl)
    const otherKey = "12121212-1212-4121-8121-121212121212"
    const different = await portalCommercialPaymentCommand(req({ selector }, `${origin}/api/portal/onboarding/payment`, {
      "idempotency-key": otherKey,
    }))
    const differentBody = await different.json()
    expect(different.status).toBe(200)
    expect(differentBody.checkoutUrl).toBe(firstBody.checkoutUrl)
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.retrieves).toBe(2)
    expect(mocks.rpc.mock.calls.filter(call => call[0] === "commercial_payment_record_checkout_v1")).toHaveLength(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("commercial_payment_evidence")
    expect(JSON.stringify(againBody)).not.toMatch(/activated|ACTIVE/)
  })

  it("reuses a realistic cs_test Checkout session and does not expose internal ids", async () => {
    const opened = await portalCommercialPaymentCommand(req({ selector }))
    expect(opened.status).toBe(200)
    const realistic = "cs_test_a1B2c3D4e5F6g7H8i9J0k1L2"
    const stored = mocks.provider?.objects.get(mocks.recordedSession || "")
    expect(stored).toBeTruthy()
    stored!.id = realistic
    mocks.provider?.objects.set(realistic, stored!)
    mocks.recordedSession = realistic
    const again = await portalCommercialPaymentCommand(req({ selector }, `${origin}/api/portal/onboarding/payment`, {
      "idempotency-key": "14141414-1414-4141-8141-141414141414",
    }))
    expect(again.status).toBe(200)
    const body = await again.json()
    expect(body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/sub\//)
    expect(mocks.checkoutCreates).toBe(1)
    expect(JSON.stringify(body)).not.toContain(customerId)
    expect(JSON.stringify(body)).not.toContain(acceptanceId)
    expect(JSON.stringify(body)).not.toContain(realistic)
  })

  it("fails closed for an expired Checkout and shows confirmation pending when the session is unsettled", async () => {
    const opened = await portalCommercialPaymentCommand(req({ selector }))
    expect(opened.status).toBe(200)
    const session = mocks.provider?.objects.get(mocks.recordedSession || "")
    expect(session).toBeTruthy()
    session!.status = "expired"
    const expired = await portalCommercialPaymentCommand(req({ selector }))
    expect(expired.status).toBe(409)
    const expiredBody = await expired.json()
    expect(expiredBody).toMatchObject({ message: expect.stringMatching(/can no longer be used/) })
    expect(JSON.stringify(expiredBody)).not.toMatch(/Nothing has been paid/)
    expect(JSON.stringify(expiredBody)).toMatch(/don't start another payment/)
    session!.status = "canceled"
    const cancelled = await portalCommercialPaymentCommand(req({ selector }, `${origin}/api/portal/onboarding/payment`, {
      "idempotency-key": "13131313-1313-4131-8131-131313131313",
    }))
    expect(cancelled.status).toBe(409)
    session!.status = "complete"
    session!.paymentStatus = "unpaid"
    const unsettled = await portalCommercialPaymentCommand(req({ selector }))
    const unsettledBody = await unsettled.json()
    expect(unsettled.status).toBe(200)
    expect(unsettledBody).toMatchObject({
      status: "confirming",
      message: "We're checking your payment. Your payment is not yet confirmed in your account, and your service hasn't started. If you completed Checkout, please don't start another payment while verification is in progress.",
    })
    expect(JSON.stringify(unsettledBody)).not.toMatch(/Nothing has been paid/)
    expect(JSON.stringify(unsettledBody)).toMatch(/don't start another payment/)
    expect(JSON.stringify(unsettledBody)).not.toMatch(/checkoutUrl|ACTIVE/)
    session!.status = "open"
    session!.paymentStatus = "paid"
    const paid = await portalCommercialPaymentCommand(req({ selector }))
    expect(await paid.json()).toMatchObject({ status: "confirming" })
    session!.paymentStatus = "processing"
    const processing = await portalCommercialPaymentCommand(req({ selector }))
    expect(await processing.json()).toMatchObject({ status: "confirming" })
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.rpc.mock.calls.filter(call => call[0] === "commercial_payment_record_checkout_v1")).toHaveLength(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("commercial_payment_evidence")
  })

  it("retries a Checkout retrieve timeout and refuses a mismatched customer, metadata, or livemode", async () => {
    const opened = await portalCommercialPaymentCommand(req({ selector }))
    const openedBody = await opened.json()
    expect(opened.status).toBe(200)
    mocks.failRetrieve = true
    const timedOut = await portalCommercialPaymentCommand(req({ selector }))
    expect(timedOut.status).toBe(503)
    const retried = await portalCommercialPaymentCommand(req({ selector }))
    expect(retried.status).toBe(200)
    expect((await retried.json()).checkoutUrl).toBe(openedBody.checkoutUrl)
    const session = mocks.provider?.objects.get(mocks.recordedSession || "")
    session!.customerId = "cus_othercustomer1"
    const customer = await portalCommercialPaymentCommand(req({ selector }))
    expect(customer.status).toBe(409)
    expect(await customer.json()).toMatchObject({ message: expect.stringMatching(/does not match this offer/) })
    session!.customerId = "cus_commercialtest1"
    const metadata = session!.metadata as Record<string, string>
    metadata.acceptanceId = "99999999-9999-4999-8999-999999999998"
    const metadataMismatch = await portalCommercialPaymentCommand(req({ selector }))
    expect(metadataMismatch.status).toBe(409)
    metadata.acceptanceId = acceptanceId
    metadata.extra = "no"
    const extra = await portalCommercialPaymentCommand(req({ selector }))
    expect(extra.status).toBe(409)
    delete metadata.extra
    session!.livemode = true
    const live = await portalCommercialPaymentCommand(req({ selector }))
    expect(live.status).toBe(409)
    session!.livemode = false
    session!.amountMinor = 0
    const zero = await portalCommercialPaymentCommand(req({ selector }))
    expect(zero.status).toBe(409)
    session!.amountMinor = null
    const missingAmount = await portalCommercialPaymentCommand(req({ selector }))
    expect(missingAmount.status).toBe(409)
    session!.amountMinor = 1
    const wrongAmount = await portalCommercialPaymentCommand(req({ selector }))
    expect(wrongAmount.status).toBe(409)
    session!.amountMinor = 8900
    mocks.recordedSession = "cs_missing00000001"
    const missing = await portalCommercialPaymentCommand(req({ selector }))
    expect(missing.status).toBe(409)
    expect(mocks.checkoutCreates).toBe(1)
    expect(mocks.rpc.mock.calls.filter(call => call[0] === "commercial_payment_record_checkout_v1")).toHaveLength(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("commercial_payment_evidence")
  })

  it("does not reserve a checkout on a deployed lane when payments are not enabled", async () => {
    const preview = "https://commercial-pay.vercel.app"
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_URL", "commercial-pay.vercel.app")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    const response = await portalCommercialPaymentCommand(req({ selector }, `${preview}/api/portal/onboarding/payment`))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/Payment setup is being prepared/) })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.priceAmounts).toEqual([])
  })
})
