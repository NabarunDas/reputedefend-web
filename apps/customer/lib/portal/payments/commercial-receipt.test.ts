import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { billingPdfText } from "../../../../../lib/billing/document-pdf"
import { portalCommercialReceiptDownload } from "./commercial-receipt"
import { portalSessionCookieName } from "@/lib/portal/config"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/backend", async original => ({
  ...await original<typeof import("@/lib/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

const origin = "https://customer.profilerelaunch.com"
const token = "c".repeat(64)
const selector = `cm-${"ab".repeat(32)}`

function request(query: string, cookie = `${portalSessionCookieName()}=${token}`) {
  return new NextRequest(`${origin}/api/portal/payments/commercial-receipt${query}`, {
    headers: { cookie },
  })
}

function readyBody(overrides: Record<string, unknown> = {}) {
  return {
    status: "ready",
    selector,
    transactionRef: "CM-26-8E894A",
    providerTransactionRef: "in_ABCPlumbingReceipt01",
    offerRef: "VC-26-W6WUPJ",
    product: "Telloya",
    planTier: "Growth",
    businessName: "ABC Plumbing",
    billToEmail: "accounts@abc.example",
    amountMinor: 4900,
    currency: "GBP",
    cadence: "MONTH",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: null,
    paidAt: "2026-12-01T12:00:00.000Z",
    periodStart: "2026-12-01T12:00:00.000Z",
    periodEnd: "2027-01-01T12:00:00.000Z",
    paymentScope: "initial_settlement",
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("portal commercial receipt download", () => {
  it("denies a missing session and forged customer id", async () => {
    expect((await portalCommercialReceiptDownload(request(`?selector=${selector}`, ""))).status).toBe(401)
    const forged = await portalCommercialReceiptDownload(
      request(`?selector=${selector}&customerId=11111111-1111-4111-8111-111111111111`),
    )
    expect(forged.status).toBe(404)
    expect(mocks.rpc).not.toHaveBeenCalled()
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "")
    expect((await portalCommercialReceiptDownload(request(`?selector=${selector}`))).status).toBe(404)
  })

  it("downloads an owned null-tax Telloya receipt through the shared BillingDocument PDF", async () => {
    mocks.rpc.mockResolvedValue(readyBody())
    const response = await portalCommercialReceiptDownload(request(`?selector=${selector}`))
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("application/pdf")
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="receipt-CM-26-8E894A.pdf"')
    expect(response.headers.get("cache-control")).toContain("no-store")
    expect(mocks.rpc).toHaveBeenCalledWith("customer_portal_commercial_receipt_v1", {
      p_token_hash: `hash-${token.slice(0, 8)}`,
      p_selector: selector,
    })
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-")
    const text = billingPdfText(bytes)
    expect(text).toContain("Payment receipt")
    expect(text).toContain("Telloya Growth")
    expect(text).toContain("CM-26-8E894A")
    expect(text).toContain("£49.00")
    expect(text).toContain("VAT has not been charged.")
    expect(text).toContain("This is a payment receipt for the amount received. It is not a VAT invoice.")
    expect(text).toContain("Recorded")
    expect(text).toContain("Stripe invoice reference")
    expect(text).not.toContain(selector)
  })

  it("downloads a taxable Complete receipt without inventing a plan tier", async () => {
    mocks.rpc.mockResolvedValue(readyBody({
      product: "Complete",
      planTier: null,
      billToEmail: null,
      providerTransactionRef: null,
      amountMinor: 9900,
      taxBehaviour: "INCLUSIVE",
      taxAmountMinor: 1650,
      transactionRef: "CM-26-AA1650",
    }))
    const response = await portalCommercialReceiptDownload(request(`?selector=${selector}`))
    expect(response.status).toBe(200)
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="receipt-CM-26-AA1650.pdf"')
    const text = billingPdfText(new Uint8Array(await response.arrayBuffer()))
    expect(text).toContain("Complete")
    expect(text).toContain("£99.00")
    expect(text).toContain("This is a payment receipt for the amount received. It is not a VAT invoice.")
    expect(text).not.toContain("Telloya Growth")
    expect(text).not.toContain("VAT has not been charged.")
  })

  it("returns 404 when ownership RPC finds nothing", async () => {
    mocks.rpc.mockResolvedValue({ status: "not_found" })
    expect((await portalCommercialReceiptDownload(request(`?selector=${selector}`))).status).toBe(404)
  })
})
