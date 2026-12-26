import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  send: vi.fn(),
  after: vi.fn((work: () => unknown) => { void work() }),
}))

vi.mock("next/server", async orig => {
  const actual = await orig<typeof import("next/server")>()
  return { ...actual, after: (work: () => unknown) => mocks.after(work) }
})
vi.mock("@/lib/auth/backend", async original => ({ ...await original<typeof import("@/lib/auth/backend")>(), backend: () => mocks }))
vi.mock("../communications/mail", async () => {
  const actual = await vi.importActual<typeof import("../communications/mail")>("../communications/mail")
  return { ...actual, resolveMailProvider: () => ({ send: mocks.send }) }
})

import { NextRequest } from "next/server"
import { guidedFulfilmentClose } from "./guided-close"
import { sessionCookie } from "@/lib/auth/config"

const origin = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const caseId = "55555555-5555-4555-8555-555555555555"
const key = "33333333-3333-4333-8333-333333333333"
const communicationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

function lane() {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
  vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
  vi.stubEnv("CUSTOMER_ORIGIN", portal)
  vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
  vi.stubEnv("JOB_PROVIDER_MODE", "production")
  vi.stubEnv("RESEND_API_KEY", "re_dev_placeholder")
  vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
  vi.stubEnv("COMMUNICATIONS_REPLY_TO_EMAIL", "cases@profilerelaunch.com")
  vi.stubEnv("COMMUNICATIONS_REPLY_TO_CONFIRMED", "monitored")
  vi.stubEnv("DEV_MAIL_DISPATCH_WORKER_ENABLED", "")
}

