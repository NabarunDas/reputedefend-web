import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ENQUIRY_UNAVAILABLE } from "@/lib/enquiry-delivery"
import { resetEnquiryRateLimit } from "@/lib/enquiry-rate-limit"
import { TURNSTILE_ACTIONS, TURNSTILE_SITEVERIFY_URL, TURNSTILE_TOKEN_FIELD } from "@/lib/security/turnstile-public"

const persistGeneralEnquiry = vi.hoisted(() => vi.fn())
const persistGetHelpCase = vi.hoisted(() => vi.fn())
const deliverEnquiry = vi.hoisted(() => vi.fn())

vi.mock("@/lib/enquiries/intake", () => ({
  persistGeneralEnquiry: (...args: unknown[]) => persistGeneralEnquiry(...args),
}))

vi.mock("@/lib/cases/intake", () => ({
  persistGetHelpCase: (...args: unknown[]) => persistGetHelpCase(...args),
}))

vi.mock("@/lib/enquiry-delivery", () => ({
  ENQUIRY_UNAVAILABLE: "Enquiries are temporarily unavailable. Please try again shortly.",
  deliverEnquiry: (...args: unknown[]) => deliverEnquiry(...args),
}))

vi.mock("@/lib/providers/resend-enquiry-provider", () => ({
  createResendEnquiryProvider: () => {
    throw new Error("Resend must be mocked; tests must never send real email")
  },
}))

const contact = {
  fullName: "Alex Morgan",
  email: "alex@example.com",
  source: "contact",
  subject: "general-question",
  details: "Please explain the service.",
  submissionKey: "22222222-2222-4222-8222-222222222222",
}

const getHelp = {
  fullName: "Alex Morgan",
  email: "alex@example.com",
  businessName: "Harbour Bakery",
  country: "United Kingdom",
  phone: "+44 7700 900123",
  service: "profile-recovery",
  websiteUrl: "https://harbourbakery.example",
  businessProfileUrl: "https://maps.google.com/?cid=123",
  reviewUrl: "",
  details: "The profile was suspended on Monday.",
  informationAccurate: true,
  privacyAccepted: true,
  source: "get-help",
  subject: "",
  supportModel: "guided",
  submissionKey: "11111111-2222-4333-8444-555555555555",
}

function identifiedRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/enquiry", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-vercel-forwarded-for": "198.51.100.24",
    },
    body: JSON.stringify(body),
  })
}

function enableTurnstile() {
  vi.stubEnv("MARKETING_TURNSTILE_ENABLED", "true")
  vi.stubEnv("MARKETING_TURNSTILE_SITE_KEY", "site-marketing-live")
  vi.stubEnv("MARKETING_TURNSTILE_SECRET_KEY", "secret-marketing-live")
  vi.stubEnv("MARKETING_TURNSTILE_HOSTNAMES", "profilerelaunch.com")
}

function siteverify(body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => body,
  })
}

