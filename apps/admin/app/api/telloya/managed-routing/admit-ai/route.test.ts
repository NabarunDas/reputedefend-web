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
const admissionId = "adm_" + "ab".repeat(16)

function signed(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload)
  const signature = createHmac("sha256", secret).update(body).digest("hex")
  return new NextRequest(`${origin}/api/telloya/managed-routing/admit-ai`, {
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
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("POST /api/telloya/managed-routing/admit-ai", () => {
  it("returns the authorised agent from operational inbound admission", async () => {
    mocks.rpc.mockResolvedValue({
      status: "admitted",
      reason: "allow_included",
      billable: true,
      controlledTest: false,
      admissionRef: admissionId,
      agentRef: "agent_authorised_01",
      agentVersion: 1,
    })
    const response = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_ai_0001",
      fromNumber: "+447700900123",
    }))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      admitted: true,
      agentId: "agent_authorised_01",
      admissionId,
      billable: true,
      controlledTest: false,
    })
    expect(mocks.rpc).toHaveBeenCalledWith(
      "commercial_operational_reserve_inbound_v1",
      expect.objectContaining({ p_payload: expect.objectContaining({ toNumber: "+441632960444" }) }),
    )
  })

  it("does not start AI for an unauthorised or expired caller", async () => {
    mocks.rpc.mockResolvedValue({
      status: "denied",
      reason: "grant_expired",
      billable: false,
      controlledTest: false,
    })
    const response = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_ai_denied",
      fromNumber: "+447700900999",
    }))
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      admitted: false,
      admitAi: false,
      agentId: null,
      reason: "grant_expired",
    })
  })

  it("does not invent an agent when admission is missing one", async () => {
    mocks.rpc.mockResolvedValue({
      status: "admitted",
      reason: "allow_included",
      billable: true,
      controlledTest: false,
      admissionRef: admissionId,
    })
    const response = await POST(signed({
      numberE164: "+441632960444",
      callId: "call_ai_noagent",
      fromNumber: "+447700900123",
    }))
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      admitted: false,
      admitAi: false,
      agentId: null,
    })
  })

  it("reserves without a Retell provider call id so the webhook can bind admission_id", async () => {
    mocks.rpc.mockResolvedValue({
      status: "admitted",
      reason: "allow_included",
      billable: true,
      controlledTest: false,
      admissionRef: admissionId,
      agentRef: "agent_authorised_01",
      agentVersion: 1,
    })
    await POST(signed({
      numberE164: "+441632960444",
      callId: "call_ai_bind01",
      fromNumber: "+447700900123",
    }))
    const payload = mocks.rpc.mock.calls[0]?.[1]?.p_payload as { providerCallRef: string | null }
    expect(payload.providerCallRef).toBeNull()
  })
})
