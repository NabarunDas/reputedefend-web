import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { POST } from "./route"
import { resetEnquiryRateLimit } from "@shared/enquiry-rate-limit"
import { TURNSTILE_ACTIONS, TURNSTILE_SITEVERIFY_URL, TURNSTILE_TOKEN_FIELD } from "@shared/security/turnstile-public"
import type { TelloyaEnquiryRequest } from "@/lib/enquiry-contract"

const persistTelloyaEnquiry = vi.hoisted(() => vi.fn())

vi.mock("@/lib/telloya-enquiry-intake", () => ({
  persistTelloyaEnquiry: (...args: unknown[]) => persistTelloyaEnquiry(...args),
}))

const payload: TelloyaEnquiryRequest = {
  product: "telloya",
  planTier: "growth",
  businessName: "Harbour Plumbing",
  country: "United Kingdom",
  trade: "Plumbing",
  fullName: "Ada Lovelace",
  email: "ada@example.com",
  phone: "+447700900123",
  privacyAccepted: true,
  source: "telloya",
  submissionKey: "11111111-1111-4111-8111-111111111111",
}

function identifiedRequest(body: Record<string, unknown>) {
  return new Request("http://localhost:3000/api/telloya/enquiry", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-vercel-forwarded-for": "203.0.113.10",
    },
    body: JSON.stringify(body),
  })
}

function enableTurnstile() {
  vi.stubEnv("TELLOYA_ENQUIRY_ENABLED", "true")
  vi.stubEnv("TELLOYA_TURNSTILE_ENABLED", "true")
  vi.stubEnv("TELLOYA_TURNSTILE_SITE_KEY", "site-telloya-live")
  vi.stubEnv("TELLOYA_TURNSTILE_SECRET_KEY", "secret-telloya-live")
  vi.stubEnv("TELLOYA_TURNSTILE_HOSTNAMES", "telloya.com")
}

function siteverify(body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => body,
  })
}

describe("Telloya enquiry Turnstile", () => {
  beforeEach(() => {
    resetEnquiryRateLimit()
    persistTelloyaEnquiry.mockReset().mockResolvedValue({
      ok: true,
      persisted: true,
      simulated: false,
      message: "Your enquiry has been received.",
      enquiryRef: "TY-26-ABCDEF",
      receiptEmailStatus: "sent",
      leadConversion: true,
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("fails closed when enabled without keys and does not persist", async () => {
    vi.stubEnv("TELLOYA_ENQUIRY_ENABLED", "true")
    vi.stubEnv("TELLOYA_TURNSTILE_ENABLED", "true")
    const fetchImpl = siteverify({ success: true })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({ ...payload, [TURNSTILE_TOKEN_FIELD]: "token" }))
    expect(response.status).toBe(503)
    expect(persistTelloyaEnquiry).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("rejects a failed Siteverify token and does not persist", async () => {
    enableTurnstile()
    vi.stubGlobal("fetch", siteverify({ success: false, "error-codes": ["invalid-input-response"] }))
    const response = await POST(identifiedRequest({ ...payload, [TURNSTILE_TOKEN_FIELD]: "bad-token" }))
    expect(response.status).toBe(403)
    expect(persistTelloyaEnquiry).not.toHaveBeenCalled()
  })

  it("rejects a direct POST without a token and does not persist", async () => {
    enableTurnstile()
    const fetchImpl = siteverify({ success: true, hostname: "telloya.com", action: TURNSTILE_ACTIONS.telloyaEnquiry })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest(payload))
    expect(response.status).toBe(403)
    expect(persistTelloyaEnquiry).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("persists once for a valid enquiry token and reuses the submission key on a refreshed token", async () => {
    enableTurnstile()
    const fetchImpl = siteverify({
      success: true,
      hostname: "telloya.com",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const first = await POST(identifiedRequest({ ...payload, [TURNSTILE_TOKEN_FIELD]: "token-one" }))
    const second = await POST(identifiedRequest({ ...payload, [TURNSTILE_TOKEN_FIELD]: "token-two" }))
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(persistTelloyaEnquiry).toHaveBeenCalledTimes(2)
    expect(persistTelloyaEnquiry.mock.calls[0][1]).toBe(payload.submissionKey)
    expect(persistTelloyaEnquiry.mock.calls[1][1]).toBe(payload.submissionKey)
    expect(fetchImpl.mock.calls[0][0]).toBe(TURNSTILE_SITEVERIFY_URL)
    expect(JSON.stringify(await first.json())).not.toMatch(/token-one|secret-telloya-live|ada@example.com/)
  })

  it("requires the demo action for a personalised demonstration request", async () => {
    enableTurnstile()
    const fetchImpl = siteverify({
      success: true,
      hostname: "telloya.com",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({
      ...payload,
      requestIntent: "personalised-demo",
      [TURNSTILE_TOKEN_FIELD]: "demo-token",
    }))
    expect(response.status).toBe(403)
    expect(persistTelloyaEnquiry).not.toHaveBeenCalled()

    fetchImpl.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        hostname: "telloya.com",
        action: TURNSTILE_ACTIONS.telloyaDemo,
      }),
    })
    const accepted = await POST(identifiedRequest({
      ...payload,
      requestIntent: "personalised-demo",
      [TURNSTILE_TOKEN_FIELD]: "demo-token-2",
    }))
    expect(accepted.status).toBe(200)
    expect(persistTelloyaEnquiry).toHaveBeenCalledTimes(1)
  })

  it("matches the demo action from the same normalized request intent as validation", async () => {
    enableTurnstile()
    const fetchImpl = siteverify({
      success: true,
      hostname: "telloya.com",
      action: TURNSTILE_ACTIONS.telloyaDemo,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({
      ...payload,
      requestIntent: "  personalised-demo  ",
      [TURNSTILE_TOKEN_FIELD]: "demo-token",
    }))
    expect(response.status).toBe(200)
    expect(persistTelloyaEnquiry).toHaveBeenCalledTimes(1)
  })

  it("skips Siteverify when Turnstile is disabled", async () => {
    vi.stubEnv("TELLOYA_ENQUIRY_ENABLED", "true")
    const fetchImpl = siteverify({ success: true })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest(payload))
    expect(response.status).toBe(200)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(persistTelloyaEnquiry).toHaveBeenCalledTimes(1)
  })
})
