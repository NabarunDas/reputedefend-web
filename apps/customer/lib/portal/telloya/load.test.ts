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
  loadTelloyaEnquiryDetail,
  loadTelloyaOverview,
} from "./load"

const token = "b".repeat(64)

beforeEach(() => {
  jar.get.mockReset().mockReturnValue(undefined)
  api.rpc.mockReset().mockResolvedValue(null)
  vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "")
})
afterEach(() => vi.unstubAllEnvs())

describe("telloya workspace loaders", () => {
  it("fails closed without a session or when the workspace flag is off", async () => {
    expect(await loadTelloyaOverview()).toEqual({ status: "unauthenticated" })
    jar.get.mockReturnValue({ value: token })
    expect(await loadTelloyaOverview()).toEqual({ status: "closed" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("maps unauthorized and ready RPC projections", async () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce({ status: "unauthorized" })
    expect(await loadTelloyaCalls()).toEqual({ status: "unauthorized" })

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

    api.rpc.mockResolvedValueOnce({ status: "unavailable" })
    expect(await loadTelloyaEnquiryDetail(`te-${"ab".repeat(32)}`)).toEqual({ status: "unavailable" })
  })
})
