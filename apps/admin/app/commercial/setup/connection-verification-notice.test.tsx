// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { ConnectionLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { ConnectionVerification } from "./connection-verification"

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))

const locationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const subscriptionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const summaryId = "30495e68-c10f-4fe6-af38-1aa991f94a3e"
const fingerprint = "ab".repeat(32)

const place: ConnectionLocation = {
  locationId,
  locationName: "ABC Plumbing",
  configurationVersion: 1,
  receptionistName: "ABC Plumbing",
  agentRef: "agent_test",
  businessNumber: "+441632960001",
  allocatedNumber: "+441632960002",
  providerBinding: "bound",
  acceptanceStatus: "accepted",
  forwardingStatus: "shared",
  forwardingMode: "UNANSWERED_BUSY_UNREACHABLE",
  instructionText: "Forward unanswered calls.",
  verificationStatus: "pending",
  verificationVersion: 1,
  failureReason: null,
  routingVerified: false,
  callProcessing: "completed",
  testSummary: {
    summary: "Caller: Sam Rivera\nFollow-up requested.",
    label: "controlled_test",
    customerRead: true,
  },
  directTest: {
    sessionId: summaryId,
    status: "recorded",
    expiresAt: "2026-12-10T18:00:00.000Z",
    approvedCaller: "+441632960099",
    agentVersion: 1,
    intent: "DIRECT_REACHABILITY",
  },
}

const item = {
  customerName: "Alex Begin",
  subscriptionId,
  subscriptionVersion: 4,
  connectionProgress: {
    verifiedCount: 0,
    locationCount: 1,
    forwardingEvidence: "unavailable",
    dependency: "Forwarding is not verified.",
    locations: [place],
  },
} as SetupQueueItem

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

function posted(call: unknown): { operation?: string } {
  if (!Array.isArray(call) || call[1] == null || typeof call[1] !== "object") throw new Error("missing request")
  return JSON.parse(String((call[1] as RequestInit).body)) as { operation?: string }
}

function previewPayload(lifecycle: string, extra: Record<string, unknown> = {}) {
  return {
    message: "Preview only. Nothing was sent.",
    html: "<p>Controlled test notice</p>",
    recipient: "ada.ops@example.com",
    recipientAllowlisted: true,
    dispatchReady: true,
    templateStatus: "APPROVED",
    templateVersion: 2,
    contentFingerprint: fingerprint,
    successfulDirect: true,
    noticeStatus: lifecycle === "not_queued" ? null : "NONE",
    noticeLifecycle: lifecycle,
    noticeLabel: lifecycle === "queued" ? "Queued" : lifecycle === "submitted" ? "Submitted" : "Not queued",
    resumeEligible: lifecycle === "queued",
    summaryId,
    locationId,
    subscriptionId,
    queued: lifecycle !== "not_queued",
    delivered: false,
    ...extra,
  }
}

afterEach(() => {
  cleanup()
  refresh.mockClear()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  refresh.mockReset()
})

describe("customer test notice panel", () => {
  it("reuses the test notice panel for a managed business number", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) return json(previewPayload("not_queued", { noticeStatus: null }))
      return json({ status: "ready" })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={{ ...item, connectionMethod: "managed_business_number" }} />)
    await screen.findByRole("heading", { name: "Customer test notice" })
    expect(screen.getByRole("button", { name: "Preview the test notice" })).toBeEnabled()
    await waitFor(() => expect(screen.getByRole("button", { name: "Queue the approved notice" })).toBeEnabled())
    expect(fetchMock.mock.calls.filter(call => Boolean((call[1] as RequestInit | undefined)?.body)).map(posted).find(body => body.operation === "preview_test_notice")).toMatchObject({
      operation: "preview_test_notice",
      subscriptionId,
      locationId,
    })
  })

  it("loads stored queue status on refresh and keeps queue closed", async () => {
    const fetchMock = vi.fn(async () => json(previewPayload("queued")))
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={item} />)
    await screen.findByText("Queued")
    expect(screen.getByRole("button", { name: "Queue the approved notice" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Send the queued notice" })).toBeEnabled()
    expect(screen.getByText("A notice already exists for this summary. Queue cannot create another one.")).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(posted).find(body => body.operation === "preview_test_notice")).toMatchObject({
      operation: "preview_test_notice",
      subscriptionId,
      locationId,
    })
  })

  it("queues once, then disables queue after a successful send", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { operation?: string }
      if (body.operation === "read_preparation_draft") return json({ status: "ok", live: false, forwardingVerified: false, draft: {} })
      if (body.operation === "preview_test_notice") return json(previewPayload("not_queued", { noticeStatus: null }))
      if (body.operation === "prepare_test_notice") {
        return json({
          message: "Provider accepted the test notice. That is not delivered.",
          status: "queued",
          communicationId: "1ddf51c9-6a21-438d-b161-cc2d3473a6fc",
          dispatch: "accepted",
          noticeLifecycle: "submitted",
          noticeLabel: "Submitted",
          resumeEligible: false,
          summaryId,
          locationId,
          subscriptionId,
          queued: true,
          delivered: false,
        })
      }
      throw new Error(body.operation)
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={item} />)
    await screen.findByText("Not queued")
    const queue = screen.getByRole("button", { name: "Queue the approved notice" })
    expect(queue).toBeEnabled()
    expect(screen.queryByRole("button", { name: "Send the queued notice" })).not.toBeInTheDocument()
    fireEvent.click(queue)
    await screen.findByText("Provider accepted the test notice. That is not delivered.")
    expect(screen.getByRole("button", { name: "Queue the approved notice" })).toBeDisabled()
    expect(screen.queryByRole("button", { name: "Send the queued notice" })).not.toBeInTheDocument()
    expect(screen.getByText("Submitted")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Queue the approved notice" }))
    expect(fetchMock.mock.calls.map(posted).filter(body => body.operation === "prepare_test_notice")).toHaveLength(1)
  })

  it("sends the stored notice without queueing another one", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { operation?: string }
      if (body.operation === "read_preparation_draft") return json({ status: "ok", live: false, forwardingVerified: false, draft: {} })
      if (body.operation === "preview_test_notice") return json(previewPayload("queued"))
      if (body.operation === "resume_test_notice") {
        return json({
          message: "Provider accepted the test notice. That is not delivered.",
          status: "replay",
          communicationId: "1ddf51c9-6a21-438d-b161-cc2d3473a6fc",
          dispatch: "accepted",
          noticeLifecycle: "submitted",
          noticeLabel: "Submitted",
          resumeEligible: false,
          summaryId,
          locationId,
          subscriptionId,
          queued: true,
          delivered: false,
        })
      }
      throw new Error(body.operation)
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={item} />)
    const send = await screen.findByRole("button", { name: "Send the queued notice" })
    fireEvent.click(send)
    await screen.findByText("Submitted")
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send the queued notice" })).not.toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Queue the approved notice" })).toBeDisabled()
    const bodies = fetchMock.mock.calls.map(posted)
    expect(bodies.filter(body => body.operation === "resume_test_notice")).toHaveLength(1)
    expect(bodies.filter(body => body.operation === "prepare_test_notice")).toHaveLength(0)
  })
})
