import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { sessionCookie } from "../auth/config"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({ ...await original<typeof import("@/lib/auth/backend")>(), backend: () => mocks }))
import { POST as snapshot } from "@/app/api/commercial/receptionist-snapshot/route"
import { POST as release } from "@/app/api/commercial/release-connection-test/route"

const origin = "https://admin.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const subscriptionId = "a033a000-0000-4000-8000-000000000031"
const locationId = "a033a000-0000-4000-8000-000000000021"

function req(path: string, payload: unknown) {
  return new NextRequest(`${origin}${path}`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${"a".repeat(64)}`,
    },
    body: JSON.stringify(payload),
  })
}

const snapshotBody = {
  subscriptionId,
  subscriptionVersion: 4,
  locationId,
  configurationVersion: 1,
  personality: "Calm and direct",
  services: [],
  faqs: [],
  notifications: "Email to the business address on the account",
  attestation: "No services or approved answers were published with this receptionist.",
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
  mocks.rpc.mockResolvedValue({ status: "ok", live: false, forwardingVerified: false, alreadyRecorded: false })
})
afterEach(() => vi.unstubAllEnvs())

describe("admin customer gate commands", () => {
  it("publishes an explicit empty snapshot through the receptionist command", async () => {
    const response = await snapshot(req("/api/commercial/receptionist-snapshot", snapshotBody))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_commercial_receptionist_snapshot_v1", expect.objectContaining({
      p_subscription: subscriptionId,
      p_version: 4,
      p_payload: expect.objectContaining({
        locationId,
        configurationVersion: 1,
        services: [],
        faqs: [],
        notifications: "Email to the business address on the account",
      }),
    }))
  })

  it("refuses an email address or a missing attestation before calling the database", async () => {
    const emailed = await snapshot(req("/api/commercial/receptionist-snapshot", { ...snapshotBody, notifications: "office@example.com" }))
    expect(emailed.status).toBe(400)
    const bare = await snapshot(req("/api/commercial/receptionist-snapshot", { ...snapshotBody, attestation: "Too short" }))
    expect(bare.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("releases the current configuration only through the connection command", async () => {
    const response = await release(req("/api/commercial/release-connection-test", {
      subscriptionId,
      subscriptionVersion: 4,
      locationId,
      configurationVersion: 1,
    }))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_commercial_release_connection_test_v1", expect.objectContaining({
      p_subscription: subscriptionId,
      p_version: 4,
      p_payload: { locationId, configurationVersion: 1 },
    }))
  })

  it("keeps the number hidden when the server says the release is not ready", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "not_ready", live: false, forwardingVerified: false })
    const response = await release(req("/api/commercial/release-connection-test", {
      subscriptionId,
      subscriptionVersion: 4,
      locationId,
      configurationVersion: 1,
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      message: "The answering number stays hidden. Record the business number and a revert instruction, then match payment, acceptance, and the current internal test.",
    })
  })

  it("stays closed while the setup queue is off", async () => {
    vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "")
    const response = await snapshot(req("/api/commercial/receptionist-snapshot", snapshotBody))
    expect(response.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
