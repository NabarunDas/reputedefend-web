import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => {
  class Disabled extends Error { name = "PaymentsDisabledError" }
  return {
    rpc: vi.fn(),
    Disabled,
    provider: {
      createCustomer: vi.fn(async () => { throw new Disabled() }),
      createSubscriptionCheckout: vi.fn(async (): Promise<{ id: string; url: string; mode: string; amountMinor: number; livemode: boolean }> => { throw new Disabled() }),
      createSetupCheckout: vi.fn(async () => { throw new Disabled() }),
      createGuardRecoveryCheckout: vi.fn(async (): Promise<{ id: string; url: string; mode: string; amountMinor: number; livemode: boolean }> => { throw new Disabled() }),
      setCancelAtPeriodEnd: vi.fn(),
    },
  }
})
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => mocks,
  tokenHash: (value: string) => `hash:${value}`,
  validToken: (value?: string) => !!value && value.length === 64,
}))
vi.mock("../../../../lib/payments", () => ({
  paymentProvider: () => mocks.provider,
}))
vi.mock("../../../../lib/payments/provider", () => ({
  PaymentsDisabledError: mocks.Disabled,
}))

import { POST as guardPost } from "@/app/api/action/guard-subscription/route"
import { sessionCookie } from "@/lib/config"

const origin = "https://customer.profilerelaunch.com"
function req(body: unknown) {
  return new NextRequest(`${origin}/api/action/guard-subscription`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: `${sessionCookie}=${"c".repeat(64)}`,
      "idempotency-key": "33333333-3333-4333-8333-333333333333",
    },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_AUTH_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
  mocks.provider.createSubscriptionCheckout.mockReset()
  mocks.provider.createGuardRecoveryCheckout.mockReset()
  mocks.provider.createSetupCheckout.mockReset()
  mocks.provider.createCustomer.mockReset()
  mocks.provider.setCancelAtPeriodEnd.mockReset()
  mocks.provider.createSubscriptionCheckout.mockImplementation(async (): Promise<{ id: string; url: string; mode: string; amountMinor: number; livemode: boolean }> => { throw new mocks.Disabled() })
  mocks.provider.createGuardRecoveryCheckout.mockImplementation(async (): Promise<{ id: string; url: string; mode: string; amountMinor: number; livemode: boolean }> => { throw new mocks.Disabled() })
  mocks.provider.createSetupCheckout.mockImplementation(async () => { throw new mocks.Disabled() })
  mocks.provider.createCustomer.mockImplementation(async () => { throw new mocks.Disabled() })
  mocks.provider.setCancelAtPeriodEnd.mockImplementation(async () => { throw new mocks.Disabled() })
})
afterEach(() => vi.unstubAllEnvs())

