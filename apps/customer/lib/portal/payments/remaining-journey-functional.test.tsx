// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PaymentsView } from "../../../app/portal/payments/payments-view"
import type { PaymentCase, PaymentOrder } from "./parse"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/portal/payments",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))

function order(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    orderRef: "SO-26-QATEST",
    serviceName: "Managed recovery",
    amountMinor: 14900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    paymentModel: "SUCCESS_FEE",
    paymentMethodSaved: false,
    consent: null,
    consentOfferText: null,
    obligations: [],
    receipts: [],
    ...overrides,
  }
}

function item(overrides: Partial<PaymentCase> = {}): PaymentCase {
  return {
    reference: "RV-26-QATEST",
    businessName: "North Harbour Clinic",
    locationName: "High Street",
    serviceTrack: "MANAGED",
    orders: [order()],
    actions: [],
    ...overrides,
  }
}

afterEach(() => cleanup())

describe("remaining-journey customer billing transitions", () => {
  it("shows no collectible payment after pending or unsuccessful remaining-journey states", () => {
    render(<PaymentsView focused cases={[item()]} />)
    expect(screen.getByText("Payment due: No")).toBeTruthy()
    expect(screen.getByText(/Payable today £0\.00/)).toBeTruthy()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("button", { name: /Pay|checkout|invoice/i })).toBeNull()
    expect(document.body.textContent).toMatch(/not an outstanding balance/)
    cleanup()
    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [{
          kind: "success_fee",
          state: "VOID",
          amountMinor: 14900,
          currency: "GBP",
          taxBehaviour: "NOT_APPLICABLE",
          taxAmountMinor: 0,
          invoice: { status: "VOID", hostedAvailable: false },
        }],
      })],
    })]} />)
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("button", { name: /Pay|checkout/i })).toBeNull()
    expect(document.body.textContent).toMatch(/not an outstanding balance|No charge is due/)
  })

  it("shows an outstanding balance only after a real issued invoice, not a rehearsal note", () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [{
          kind: "success_fee",
          state: "DUE",
          amountMinor: 14900,
          currency: "GBP",
          taxBehaviour: "NOT_APPLICABLE",
          taxAmountMinor: 0,
          invoice: { status: "ISSUED", hostedAvailable: true },
        }],
      })],
    })]} />)
    expect(screen.getByText("Status: Invoice issued")).toBeTruthy()
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£149.00")
    expect(document.body.textContent).toMatch(/currently an outstanding balance/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
  })
})
