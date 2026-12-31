import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({
  get: vi.fn((_: string) => undefined as { value: string } | undefined),
}))
const api = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args?: Record<string, unknown>) => Promise<unknown>>(async () => null),
}))
const origin = vi.hoisted(() => ({ value: "https://customer.example.test" as string | null }))

vi.mock("next/headers", () => ({ cookies: async () => jar }))
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: api.rpc }),
  tokenHash: (token: string) => `hash:${token}`,
  validToken: (token?: string) => typeof token === "string" && token.length >= 32,
}))
vi.mock("@/lib/config", () => ({
  customerBackendConfig: () => (origin.value ? { origin: origin.value } : null),
}))

import { loadSetupHandover, readSetupHandover } from "./handover"

const token = "b".repeat(64)
const locationId = "11111111-1111-4111-8111-111111111111"

function handoverPayload(overrides: Record<string, unknown> = {}) {
  return {
    subscriptions: [{
      reference: "VC-26-W6WUPJ",
      businessName: "North Yard",
      product: "Telloya",
      plan: "Basic",
      locations: [{ locationId, locationName: "High Street" }],
      guard: {
        included: false,
        status: "not_subscribed",
        quantity: 0,
        monitoringActive: false,
        assignment: "not_applicable",
        locations: [],
      },
      financialStatus: "verified",
      paymentScope: "initial_settlement",
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: "2027-01-01T00:00:00.000Z",
      operationalStatus: "awaiting_verification",
      customerDisplay: "Setup in progress",
      message: null,
      paymentConfirmedAt: "2026-11-02T00:00:00.000Z",
      checklist: ["payment", "preferences", "agent", "number", "test", "activation"].map(key => ({
        key,
        label: key,
        state: "planned",
      })),
      servicePreferences: null,
      serviceConfiguration: null,
      serviceAllocation: null,
      serviceForwarding: null,
      serviceTest: null,
      ...overrides,
    }],
  }
}

beforeEach(() => {
  jar.get.mockReset().mockReturnValue(undefined)
  api.rpc.mockReset().mockResolvedValue(null)
  origin.value = "https://customer.example.test"
  vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
})
afterEach(() => vi.unstubAllEnvs())

describe("setup handover reads", () => {
  it("does not query when the handover flag is off", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "false")
    jar.get.mockReturnValue({ value: token })
    expect(await readSetupHandover()).toEqual({ status: "unavailable" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("fails closed without a session", async () => {
    expect(await readSetupHandover()).toEqual({ status: "unauthenticated" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("reads the handover without queueing payment confirmation", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce(handoverPayload())
    const loaded = await readSetupHandover()
    expect(loaded.status).toBe("ready")
    if (loaded.status === "ready") {
      expect(loaded.subscriptions[0]?.financialStatus).toBe("verified")
      expect(loaded.subscriptions[0]?.operationalStatus).toBe("awaiting_verification")
    }
    expect(api.rpc).toHaveBeenCalledTimes(1)
    expect(api.rpc).toHaveBeenCalledWith("customer_portal_setup_handover_v1", { p_token_hash: `hash:${token}` })
    expect(api.rpc.mock.calls.map(([name]) => name)).toEqual(["customer_portal_setup_handover_v1"])
  })

  it("keeps Setup Centre queueing payment confirmation after the same read", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce(handoverPayload())
    api.rpc.mockResolvedValueOnce({ queued: true })
    const loaded = await loadSetupHandover()
    expect(loaded.status).toBe("ready")
    expect(api.rpc.mock.calls.map(([name]) => name)).toEqual([
      "customer_portal_setup_handover_v1",
      "customer_portal_ensure_telloya_payment_confirmation_v1",
    ])
    expect(api.rpc.mock.calls[1]?.[1]).toEqual({
      p_token_hash: `hash:${token}`,
      p_origin: "https://customer.example.test",
    })
  })

  it("still returns the handover when confirmation queueing fails", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce(handoverPayload())
    api.rpc.mockRejectedValueOnce(new Error("queue unavailable"))
    const loaded = await loadSetupHandover()
    expect(loaded.status).toBe("ready")
  })
})
