import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), construct: vi.fn() }))
vi.mock("@/lib/auth/backend", () => ({ backend: () => mocks }))
vi.mock("../../../../lib/payments/stripe", () => ({
  constructStripeEvent: (...args: unknown[]) => mocks.construct(...args),
}))

import { handleStripeWebhook } from "./webhook"

const origin = "https://admin.profilerelaunch.com"

function req(raw: string, signature = "t=1,v1=sig") {
  return new NextRequest(`${origin}/api/webhooks/stripe`, {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: raw,
  })
}

beforeEach(() => {
  mocks.rpc.mockReset()
  mocks.construct.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("stripe webhook", () => {
  it("fails closed without a webhook secret and never parses before verification", async () => {
    const denied = await handleStripeWebhook(req("{\"id\":\"evt\"}"), {})
    expect(denied.status).toBe(503)
    expect(mocks.construct).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("verifies the raw body and enqueues one event receipt", async () => {
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkey")
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret_value")
    mocks.construct.mockReturnValue({ id: "evt_1", type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_1" } } })
    mocks.rpc.mockResolvedValue({ status: "success", duplicate: false })
    const raw = "{\"id\":\"evt_1\",\"type\":\"checkout.session.completed\"}"
    const ok = await handleStripeWebhook(req(raw, "t=1,v1=good"))
    expect(ok.status).toBe(200)
    expect(mocks.construct).toHaveBeenCalledWith(raw, "t=1,v1=good", "whsec_test_secret_value")
    expect(mocks.rpc).toHaveBeenCalledWith("payment_receive_stripe_event_v1", {
      p_event_id: "evt_1", p_type: "checkout.session.completed", p_object_id: "cs_1", p_livemode: false,
    })
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/sk_live|whsec_|client_secret/)
  })

  it("rejects a stubbed signature failure before any database write", async () => {
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkey")
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret_value")
    mocks.construct.mockImplementation(() => { throw new Error("signature mismatch") })
    const response = await handleStripeWebhook(req("{\"id\":\"evt_tampered\"}", "t=1,v1=tampered"))
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({ status: "unauthorized" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects a live event on the test lane before any database write", async () => {
    mocks.construct.mockReturnValue({ id: "evt_live", type: "payment_intent.succeeded", livemode: true, data: { object: { id: "pi_live" } } })
    const response = await handleStripeWebhook(req("{\"id\":\"evt_live\"}"), {
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      AWS_EVIDENCE_BUCKET: "profilerelaunch-evidence-dev-01",
      PAYMENTS_PROVIDER_MODE: "stripe_test",
      STRIPE_SECRET_KEY: "sk_test_placeholdernotarealkey",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret_value",
    })
    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({ status: "livemode_mismatch" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("drains the DEV payment queue after a signed settlement event is stored", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_ENABLED", "true")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_SECRET", "d".repeat(32))
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkey")
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret_value")
    vi.stubEnv("STRIPE_LIVE_ACTIVATION", "")
    mocks.construct.mockReturnValue({
      id: "evt_paid", type: "payment_intent.succeeded", livemode: false, data: { object: { id: "pi_paid" } },
    })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "payment_receive_stripe_event_v1") return { status: "success", duplicate: false }
      if (name === "job_heartbeat_v1") return { status: "success" }
      if (name === "dev_payment_event_candidates_v1") return { status: "success", events: [] }
      throw new Error(name)
    })
    const response = await handleStripeWebhook(req("{\"id\":\"evt_paid\"}"), process.env)
    expect(response.status).toBe(200)
    const names = mocks.rpc.mock.calls.map(call => call[0])
    expect(names[0]).toBe("payment_receive_stripe_event_v1")
    expect(names).toContain("dev_payment_event_candidates_v1")
    expect(names).not.toContain("job_promote_outbox_v1")
  })

  it("does not wake the DEV payment worker for a non-settlement event", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_ENABLED", "true")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_SECRET", "d".repeat(32))
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkey")
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret_value")
    mocks.construct.mockReturnValue({
      id: "evt_customer", type: "customer.updated", livemode: false, data: { object: { id: "cus_1" } },
    })
    mocks.rpc.mockResolvedValue({ status: "success", duplicate: false })
    const response = await handleStripeWebhook(req("{\"id\":\"evt_customer\"}"), process.env)
    expect(response.status).toBe(200)
    const names = mocks.rpc.mock.calls.map(call => call[0])
    expect(names).toEqual(["payment_receive_stripe_event_v1"])
    expect(names).not.toContain("job_heartbeat_v1")
    expect(names).not.toContain("dev_payment_event_candidates_v1")
  })

  it("still accepts the webhook when the payment worker fails after the event is stored", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_ENABLED", "true")
    vi.stubEnv("DEV_PAYMENT_EVENT_WORKER_SECRET", "d".repeat(32))
    vi.stubEnv("PAYMENTS_PROVIDER_MODE", "stripe_test")
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholdernotarealkey")
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret_value")
    mocks.construct.mockReturnValue({
      id: "evt_paid", type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_paid" } },
    })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "payment_receive_stripe_event_v1") return { status: "success", duplicate: true }
      throw new Error(name)
    })
    const response = await handleStripeWebhook(req("{\"id\":\"evt_paid\"}"), process.env)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ status: "success", duplicate: true })
    expect(mocks.rpc).toHaveBeenCalledWith("payment_receive_stripe_event_v1", expect.anything())
  })
})
