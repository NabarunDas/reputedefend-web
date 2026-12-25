import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createHmac } from "node:crypto"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
}))

vi.mock("@/lib/auth/backend", () => ({
  backend: () => ({ rpc: mocks.rpc }),
}))

import { POST } from "./route"

const secret = "k".repeat(32)
const origin = "https://admin.example.test"
const subscriptionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

function signed(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload)
  const signature = createHmac("sha256", secret).update(body).digest("hex")
  return new NextRequest(`${origin}/api/telloya/managed-routing/ingest`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telloya-routing-signature": signature,
    },
    body,
  })
}

const usage = {
  eventId: "evt_http_retell01",
  subscriptionId,
  numberE164: "+441632960941",
  callId: "call_http_retell01",
  billableSeconds: 25,
  carrierBillableSeconds: 25,
  outcome: "ai",
  controlledTest: true,
  startedAt: "2026-12-24T12:03:00.000Z",
  endedAt: "2026-12-24T12:03:25.000Z",
}

beforeEach(() => {
  vi.stubEnv("TELLOYA_MANAGED_ROUTING_INGEST_ENABLED", "true")
  vi.stubEnv("TELLOYA_MANAGED_ROUTING_INGEST_SECRET", secret)
  vi.stubEnv("VERCEL_ENV", "development")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("POST /api/telloya/managed-routing/ingest", () => {
  it("passes boolean retellConnected through to Supabase and back", async () => {
    mocks.rpc.mockResolvedValue({
      status: "success",
      minutes: 0,
      carrierSeconds: 25,
      controlledTest: true,
      retellConnected: true,
      overageCharged: false,
    })
    const response = await POST(signed({ ...usage, retellConnected: true }))
    expect(mocks.rpc).toHaveBeenCalledWith(
      "telloya_managed_routing_ingest_event_v1",
      expect.objectContaining({
        p_payload: expect.objectContaining({
          eventId: usage.eventId,
          subscriptionId,
          callId: usage.callId,
          outcome: "ai",
          controlledTest: true,
          retellConnected: true,
        }),
      }),
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      controlledTest: true,
      retellConnected: true,
      minutes: 0,
      overageCharged: false,
    })
  })

  it("defaults missing retellConnected to false and rejects a non-boolean value", async () => {
    mocks.rpc.mockResolvedValue({
      status: "success",
      minutes: 0,
      controlledTest: true,
      retellConnected: false,
    })
    const missing = await POST(signed(usage))
    expect(missing.status).toBe(200)
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({
      p_payload: { retellConnected: false },
    })
    await expect(missing.json()).resolves.toMatchObject({ retellConnected: false })
    mocks.rpc.mockClear()
    const invalid = await POST(signed({ ...usage, retellConnected: "true" }))
    expect(invalid.status).toBe(400)
    await expect(invalid.json()).resolves.toMatchObject({ ok: false, message: "Invalid usage event." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
