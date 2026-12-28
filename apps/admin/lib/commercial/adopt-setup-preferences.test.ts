import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
}))

import { POST } from "@/app/api/commercial/adopt-setup-preferences/route"
import { sessionCookie } from "../auth/config"

const origin = "https://admin.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"

function req(payload: Record<string, unknown> = {}) {
  return new NextRequest(`${origin}/api/commercial/adopt-setup-preferences`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${"a".repeat(64)}`,
    },
    body: JSON.stringify({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      locationId: "a033a000-0000-4000-8000-000000000021",
      preferenceVersion: 1,
      attestation: "Staff adopt the confirmed SETUP-04 snapshot without a second customer confirmation.",
      ...payload,
    }),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "true")
  vi.stubEnv("ADMIN_COMMERCIAL_CONFIRM_PREFERENCES_ENABLED", "true")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("adopt SETUP-04 preferences command", () => {
  it("stays closed while either commercial flag is off", async () => {
    vi.stubEnv("ADMIN_COMMERCIAL_CONFIRM_PREFERENCES_ENABLED", "")
    const closed = await POST(req())
    expect(closed.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects a short attestation before reading the confirmed snapshot", async () => {
    const response = await POST(req({ attestation: "too short" }))
    expect(response.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("names the locations recorded and the fields still missing when recovery is partial", async () => {
    mocks.rpc.mockResolvedValue({
      status: "partial",
      recorded: [{ locationName: "High Street", result: "recorded" }],
      missing: [{ locationName: "Dock", label: "Opening hours", path: "hours.openingHours" }],
      outstanding: [{ locationName: "High Street", label: "Approved direct contact" }],
    })
    const response = await POST(req({ recordConfirmed: true }))
    expect(response.status).toBe(409)
    const body = await response.json() as { message: string }
    expect(body.message).toContain("Recorded for High Street")
    expect(body.message).toContain("Dock: Opening hours")
    expect(body.message).toContain("Still to collect: High Street: Approved direct contact")
    expect(body.message).not.toContain("recorded for the authorised locations")
  })

  it("refuses to invent copy when the confirmed snapshot is not confirmed", async () => {
    mocks.rpc.mockResolvedValue({ status: "ready", subscriptionId: "a033a000-0000-4000-8000-000000000031", reference: "VC-26-ADOPT1", review: { status: "draft" } })
    const response = await POST(req())
    expect(response.status).toBe(403)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0][0]).toBe("admin_commercial_setup_preference_review_v1")
  })
})
