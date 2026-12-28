import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { sessionCookie } from "@/lib/auth/config"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
}))

vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
}))
vi.mock("../auth/backend", async original => ({
  ...await original<typeof import("../auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
}))

import { POST } from "@/app/api/commercial/telloya-activation/route"
import { TELLOYA_ACTIVATION_DEV_SENTENCE } from "../../../../lib/email/telloya-activation"

const origin = "https://admin.profilerelaunch.com"
const token = "a".repeat(64)
const key = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const subscriptionId = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const locationId = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"

const templateBody = "Hello,\n\nThis draft is not sent. Live answering stays off.\n\nTelloya"

function draftPreview() {
  return {
    status: "draft",
    live: false,
    activationPermitted: false,
    queued: false,
    delivered: false,
    recipientVerified: true,
    recipient: "ada.activation@example.com",
    templateKey: "TELLOYA_ACTIVATION_CONFIRMATION",
    templateStatus: "DRAFT",
    templateVersion: 1,
    templateSubject: "Telloya activation",
    templateBody,
    customerName: "Ada Activation",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    requirements: [
      { id: "controls", label: "Privacy and operational controls", status: "outstanding", explanation: "The live-activation constraint is not privacy evidence." },
      { id: "forwarded_test_admission", label: "Forwarded test admission", status: "outstanding", explanation: "A forwarded test is not an operational admission." },
    ],
  }
}

function req(payload: Record<string, unknown>) {
  return new NextRequest(`${origin}/api/commercial/telloya-activation`, {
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

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED", "true")
  vi.stubEnv("VERCEL_ENV", "development")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("Telloya activation controls over HTTP", () => {
  it("previews the branded draft and does not queue it", async () => {
    mocks.rpc.mockResolvedValue(draftPreview())
    const response = await POST(req({
      operation: "welcome",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      queued: false,
      delivered: false,
      live: false,
      activationPermitted: false,
      templateStatus: "DRAFT",
      recipient: "ada.activation@example.com",
    })
    expect(body.html).toContain("TELLOYA_ACTIVATION_CONFIRMATION")
    expect(body.html).toContain("Harbour Bakery")
    expect(body.text).toContain(templateBody)
    expect(body.text).toContain("Live answering stays off.")
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0]?.[0]).toBe("admin_telloya_activation_command_v1")
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({ p_operation: "welcome" })
  })

  it("previews authorised DEV testing for ABC Plumbing without the closed sentence", async () => {
    mocks.rpc.mockResolvedValue({
      status: "draft",
      live: true,
      activationPermitted: true,
      queued: false,
      delivered: false,
      recipientVerified: true,
      recipient: "alex@example.test",
      templateKey: "TELLOYA_ACTIVATION_CONFIRMATION",
      templateStatus: "DRAFT",
      templateVersion: 3,
      templateSubject: "Your Telloya DEV operational testing note",
      templateBody: TELLOYA_ACTIVATION_DEV_SENTENCE,
      customerName: "Alex Owner",
      businessName: "ABC Plumbing",
      locationName: "ABC Plumbing",
      activationState: "dev_testing",
    })
    const response = await POST(req({
      operation: "welcome",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.message).toContain("DEV operational testing note")
    expect(body.message).not.toContain("Live answering stays off.")
    expect(body.text).toContain("This note is for ABC Plumbing.")
    expect(body.text).not.toContain("This note is for ABC Plumbing at ABC Plumbing.")
    expect(body.text).toContain(TELLOYA_ACTIVATION_DEV_SENTENCE)
    expect(body.text).not.toContain("Live answering stays off.")
    expect(body.live).toBe(true)
  })

  it("refuses to queue while the template is a draft", async () => {
    mocks.rpc.mockResolvedValue(draftPreview())
    const response = await POST(req({
      operation: "welcome_queue",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      status: "skipped_draft_template",
      queued: false,
      delivered: false,
    })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({ p_operation: "welcome" })
  })

  it("suspends through the command and keeps activation closed", async () => {
    mocks.rpc.mockResolvedValue({
      status: "suspended",
      live: false,
      activationPermitted: false,
      requirements: draftPreview().requirements,
    })
    const response = await POST(req({
      operation: "suspend",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: "suspended",
      live: false,
      activationPermitted: false,
    })
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({ p_operation: "suspend", p_location: locationId })
  })

  it("returns the specific outstanding requirement when DEV release is blocked", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(false)
      return Promise.resolve({
        status: "denied",
        reason: "prerequisites_outstanding",
        live: false,
        activationPermitted: false,
        unmetRequirement: "entitlement",
        nextAction: "This location has no eligible Telloya entitlement for the current verified payment period. Eligibility is not service activation. Live answering stays off.",
        requirements: [{
          id: "entitlement",
          label: "Paid Telloya entitlement",
          status: "outstanding",
          explanation: "This location has no eligible Telloya entitlement for the current verified payment period. Eligibility is not service activation. Live answering stays off.",
        }],
      })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "prerequisites_outstanding",
      unmetRequirement: "entitlement",
      message: "This location has no eligible Telloya entitlement for the current verified payment period. Eligibility is not service activation. Live answering stays off.",
      live: false,
    })
  })

  it("names the outstanding grant when a constrained DEV release is refused", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(false)
      return Promise.resolve({
        status: "denied",
        reason: "live_constraint_present",
        live: false,
        activationPermitted: false,
        unmetRequirement: "dev_grant",
        nextAction: "No valid named DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.",
        requirements: [{
          id: "dev_grant",
          label: "DEV operational grant",
          status: "outstanding",
          explanation: "No valid named DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.",
        }],
      })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "live_constraint_present",
      unmetRequirement: "dev_grant",
      message: "No valid named DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.",
      live: false,
    })
  })

  it("reports that a customer release stays closed", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(false)
      return Promise.resolve({
        status: "denied",
        reason: "live_constraint_present",
        live: false,
        activationPermitted: false,
        requirements: draftPreview().requirements,
      })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "live_constraint_present",
      live: false,
      activationPermitted: false,
    })
  })

  it("does not activate production when managed verification is outstanding", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(true)
      return Promise.resolve({ status: "live", live: true })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "production",
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "managed_connection_unverified",
      live: false,
      activationPermitted: false,
    })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_telloya_activation_command_v1")).toBe(false)
  })

  it("returns HTTP success when the database activates DEV operational testing", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(false)
      return Promise.resolve({
        status: "live",
        live: true,
        activationPermitted: true,
        admissionMode: "direct_dial",
        queued: false,
        delivered: false,
      })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: "live",
      live: true,
      activationPermitted: true,
      admissionMode: "direct_dial",
    })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_telloya_activation_command_v1")).toBe(true)
  })

  it("records a bounded DEV grant through Admin", async () => {
    mocks.rpc.mockResolvedValue({
      status: "granted",
      grantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      admissionMode: "direct_dial",
      live: false,
    })
    const response = await POST(req({
      operation: "grant",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      note: "Authorised DEV operational testing. Direct dial. No forwarding evidence.",
      authorisedFromE164: "+447700900123",
      expiresAt: "2026-12-24T12:00:00.000Z",
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: "granted",
      admissionMode: "direct_dial",
      live: false,
    })
    expect(mocks.rpc.mock.calls[0]?.[0]).toBe("admin_telloya_dev_operational_grant_v1")
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({
      p_operation: "grant",
      p_version: 1,
      p_payload: {
        admissionMode: "direct_dial",
        note: "Authorised DEV operational testing. Direct dial. No forwarding evidence.",
        authorisedFromE164: "+447700900123",
        expiresAt: "2026-12-24T12:00:00.000Z",
      },
    })
  })

  it("returns a structured readiness report when managed verification is outstanding", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(true)
      return Promise.resolve({
        status: "denied",
        reason: "managed_connection_unverified",
        live: false,
        activationPermitted: false,
      })
    })
    const response = await POST(req({
      operation: "evaluate",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: "closed",
      reason: "managed_connection_unverified",
      live: false,
      activationPermitted: false,
      nextAction: "Complete managed routing verification. Do not record a forwarding test as a substitute. Live answering stays off.",
      requirements: [{ id: "managed_connection", status: "outstanding" }],
    })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_telloya_activation_command_v1")).toBe(true)
  })

  it("does not swallow a managed verification error and proceed", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.reject(new Error("missing rpc"))
      return Promise.resolve({ status: "live", live: true })
    })
    const response = await POST(req({
      operation: "evaluate",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    }))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      reason: "managed_connection_unverified",
      live: false,
      activationPermitted: false,
    })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_telloya_activation_command_v1")).toBe(false)
  })

  it("rejects DEV grant commands in the Production deployment environment", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    mocks.rpc.mockResolvedValue({ status: "granted", live: false })
    const response = await POST(req({
      operation: "grant",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
      note: "Authorised DEV operational testing. Direct dial. No forwarding evidence.",
      authorisedFromE164: "+447700900123",
      expiresAt: "2026-12-24T12:00:00.000Z",
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "wrong_environment",
      live: false,
      activationPermitted: false,
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not activate DEV through the direct-dial exception when managed verification is outstanding", async () => {
    mocks.rpc.mockImplementation((name: string) => {
      if (name === "telloya_managed_activation_blocked_v1") return Promise.resolve(true)
      return Promise.resolve({ status: "live", live: true, activationPermitted: true })
    })
    const response = await POST(req({
      operation: "release",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
      environment: "dev",
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      reason: "managed_connection_unverified",
      live: false,
      activationPermitted: false,
    })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_telloya_activation_command_v1")).toBe(false)
  })
})