describe("customer Guard subscription HTTP", () => {
  it("denies customer provider mutations when GUARD_SUBSCRIPTIONS_ENABLED is unset", async () => {
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(403)
    expect(await checkout.json()).toMatchObject({ reason: "subscriptions_disabled" })
    expect(mocks.rpc).not.toHaveBeenCalled()
    const recovery = await guardPost(req({ operation: "start_recovery" }))
    expect(recovery.status).toBe(403)
    expect(mocks.provider.createGuardRecoveryCheckout).not.toHaveBeenCalled()
  })

  it("still denies Guard mutations when Stripe test mode is on but the subscription flag is false", async () => {
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_dummy_key_value")
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "false")
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(403)
    expect(await checkout.json()).toMatchObject({ reason: "subscriptions_disabled" })
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })

  it("fails closed when Stripe is disabled and does not invent a refund", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({
      status: "success",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      mode: "subscription",
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(503)
    expect(await checkout.json()).toMatchObject({ status: "disabled" })
    mocks.rpc.mockResolvedValue({ status: "success", reviewRequired: true })
    const immediate = await guardPost(req({ operation: "request_immediate_cancellation" }))
    expect(immediate.status).toBe(200)
    expect(JSON.stringify(await immediate.json())).toMatch(/not promised/)
  })

  it("starts Guard recovery Checkout with guardSubscriptionId and never uses Managed setup", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createGuardRecoveryCheckout.mockResolvedValue({
      id: "cs_guard_recovery", url: "https://checkout.stripe.test/guard-recovery", mode: "setup", amountMinor: 0, livemode: false,
    })
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "setup",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    })
    const recovery = await guardPost(req({ operation: "start_recovery" }))
    expect(recovery.status).toBe(200)
    expect(mocks.provider.createGuardRecoveryCheckout).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
    }))
    expect(mocks.provider.createSetupCheckout).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })

  it("does not return an untrusted Guard Checkout or recovery URL", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_evil", url: "https://checkout.stripe.com@evil.example/pay", mode: "subscription", amountMinor: 0, livemode: false,
    })
    mocks.provider.createGuardRecoveryCheckout.mockResolvedValue({
      id: "cs_evil_recovery", url: "https://evil.example/checkout.stripe.com", mode: "setup", amountMinor: 0, livemode: false,
    })
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "subscription",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(503)
    expect(checkout.headers.get("location")).toBeNull()
    expect(await checkout.text()).not.toContain("evil.example")
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "setup",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    })
    const recovery = await guardPost(req({ operation: "start_recovery" }))
    expect(recovery.status).toBe(503)
    expect(recovery.headers.get("location")).toBeNull()
    expect(await recovery.text()).not.toContain("evil.example")
  })

  it("sends the exact included trial_end when 72 hours remain", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    const trialEnd = new Date(Date.now() + 72 * 3600 * 1000).toISOString()
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_trial", url: "https://checkout.stripe.test/sub", mode: "subscription", amountMinor: 0, livemode: false,
    })
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "subscription",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      trialEnd,
      includedEndAt: trialEnd,
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(200)
    expect(mocks.provider.createSubscriptionCheckout).toHaveBeenCalledWith(expect.objectContaining({
      trialEnd: Math.floor(Date.parse(trialEnd) / 1000),
    }))
  })

  it("makes zero subscription provider calls when 47 hours of included Guard remain", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    const includedEndAt = new Date(Date.now() + 47 * 3600 * 1000).toISOString()
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "subscription",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      includedEndAt,
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(403)
    expect(await checkout.json()).toMatchObject({ reason: "included_trial_window_unsupported" })
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })

  it("uses immediate normal paid Checkout when the included period has already ended", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_paid", url: "https://checkout.stripe.test/sub", mode: "subscription", amountMinor: 0, livemode: false,
    })
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "subscription",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      includedEndAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(200)
    expect(mocks.provider.createSubscriptionCheckout).toHaveBeenCalled()
    const calls = mocks.provider.createSubscriptionCheckout.mock.calls as unknown as Array<[{ trialEnd?: number }]>
    expect(calls[0][0].trialEnd).toBeUndefined()
  })

  it("does not create checkout or setCancel from a stale OTP Guard receipt", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(401)
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
    expect(mocks.provider.createGuardRecoveryCheckout).not.toHaveBeenCalled()
    const cancel = await guardPost(req({ operation: "request_period_end_cancellation" }))
    expect(cancel.status).toBe(401)
    expect(mocks.provider.setCancelAtPeriodEnd).not.toHaveBeenCalled()
  })

  it("does not create checkout after a scoped recheck invalidates the original OTP operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_ok", url: "https://checkout.stripe.test/sub", mode: "subscription", amountMinor: 0, livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_guard_subscription_command_v1") {
        commands += 1
        if (commands === 1) {
          return {
            status: "success",
            mode: "subscription",
            providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            idempotencyKey: "33333333-3333-4333-8333-333333333333",
            stripeCustomerId: "cus_ok",
            stripePriceId: "price_test",
            customerId: "22222222-2222-4222-8222-222222222222",
            serviceOrderId: "55555555-5555-4555-8555-555555555555",
            guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          }
        }
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(401)
    expect(commands).toBeGreaterThan(1)
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_provider_refs_v1")).toBe(true)
  })

  it("does not setCancel after a scoped recheck invalidates the original OTP cancellation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.setCancelAtPeriodEnd.mockResolvedValue({ id: "sub_ok", cancelAtPeriodEnd: true })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_guard_subscription_command_v1") {
        commands += 1
        if (commands === 1) {
          return {
            status: "success",
            providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            idempotencyKey: "33333333-3333-4333-8333-333333333333",
            stripeSubscriptionId: "sub_ok",
            providerOperationStatus: "PENDING",
          }
        }
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const cancel = await guardPost(req({ operation: "request_period_end_cancellation" }))
    expect(cancel.status).toBe(401)
    expect(mocks.provider.setCancelAtPeriodEnd).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_confirm_cancellation_v1")).toBe(true)
  })

  it("rejects a later OTP recheck that names a different provider operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_ok", url: "https://checkout.stripe.test/sub", mode: "subscription", amountMinor: 0, livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_guard_subscription_command_v1") {
        commands += 1
        const base = {
          status: "success",
          mode: "subscription",
          idempotencyKey: "33333333-3333-4333-8333-333333333333",
          stripeCustomerId: "cus_ok",
          stripePriceId: "price_test",
          customerId: "22222222-2222-4222-8222-222222222222",
          serviceOrderId: "55555555-5555-4555-8555-555555555555",
          guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        }
        if (commands === 1) return { ...base, providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
        return { ...base, providerOperationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }
      }
      return { status: "success" }
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(401)
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })

  it("acknowledges a SUCCEEDED OTP checkout without opening Stripe", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({
      status: "success",
      mode: "subscription",
      providerOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      stripeCustomerId: "cus_ok",
      stripePriceId: "price_test",
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceOrderId: "55555555-5555-4555-8555-555555555555",
      guardSubscriptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      providerOperationStatus: "SUCCEEDED",
    })
    const checkout = await guardPost(req({ operation: "start_checkout" }))
    expect(checkout.status).toBe(200)
    expect(await checkout.json()).toMatchObject({ confirming: true })
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })
})
