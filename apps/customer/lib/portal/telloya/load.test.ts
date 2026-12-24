import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({
  get: vi.fn((_: string) => undefined as { value: string } | undefined),
}))
const api = vi.hoisted(() => ({
  rpc: vi.fn(async () => null as unknown),
}))

vi.mock("next/headers", () => ({ cookies: async () => jar }))
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: api.rpc }),
  tokenHash: (token: string) => `hash:${token}`,
  validToken: (token?: string) => typeof token === "string" && token.length >= 32,
}))

import {
  loadTelloyaCalls,
  loadTelloyaEnquiries,
  loadTelloyaEnquiryDetail,
  loadTelloyaOverview,
} from "./load"

const token = "b".repeat(64)
const enquirySelector = `te-${"ab".repeat(32)}`
const callSelector = `tc-${"cd".repeat(32)}`

beforeEach(() => {
  jar.get.mockReset().mockReturnValue(undefined)
  api.rpc.mockReset().mockResolvedValue(null)
  vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "")
  vi.stubEnv("VERCEL_ENV", "preview")
})
afterEach(() => vi.unstubAllEnvs())

describe("telloya workspace loaders", () => {
  it("fails closed without a session, flag, or trusted lane", async () => {
    expect(await loadTelloyaOverview()).toEqual({ status: "unauthenticated" })
    jar.get.mockReturnValue({ value: token })
    expect(await loadTelloyaOverview()).toEqual({ status: "closed" })
    expect(api.rpc).not.toHaveBeenCalled()

    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    vi.stubEnv("VERCEL_ENV", "")
    expect(await loadTelloyaCalls()).toEqual({ status: "unavailable", reason: "lane_unavailable" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("maps unauthorized, unavailable, and ready projections without treating errors as empty", async () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce({ status: "unauthorized" })
    expect(await loadTelloyaCalls()).toEqual({ status: "unauthorized" })

    api.rpc.mockResolvedValueOnce({ status: "unavailable", reason: "service_not_active" })
    expect(await loadTelloyaCalls()).toEqual({ status: "unavailable", reason: "service_not_active" })

    api.rpc.mockResolvedValueOnce({ status: "unavailable", calls: [] })
    expect(await loadTelloyaCalls()).toEqual({ status: "unavailable", reason: undefined })

    api.rpc.mockResolvedValueOnce({
      status: "ready",
      calls: [{
        selector: callSelector,
        occurredAt: "2026-12-01T14:20:00.000Z",
        durationSeconds: 186,
        locationName: "Workshop",
        status: "completed",
        statusLabel: "Completed",
      }],
      total: 1,
      limit: 25,
      offset: 0,
      hasMore: false,
    })
    const calls = await loadTelloyaCalls()
    expect(calls).toEqual({
      status: "ready",
      data: {
        items: [{
          selector: callSelector,
          occurredAt: "2026-12-01T14:20:00.000Z",
          durationSeconds: 186,
          locationName: "Workshop",
          status: "completed",
          statusLabel: "Completed",
        }],
        total: 1,
        limit: 25,
        offset: 0,
        hasMore: false,
      },
    })
    expect(api.rpc).toHaveBeenLastCalledWith("customer_portal_telloya_calls_v1", expect.objectContaining({
      p_environment: "dev",
      p_limit: 25,
      p_offset: 0,
    }))

    api.rpc.mockResolvedValueOnce({
      status: "ready",
      data: {
        asOf: "2026-12-01T18:00:00.000Z",
        status: "active",
        statusLabel: "Active",
        nextAction: null,
        businessName: "ABC Plumbing",
        locations: [],
        selectedLocationSelector: null,
        planLabel: "Basic plan",
        callsHandled: { state: "zero", value: 0, label: "0 calls" },
        enquiriesCaptured: { state: "zero", value: 0, label: "0 enquiries" },
        minutesRemaining: { state: "ready", value: 120, label: "120 remaining" },
        recentEnquiries: [],
        periodLabel: "1–31 Dec 2026",
      },
    })
    const overview = await loadTelloyaOverview()
    expect(overview.status).toBe("ready")
    if (overview.status === "ready") expect(overview.data.businessName).toBe("ABC Plumbing")

    api.rpc.mockResolvedValueOnce({ status: "unavailable", reason: "service_not_active" })
    expect(await loadTelloyaEnquiryDetail(enquirySelector)).toEqual({
      status: "unavailable",
      reason: "service_not_active",
    })

    api.rpc.mockResolvedValueOnce({
      status: "ready",
      enquiries: [],
      total: 0,
      limit: 25,
      offset: 0,
      hasMore: false,
    })
    expect(await loadTelloyaEnquiries()).toEqual({
      status: "ready",
      data: { items: [], total: 0, limit: 25, offset: 0, hasMore: false },
    })
  })

  it("rejects projections that invent provider identifiers or skip pagination fields", async () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce({
      status: "ready",
      calls: [{
        selector: callSelector,
        occurredAt: "2026-12-01T14:20:00.000Z",
        durationSeconds: 186,
        locationName: "Workshop",
        status: "completed",
        statusLabel: "call_provider_secret",
      }],
      total: 1,
      limit: 25,
      offset: 0,
      hasMore: false,
    })
    expect(await loadTelloyaCalls()).toEqual({ status: "unavailable", reason: "invalid_projection" })

    api.rpc.mockResolvedValueOnce({
      status: "ready",
      calls: [],
    })
    expect(await loadTelloyaCalls()).toEqual({ status: "unavailable", reason: "invalid_projection" })
  })

  it("corrects singular grammar on overview metric labels", async () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce({
      status: "ready",
      data: {
        asOf: "2026-12-01T18:00:00.000Z",
        status: "active",
        statusLabel: "Active",
        nextAction: null,
        businessName: "ABC Plumbing",
        locations: [],
        selectedLocationSelector: null,
        planLabel: "Basic plan",
        callsHandled: { state: "ready", value: 1, label: "1 calls this period" },
        enquiriesCaptured: { state: "ready", value: 1, label: "1 enquiries this period" },
        minutesRemaining: { state: "ready", value: 118, label: "118 of 120 minutes remaining" },
        recentEnquiries: [],
        periodLabel: "1–31 Dec 2026",
      },
    })
    const overview = await loadTelloyaOverview()
    expect(overview.status).toBe("ready")
    if (overview.status === "ready") {
      expect(overview.data.callsHandled.label).toBe("1 call this period")
      expect(overview.data.enquiriesCaptured.label).toBe("1 enquiry this period")
    }
  })
})
