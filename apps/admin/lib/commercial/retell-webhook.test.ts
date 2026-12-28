import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), dispatch: vi.fn() }))
vi.mock("@/lib/auth/backend", () => ({ backend: () => mocks }))
vi.mock("../communications/central-dispatch", () => ({
  dispatchQueuedTelloyaEnquiryMail: (...args: unknown[]) => mocks.dispatch(...args),
}))

import { signRetellSignature } from "../../../telloya/lib/voice/signature"
import { handleRetellWebhook } from "./retell-webhook"

const origin = "https://admin.profilerelaunch.com"
const NOW_MS = Date.parse("2026-12-05T12:00:00.000Z")
const KEY = "synthetic_retell_dev_key_lane"

function raw(event: string, call: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event,
    call: {
      call_id: "call_ops_001",
      agent_id: "agent_ops_a",
      call_type: "phone_call",
      direction: "inbound",
      to_number: "+441632960010",
      call_status: "ended",
      start_timestamp: NOW_MS,
      end_timestamp: NOW_MS + 90_000,
      disconnection_reason: "user_hangup",
      transcript: "do not store",
      recording_url: "https://recordings.example.invalid/call",
      ...call,
    },
  })
}

function req(body: string, signature: string | null) {
  const headers: Record<string, string> = {}
  if (signature) headers["x-retell-signature"] = signature
  return new NextRequest(`${origin}/api/webhooks/retell`, {
    method: "POST",
    headers,
    body,
  })
}

const enabledEnv = {
  TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
  TELLOYA_RETELL_DEV_API_KEY: KEY,
  TELLOYA_INBOUND_ADMISSION_ENABLED: undefined,
}

