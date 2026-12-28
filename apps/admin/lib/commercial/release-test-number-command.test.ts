import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { sessionCookie } from "../auth/config"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({ ...await original<typeof import("@/lib/auth/backend")>(), backend: () => mocks }))
import { POST } from "@/app/api/commercial/release-test-number/route"
import { commercialProviderLane } from "./provider-lane"

const origin = "https://admin.profilerelaunch.com"
const key = "44444444-4444-4444-8444-444444444444"
const body = {
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  version: 4,
  locationId: "a033a000-0000-4000-8000-000000000021",
  allocationVersion: 1,
  provisionVersion: 3,
  e164: "+447380328705",
  environment: "dev",
  reason: "Release this DEV test number so another test customer can receive it.",
  staffConfirmed: true,
  confirmRelease: true,
}

function req(payload: unknown = body, requestOrigin = origin) {
  return new NextRequest(`${requestOrigin}/api/commercial/release-test-number`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${"a".repeat(64)}`,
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
  vi.stubEnv("ADMIN_COMMERCIAL_RELEASE_TEST_NUMBER_ENABLED", "true")
  vi.stubEnv("VERCEL_ENV", "development")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("release test number command messages", () => {
  it("stays closed while either flag is off and does not call the database", async () => {
    vi.stubEnv("ADMIN_COMMERCIAL_RELEASE_TEST_NUMBER_ENABLED", "")
    const closed = await POST(req())
    expect(closed.status).toBe(403)
    expect(await closed.json()).toEqual({ message: "Release test number is not switched on." })
    vi.stubEnv("ADMIN_COMMERCIAL_RELEASE_TEST_NUMBER_ENABLED", "true")
    vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "")
    const queueClosed = await POST(req())
    expect(queueClosed.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects a missing confirmation, a short reason, and a non-DEV environment", async () => {
    const missing = await POST(req({ ...body, confirmRelease: false }))
    expect(missing.status).toBe(400)
    expect(await missing.json()).toEqual({ message: "Confirm the number and the audit reason before releasing it." })
    const short = await POST(req({ ...body, reason: "too short" }))
    expect(short.status).toBe(400)
    const production = await POST(req({ ...body, environment: "production" }))
    expect(production.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it.each([
    ["success", undefined, 200, "The DEV test number is released. Historical records stay. Register it against another DEV customer with the existing allocation command. The number was not deleted at the provider."],
    ["reauth_required", undefined, 403, ADMIN_RECENT_SIGN_IN_MESSAGE],
    ["conflict", "version", 409, "This allocation has changed. Reload the queue before trying again."],
    ["conflict", undefined, 409, "This request was already used with different details. Reload the queue and start again."],
    ["denied", "live", 403, "This location is live, so the test number cannot be released."],
    ["denied", "routing", 403, "This number still has active routing, so it cannot be released."],
    ["denied", "environment", 403, "Only a DEV test number can be released here."],
    ["denied", "number", 403, "That telephone number is not the current allocation for this location."],
    ["unauthorized", undefined, 401, "Your session has ended. Please sign in again."],
    ["invalid", undefined, 400, "Confirm the number and the audit reason before releasing it."],
  ])("maps %s %s to a nontechnical message", async (status, reason, code, message) => {
    mocks.rpc.mockResolvedValue({ status, reason })
    const response = await POST(req())
    expect(response.status).toBe(code)
    expect(await response.json()).toEqual({ message })
    expect(response.headers.get("cache-control")).toContain("no-store")
  })

  it("keeps release closed when the server lane is absent", async () => {
    delete process.env.VERCEL_ENV
    expect(commercialProviderLane()).toBeNull()
    const response = await POST(req())
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ message: "Test numbers can only be released on the DEV lane." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("refuses a production lane and does not call the database", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    expect(commercialProviderLane()).toBe("production")
    const response = await POST(req())
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ message: "Test numbers can only be released on the DEV lane." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
