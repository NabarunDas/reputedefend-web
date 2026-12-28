import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { sessionCookie } from "../auth/config"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
}))

import { GET, POST } from "@/app/api/commercial/managed-number-setup/route"

const origin = "https://admin.profilerelaunch.com"
const token = "a".repeat(64)
const key = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const subscriptionId = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const locationId = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"

function getRequest() {
  return new NextRequest(`${origin}/api/commercial/managed-number-setup?subscriptionId=${subscriptionId}`, {
    headers: { cookie: `${sessionCookie}=${token}` },
  })
}

function postRequest(payload: Record<string, unknown>) {
  return new NextRequest(`${origin}/api/commercial/managed-number-setup`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${token}`,
    },
    body: JSON.stringify(payload),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "true")
  vi.stubEnv("VERCEL_ENV", "development")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("managed number setup HTTP", () => {
  it("returns listed controlled calls from setup_v1", async () => {
    mocks.rpc.mockResolvedValue({
      status: "ready",
      recordVersion: 2,
      locationId,
      routingEvidenceComplete: false,
      routingCalls: [{
        callId: "call_listed_ok01",
        outcome: "accepted",
        durationSeconds: 40,
        retellConnected: false,
        recordedFacets: ["mobile_acceptance"],
      }],
      routingFacets: [{ facet: "mobile_acceptance", callId: "call_listed_ok01" }],
    })
    const response = await GET(getRequest())
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      locationId,
      routingCalls: [{ callId: "call_listed_ok01", recordedFacets: ["mobile_acceptance"] }],
    })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_managed_number_setup_v1", {
      p_token: expect.any(String),
      p_subscription: subscriptionId,
    })
  })

  it("records confirm_observation against the listed call and reports a complete journey", async () => {
    mocks.rpc.mockResolvedValue({
      status: "ok",
      facet: "two_way_audio",
      callId: "call_listed_ok01",
      complete: true,
      live: false,
    })
    const response = await POST(postRequest({
      operation: "confirm_observation",
      subscriptionId,
      expectedVersion: 2,
      locationId,
      callId: "call_listed_ok01",
      facet: "two_way_audio",
      audioObservation: "two_way",
      attestation: "Operator observed this controlled routing test on the dedicated DID.",
    }))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      complete: true,
      live: false,
      facet: "two_way_audio",
      callId: "call_listed_ok01",
      message: expect.stringMatching(/Continue demonstration and approval/),
    })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_managed_routing_confirm_observation_v1", {
      p_token: expect.any(String),
      p_request: key,
      p_subscription: subscriptionId,
      p_expected_version: 2,
      p_payload: {
        locationId,
        callId: "call_listed_ok01",
        facet: "two_way_audio",
        observedCaller: "",
        audioObservation: "two_way",
        retellObservation: "",
        attestation: "Operator observed this controlled routing test on the dedicated DID.",
      },
    })
  })

  it("rejects a missing call id or unknown facet without calling the database", async () => {
    const missing = await POST(postRequest({
      operation: "confirm_observation",
      subscriptionId,
      expectedVersion: 2,
      locationId,
      facet: "caller_identity",
      observedCaller: "+447700900942",
      attestation: "Operator observed this controlled routing test on the dedicated DID.",
    }))
    expect(missing.status).toBe(400)
    const unknown = await POST(postRequest({
      operation: "confirm_observation",
      subscriptionId,
      expectedVersion: 2,
      locationId,
      callId: "call_listed_ok01",
      facet: "mobile_acceptance",
      attestation: "Operator observed this controlled routing test on the dedicated DID.",
    }))
    expect(unknown.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("records demonstration readiness without a repeat live call", async () => {
    mocks.rpc.mockResolvedValue({
      status: "ok",
      provisionState: "AWAITING_CONFIRMATION",
      advanced: true,
      live: false,
    })
    const response = await POST(postRequest({
      operation: "reconcile_progress",
      subscriptionId,
      expectedVersion: 2,
      locationId,
    }))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      provisionState: "AWAITING_CONFIRMATION",
      advanced: true,
      live: false,
      message: expect.stringMatching(/Arrange the demonstration/),
    })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_managed_routing_reconcile_progress_v1", {
      p_token: expect.any(String),
      p_request: key,
      p_subscription: subscriptionId,
      p_expected_version: 2,
      p_payload: { locationId },
    })
  })

  it("rejects demonstration readiness when controlled routing evidence is incomplete", async () => {
    mocks.rpc.mockResolvedValue({
      status: "denied",
      reason: "incomplete_evidence",
      live: false,
    })
    const response = await POST(postRequest({
      operation: "reconcile_progress",
      subscriptionId,
      expectedVersion: 2,
      locationId,
    }))
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      reason: "incomplete_evidence",
      message: expect.stringMatching(/not complete/i),
    })
  })

  it("rejects an AI observation recorded against an accepted mobile call", async () => {
    mocks.rpc.mockResolvedValue({
      status: "denied",
      reason: "facet_call_mismatch",
      message: "AI fallback must be confirmed on the unanswered mobile call that fell back to Retell, not on an accepted mobile conversation. Mobile-leg duration is not proof Retell answered.",
      live: false,
    })
    const response = await POST(postRequest({
      operation: "confirm_observation",
      subscriptionId,
      expectedVersion: 2,
      locationId,
      callId: "call_listed_ok01",
      facet: "ai_fallback",
      retellObservation: "answered",
      attestation: "Operator observed this controlled routing test on the dedicated DID.",
    }))
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      reason: "facet_call_mismatch",
      message: expect.stringMatching(/unanswered mobile call/i),
    })
  })
})
