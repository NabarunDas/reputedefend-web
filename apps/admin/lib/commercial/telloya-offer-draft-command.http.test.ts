/**
 * ADMIN-TY-R9-09 — Admin HTTP contracts for draft save.
 * Complements parse-only telloya-offer-draft-command.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
}))

import { POST } from "@/app/api/enquiries/telloya-offer-draft/route"
import { sessionCookie } from "@/lib/auth/config"

const origin = "https://admin.profilerelaunch.com"
const enquiryId = "21affacc-2e97-4b9a-992d-9f0644ab7115"
const key = "33333333-3333-4333-8333-333333333333"
const token = "a".repeat(64)

const growthBody = {
  enquiryId,
  expectedVersion: 0,
  planTier: "growth",
  customAmountPence: null,
  customIncludedMinutes: null,
  customRequirements: "",
  proposedGuardQuantity: 1,
  guardLocationIds: ["dddddddd-dddd-4ddd-8ddd-dddddddddddd"],
  overageOptIn: false,
  overageCapPence: null,
  notes: "Growth with one Guard location.",
}

function req(payload: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/enquiries/telloya-offer-draft`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${token}`,
      ...headers,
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
  vi.stubEnv("TELLOYA_ADMIN_JOURNEY_ENABLED", "true")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("Telloya offer draft HTTP command", () => {
  it("saves a Growth draft through the authenticated route", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "success", version: 1, draft: { planTier: "growth" } })
    const response = await POST(req(growthBody))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ version: 1 })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_draft_command_v1", expect.objectContaining({
      p_operation: "save",
      p_request: key,
      p_payload: expect.objectContaining({
        enquiryId,
        planTier: "growth",
        proposedGuardQuantity: 1,
      }),
    }))
    expect(mocks.rpc.mock.calls[0][1].p_token).toMatch(/^[a-f0-9]{64}$/)
  })

  it("stays closed outside Preview with the journey flag and rejects forged origins", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    expect((await POST(req(growthBody))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()

    vi.stubEnv("VERCEL_ENV", "")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    expect((await POST(req(growthBody, { origin: "https://evil.example" }))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("maps stale and offer-locked denials without inventing a send", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "conflict", reason: "stale_version" })
    const stale = await POST(req(growthBody))
    expect(stale.status).toBe(409)
    const staleBody = await stale.json()
    expect(staleBody.message).toMatch(/draft changed elsewhere/i)
    expect(JSON.stringify(staleBody)).not.toMatch(/queued|delivered/i)

    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "offer_locked" })
    const locked = await POST(req({ ...growthBody, expectedVersion: 1 }))
    expect(locked.status).toBe(409)
    expect((await locked.json()).message).toMatch(/official offer already exists/i)
    expect(mocks.rpc.mock.calls.every(call => call[0] === "telloya_offer_draft_command_v1")).toBe(true)
  })
})