describe("ProfileRelaunch enquiry Turnstile", () => {
  beforeEach(() => {
    resetEnquiryRateLimit()
    persistGeneralEnquiry.mockReset().mockResolvedValue({
      ok: true,
      persisted: true,
      simulated: false,
      message: "Your enquiry has been received.",
    })
    persistGetHelpCase.mockReset().mockResolvedValue({
      ok: true,
      persisted: true,
      caseRef: "PR-26-7K4M2Q",
      caseType: "PROFILE_RECOVERY",
      message: "Your assessment has been received.",
    })
    deliverEnquiry.mockReset().mockRejectedValue(new Error("deliverEnquiry must not run"))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    resetEnquiryRateLimit()
  })

  it("skips Siteverify when marketing Turnstile is disabled", async () => {
    const { POST } = await import("./route")
    const fetchImpl = siteverify({ success: true })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest(contact))
    expect(response.status).toBe(200)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(persistGeneralEnquiry).toHaveBeenCalledTimes(1)
    expect(persistGeneralEnquiry.mock.calls[0]?.[0]).not.toHaveProperty("supportModel")
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("fails closed when enabled without keys and does not persist or email", async () => {
    vi.stubEnv("MARKETING_TURNSTILE_ENABLED", "true")
    const { POST } = await import("./route")
    const fetchImpl = siteverify({ success: true })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "token" }))
    expect(response.status).toBe(503)
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(persistGetHelpCase).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("rejects a missing token without database or email side effects", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    const fetchImpl = siteverify({ success: true, hostname: "profilerelaunch.com", action: TURNSTILE_ACTIONS.marketingContact })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest(contact))
    expect(response.status).toBe(403)
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("rejects an invalid token without persisting", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    vi.stubGlobal("fetch", siteverify({ success: false, "error-codes": ["invalid-input-response"] }))
    const response = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "bad-token" }))
    expect(response.status).toBe(403)
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("rejects a replayed token", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    vi.stubGlobal("fetch", siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] }))
    const response = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "used-token" }))
    expect(response.status).toBe(403)
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
  })

  it("requires the contact action for the contact form", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    const fetchImpl = siteverify({
      success: true,
      hostname: "profilerelaunch.com",
      action: TURNSTILE_ACTIONS.marketingEnquiry,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const rejected = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "token" }))
    expect(rejected.status).toBe(403)
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()

    fetchImpl.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        hostname: "profilerelaunch.com",
        action: TURNSTILE_ACTIONS.marketingContact,
      }),
    })
    const accepted = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "token-2" }))
    expect(accepted.status).toBe(200)
    expect(persistGeneralEnquiry).toHaveBeenCalledTimes(1)
  })

  it("classifies Get Help as a formal case and not a general enquiry", async () => {
    enableTurnstile()
    vi.stubEnv("CASE_PERSISTENCE_ENABLED", "true")
    const { POST } = await import("./route")
    vi.stubGlobal("fetch", siteverify({
      success: true,
      hostname: "profilerelaunch.com",
      action: TURNSTILE_ACTIONS.marketingCaseIntake,
    }))
    const response = await POST(identifiedRequest({ ...getHelp, [TURNSTILE_TOKEN_FIELD]: "case-token" }))
    expect(response.status).toBe(200)
    expect(persistGetHelpCase).toHaveBeenCalledTimes(1)
    expect(persistGetHelpCase.mock.calls[0]?.[0]).toMatchObject({
      source: "get-help",
      service: "profile-recovery",
      supportModel: "guided",
    })
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
    expect(JSON.stringify(await response.json())).not.toMatch(/case-token|secret-marketing-live/)
  })

  it("maps Turnstile from the trimmed canonical source, not the raw payload string", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    const fetchImpl = siteverify({
      success: true,
      hostname: "profilerelaunch.com",
      action: TURNSTILE_ACTIONS.marketingContact,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({
      ...contact,
      source: "  contact\n",
      [TURNSTILE_TOKEN_FIELD]: "token-space",
    }))
    expect(response.status).toBe(200)
    expect(persistGeneralEnquiry).toHaveBeenCalledTimes(1)
    expect(persistGeneralEnquiry.mock.calls[0]?.[0]).toMatchObject({ source: "contact" })
    expect(persistGetHelpCase).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("rejects a malformed source without Siteverify, persistence or email", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    const fetchImpl = siteverify({ success: true, hostname: "profilerelaunch.com", action: TURNSTILE_ACTIONS.marketingEnquiry })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({
      ...contact,
      source: "homepage-form",
      [TURNSTILE_TOKEN_FIELD]: "token",
    }))
    expect(response.status).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(persistGetHelpCase).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("rejects a Get Help payload that presents a homepage enquiry token", async () => {
    enableTurnstile()
    vi.stubEnv("CASE_PERSISTENCE_ENABLED", "true")
    const { POST } = await import("./route")
    const fetchImpl = siteverify({
      success: true,
      hostname: "profilerelaunch.com",
      action: TURNSTILE_ACTIONS.marketingEnquiry,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const response = await POST(identifiedRequest({
      ...getHelp,
      source: " get-help ",
      [TURNSTILE_TOKEN_FIELD]: "wrong-action-token",
    }))
    expect(response.status).toBe(403)
    expect(persistGetHelpCase).not.toHaveBeenCalled()
    expect(persistGeneralEnquiry).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("does not treat email-only delivery as successful Get Help case creation", async () => {
    const { POST } = await import("./route")
    const response = await POST(identifiedRequest(getHelp))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ ok: false, message: ENQUIRY_UNAVAILABLE })
    expect(persistGetHelpCase).not.toHaveBeenCalled()
    expect(deliverEnquiry).not.toHaveBeenCalled()
  })

  it("does not persist twice for the same submission key after a refreshed token", async () => {
    enableTurnstile()
    const { POST } = await import("./route")
    const fetchImpl = siteverify({
      success: true,
      hostname: "profilerelaunch.com",
      action: TURNSTILE_ACTIONS.marketingContact,
    })
    vi.stubGlobal("fetch", fetchImpl)
    const first = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "token-one" }))
    const second = await POST(identifiedRequest({ ...contact, [TURNSTILE_TOKEN_FIELD]: "token-two" }))
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(persistGeneralEnquiry).toHaveBeenCalledTimes(2)
    expect(persistGeneralEnquiry.mock.calls[0][1]).toBe(contact.submissionKey)
    expect(persistGeneralEnquiry.mock.calls[1][1]).toBe(contact.submissionKey)
    expect(fetchImpl.mock.calls[0][0]).toBe(TURNSTILE_SITEVERIFY_URL)
  })
})
