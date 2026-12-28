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
  return new NextRequest(`${origin}/api/telloya/managed-routing/decision`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telloya-routing-signature": signature,
    },
    body,
  })
}

beforeEach(() => {
  vi.stubEnv("TELLOYA_MANAGED_ROUTING_INGEST_ENABLED", "true")
  vi.stubEnv("TELLOYA_MANAGED_ROUTING_INGEST_SECRET", secret)
  vi.stubEnv("TELLOYA_INBOUND_ADMISSION_ENABLED", "true")
  vi.stubEnv("VERCEL_ENV", "development")
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("POST /api/telloya/managed-routing/decision", () => {
  it("returns subscriptionId and reason with the verified destination", async () => {
    mocks.rpc.mockResolvedValue({
      status: "ready",
      decision: "ring_mobile",
      reason: "allowance_available",
      subscriptionId,
      destinationMobileE164: "+447700900444",
      usedMinutes: 0,
      reservedMinutes: 1,
      includedMinutes: 1000,
      disconnectConnectedCall: false,
    })
    const response = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_http_0001",
      fromNumber: "+447700900111",
    }))
    expect(mocks.rpc).toHaveBeenCalledWith(
      "telloya_managed_routing_admit_v1",
      expect.objectContaining({
        p_payload: expect.objectContaining({
          numberE164: "+441632960444",
          fromNumber: "+447700900111",
          purpose: "operational",
          environment: "dev",
        }),
      }),
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      action: "ring_mobile",
      reason: "allowance_available",
      subscriptionId,
      destinationMobileE164: "+447700900444",
      admitAi: false,
      disconnectConnectedCall: false,
    })
  })

  it("fails closed when the RPC is down", async () => {
    mocks.rpc.mockRejectedValue(new Error("down"))
    const response = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_http_down1",
      fromNumber: "+447700900111",
    }))
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      action: "unavailable",
      admitAi: false,
    })
  })

  it("maps exhausted routing to AI and does not treat suspension as AI permission", async () => {
    mocks.rpc.mockResolvedValue({
      status: "ready",
      decision: "ai_receptionist",
      reason: "routing_exhausted_ai_available",
      subscriptionId,
      usedMinutes: 1000,
      reservedMinutes: 0,
      includedMinutes: 1000,
    })
    const exhausted = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_http_exh01",
      fromNumber: "+447700900111",
    }))
    expect(exhausted.status).toBe(200)
    await expect(exhausted.json()).resolves.toMatchObject({
      action: "ai_receptionist",
      admitAi: true,
      subscriptionId,
    })
    mocks.rpc.mockResolvedValue({
      status: "ready",
      decision: "ai_receptionist",
      reason: "suspended",
      subscriptionId,
    })
    const suspended = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_http_sus01",
      fromNumber: "+447700900111",
    }))
    expect(suspended.status).toBe(200)
    await expect(suspended.json()).resolves.toMatchObject({
      action: "unavailable",
      admitAi: false,
      subscriptionId,
    })
  })
})
