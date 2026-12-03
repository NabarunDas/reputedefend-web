// @vitest-environment jsdom
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const loadCommercialReceipt = vi.fn()
const redirect = vi.fn((href: string) => {
  throw new Error(`REDIRECT:${href}`)
})
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND")
})

vi.mock("next/navigation", () => ({
  redirect: (href: string) => redirect(href),
  notFound: () => notFound(),
}))
vi.mock("@/lib/portal/config", () => ({
  portalAvailable: () => true,
}))
vi.mock("@/lib/portal/payments/commercial-confirmation", () => ({
  loadCommercialReceipt: (...args: unknown[]) => loadCommercialReceipt(...args),
}))

import CommercialReceiptPage from "./page"

const selector = `cm-${"ab".repeat(32)}`

beforeEach(() => {
  loadCommercialReceipt.mockReset()
  redirect.mockClear()
  notFound.mockClear()
})

describe("commercial receipt page", () => {
  it("renders a payment receipt (not a VAT invoice) with billing access for non-VAT settlements", async () => {
    loadCommercialReceipt.mockResolvedValue({
      status: "ready",
      document: {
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
      },
    })

    const element = await CommercialReceiptPage({
      searchParams: Promise.resolve({ selector }),
    })
    const html = renderToStaticMarkup(element)
    expect(html).toContain("Telloya payment receipt")
    expect(html).toContain("CM-26-8E894A")
    expect(html).toContain("This is a payment receipt for the amount received. It is not a VAT invoice.")
    expect(html).toContain("£49.00")
    expect(html).toContain('href="/portal/payments"')
    expect(html).toContain("Back to billing")
  })

  it("keeps taxable receipts on the same payment-receipt design", async () => {
    loadCommercialReceipt.mockResolvedValue({
      status: "ready",
      document: {
        selector,
        transactionRef: "CM-26-TAX001",
        providerTransactionRef: null,
        offerRef: "VC-26-W6WUPJ",
        product: "Complete",
        businessName: "Harbour Bakery",
        amountMinor: 9900,
        currency: "GBP",
        cadence: "MONTH",
        taxBehaviour: "INCLUSIVE",
        taxAmountMinor: 1650,
        paidAt: "2026-12-01T12:00:00.000Z",
        periodStart: "2026-12-01T12:00:00.000Z",
        periodEnd: "2027-01-01T12:00:00.000Z",
        paymentScope: "initial_settlement",
      },
    })

    const element = await CommercialReceiptPage({
      searchParams: Promise.resolve({ selector }),
    })
    const html = renderToStaticMarkup(element)
    expect(html).toContain("Complete payment receipt")
    expect(html).toContain("It is not a VAT invoice.")
    expect(html).toContain("£99.00")
  })
})
