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
  it("renders the shared BillingDocument payment receipt for non-VAT settlements", async () => {
    loadCommercialReceipt.mockResolvedValue({
      status: "ready",
      document: {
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
      },
    })

    const element = await CommercialReceiptPage({
      searchParams: Promise.resolve({ selector }),
    })
    const html = renderToStaticMarkup(element)
    expect(html).toContain("Payment receipt")
    expect(html).toContain("CM-26-8E894A")
    expect(html).toContain("Telloya Growth")
    expect(html).toContain("VAT has not been charged.")
    expect(html).toContain("This is a payment receipt for the amount received. It is not a VAT invoice.")
    expect(html).toContain("Recorded")
    expect(html).toContain("Stripe invoice reference")
    expect(html).toContain('href="/portal/payments"')
    expect(html).toContain("Back to billing")
    expect(html).not.toContain("Back to Setup Centre")
    expect(html).toContain(`/api/portal/payments/commercial-receipt?selector=${selector}`)
    expect(html).toContain("Download PDF")
    expect(html).toContain("Print")

    const telloya = await CommercialReceiptPage({
      searchParams: Promise.resolve({ selector, product: "telloya", return: "setup" }),
    })
    const telloyaHtml = renderToStaticMarkup(telloya)
    expect(telloyaHtml).toContain('href="/portal/onboarding/setup"')
    expect(telloyaHtml).toContain("Back to Setup Centre")
    expect(telloyaHtml).not.toContain("Back to billing")
    expect(telloyaHtml).toContain("ProfileRelaunch")
  })

  it("keeps taxable Complete receipts on the same BillingDocument design", async () => {
    loadCommercialReceipt.mockResolvedValue({
      status: "ready",
      document: {
        selector,
        transactionRef: "CM-26-AA1650",
        providerTransactionRef: null,
        offerRef: "VC-26-W6WUPJ",
        product: "Complete",
        planTier: null,
        businessName: "Harbour Bakery",
        billToEmail: null,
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
    expect(html).toContain("Payment receipt")
    expect(html).toContain("Complete")
    expect(html).toContain("This is a payment receipt for the amount received. It is not a VAT invoice.")
    expect(html).toContain("£99.00")
  })
})
