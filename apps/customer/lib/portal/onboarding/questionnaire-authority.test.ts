import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), session: vi.fn() }))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))
vi.mock("@/lib/portal/session", () => ({
  portalSessionFromToken: mocks.session,
}))

import { questionnaireAuthorityGet } from "./questionnaire-authority"
import { questionnaireIdentityBinding } from "./questionnaire-identity-binding"
import { portalSessionCookieName } from "@/lib/portal/config"

const origin = "https://customer.profilerelaunch.com"
const token = "d".repeat(64)
const selector = "VC-26-W6WUPJ"
const customerA = {
  customerId: "11111111-1111-4111-8111-111111111111",
  authUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  email: "alex@example.com",
  authenticatedAt: "2027-01-02T12:00:00.000Z",
  expiresAt: "2027-01-02T20:00:00.000Z",
}
const customerB = {
  ...customerA,
  customerId: "22222222-2222-4222-8222-222222222222",
  authUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  email: "other@example.com",
}

function bindingFor(session: { customerId: string; authUserId: string }) {
  return questionnaireIdentityBinding({ ...session, reference: selector })!
}

function req(query: string, headers: Record<string, string> = {}) {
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
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
  mocks.session.mockReset()
  mocks.session.mockResolvedValue(customerA)
})
afterEach(() => vi.unstubAllEnvs())

describe("questionnaire authority read", () => {
  it("returns only the authorised reference after the same identity binding matches", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      reference: selector,
      businessName: "Harbour Bakery",
      product: "Telloya",
      financialVerified: true,
      draft: { answers: { business: { tradingName: "Secret" } } },
      prepopulate: { tradingName: "Harbour Bakery" },
    })
    const binding = bindingFor(customerA)
    const response = await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: "ready", reference: selector })
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_setup_questionnaire_v1", {
      p_token_hash: `hash-${token.slice(0, 8)}`,
      p_selector: selector,
    })
  })

  it("denies the same selector when a different customer or auth identity presents a live session", async () => {
    const original = bindingFor(customerA)
    mocks.session.mockResolvedValue(customerB)
    mocks.rpc.mockResolvedValue({ status: "ready", reference: selector })
    const denied = await questionnaireAuthorityGet(req(`selector=${selector}&binding=${original}`))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ status: "forbidden" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not accept a customer id and fail-closes a cross-customer read", async () => {
    const binding = bindingFor(customerA)
    expect((await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}&customerId=abc`))).status).toBe(400)
    expect((await questionnaireAuthorityGet(req(`selector=${selector}`))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce({ status: "unavailable" })
    const denied = await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}`))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ status: "unavailable" })
  })

  it("keeps an unauthenticated session as 401 and a thrown RPC as unknown", async () => {
    const binding = bindingFor(customerA)
    const unsigned = new NextRequest(`${origin}/api/portal/onboarding/setup/questionnaire/authority?selector=${selector}&binding=${binding}`, { method: "GET" })
    expect((await questionnaireAuthorityGet(unsigned)).status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.session.mockResolvedValueOnce(null)
    expect((await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}`))).status).toBe(401)
    mocks.rpc.mockRejectedValueOnce(new Error("down"))
    const unknown = await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}`))
    expect(unknown.status).toBe(503)
    expect(await unknown.json()).toMatchObject({ status: "unknown" })
  })

  it("does not call the read when setup handover is closed", async () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "")
    const binding = bindingFor(customerA)
    expect((await questionnaireAuthorityGet(req(`selector=${selector}&binding=${binding}`))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