beforeEach(() => {
  mocks.rpc.mockReset()
  mocks.dispatch.mockReset()
  mocks.dispatch.mockResolvedValue("accepted")
  vi.spyOn(Date, "now").mockReturnValue(NOW_MS)
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("Retell operational webhook", () => {
  it("stays closed unless the flag, lane and key are present", async () => {
    const body = raw("call_ended")
    const signature = signRetellSignature(body, KEY, String(NOW_MS))
    expect((await handleRetellWebhook(req(body, signature), {})).status).toBe(404)
    expect((await handleRetellWebhook(req(body, signature), {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "TRUE",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
    })).status).toBe(404)
    vi.stubEnv("VERCEL_ENV", "")
    expect((await handleRetellWebhook(req(body, signature), enabledEnv)).status).toBe(404)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects an invalid signature before any database write", async () => {
    const body = raw("call_ended")
    const response = await handleRetellWebhook(req(body, "v=1,d=deadbeef"), enabledEnv)
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({ status: "unauthorized" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects a reconstructed body that does not match the signed raw bytes", async () => {
    const spaced = '{ "event": "call_ended", "call": { "call_id": "call_ops_001" } }'
    const signature = signRetellSignature(spaced, KEY, String(NOW_MS))
    const compacted = JSON.stringify(JSON.parse(spaced))
    const response = await handleRetellWebhook(req(compacted, signature), enabledEnv)
    expect(response.status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("acknowledges a signed call_ended without returning caller content", async () => {
    mocks.rpc.mockResolvedValue({ outcome: "accepted", notificationStatus: "skipped_draft_template" })
    const body = raw("call_ended")
    const response = await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      enabledEnv,
    )
    expect(response.status).toBe(204)
    expect(await response.text()).toBe("")
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_operational_ingest_event_v1", expect.objectContaining({
      p_event: expect.objectContaining({
        environment: "dev",
        event: "call_ended",
        callId: "call_ops_001",
        toNumber: "+441632960010",
        agentId: "agent_ops_a",
        callScope: "customer_phone",
      }),
    }))
    const sent = JSON.stringify(mocks.rpc.mock.calls)
    expect(sent).not.toMatch(/transcript|recording|do not store/i)
  })

  it("queues and dispatches an approved-template enquiry after ingest, and recovers a duplicate", async () => {
    const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const communicationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
    const leadId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
    mocks.rpc
      .mockResolvedValueOnce({
        outcome: "accepted",
        notificationStatus: "pending",
        leadId,
      })
      .mockResolvedValueOnce({
        status: "ready",
        businessName: "Harbour Bakery",
        locationName: "High Street",
        callTimeLabel: "5 December 2026, 12:04",
        callerName: "Ada Baker",
        callbackNumber: "+447700900123",
        serviceRequested: "Birthday cake",
        jobLocation: "SW1A 1AA",
        callbackWindow: "Tomorrow morning",
        summary: "Caller asked about a birthday cake.",
        followUpRequested: true,
        incomplete: false,
        enquirySelector: `te-${"ab".repeat(32)}`,
        additionalAnswers: [{ label: "Dietary requirement", value: "Nut allergy" }],
      })
      .mockResolvedValueOnce({ status: "queued", communicationId, deliveryStatus: "NONE" })
    const body = raw("call_analyzed")
    const response = await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      { ...enabledEnv, VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app" },
    )
    expect(response.status).toBe(204)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_enquiry_mail_context_v1", { p_lead: leadId })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_enquiry_queue_mail_v1", expect.objectContaining({
      p_lead: leadId,
      p_origin: origin,
    }))
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)

    mocks.rpc.mockReset()
    mocks.dispatch.mockReset()
    mocks.dispatch.mockResolvedValue("accepted")
    mocks.rpc.mockResolvedValueOnce({
      outcome: "duplicate",
      notificationStatus: "queued",
      leadId,
      communicationId,
    })
    expect((await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      { ...enabledEnv, VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app" },
    )).status).toBe(204)
    expect(mocks.dispatch).toHaveBeenCalledWith(communicationId)
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("telloya_enquiry_queue_mail_v1")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toContain("telloya_enquiry_list_pending_mail_v1")
  })

  it("does not queue enquiry mail without a develop customer origin", async () => {
    const leadId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
    mocks.rpc.mockResolvedValue({
      outcome: "accepted",
      notificationStatus: "pending",
      leadId,
    })
    const body = raw("call_analyzed")
    expect((await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      enabledEnv,
    )).status).toBe(204)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toContain("telloya_enquiry_list_pending_mail_v1")
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("telloya_enquiry_queue_mail_v1")
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })

  it("treats duplicate and unknown-binding outcomes as durable 204", async () => {
    const body = raw("call_analyzed")
    mocks.rpc.mockResolvedValueOnce({ outcome: "duplicate" })
    expect((await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      enabledEnv,
    )).status).toBe(204)
    mocks.rpc.mockResolvedValueOnce({ outcome: "unknown_binding" })
    expect((await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      enabledEnv,
    )).status).toBe(204)
  })

  it("returns 503 when ingest persistence is unavailable and logs only the safe code", async () => {
    const failure = new Error("provider said +447700900123 and stored the transcript") as Error & { code: string }
    failure.code = "PGRST202"
    mocks.rpc.mockRejectedValue(failure)
    const logs: string[] = []
    vi.spyOn(console, "info").mockImplementation(line => { logs.push(String(line)) })
    const body = raw("call_started")
    const response = await handleRetellWebhook(
      req(body, signRetellSignature(body, KEY, String(NOW_MS))),
      enabledEnv,
    )
    expect(response.status).toBe(503)
    const text = logs.join("\n")
    expect(text).toContain("\"rpcCode\":\"PGRST202\"")
    expect(text).toContain("\"httpStatus\":503")
    expect(text).not.toContain("+447700900123")
    expect(text).not.toContain("transcript")
    expect(text).not.toContain("recordings.example")
  })

  it("records an unsupported event separately from a malformed lifecycle event", async () => {
    const logs: string[] = []
    vi.spyOn(console, "info").mockImplementation(line => { logs.push(String(line)) })
    const unsupported = JSON.stringify({
      event: "call_recording",
      call: { call_id: "call_ops_001", to_number: "+441632960010", transcript: "do not store" },
    })
    expect((await handleRetellWebhook(
      req(unsupported, signRetellSignature(unsupported, KEY, String(NOW_MS))),
      enabledEnv,
    )).status).toBe(204)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_operational_diagnostic_v1", expect.objectContaining({
      p_event_type: "unsupported",
      p_call_ref: "call_ops_001",
      p_reason: "unsupported_event",
    }))
    const malformed = raw("call_ended", { call_id: "" })
    expect((await handleRetellWebhook(
      req(malformed, signRetellSignature(malformed, KEY, String(NOW_MS))),
      enabledEnv,
    )).status).toBe(204)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_operational_diagnostic_v1", expect.objectContaining({
      p_event_type: "call_ended",
      p_reason: "missing_call_id",
      p_call_ref: "invalid",
    }))
    const text = logs.join("\n")
    expect(text).toContain("\"reason\":\"unsupported_event\"")
    expect(text).toContain("\"reason\":\"missing_call_id\"")
    expect(text).not.toContain("+441632960010")
    expect(text).not.toContain("do not store")
    expect(text).not.toContain("recordings.example")
  })

  it("rejects inbound admission while unverified and still returns HTTP 200", async () => {
    const inbound = JSON.stringify({
      event: "call_inbound",
      call_inbound: { from_number: "+447700900123", to_number: "+441632960010" },
    })
    const response = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      enabledEnv,
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ call_inbound: { reject: true } })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_operational_diagnostic_v1", expect.objectContaining({
      p_event_type: "call_inbound",
      p_reason: expect.stringMatching(/^[a-z0-9_]+$/),
    }))
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain("+447700900123")
  })

  it("rejects a signed inbound call when the DEV number has no current configuration read", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "commercial_telephone_admission_decision_v1") return { verified: false }
      if (name === "commercial_operational_reserve_inbound_v1") return { status: "admitted", controlledTest: true, billable: false }
      return {}
    })
    const inbound = JSON.stringify({
      event: "call_inbound",
      call_inbound: { call_id: "call_direct_closed", from_number: "+447700900123", to_number: "+447380328705" },
    })
    const response = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      { ...enabledEnv, TELLOYA_INBOUND_ADMISSION_ENABLED: "true" },
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ call_inbound: { reject: true } })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("commercial_operational_reserve_inbound_v1")
  })

  it("returns the owner agent for one admitted DEV direct test and does not bill it", async () => {
    const admission = "adm_" + "ab".repeat(16)
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "commercial_telephone_admission_decision_v1") return { verified: true, agentVersion: 0 }
      if (name === "commercial_operational_reserve_inbound_v1") {
        return {
          status: "admitted",
          controlledTest: true,
          billable: false,
          admissionRef: admission,
          agentRef: "agent_suzzane_1",
          agentVersion: 0,
        }
      }
      return {}
    })
    const inbound = JSON.stringify({
      event: "call_inbound",
      event_timestamp: 1780012672105,
      call_inbound: {
        from_number: "+447700900123",
        to_number: "+447380328705",
      },
    })
    const response = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      { ...enabledEnv, TELLOYA_INBOUND_ADMISSION_ENABLED: "true" },
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      call_inbound: {
        override_agent_id: "agent_suzzane_1",
        override_agent_version: 0,
        metadata: { admission_id: admission },
      },
    })
    const reserve = mocks.rpc.mock.calls.find(call => call[0] === "commercial_operational_reserve_inbound_v1")
    const payload = (reserve?.[1] as { p_payload: { approvedCallerE164: string; assertedSubscriptionId: string | null; providerCallRef: string | null; eventTimestamp: number | null } }).p_payload
    expect(payload.approvedCallerE164).toBe("+447700900123")
    expect(payload.providerCallRef).toBeNull()
    expect(payload.eventTimestamp).toBe(1780012672105)
    expect(payload.assertedSubscriptionId).toBeNull()
    expect(payload).toMatchObject({ callScope: "customer_phone" })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("commercial_telephone_reserve_inbound_v1")
  })

  it("connects a customer admission from the operational router and rejects a closed release", async () => {
    const admission = "adm_" + "cd".repeat(16)
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "commercial_telephone_admission_decision_v1") return { verified: true, agentVersion: 3 }
      if (name === "commercial_operational_reserve_inbound_v1") {
        return {
          status: "admitted",
          controlledTest: false,
          billable: true,
          admissionRef: admission,
          agentRef: "agent_customer_1",
          agentVersion: 3,
          reserveSeconds: 0,
        }
      }
      return {}
    })
    const inbound = JSON.stringify({
      event: "call_inbound",
      call_inbound: { from_number: "+447700900123", to_number: "+447380328705" },
    })
    const admitted = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      { ...enabledEnv, TELLOYA_INBOUND_ADMISSION_ENABLED: "true" },
    )
    expect(admitted.status).toBe(200)
    await expect(admitted.json()).resolves.toEqual({
      call_inbound: {
        override_agent_id: "agent_customer_1",
        override_agent_version: 3,
        metadata: { admission_id: admission },
      },
    })

    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "commercial_telephone_admission_decision_v1") return { verified: true }
      if (name === "commercial_operational_reserve_inbound_v1") {
        return { status: "denied", reason: "operational_release_closed", billable: false, controlledTest: false }
      }
      return {}
    })
    const closed = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      { ...enabledEnv, TELLOYA_INBOUND_ADMISSION_ENABLED: "true" },
    )
    expect(closed.status).toBe(200)
    await expect(closed.json()).resolves.toEqual({ call_inbound: { reject: true } })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_operational_diagnostic_v1", expect.objectContaining({
      p_event_type: "call_inbound",
      p_reason: "operational_release_closed",
    }))
  })

  it("records the allowlisted admission refusal reason instead of only denied", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "commercial_telephone_admission_decision_v1") return { verified: true }
      if (name === "commercial_operational_reserve_inbound_v1") {
        return { status: "denied", reason: "unauthorised_caller", billable: false, controlledTest: false }
      }
      return {}
    })
    const inbound = JSON.stringify({
      event: "call_inbound",
      call_inbound: { from_number: "+447700900999", to_number: "+441632960010" },
    })
    const response = await handleRetellWebhook(
      req(inbound, signRetellSignature(inbound, KEY, String(NOW_MS))),
      { ...enabledEnv, TELLOYA_INBOUND_ADMISSION_ENABLED: "true" },
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ call_inbound: { reject: true } })
    const diagnostic = mocks.rpc.mock.calls.find(call => call[0] === "telloya_operational_diagnostic_v1")
    expect(diagnostic?.[1]).toEqual(expect.objectContaining({
      p_event_type: "call_inbound",
      p_reason: "unauthorised_caller",
    }))
    expect(JSON.stringify(diagnostic)).not.toContain("+447700900999")
    expect(JSON.stringify(diagnostic)).not.toContain("from_number")
    expect(JSON.stringify(diagnostic)).not.toContain("approvedCallerE164")
  })

  it("returns 413 for an oversized body without verifying a signature", async () => {
    const huge = "x".repeat(70_000)
    const response = await handleRetellWebhook(req(huge, "v=1,d=ab"), enabledEnv)
    expect(response.status).toBe(413)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