function req() {
  return new NextRequest(`${origin}/api/cases/guided-close`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${"a".repeat(64)}`,
    },
    body: JSON.stringify({
      id: caseId,
      version: 4,
      summary: "The Guided preparation is complete and the pack is in the portal.",
      note: "Closed after the pack was published for the customer.",
    }),
  })
}

function queuedCommunication() {
  return {
    status: "success",
    communications: [{
      id: communicationId,
      templateKey: "GUIDED_COMPLETION",
      lifecycle: "QUEUED",
    }],
  }
}

function claim() {
  return {
    status: "success",
    replay: false,
    jobType: "SEND_EMAIL",
    jobId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    idempotencyKey: `send-email:${communicationId}:v1`,
    leaseToken: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    payload: { communicationId, contentVersion: 1 },
  }
}

function loaded() {
  return {
    status: "success",
    lifecycle: "QUEUED",
    contentLocked: true,
    recipient: "alex@example.com",
    subject: "ProfileRelaunch — Your case is complete · Case PR-26-MALL2A",
    bodyText: "Your Guided Relaunch preparation is complete.",
    bodyHtml: "<p>Your Guided Relaunch preparation is complete.</p>",
    templateKey: "GUIDED_COMPLETION",
    deliveryStatus: "NONE",
    contentVersion: 1,
    senderAddress: "ops@example.com",
    customerOrigin: portal,
  }
}

function rpcForDispatch(overrides: Record<string, unknown> = {}) {
  return async (name: string) => {
    if (name in overrides) return overrides[name]
    if (name === "admin_guided_completion_context_v1") {
      return {
        status: "applicable",
        caseRef: "PR-26-MALL2A",
        amountMinor: 9900,
        currency: "GBP",
        serviceCode: "GUIDED_RELAUNCH",
        serviceName: "Guided Relaunch",
      }
    }
    if (name === "admin_guided_fulfilment_close_v1") {
      return { status: "success", completionEmail: "success", recovered: false }
    }
    if (name === "admin_case_communications_v1") return queuedCommunication()
    if (name === "dev_mail_dispatch_claim_v1") return claim()
    if (name === "communication_load_send_v1") return loaded()
    if (name === "communication_begin_provider_attempt_v1") {
      return { status: "success", providerCallPermitted: true, firstProviderAttemptAt: "2026-12-26T12:00:00.000Z" }
    }
    if (name === "communication_mark_provider_accepted_v1" || name === "job_complete_v1") return { status: "success" }
    throw new Error(`unexpected ${name}`)
  }
}

beforeEach(() => {
  lane()
  mocks.rpc.mockReset()
  mocks.send.mockReset()
  mocks.send.mockResolvedValue({ ok: true, providerMessageId: "msg_test", replay: false })
  mocks.after.mockReset()
  mocks.after.mockImplementation((work: () => unknown) => { void work() })
})
afterEach(() => vi.unstubAllEnvs())

describe("guided fulfilment close", () => {
  it("keeps after() continuation in the close path and does not start the sweep worker", () => {
    const source = readFileSync(new URL("./guided-close.ts", import.meta.url), "utf8")
    expect(source).not.toContain("wakeDevMailDispatch")
    expect(source).not.toContain("runDevMailDispatchWorker")
    expect(source).toContain("after(")
    expect(source).toContain("continueAfterResponse")
  })

  it("accepts a queued GUIDED_COMPLETION send on the enabled DEV lane", async () => {
    mocks.rpc.mockImplementation(rpcForDispatch())
    const response = await guidedFulfilmentClose(req())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      message: "The Guided preparation is closed. Provider accepted the completion email. That is not delivered. This does not record a Google decision and it does not enrol Relaunch Guard.",
    })
    expect(mocks.after).toHaveBeenCalled()
    expect(mocks.send).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_guided_completion_context_v1",
      "admin_guided_fulfilment_close_v1",
      "admin_case_communications_v1",
      "dev_mail_dispatch_claim_v1",
      "communication_load_send_v1",
      "communication_begin_provider_attempt_v1",
      "communication_mark_provider_accepted_v1",
      "job_complete_v1",
    ])
  })

  it("returns queued while a slow DEV-lane provider hangs and continues settle after the response", async () => {
    let releaseSend!: (value: { ok: true; providerMessageId: string; replay: false }) => void
    mocks.send.mockImplementation(() => new Promise(resolve => { releaseSend = resolve }))
    const afterWork: Array<() => unknown> = []
    mocks.after.mockImplementation((work: () => unknown) => { afterWork.push(work) })
    mocks.rpc.mockImplementation(rpcForDispatch())

    const pending = guidedFulfilmentClose(req())
    const response = await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("close waited for the mail provider")), 4000)),
    ])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      message: "The Guided preparation is closed. The completion email is queued. Queued is not delivered. This does not record a Google decision and it does not enrol Relaunch Guard.",
    })
    expect(mocks.after).toHaveBeenCalled()
    expect(mocks.send).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_guided_completion_context_v1",
      "admin_guided_fulfilment_close_v1",
      "admin_case_communications_v1",
      "dev_mail_dispatch_claim_v1",
      "communication_load_send_v1",
      "communication_begin_provider_attempt_v1",
    ])

    releaseSend({ ok: true, providerMessageId: "msg_test", replay: false })
    await Promise.all(afterWork.map(work => work()))
    expect(mocks.send).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_guided_completion_context_v1",
      "admin_guided_fulfilment_close_v1",
      "admin_case_communications_v1",
      "dev_mail_dispatch_claim_v1",
      "communication_load_send_v1",
      "communication_begin_provider_attempt_v1",
      "communication_mark_provider_accepted_v1",
      "job_complete_v1",
    ])
  }, 10000)

  it("does not send a second copy when the queued GUIDED_COMPLETION is already processed", async () => {
    mocks.rpc.mockImplementation(rpcForDispatch({
      admin_guided_fulfilment_close_v1: { status: "success", completionEmail: "already_queued", recovered: true },
      dev_mail_dispatch_claim_v1: { status: "denied", reason: "already_processed" },
    }))
    const response = await guidedFulfilmentClose(req())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      message: "Provider accepted the completion email. That is not delivered. Another copy was not sent. The case stays closed. This does not record a Google decision and it does not enrol Relaunch Guard.",
    })
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it("does not close again when the completion email is already queued", async () => {
    mocks.rpc.mockImplementation(rpcForDispatch({
      admin_guided_completion_context_v1: { status: "already_queued" },
    }))
    const response = await guidedFulfilmentClose(req())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      message: "The completion email is already queued. Another copy was not sent.",
    })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_guided_completion_context_v1"])
    expect(mocks.send).not.toHaveBeenCalled()
  })
})
