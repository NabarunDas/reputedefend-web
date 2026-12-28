import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({ ...await original<typeof import("@/lib/auth/backend")>(), backend: () => mocks }))
import { POST } from "@/app/api/enquiries/telloya-sales-context/route"
import { sessionCookie } from "@/lib/auth/config"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "@/lib/admin/reauth-copy"
import { parseTelloyaSalesContextCommand, reconcileTelloyaSalesContext } from "./telloya-sales-context-command"

const origin = "https://admin.profilerelaunch.com"
const enquiryId = "21affacc-2e97-4b9a-992d-9f0644ab7115"
const key = "33333333-3333-4333-8333-333333333333"
const token = "a".repeat(64)

function req(payload: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/enquiries/telloya-sales-context`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${token}`,
      ...headers,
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
  vi.stubEnv("TELLOYA_ADMIN_JOURNEY_ENABLED", "true")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("parseTelloyaSalesContextCommand", () => {
  it("accepts bootstrap and confirmation operations", () => {
    expect(parseTelloyaSalesContextCommand({ enquiryId })).toEqual({ enquiryId, operation: "bootstrap", businessId: undefined, locationId: undefined, locationName: undefined, country: undefined })
    expect(parseTelloyaSalesContextCommand({ enquiryId, operation: "confirm_business", businessId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" })?.operation).toBe("confirm_business")
    expect(parseTelloyaSalesContextCommand({ enquiryId: "not-a-uuid" })).toBeNull()
  })
})

describe("Telloya sales-context command", () => {
  it("stays closed outside Preview with the journey flag", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    const response = await POST(req({ enquiryId }))
    expect(response.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("calls the composite sales-context command for bootstrap", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "success",
      exception: "confirm_operating_location",
      message: "Confirm the operating location. Enquiry location text is not a verified service address.",
    })
    const result = await reconcileTelloyaSalesContext({ token, enquiryId, idempotencyKey: key })
    expect(result.ok).toBe(true)
    expect(result.exception).toBe("confirm_operating_location")
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_sales_context_command_v1", expect.objectContaining({
      p_operation: "bootstrap",
      p_request: key,
    }))
  })

  it.each([
    ["missing function", new Error("function telloya_sales_context_command_v1 does not exist")],
    ["network timeout", new Error("Admin authentication storage unavailable")],
    ["PostgREST database error", new Error("Admin authentication storage unavailable")],
    ["lost RPC response", new Error("Admin authentication storage unavailable")],
  ])("fails closed on %s without legacy commercial writes", async (_label, error) => {
    mocks.rpc.mockRejectedValueOnce(error)
    const result = await reconcileTelloyaSalesContext({ token, enquiryId, idempotencyKey: key })
    expect(result).toEqual({
      ok: false,
      status: 503,
      message: "Telloya sales-context is unavailable on this deployment until the source-only composite is applied. The offer workspace stays read-only.",
    })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_sales_context_command_v1", expect.any(Object))
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_commercial_command_v1")).toBe(false)
  })

  it("maps reauth_required from the composite without commercial fallback writes", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "reauth_required" })
    const result = await reconcileTelloyaSalesContext({ token, enquiryId, idempotencyKey: key })
    expect(result).toEqual({ ok: false, status: 403, message: ADMIN_RECENT_SIGN_IN_MESSAGE })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["telloya_sales_context_command_v1"])
  })

  it("rejects a forged origin on the HTTP command", async () => {
    const response = await POST(req({ enquiryId }, { origin: "https://evil.example" }))
    expect(response.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("promotes demo-attested pending membership after contact verification without re-entering evidence", async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        supported: true,
        contactVerified: true,
        membership: "pending",
        request: {
          customerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          businessId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        },
        businesses: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", membershipVersion: 2 }],
        locations: [],
      })
      .mockResolvedValueOnce({
        record: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" },
        memberships: [{
          customerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          businessId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          evidence: "Admin-attested business authority after completed offline demonstration. Representative: Alex Owner (Owner). Confirmed during the demo.",
          status: "pending",
          version: 2,
          name: "Owner Yard",
          verifiedAt: null,
        }],
        submittedBusinesses: [],
        duplicates: [],
        work: [],
      })
      .mockResolvedValueOnce({ status: "success" })
    const response = await POST(req({ enquiryId, operation: "confirm_authority" }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      message: expect.stringContaining("evidence saved at demo completion"),
    })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_commercial_onboarding_v1",
      "admin_record_detail_v1",
      "admin_membership_save_v1",
    ])
    expect(mocks.rpc.mock.calls[2][1]).toMatchObject({
      p_status: "verified",
      p_evidence: expect.stringContaining("Admin-attested business authority"),
      p_version: 2,
    })
  })

  it("refuses confirm_authority when contact proof is still missing", async () => {
    mocks.rpc.mockResolvedValueOnce({
      supported: true,
      contactVerified: false,
      membership: "pending",
      request: {
        customerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        businessId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      },
      businesses: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", membershipVersion: 1 }],
      locations: [],
    })
    const response = await POST(req({ enquiryId, operation: "confirm_authority" }))
    expect(response.status).toBe(403)
    expect(await response.text()).toMatch(/verify their email or phone/i)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_commercial_onboarding_v1"])
  })

  it("accepts confirm_authority in the parser", () => {
    expect(parseTelloyaSalesContextCommand({ enquiryId, operation: "confirm_authority" })?.operation).toBe("confirm_authority")
  })
})
