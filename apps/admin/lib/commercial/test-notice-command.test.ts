import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  dispatch: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "disabled"),
}))

vi.mock("@/lib/auth/backend", () => ({
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (token: string) => token,
}))
vi.mock("../auth/backend", () => ({
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (token: string) => token,
}))
vi.mock("@/lib/communications/central-dispatch", () => ({
  dispatchQueuedTelloyaTestNoticeMail: (...args: unknown[]) => mocks.dispatch(...args),
}))
vi.mock("../communications/central-dispatch", () => ({
  dispatchQueuedTelloyaTestNoticeMail: (...args: unknown[]) => mocks.dispatch(...args),
}))

import {
  previewTestNotice,
  queueAndDispatchTestNotice,
  resumeQueuedTestNotice,
  testNoticeLifecycle,
  testNoticeLifecycleLabel,
} from "./test-notice-command"

const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const link = `${origin}/portal/onboarding/setup/VC-26-W6WUPJ/connection`
const summaryId = "30495e68-c10f-4fe6-af38-1aa991f94a3e"
const locationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const subscriptionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const communicationId = "1ddf51c9-6a21-438d-b161-cc2d3473a6fc"
const token = "a".repeat(64)
const requestId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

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

async function expected() {
  mocks.rpc.mockResolvedValueOnce(readyPreview())
  const preview = await previewTestNotice(token, subscriptionId, locationId, summaryId)
  expect(preview.fingerprint).toMatch(/^[0-9a-f]{64}$/)
  return {
    locationId,
    summaryId,
    templateVersion: 2,
    contentFingerprint: preview.fingerprint as string,
  }
}

beforeEach(() => {
  mocks.rpc.mockReset()
  mocks.dispatch.mockReset()
  mocks.dispatch.mockResolvedValue("disabled")
})
afterEach(() => vi.unstubAllEnvs())

describe("test notice lifecycle", () => {
  it("maps queued, submitted, delivered, failed, and unknown distinctly", () => {
    expect(testNoticeLifecycle(null)).toBe("not_queued")
    expect(testNoticeLifecycle("NONE")).toBe("queued")
    expect(testNoticeLifecycle("PROVIDER_ACCEPTED")).toBe("submitted")
    expect(testNoticeLifecycle("DELIVERED")).toBe("delivered")
    expect(testNoticeLifecycle("FAILED")).toBe("failed")
    expect(testNoticeLifecycle("BOUNCED")).toBe("failed")
    expect(testNoticeLifecycle("ACCEPTANCE_UNKNOWN")).toBe("unknown")
    expect(testNoticeLifecycleLabel("queued")).toBe("Queued")
    expect(testNoticeLifecycleLabel("submitted")).toBe("Submitted")
    expect(testNoticeLifecycleLabel("delivered")).toBe("Delivered")
    expect(testNoticeLifecycleLabel("unknown")).toContain("Do not send again")
  })
})

describe("queue and dispatch a test notice", () => {
  it("dispatches the exact new communication through the shared handler", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview()
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "queued", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    mocks.dispatch.mockResolvedValue("accepted")
    const row = await queueAndDispatchTestNotice(token, requestId, subscriptionId, fields)
    expect(row).toMatchObject({
      status: "queued",
      communicationId,
      dispatch: "accepted",
      noticeLifecycle: "submitted",
      delivered: false,
    })
    expect(mocks.dispatch).toHaveBeenCalledTimes(1)
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId, undefined)
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_dev_send_email_claim_v1")
  })

  it("does not dispatch again when the summary already has a notice", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("NONE")
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "replay", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    const row = await queueAndDispatchTestNotice(token, "dddddddd-dddd-4ddd-8ddd-dddddddddddd", subscriptionId, fields)
    expect(row).toMatchObject({ status: "replay", dispatch: "skipped", noticeLifecycle: "queued" })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("keeps the notice queued when the shared lane does not send", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview()
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "queued", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    mocks.dispatch.mockResolvedValue("disabled")
    const row = await queueAndDispatchTestNotice(token, requestId, subscriptionId, fields)
    expect(row).toMatchObject({ dispatch: "disabled", noticeLifecycle: "queued" })
  })

  it("does not queue when dispatch is inactive or the recipient is not allowlisted", async () => {
    mocks.rpc.mockResolvedValue(readyPreview(null, { dispatchReady: false }))
    const preview = await previewTestNotice(token, subscriptionId, locationId, summaryId)
    const fields = {
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint: preview.fingerprint as string,
    }
    expect(await queueAndDispatchTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      status: "denied",
      reason: "dispatch_inactive",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValue(readyPreview(null, { recipientAllowlisted: false }))
    const blocked = await previewTestNotice(token, subscriptionId, locationId, summaryId)
    expect(await queueAndDispatchTestNotice(token, requestId, subscriptionId, {
      locationId,
      summaryId,
      templateVersion: 2,
      contentFingerprint: blocked.fingerprint as string,
    })).toMatchObject({ status: "denied", reason: "recipient_not_allowlisted" })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
})

describe("resume a queued test notice", () => {
  it("sends the existing communication after revalidating the stored notice", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("NONE")
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return { status: "replay", communicationId, deliveryStatus: "NONE", queued: true, delivered: false, live: false }
      }
      throw new Error(name)
    })
    mocks.dispatch.mockResolvedValue("accepted")
    const row = await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)
    expect(row).toMatchObject({
      status: "replay",
      communicationId,
      dispatch: "accepted",
      noticeLifecycle: "submitted",
    })
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId, undefined)
  })

  it("refuses when provider acceptance is unknown and does not send an unrelated id", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("ACCEPTANCE_UNKNOWN")
      throw new Error(name)
    })
    expect(await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      status: "denied",
      reason: "acceptance_unknown",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("does not create or send when no notice is stored", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview(null)
      throw new Error(name)
    })
    expect(await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      status: "denied",
      reason: "not_queued",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_commercial_prepare_test_notice_v1")
  })

  it("does not send a newly created communication if resume is not a replay", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("NONE")
      if (name === "admin_commercial_prepare_test_notice_v1") {
        return {
          status: "queued",
          communicationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          deliveryStatus: "NONE",
          queued: true,
          delivered: false,
          live: false,
        }
      }
      throw new Error(name)
    })
    expect(await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      status: "denied",
      reason: "not_queued",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("reports delivered and submitted without sending again", async () => {
    const fields = await expected()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("DELIVERED")
      throw new Error(name)
    })
    expect(await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      status: "replay",
      dispatch: "skipped",
      noticeLifecycle: "delivered",
      delivered: true,
    })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_commercial_preview_test_notice_v1") return readyPreview("PROVIDER_ACCEPTED")
      throw new Error(name)
    })
    expect(await resumeQueuedTestNotice(token, requestId, subscriptionId, fields)).toMatchObject({
      dispatch: "skipped",
      noticeLifecycle: "submitted",
    })
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
})
