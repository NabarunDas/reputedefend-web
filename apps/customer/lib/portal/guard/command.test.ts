import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  declaredLivemodeField: vi.fn(() => ({})),
  provider: {
    retrieveSubscription: vi.fn(),
    createSubscriptionSchedule: vi.fn(),
    createSubscriptionCheckout: vi.fn(),
    createGuardRecoveryCheckout: vi.fn(),
    setCancelAtPeriodEnd: vi.fn(),
    createCustomer: vi.fn(),
  },
}))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))
vi.mock("../../../../../lib/payments", () => ({
  paymentProvider: () => mocks.provider,
  paymentProviderWithLane: () => mocks.provider,
}))
vi.mock("../../../../../lib/payments/lane-agreement", async original => ({
  ...await original<typeof import("../../../../../lib/payments/lane-agreement")>(),
  declaredLivemodeField: mocks.declaredLivemodeField,
}))

import { portalGuardCommand } from "./command"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const token = "c".repeat(64)
const selector = `gd-${"ab".repeat(32)}`
const action = `ca-${"cd".repeat(32)}`

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/portal/guard`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${portalSessionCookieName()}=${token}`,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

const permission = {
  selector,
  actionSelector: action,
  operation: "accept_permission",
  confirmation: { accepted: true, permissionVersion: "GUARD_PERMISSION_V1" },
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "")
  mocks.rpc.mockReset()
  mocks.declaredLivemodeField.mockReset().mockReturnValue({})
  mocks.provider.retrieveSubscription.mockReset()
  mocks.provider.createSubscriptionSchedule.mockReset()
  mocks.provider.createSubscriptionCheckout.mockReset()
  mocks.provider.createGuardRecoveryCheckout.mockReset()
  mocks.provider.setCancelAtPeriodEnd.mockReset()
  mocks.provider.createCustomer.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("portal guard command", () => {
  it("hides the command when the portal gate is off and rejects a forged identifier", async () => {
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "")
    expect((await portalGuardCommand(req(permission))).status).toBe(404)
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    const customer = await portalGuardCommand(req({ ...permission, customerId: key }))
    const subscription = await portalGuardCommand(req({ ...permission, subscriptionId: key }))
    expect(customer.status).toBe(401)
    expect(subscription.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("records permission, consent and a price response without a provider success", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "success", actionStatus: "COMPLETED", permissionId: key })
    const accepted = await portalGuardCommand(req(permission))
    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toEqual({
      status: "ok",
      message: "Guard permission is recorded. Monitoring does not start until ProfileRelaunch activates it.",
    })

    mocks.rpc.mockResolvedValueOnce({ status: "success", actionStatus: "DECLINED" })
    const declined = await portalGuardCommand(req({ ...permission, operation: "decline_permission", confirmation: {} }))
    expect(await declined.json()).toEqual({ status: "ok", message: "Guard permission is declined." })

    mocks.rpc.mockResolvedValueOnce({ status: "success", consentId: key, subscriptionId: key })
    const consent = await portalGuardCommand(req({
      ...permission,
      operation: "accept_consent",
      confirmation: { accepted: true, consentVersion: "GUARD_RECURRING_CONSENT_V1" },
    }))
    expect(await consent.json()).toEqual({
      status: "ok",
      message: "Monthly billing consent is recorded. No subscription is active until a confirmed invoice payment.",
    })

    mocks.rpc.mockResolvedValueOnce({
      status: "success",
      stripeSubscriptionId: "sub_secret",
      stripeCustomerId: "cus_secret",
      newStripePriceId: "price_secret",
      providerOperationId: key,
    })
    const price = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    const priceBody = await price.json()
    expect(priceBody).toEqual({
      status: "ok",
      message: "Your acceptance is recorded. The current price stays in place until the provider schedule is confirmed.",
    })
    expect(JSON.stringify(priceBody)).not.toMatch(/sub_|cus_|price_|paid|successful/i)

    mocks.rpc.mockResolvedValueOnce({ status: "success", offerStatus: "DECLINED" })
    const priceDeclined = await portalGuardCommand(req({ ...permission, operation: "decline_price", confirmation: {} }))
    expect(await priceDeclined.json()).toEqual({
      status: "ok",
      message: "This price change is declined. The current price stays in place.",
    })
  })

  it("does not report checkout as paid when subscriptions are disabled", async () => {
    mocks.rpc.mockResolvedValue({
      status: "success",
      stripeCustomerId: "cus_secret",
      stripePriceId: "price_secret",
      stripeSubscriptionId: "sub_secret",
      providerOperationId: key,
      idempotencyKey: key,
      customerId: key,
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "start_checkout", confirmation: {} }))
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body).toEqual({ message: "Secure Stripe Checkout is not available yet." })
    expect(JSON.stringify(body)).not.toMatch(/paid|successful|sub_|cus_|price_/)
  })

  it("records an immediate cancellation review without promising a refund", async () => {
    mocks.rpc.mockResolvedValue({ status: "success", reviewRequired: true })
    const response = await portalGuardCommand(req({
      ...permission,
      operation: "request_immediate_cancellation",
      confirmation: {},
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "ok",
      message: "Immediate cancellation is with ProfileRelaunch for review. A refund is not promised.",
    })
  })

  it("rejects a stale replay and a signed-out session", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "conflict" })
    expect((await portalGuardCommand(req(permission))).status).toBe(409)
    mocks.rpc.mockResolvedValueOnce(null)
    expect((await portalGuardCommand(req(permission))).status).toBe(401)
    const foreign = await portalGuardCommand(req(permission, { origin: "https://evil.example" }))
    expect(foreign.status).toBe(401)
  })

  const priceSuccess = {
    status: "success",
    providerOperationId: key,
    idempotencyKey: key,
    stripeSubscriptionId: "sub_ok",
    stripeCustomerId: "cus_ok",
    subscriptionItemId: "si_ok",
    oldStripePriceId: "price_old",
    newStripePriceId: "price_new",
    periodEnd: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    providerOperationStatus: "PENDING",
  }
  const checkoutSuccess = {
    status: "success",
    providerOperationId: key,
    idempotencyKey: key,
    stripeCustomerId: "cus_ok",
    stripePriceId: "price_ok",
    customerId: key,
    serviceOrderId: key,
    guardSubscriptionId: key,
    mode: "subscription",
  }
  const cancelSuccess = {
    status: "success",
    providerOperationId: key,
    idempotencyKey: key,
    stripeSubscriptionId: "sub_ok",
    providerOperationStatus: "PENDING",
  }

  it("does not retrieve or create a schedule from a stale price receipt", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("does not record an unrelated existing Stripe schedule as this offer's schedule", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: "sub_sched_other",
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    mocks.rpc.mockResolvedValue({ ...priceSuccess, scheduleId: "sub_sched_ours" })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(200)
    expect(mocks.provider.retrieveSubscription).toHaveBeenCalledWith("sub_ok")
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("does not retrieve or create when current authority is gone before the first provider call", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(commands).toBeGreaterThan(1)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("does not retrieve when the current binding no longer matches the original operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return { ...priceSuccess, providerOperationId: "44444444-4444-4444-8444-444444444444" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not treat a mismatched SUCCEEDED response as the original price operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands === 1) return priceSuccess
        return {
          ...priceSuccess,
          providerOperationId: "44444444-4444-4444-8444-444444444444",
          providerOperationStatus: "SUCCEEDED",
        }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not create a schedule after retrieve when current authority is gone", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands <= 2) return priceSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(mocks.provider.retrieveSubscription).toHaveBeenCalledWith("sub_ok")
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("does not create a schedule after retrieve when period, item or key has changed", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    const changed = [
      { periodEnd: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString() },
      { subscriptionItemId: "si_other" },
      { idempotencyKey: "55555555-5555-4555-8555-555555555555" },
    ]
    for (const delta of changed) {
      mocks.provider.createSubscriptionSchedule.mockReset()
      mocks.rpc.mockReset()
      let commands = 0
      mocks.rpc.mockImplementation(async (name: string) => {
        if (name === "customer_portal_guard_command_v1") {
          commands += 1
          if (commands <= 2) return priceSuccess
          return { ...priceSuccess, ...delta }
        }
        return { status: "success" }
      })
      const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
      expect(response.status).toBe(403)
      expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
      expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
    }
    mocks.provider.createSubscriptionSchedule.mockReset()
    mocks.rpc.mockReset()
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands <= 2) return priceSuccess
        return { status: "success", unapplied: true, reason: "cancel_at_period_end" }
      }
      return { status: "success" }
    })
    const cancelled = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(cancelled.status).toBe(200)
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("rejects a price schedule create when the later recheck names a different operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    mocks.provider.createSubscriptionSchedule.mockResolvedValue({
      id: "sub_sched_created", subscriptionId: "sub_ok", livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands <= 2) return priceSuccess
        return { ...priceSuccess, providerOperationId: "44444444-4444-4444-8444-444444444444" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(403)
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_price_schedule_v1")).toBe(true)
  })

  it("creates a schedule only after the scoped recheck authorizes the exact operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.retrieveSubscription.mockResolvedValue({
      id: "sub_ok", status: "active", customerId: "cus_ok", priceId: "price_old",
      subscriptionItemId: "si_ok", quantity: 1, cancelAtPeriodEnd: false,
      currentPeriodStart: null, currentPeriodEnd: null, scheduleId: null,
      defaultPaymentMethodId: null, metadata: {}, livemode: false,
    })
    mocks.provider.createSubscriptionSchedule.mockResolvedValue({
      id: "sub_sched_created", subscriptionId: "sub_ok", livemode: false,
    })
    mocks.rpc.mockResolvedValue(priceSuccess)
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(200)
    expect(mocks.provider.createSubscriptionSchedule).toHaveBeenCalledWith(expect.objectContaining({
      subscriptionItemId: "si_ok",
      currentPriceId: "price_old",
      nextPriceId: "price_new",
    }))
    expect(mocks.rpc).toHaveBeenCalledWith("guard_record_price_schedule_v1", expect.objectContaining({
      p_operation: key,
      p_schedule_id: "sub_sched_created",
    }))
  })

  it("acknowledges an already-succeeded price schedule without a provider call", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ ...priceSuccess, providerOperationStatus: "SUCCEEDED" })
    const response = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(response.status).toBe(200)
    expect(mocks.provider.retrieveSubscription).not.toHaveBeenCalled()
    expect(mocks.provider.createSubscriptionSchedule).not.toHaveBeenCalled()
  })

  it("does not create checkout or setCancel from a stale Guard receipt", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ status: "unavailable" })
    const checkout = await portalGuardCommand(req({ ...permission, operation: "start_checkout", confirmation: {} }))
    expect(checkout.status).toBe(403)
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
    const cancel = await portalGuardCommand(req({ ...permission, operation: "request_period_end_cancellation", confirmation: {} }))
    expect(cancel.status).toBe(403)
    expect(mocks.provider.setCancelAtPeriodEnd).not.toHaveBeenCalled()
  })

  it("does not create checkout after a scoped recheck invalidates the original operation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.createSubscriptionCheckout.mockResolvedValue({
      id: "cs_ok", url: "https://checkout.stripe.test/sub", mode: "subscription", amountMinor: 0, livemode: false,
    })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands === 1) return checkoutSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "start_checkout", confirmation: {} }))
    expect(response.status).toBe(401)
    expect(commands).toBeGreaterThan(1)
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_record_provider_refs_v1")).toBe(true)
  })

  it("does not setCancel after a scoped recheck invalidates the original cancellation", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.provider.setCancelAtPeriodEnd.mockResolvedValue({ id: "sub_ok", cancelAtPeriodEnd: true })
    let commands = 0
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "customer_portal_guard_command_v1") {
        commands += 1
        if (commands === 1) return cancelSuccess
        return { status: "unavailable" }
      }
      return { status: "success" }
    })
    const response = await portalGuardCommand(req({ ...permission, operation: "request_period_end_cancellation", confirmation: {} }))
    expect(response.status).toBe(401)
    expect(mocks.provider.setCancelAtPeriodEnd).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.every(call => call[0] !== "guard_confirm_cancellation_v1")).toBe(true)
  })

  it("acknowledges a SUCCEEDED checkout without opening Stripe", async () => {
    vi.stubEnv("GUARD_SUBSCRIPTIONS_ENABLED", "true")
    mocks.rpc.mockResolvedValue({ ...checkoutSuccess, providerOperationStatus: "SUCCEEDED" })
    const response = await portalGuardCommand(req({ ...permission, operation: "start_checkout", confirmation: {} }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ confirming: true })
    expect(mocks.provider.createSubscriptionCheckout).not.toHaveBeenCalled()
  })

  it("declares the trusted live lane on Guard price accept only", async () => {
    mocks.declaredLivemodeField.mockReturnValue({ declaredLivemode: "true" })
    mocks.rpc.mockResolvedValue({ status: "success", actionStatus: "COMPLETED" })
    const price = await portalGuardCommand(req({ ...permission, operation: "accept_price", confirmation: { accepted: true } }))
    expect(price.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_guard_command_v1", expect.objectContaining({
      p_data: { accepted: true, declaredLivemode: "true" },
    }))

    mocks.rpc.mockClear()
    mocks.rpc.mockResolvedValue({ status: "success", actionStatus: "COMPLETED", permissionId: key })
    const recorded = await portalGuardCommand(req(permission))
    expect(recorded.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_guard_command_v1", expect.objectContaining({
      p_data: { accepted: true, permissionVersion: "GUARD_PERMISSION_V1" },
    }))
  })
})
