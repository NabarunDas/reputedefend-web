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
  dispatchQueuedTelloyaTestNoticeMail: (...args: unknown[]) => mocks.dispatch(...args),
}))
vi.mock("../communications/central-dispatch", async original => ({
  ...await original<typeof import("../communications/central-dispatch")>(),
  dispatchQueuedTelloyaTestNoticeMail: (...args: unknown[]) => mocks.dispatch(...args),
}))

import { POST } from "@/app/api/commercial/telephone-test/route"
import { sessionCookie } from "@/lib/auth/config"
import { previewTestNotice } from "./test-notice-command"

const origin = "https://admin.profilerelaunch.com"
const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const link = `${portal}/portal/onboarding/setup/VC-26-W6WUPJ/connection`
const summaryId = "30495e68-c10f-4fe6-af38-1aa991f94a3e"
const locationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const subscriptionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const communicationId = "1ddf51c9-6a21-438d-b161-cc2d3473a6fc"
const key = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const token = "a".repeat(64)

function readyPreview(noticeStatus: string | null = null, extra: Record<string, unknown> = {}) {
  return {
    status: "ready",
    summaryId,
    locationId,
    subscriptionId,
    summary: "Caller: Sam Rivera\nFollow-up requested.",
    link,
    successfulDirect: true,
    templateStatus: "APPROVED",
    templateVersion: 2,
    recipient: "ada.ops@example.com",
    recipientAllowlisted: true,
    dispatchReady: true,
    customerName: "Alex Begin",
    receptionistName: "ABC Plumbing",
    noticeStatus,
    ...extra,
  }
}

function req(payload: Record<string, unknown>, requestOrigin = origin) {
  return new NextRequest(`${requestOrigin}/api/commercial/telephone-test`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${token}`,
    },
    body: JSON.stringify(payload),
  })
}

async function fingerprint() {
  mocks.rpc.mockResolvedValueOnce(readyPreview())
  const preview = await previewTestNotice(token, subscriptionId, locationId, summaryId)
  expect(preview.fingerprint).toMatch(/^[0-9a-f]{64}$/)
  return preview.fingerprint as string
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
  mocks.dispatch.mockResolvedValue("disabled")
})
afterEach(() => vi.unstubAllEnvs())

describe("telephone test notice HTTP", () => {
  it("returns queued status from the stored delivery read without sending", async () => {
    mocks.rpc.mockResolvedValue(readyPreview("NONE"))
    const response = await POST(req({
      operation: "preview_test_notice",
      subscriptionId,
      locationId,
      summaryId,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      noticeStatus: "NONE",
      noticeLifecycle: "queued",
      noticeLabel: "Queued",
      resumeEligible: true,
      queued: true,
      delivered: false,
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("dispatches a new queue through the shared handler and reports submitted", async () => {
    const contentFingerprint = await fingerprint()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview()
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "queued", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    mocks.dispatch.mockResolvedValue("accepted")
    const response = await POST(req({
      operation: "prepare_test_notice",
      subscriptionId,
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      communicationId,
      summaryId,
      locationId,
      subscriptionId,
      dispatch: "accepted",
      noticeLifecycle: "submitted",
      resumeEligible: false,
      delivered: false,
    })
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId, undefined)
  })

  it("does not dispatch again when the summary already has a notice", async () => {
    const contentFingerprint = await fingerprint()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("NONE")
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "replay", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    const response = await POST(req({
      operation: "prepare_test_notice",
      subscriptionId,
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      dispatch: "skipped",
      noticeLifecycle: "queued",
      resumeEligible: true,
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("resumes the existing queued communication after revalidation", async () => {
    const contentFingerprint = await fingerprint()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("NONE")
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "replay", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    mocks.dispatch.mockResolvedValue("accepted")
    const response = await POST(req({
      operation: "resume_test_notice",
      subscriptionId,
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      communicationId,
      dispatch: "accepted",
      noticeLifecycle: "submitted",
    })
    expect(mocks.dispatch).toHaveBeenCalledTimes(1)
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId, undefined)
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_dev_send_email_claim_v1")).toBe(false)
  })

  it("refuses resume when acceptance is unknown or nothing is stored", async () => {
    const contentFingerprint = await fingerprint()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("ACCEPTANCE_UNKNOWN")
      throw new Error(name)
    })
    const unknown = await POST(req({
      operation: "resume_test_notice",
      subscriptionId,
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint,
    }))
    expect(unknown.status).toBe(409)
    expect(await unknown.json()).toEqual({
      message: "Provider acceptance is unknown. The stored notice was not sent again.",
    })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview(null)
      throw new Error(name)
    })
    const missing = await POST(req({
      operation: "resume_test_notice",
      subscriptionId,
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint,
    }))
    expect(missing.status).toBe(409)
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
})
