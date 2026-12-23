import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  dispatch: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "disabled"),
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
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "true")
  vi.stubEnv("VERCEL_ENV", "development")
  mocks.rpc.mockReset()
  mocks.dispatch.mockReset()
  mocks.dispatch.mockResolvedValue("accepted")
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
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)
  })

  it("attaches a branded absolute review notice before dispatch on the develop portal origin", async () => {
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-acme.vercel.app")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_receptionist_demonstration_v1") {
        return { status: "ok", notification: "queued", demonstrationVersion: 3 }
      }
      if (name === "admin_receptionist_review_notice_id_v1") return communicationId
      if (name === "admin_receptionist_review_mail_context_v1") {
        return {
          status: "ready",
          customerName: "Alex Willowbrook",
          businessName: "Willowbrook Plumbing",
          locationName: "Workshop",
          publicRef: "VC-26-W6WUPJ",
        }
      }
      if (name === "admin_receptionist_review_mail_attach_v1") return { status: "attached" }
      throw new Error(name)
    })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ dispatch: "accepted" })
    expect(mocks.rpc).toHaveBeenCalledWith("admin_receptionist_review_mail_context_v1", {
      p_communication: communicationId,
    })
    const attach = mocks.rpc.mock.calls.find(call => call[0] === "admin_receptionist_review_mail_attach_v1")
    const payload = (attach?.[1] ?? {}) as Record<string, string>
    expect(payload).toMatchObject({
      p_communication: communicationId,
      p_origin: "https://profilerelaunch-customer-git-develop-acme.vercel.app",
    })
    expect(payload.p_html).toContain("Hello Alex Willowbrook,")
    expect(payload.p_html).toContain("Review your receptionist")
    expect(payload.p_html).toContain(
      "https://profilerelaunch-customer-git-develop-acme.vercel.app/portal/onboarding/setup/VC-26-W6WUPJ/receptionist",
    )
    expect(payload.p_text).toContain("Your telephone service is not live yet")
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)
  })

  it("does not dispatch a second notice when the current demonstration is already queued", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", notification: "already_queued", demonstrationVersion: 3 })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      notification: "already_queued",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("does not dispatch an obsolete approval notice after the customer has already decided", async () => {
    mocks.rpc.mockResolvedValue({ status: "ok", notification: "already_decided", demonstrationVersion: 3 })
    const response = await POST(req(approval))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      notification: "already_decided",
    })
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
