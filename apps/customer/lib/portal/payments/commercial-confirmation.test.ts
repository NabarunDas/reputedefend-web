import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({
  get: vi.fn((_: string) => undefined as { value: string } | undefined),
}))
const api = vi.hoisted(() => ({
  rpc: vi.fn(async () => null as unknown),
}))

vi.mock("next/headers", () => ({ cookies: async () => jar }))
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: api.rpc }),
  tokenHash: (token: string) => `hash:${token}`,
  validToken: (token?: string) => typeof token === "string" && token.length >= 32,
}))

import {
  loadCommercialReceipt,
  parseCommercialReceiptDocument,
} from "./commercial-confirmation"

const token = "c".repeat(64)
const selector = `cm-${"ab".repeat(32)}`
const otherSelector = `cm-${"cd".repeat(32)}`

function readyBody(overrides: Record<string, unknown> = {}) {
  return {
    status: "ready",
    selector,
    transactionRef: "CM-26-8E894A",
    providerTransactionRef: "in_ABCPlumbingReceipt01",
    offerRef: "VC-26-W6WUPJ",
    product: "Telloya",
    businessName: "ABC Plumbing",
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
  jar.get.mockReset().mockReturnValue(undefined)
  api.rpc.mockReset().mockResolvedValue(null)
})
afterEach(() => {
  vi.clearAllMocks()
})

describe("parseCommercialReceiptDocument", () => {
  it("accepts a renewal receipt with the same amount contract", () => {
    const parsed = parseCommercialReceiptDocument(readyBody({ paymentScope: "renewal_settlement" }), selector)
    expect(parsed).toMatchObject({ paymentScope: "renewal_settlement", amountMinor: 4900 })
    expect(parseCommercialReceiptDocument(readyBody({ paymentScope: "refund" }), selector)).toBeNull()
  })

  it("accepts itemised accepted-offer lines that sum to the receipt total", () => {
    const parsed = parseCommercialReceiptDocument(readyBody({
      amountMinor: 6898,
      lines: [
        { description: "Telloya Basic", amountMinor: 4900 },
        { description: "Managed Business Number", detail: "1,000 mobile routing minutes", amountMinor: 999 },
        { description: "Relaunch Guard", detail: "1 location", amountMinor: 999 },
      ],
    }), selector)
    expect(parsed).toMatchObject({ amountMinor: 6898 })
    expect(parsed && typeof parsed === "object" && "lines" in parsed ? parsed.lines : null).toEqual([
      { description: "Telloya Basic", detail: null, amountMinor: 4900 },
      { description: "Managed Business Number", detail: "1,000 mobile routing minutes", amountMinor: 999 },
      { description: "Relaunch Guard", detail: "1 location", amountMinor: 999 },
    ])
    expect(parseCommercialReceiptDocument(readyBody({
      amountMinor: 5899,
      lines: [
        { description: "Telloya Basic", amountMinor: 4900 },
        { description: "Managed Business Number", amountMinor: 999 },
      ],
    }), selector)).not.toBeNull()
    expect(parseCommercialReceiptDocument(readyBody({
      amountMinor: 5899,
      lines: [{ description: "Telloya Basic", amountMinor: 4900 }],
    }), selector)).toBeNull()
  })

  it("accepts a non-VAT receipt when taxAmountMinor is null", () => {
    const parsed = parseCommercialReceiptDocument(readyBody(), selector)
    expect(parsed).toMatchObject({
      selector,
      transactionRef: "CM-26-8E894A",
      product: "Telloya",
      planTier: null,
      billToEmail: null,
      businessName: "ABC Plumbing",
      amountMinor: 4900,
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: null,
      paymentScope: "initial_settlement",
    })
  })

  it("accepts optional planTier and billToEmail without breaking older payloads", () => {
    const parsed = parseCommercialReceiptDocument(
      readyBody({ planTier: "Growth", billToEmail: "accounts@abc.example" }),
      selector,
    )
    expect(parsed).toMatchObject({
      planTier: "Growth",
      billToEmail: "accounts@abc.example",
    })
    expect(parseCommercialReceiptDocument(readyBody({ planTier: "enterprise" }), selector)).toBeNull()
    expect(parseCommercialReceiptDocument(readyBody({ billToEmail: "not-an-email" }), selector)).toBeNull()
  })

  it("accepts Complete non-VAT receipts with the same null-tax rule", () => {
    const parsed = parseCommercialReceiptDocument(
      readyBody({ product: "Complete", taxAmountMinor: null }),
      selector,
    )
    expect(parsed).toMatchObject({
      product: "Complete",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: null,
    })
  })

  it("keeps strict tax validation for taxable receipts", () => {
    expect(parseCommercialReceiptDocument(
      readyBody({ taxBehaviour: "INCLUSIVE", taxAmountMinor: null }),
      selector,
    )).toBeNull()
    expect(parseCommercialReceiptDocument(
      readyBody({ taxBehaviour: "EXCLUSIVE", taxAmountMinor: null }),
      selector,
    )).toBeNull()
    expect(parseCommercialReceiptDocument(
      readyBody({ taxBehaviour: "EXCLUSIVE", taxAmountMinor: -1 }),
      selector,
    )).toBeNull()
    expect(parseCommercialReceiptDocument(
      readyBody({ taxBehaviour: "INCLUSIVE", taxAmountMinor: 816 }),
      selector,
    )).toMatchObject({
      taxBehaviour: "INCLUSIVE",
      taxAmountMinor: 816,
    })
  })

  it("rejects forged selectors and unknown tax treatments", () => {
    expect(parseCommercialReceiptDocument(readyBody(), otherSelector)).toBeNull()
    expect(parseCommercialReceiptDocument(
      readyBody({ taxBehaviour: "UNCONFIRMED", taxAmountMinor: 0 }),
      selector,
    )).toBeNull()
    expect(parseCommercialReceiptDocument({ status: "not_found" }, selector)).toBe("not_found")
  })
})

