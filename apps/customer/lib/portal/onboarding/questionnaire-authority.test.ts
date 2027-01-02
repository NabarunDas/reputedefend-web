import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

import { questionnaireAuthorityGet } from "./questionnaire-authority"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const token = "d".repeat(64)
const selector = "VC-26-W6WUPJ"

function req(query = `selector=${selector}`, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/portal/onboarding/setup/questionnaire/authority?${query}`, {
    method: "GET",
    headers: {
      cookie: `${portalSessionCookieName()}=${token}`,
      ...headers,
    },
  })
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

describe("questionnaire authority read", () => {
  it("returns only the authorised reference for the current portal session", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      reference: selector,
      businessName: "Harbour Bakery",
      product: "Telloya",
      financialVerified: true,
      draft: { answers: { business: { tradingName: "Secret" } } },
      prepopulate: { tradingName: "Harbour Bakery" },
    })
    const response = await questionnaireAuthorityGet(req())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: "ready", reference: selector })
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_setup_questionnaire_v1", {
      p_token_hash: `hash-${token.slice(0, 8)}`,
      p_selector: selector,
    })
  })

  it("does not accept a customer id and fail-closes a cross-customer read", async () => {
    expect((await questionnaireAuthorityGet(req(`selector=${selector}&customerId=abc`))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce({ status: "unavailable" })
    const denied = await questionnaireAuthorityGet(req())
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ status: "unavailable" })
  })

  it("keeps an unauthenticated session as 401 and a thrown RPC as unknown", async () => {
    const unsigned = new NextRequest(`${origin}/api/portal/onboarding/setup/questionnaire/authority?selector=${selector}`, { method: "GET" })
    expect((await questionnaireAuthorityGet(unsigned)).status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce(null)
    expect((await questionnaireAuthorityGet(req())).status).toBe(401)
    mocks.rpc.mockRejectedValueOnce(new Error("down"))
    const unknown = await questionnaireAuthorityGet(req())
    expect(unknown.status).toBe(503)
    expect(await unknown.json()).toMatchObject({ status: "unknown" })
  })

  it("does not call the read when setup handover is closed", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "")
    expect((await questionnaireAuthorityGet(req())).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
