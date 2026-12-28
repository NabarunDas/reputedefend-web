import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  dispatch: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "disabled"),
  attach: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "attached"),
}))

vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
}))
vi.mock("../auth/backend", async original => ({
  ...await original<typeof import("../auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
}))
vi.mock("@/lib/communications/central-dispatch", async original => ({
  ...await original<typeof import("@/lib/communications/central-dispatch")>(),
  dispatchQueuedTelloyaReceptionistReviewMail: (...args: unknown[]) => mocks.dispatch(...args),
}))
vi.mock("../communications/central-dispatch", async original => ({
  ...await original<typeof import("../communications/central-dispatch")>(),
  dispatchQueuedTelloyaReceptionistReviewMail: (...args: unknown[]) => mocks.dispatch(...args),
}))
vi.mock("@/lib/communications/receptionist-review-mail", () => ({
  attachBrandedReceptionistReviewMail: (...args: unknown[]) => mocks.attach(...args),
}))
vi.mock("../communications/receptionist-review-mail", () => ({
  attachBrandedReceptionistReviewMail: (...args: unknown[]) => mocks.attach(...args),
}))

import { POST } from "@/app/api/commercial/receptionist-demonstration/route"
import { sessionCookie } from "@/lib/auth/config"

const origin = "https://admin.profilerelaunch.com"
const subscriptionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const locationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const communicationId = "1ddf51c9-6a21-438d-b161-cc2d3473a6fc"
const key = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const token = "a".repeat(64)

function req(payload: Record<string, unknown>) {
  return new NextRequest(`${origin}/api/commercial/receptionist-demonstration`, {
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

const approval = {
  operation: "request_approval",
  subscriptionId,
  locationId,
  subscriptionVersion: 3,
  configurationVersion: 1,
  demonstrationVersion: 2,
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
  mocks.dispatch.mockReset()
  mocks.attach.mockReset()
  mocks.dispatch.mockResolvedValue("accepted")
  mocks.attach.mockResolvedValue("attached")
})
afterEach(() => vi.unstubAllEnvs())

describe("receptionist demonstration HTTP", () => {
  it("dispatches a queued SETUP_RECEPTIONIST_REVIEW notice through the existing mail path", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_receptionist_demonstration_v1") {
        return { status: "ok", notification: "queued", demonstrationVersion: 3 }
      }
      if (name === "admin_receptionist_review_notice_id_v1") return communicationId
      throw new Error(name)
    })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: "ok",
      notification: "queued",
      dispatch: "accepted",
    })
    expect(mocks.attach).toHaveBeenCalledWith(communicationId)
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)
  })

  it("does not dispatch when branded attachment fails and keeps the existing communication", async () => {
    mocks.attach.mockResolvedValue("failed")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_receptionist_demonstration_v1") {
        return { status: "ok", notification: "queued", demonstrationVersion: 3 }
      }
      if (name === "admin_receptionist_review_notice_id_v1") return communicationId
      throw new Error(name)
    })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      notification: "queued",
      dispatch: "attach_failed",
    })
    expect(body.message).toContain("mail provider was not called")
    expect(body.message).toContain("Process this same queued email")
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("retries branded attachment on the existing queued notice and does not create a second one", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_receptionist_demonstration_v1") {
        return { status: "ok", notification: "already_queued", demonstrationVersion: 3 }
      }
      if (name === "admin_receptionist_review_notice_id_v1") return communicationId
      throw new Error(name)
    })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      notification: "already_queued",
      dispatch: "accepted",
    })
    expect(body.message).toContain("A second notice was not created.")
    expect(mocks.attach).toHaveBeenCalledWith(communicationId)
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)
  })

  it("does not dispatch a second notice when attachment of the existing queued notice still fails", async () => {
    mocks.attach.mockResolvedValue("failed")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_receptionist_demonstration_v1") {
        return { status: "ok", notification: "already_queued", demonstrationVersion: 3 }
      }
      if (name === "admin_receptionist_review_notice_id_v1") return communicationId
      throw new Error(name)
    })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      notification: "already_queued",
      dispatch: "attach_failed",
    })
    expect(body.message).toContain("A second notice was not created.")
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("does not dispatch an obsolete approval notice after the customer has already decided", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", notification: "already_decided", demonstrationVersion: 3 })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      notification: "already_decided",
    })
    expect(mocks.attach).not.toHaveBeenCalled()
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("does not call the mail provider when the template is still a draft", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", notification: "template_approval_required", demonstrationVersion: 3 })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      notification: "template_approval_required",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
})
