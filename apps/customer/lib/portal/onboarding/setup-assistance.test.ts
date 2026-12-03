import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

import {
  SETUP_ASSISTANCE_CONFIRMATION,
  parseSetupAssistancePayload,
  parseSetupAssistanceView,
  parseSetupConsultationView,
  setupAssistanceCommand,
} from "./setup-assistance"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const key = "44444444-4444-4444-8444-444444444444"
const token = "d".repeat(64)

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/portal/onboarding/setup/assistance`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${portalSessionCookieName()}=${token}`,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

const payload = {
  contactMethod: "telephone",
  preferredDays: ["mon", "tue"],
  preferredTimeWindow: "weekday mornings",
  timezone: "Europe/London",
  notes: "Prefer after 10am",
  questionnaireStep: "business",
  contactName: "Alex Customer",
  contactEmail: "alex@example.com",
  contactPhone: "+441632960001",
}

const body = {
  selector: "VC-26-W6WUPJ",
  operation: "request",
  expectedVersion: 0,
  payload,
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("setup assistance parsers", () => {
  it("parses customer-safe assistance and strips unarranged appointment fields", () => {
    expect(parseSetupAssistanceView({
      status: "open",
      contactMethod: "video",
      preferredDays: ["wed"],
      preferredTimeWindow: null,
      timezone: "Europe/London",
      notes: null,
      updatedAt: "2026-12-03T12:00:00.000Z",
      recordVersion: 2,
    })).toMatchObject({ status: "open", contactMethod: "video", recordVersion: 2 })

    expect(parseSetupConsultationView({
      status: "requested",
      arrangedAt: "2026-12-10T10:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "should not surface yet",
      customerNotes: null,
      completedAt: null,
    })).toEqual({
      status: "requested",
      arrangedAt: null,
      arrangedTimezone: null,
      contactMethod: null,
      meetingDetails: null,
      customerNotes: null,
      completedAt: null,
    })

    expect(parseSetupConsultationView({
      status: "arranged",
      arrangedAt: "2026-12-10T10:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Call +441632960001",
      customerNotes: "Ask about hours",
      completedAt: null,
    })).toMatchObject({
      status: "arranged",
      arrangedAt: "2026-12-10T10:00:00.000Z",
      meetingDetails: "Call +441632960001",
      contactMethod: "telephone",
    })
  })

  it("rejects invalid assistance payloads", () => {
    expect(parseSetupAssistancePayload({ ...payload, contactMethod: "fax" })).toBeNull()
    expect(parseSetupAssistancePayload({ ...payload, preferredDays: ["monday"] })).toBeNull()
    expect(parseSetupAssistancePayload({ ...payload, timezone: "" })).toBeNull()
  })
})

describe("setupAssistanceCommand", () => {
  it("stays closed when setup handover read is off", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "")
    expect((await setupAssistanceCommand(req(body))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("sends the session hash, selector, and preference payload only", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ok",
      operation: "request",
      alreadyOpen: false,
      duplicate: false,
      reference: body.selector,
      recordVersion: 1,
      assistanceStatus: "open",
      updatedAt: "2026-12-03T12:00:00.000Z",
      assistance: {
        status: "open",
        contactMethod: "telephone",
        preferredDays: ["mon", "tue"],
        preferredTimeWindow: "weekday mornings",
        timezone: "Europe/London",
        notes: "Prefer after 10am",
        updatedAt: "2026-12-03T12:00:00.000Z",
        recordVersion: 1,
      },
    })
    const response = await setupAssistanceCommand(req(body))
    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.message).toBe(SETUP_ASSISTANCE_CONFIRMATION)
    expect(json.alreadyOpen).toBe(false)
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_setup_assistance_command_v1", {
      p_token_hash: `hash-${token.slice(0, 8)}`,
      p_request: key,
      p_selector: body.selector,
      p_operation: "request",
      p_expected_version: 0,
      p_payload: payload,
    })
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/customerId|businessId|subscriptionId|internal_notes/)
  })

  it("surfaces an already-open request without inventing a booking", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ok",
      operation: "request",
      alreadyOpen: true,
      duplicate: false,
      reference: body.selector,
      recordVersion: 3,
      assistanceStatus: "open",
      updatedAt: "2026-12-03T12:00:00.000Z",
      assistance: {
        status: "open",
        contactMethod: "either",
        preferredDays: ["fri"],
        preferredTimeWindow: null,
        timezone: "Europe/London",
        notes: null,
        updatedAt: "2026-12-03T12:00:00.000Z",
        recordVersion: 3,
      },
    })
    const response = await setupAssistanceCommand(req(body))
    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.alreadyOpen).toBe(true)
    expect(json.message).toMatch(/already have an open help request/i)
    expect(json.message).not.toMatch(/booked|appointment confirmed/i)
  })
})