describe("loadCommercialReceipt", () => {
  it("requires an authenticated session before calling the receipt RPC", async () => {
    expect(await loadCommercialReceipt(selector)).toEqual({ status: "unauthenticated" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("returns not_found for malformed selectors without touching the backend", async () => {
    jar.get.mockReturnValue({ value: token })
    expect(await loadCommercialReceipt("cm-not-a-real-selector")).toEqual({ status: "not_found" })
    expect(api.rpc).not.toHaveBeenCalled()
  })

  it("loads an owned non-VAT receipt with null taxAmountMinor", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValue(readyBody())
    const loaded = await loadCommercialReceipt(selector)
    expect(api.rpc).toHaveBeenCalledWith("customer_portal_commercial_receipt_v1", {
      p_token_hash: `hash:${token}`,
      p_selector: selector,
    })
    expect(loaded).toEqual({
      status: "ready",
      document: expect.objectContaining({
        transactionRef: "CM-26-8E894A",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: null,
        amountMinor: 4900,
      }),
    })
  })

  it("keeps taxable receipts available only when taxAmountMinor is present", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValueOnce(readyBody({ taxBehaviour: "EXCLUSIVE", taxAmountMinor: null }))
    expect(await loadCommercialReceipt(selector)).toEqual({ status: "unavailable" })

    api.rpc.mockResolvedValueOnce(readyBody({ taxBehaviour: "EXCLUSIVE", taxAmountMinor: 980 }))
    expect(await loadCommercialReceipt(selector)).toMatchObject({
      status: "ready",
      document: { taxBehaviour: "EXCLUSIVE", taxAmountMinor: 980 },
    })
  })

  it("does not treat another customer's receipt as owned", async () => {
    jar.get.mockReturnValue({ value: token })
    api.rpc.mockResolvedValue({ status: "not_found" })
    expect(await loadCommercialReceipt(selector)).toEqual({ status: "not_found" })
  })
})
