import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

import { POST } from "./route"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const token = "c".repeat(64)
const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const selector = `te-${"ab".repeat(32)}`

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/portal/telloya/enquiries/review`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": requestId,
      cookie: `${portalSessionCookieName()}=${token}`,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("VERCEL_ENV", "development")
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("Telloya enquiry review route", () => {
  it("saves a reviewed note for an owned historical enquiry", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok", reviewStatus: "reviewed" })
    const response = await POST(req({ selector, status: "reviewed", note: "DEV QA only — no callback made." }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      message: "Marked reviewed. This does not book a visit.",
      reviewStatus: "reviewed",
    })
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_telloya_enquiry_review_v1", {
      p_token_hash: `hash-${token.slice(0, 8)}`,
      p_request: requestId,
      p_environment: "dev",
      p_payload: { selector, status: "reviewed", note: "DEV QA only — no callback made." },
    })
  })

  it("does not treat an ok RPC without reviewStatus as a saved follow-up", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "ok" })
    const response = await POST(req({ selector, status: "reviewed", note: "DEV QA only." }))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ message: "We couldn’t save that just now. Please try again shortly." })
  })

  it("maps a denial to the account-unavailable copy without inventing access", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "denied" })
    const response = await POST(req({ selector, status: "reviewed", note: "Not mine." }))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ message: "This enquiry is not available for your account." })
  })

  it("does not call the command when the workspace or lane is closed", async () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "")
    expect((await POST(req({ selector, status: "reviewed", note: "" }))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    vi.stubEnv("VERCEL_ENV", "")
    expect((await POST(req({ selector, status: "resolved", note: "" }))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
