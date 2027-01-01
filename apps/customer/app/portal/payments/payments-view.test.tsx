// @vitest-environment jsdom
import React from "react"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import PortalLayout from "../layout"
import { PaymentsView } from "./payments-view"
import type { PaymentCase, PaymentOrder } from "@/lib/portal/payments/parse"

const nav = vi.hoisted(() => ({ pathname: "/portal/payments" }))
const refresh = vi.hoisted(() => vi.fn())
const navigation = vi.hoisted(() => ({ urls: [] as string[] }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), refresh }),
}))
vi.mock("../../../../../lib/payments/stripe-url", async () => {
  const actual = await vi.importActual<typeof import("../../../../../lib/payments/stripe-url")>("../../../../../lib/payments/stripe-url")
  return {
    ...actual,
    assignTrustedStripeCheckout(value: unknown) {
      const trusted = actual.trustedStripeUrl(value, "checkout")
      if (!trusted) return false
      navigation.urls.push(trusted)
      return true
    },
  }
})

const fetchMock = vi.fn()
const selector = `ca-${"ab".repeat(32)}`
const receiptSelector = `rc-${"cd".repeat(32)}`
const consent = "No service fee is charged today. The agreed success fee may be charged later only after the defined successful outcome has occurred and ProfileRelaunch has approved billing."

function order(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    orderRef: "SO-26-ABCDEF",
    serviceName: "Guided relaunch",
    amountMinor: 9900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    paymentModel: "UPFRONT",
    paymentMethodSaved: false,
    consent: null,
    consentOfferText: null,
    obligations: [{
      kind: "upfront",
      state: "DUE",
      amountMinor: 9900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      invoice: null,
    }],
    receipts: [],
    ...overrides,
  }
}

function item(overrides: Partial<PaymentCase> = {}): PaymentCase {
  return {
    reference: "PR-26-ABCDEF",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    serviceTrack: "GUIDED",
    orders: [order()],
    actions: [{ selector, kind: "guided_payment", orderRef: "SO-26-ABCDEF" }],
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReset()
  refresh.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("payments screens", () => {
  it("renders each supported payment state with the matching next action", async () => {
    const states = [
      ["DUE", "Payment required", "Pay £99.00 securely"],
      ["COLLECTING", "Payment pending", "Continue secure checkout"],
      ["FAILED", "Payment was not completed", "Try secure checkout again"],
      ["PAID", "Paid", null],
      ["VOID", "Void", null],
    ] as const
    for (const [state, heading, button] of states) {
      cleanup()
      render(<PaymentsView focused cases={[item({
        orders: [order({ obligations: [{ ...order().obligations[0], state }] })],
        actions: state === "PAID" || state === "VOID" ? [] : item().actions,
      })]} />)
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy()
      expect(screen.getAllByText("£99.00").length).toBeGreaterThan(0)
      if (button) expect(screen.getByRole("button", { name: button })).toBeTruthy()
      else expect(screen.queryByRole("button", { name: /checkout|authentication/i })).toBeNull()
      expect(document.body.textContent).not.toMatch(/successful|paymentIntent|cus_|pi_|cs_/)
    }
  })

  it("asks for authentication on a recovery obligation and does not invent an invoice number", async () => {
    render(await PortalLayout({ children: <PaymentsView focused cases={[item({
      orders: [order({
        obligations: [{
          ...order().obligations[0],
          state: "AUTHENTICATION_REQUIRED",
          invoice: { status: "ISSUED", hostedAvailable: false },
        }],
      })],
      actions: [{ selector, kind: "recovery", orderRef: "SO-26-ABCDEF" }],
    })]} />}))
    expect(screen.getByRole("heading", { name: "Authentication required" })).toBeTruthy()
    expect(screen.getByText("Your bank needs you to confirm this payment. This is not paid yet.")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Continue authentication" })).toBeTruthy()
    expect(screen.getByText("The hosted invoice link is not available yet.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Open invoice/ })).toBeNull()
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/portal/payments")
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Relaunch Guard" })).toHaveAttribute("href", "/portal/guard")
    expect(screen.getByRole("link", { name: "Relaunch Guard" })).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages")
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account")
  })

  it("labels the stored Guided amount, including a discounted total", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({ serviceName: "Guided Review", amountMinor: 5900, obligations: [{ ...order().obligations[0], amountMinor: 5900 }] })],
    })]} />)
    expect(screen.getByRole("button", { name: "Pay £59.00 securely" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pay £99.00 securely" })).toBeNull()
    cleanup()
    render(<PaymentsView focused cases={[item({
      orders: [order({ amountMinor: 7920, obligations: [{ ...order().obligations[0], amountMinor: 7920 }] })],
    })]} />)
    expect(screen.getByRole("button", { name: "Pay £79.20 securely" })).toBeTruthy()
  })

  it("does not offer Managed off-session card setup", async () => {
    render(<PaymentsView focused cases={[item({
      serviceTrack: "MANAGED",
      orders: [order({
        paymentModel: "SUCCESS_FEE",
        paymentMethodSaved: true,
        consent: { recorded: true, text: consent },
        consentOfferText: "A saved card may be charged off-session after success.",
        obligations: [],
      })],
      actions: [{ selector, kind: "managed_setup", orderRef: "SO-26-ABCDEF" }],
    })]} />)
    const notes = screen.getByText("Supplementary details").closest("details")
    expect(notes?.querySelector("h4")?.textContent).toBe("Managed service payment")
    expect(notes?.textContent).toMatch(/invoiced only after the contractually defined and verified successful restoration/)
    expect(screen.queryByRole("button", { name: /Save payment method|Record consent/ })).toBeNull()
    expect(screen.queryByText(consent)).toBeNull()
    expect(notes?.textContent).toMatch(/No automatic card charge/)
    expect(notes?.textContent).not.toMatch(/off-session/)
    expect(screen.queryByText(/charged off-session/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/last4|4242|pm_|brand/i)
  })

  it("keeps a repeated checkout click on one idempotency key and does not mark the page paid", async () => {
    let release: (value: unknown) => void = () => {}
    fetchMock.mockImplementation(() => new Promise(resolve => { release = resolve }))
    render(<PaymentsView focused cases={[item()]} />)
    const button = screen.getByRole("button", { name: "Pay £99.00 securely" })
    fireEvent.submit(button.closest("form")!)
    await waitFor(() => expect(button).toBeDisabled())
    fireEvent.submit(button.closest("form")!)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const firstKey = fetchMock.mock.calls[0][1].headers["idempotency-key"]
    release({ ok: false, status: 503, json: async () => ({ status: "disabled", message: "Secure Stripe Checkout is not available yet." }) })
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Secure Stripe Checkout is not available yet."))
    expect(screen.getByRole("heading", { name: "Payment required" })).toBeTruthy()
    expect(screen.queryByText(/payment successful/i)).toBeNull()
    fireEvent.submit(screen.getByRole("button", { name: "Pay £99.00 securely" }).closest("form")!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(fetchMock.mock.calls[1][1].headers["idempotency-key"]).toBe(firstKey)
  })

  it("does not navigate when Checkout returns an untrusted URL", async () => {
    navigation.urls.length = 0
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ status: "ok", checkoutUrl: "https://evil.example/checkout.stripe.com" }),
    })
    render(<PaymentsView focused cases={[item()]} />)
    fireEvent.submit(screen.getByRole("button", { name: "Pay £99.00 securely" }).closest("form")!)
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Secure Stripe Checkout is not available yet."))
    expect(navigation.urls).toEqual([])
    expect(document.body.innerHTML).not.toContain("evil.example")
    expect(screen.queryByText(/payment successful/i)).toBeNull()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ status: "ok", checkoutUrl: "https://checkout.stripe.com/c/pay_test" }),
    })
    fireEvent.submit(screen.getByRole("button", { name: "Pay £99.00 securely" }).closest("form")!)
    await waitFor(() => expect(navigation.urls).toEqual(["https://checkout.stripe.com/c/pay_test"]))
  })

  it("links a receipt download without a storage path", async () => {
    render(<PaymentsView cases={[item({
      orders: [order({
        obligations: [{ ...order().obligations[0], state: "PAID" }],
        receipts: [{
          selector: receiptSelector,
          amountMinor: 9900,
          currency: "GBP",
          taxBehaviour: "NOT_APPLICABLE",
          taxAmountMinor: 0,
          paidAt: "2026-10-04T12:00:00.000Z",
        }],
      })],
      actions: [],
    })]} focused={false} />)
    expect(screen.getByRole("link", { name: "View receipt for SO-26-ABCDEF" })).toHaveAttribute(
      "href",
      `/portal/payments/receipt?selector=${receiptSelector}`,
    )
    expect(screen.getByRole("link", { name: "Download PDF for SO-26-ABCDEF" })).toHaveAttribute(
      "href",
      `/api/portal/payments/receipt?selector=${receiptSelector}`,
    )
    expect(screen.getByRole("link", { name: "View receipt for SO-26-ABCDEF" }).textContent).toBe("View receipt")
    expect(screen.getByRole("link", { name: "Download PDF for SO-26-ABCDEF" }).textContent).toBe("Download PDF")
    expect(screen.queryByRole("link", { name: /View payments for/ })).toBeNull()
    expect(document.querySelector(".payments-case-identity")).toBeNull()
    expect(document.querySelectorAll(".payments-order")).toHaveLength(1)
    expect(document.body.innerHTML).not.toMatch(/storage|provider_receipt|stripe_/i)
  })

  it("shows one compact summary and a fresh checkout action only for an open unpaid session", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({ serviceName: "Guided Relaunch" })],
    })]} />)
    expect(screen.getByRole("heading", { name: "Guided Relaunch" })).toBeTruthy()
    expect(screen.getByText("Service order: SO-26-ABCDEF")).toBeTruthy()
    expect(screen.getByText("Your payments and receipts.")).toBeTruthy()
    expect(document.querySelectorAll(".payments-order")).toHaveLength(1)
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£99.00")
    expect(document.querySelector(".payments-outstanding")?.previousElementSibling?.textContent).toBe("Amount due today")
    expect(document.querySelector(".payments-amount")).toBeNull()
    expect(screen.getByText("Order total £99.00")).toBeTruthy()
    expect(screen.getAllByText("£99.00")).toHaveLength(1)
    const notes = screen.getByText("Supplementary details").closest("details")
    expect(notes?.textContent).toContain("One-time payment")
    expect(notes?.textContent).toContain("The total includes any applicable taxes. ProfileRelaunch does not add a further fee.")
    expect(screen.queryByText(/An amount still due is shown separately/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/\bobligation\b/i)
    expect(screen.queryByText("The amount shown is the amount recorded for this order.")).toBeNull()
    expect(screen.queryByText("Amount", { exact: true })).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("button", { name: "Start a fresh secure checkout" })).toBeNull()
    expect(screen.getByRole("button", { name: "Pay £99.00 securely" })).toBeTruthy()
    cleanup()

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "ok", checkoutUrl: "https://checkout.stripe.com/c/pay/cs_fresh" }),
    })
    render(<PaymentsView focused freshOrders={["SO-26-ABCDEF"]} cases={[item({
      orders: [order({ serviceName: "Guided Relaunch" })],
    })]} />)
    expect(screen.getByText("The old payment page will be closed and a new one opened. No payment has been taken.")).toBeTruthy()
    fireEvent.submit(screen.getByRole("button", { name: "Start a fresh secure checkout" }).closest("form")!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const posted = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(posted).toEqual({
      reference: "PR-26-ABCDEF",
      selector,
      operation: "refresh_checkout",
      confirmation: {},
    })
    expect(JSON.stringify(posted)).not.toMatch(/cs_|pi_/)
    fireEvent.submit(screen.getByRole("button", { name: "Pay £99.00 securely" }).closest("form")!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).operation).toBe("start_checkout")
    expect(fetchMock.mock.calls[0][1].headers["idempotency-key"]).not.toBe(fetchMock.mock.calls[1][1].headers["idempotency-key"])
  })
})

function obligation(overrides: Partial<PaymentOrder["obligations"][number]> = {}): PaymentOrder["obligations"][number] {
  return { ...order().obligations[0], ...overrides }
}

function receipt(amountMinor: number, marker: string) {
  return {
    selector: `rc-${marker.repeat(32)}`,
    amountMinor,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE" as const,
    taxAmountMinor: 0,
    paidAt: "2026-10-04T12:00:00.000Z",
  }
}

function orderTotal(): HTMLElement {
  const node = document.querySelector(".payments-amount")
  if (!(node instanceof HTMLElement)) throw new Error("missing order total")
  return node
}

describe("payment amount headings", () => {
  it("keeps an unpaid upfront order total separate from the recorded amount due", async () => {
    render(<PaymentsView focused cases={[item()]} />)
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£99.00")
    expect(document.querySelector(".payments-outstanding")?.previousElementSibling?.textContent).toBe("Amount due today")
    expect(screen.getByText("Order total £99.00")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment required" })).toBeTruthy()
    expect(screen.getByText("No payment recorded yet.")).toBeTruthy()
    expect(screen.queryByText("£0.00")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("link", { name: /View payments for/ })).toBeNull()
  })

  it("shows one paid amount and the receipt date, not an outstanding balance", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [obligation({ state: "PAID" })],
        receipts: [receipt(9900, "ab")],
      })],
      actions: [],
    })]} />)
    expect(orderTotal().textContent).toBe("£99.00")
    expect(orderTotal().previousElementSibling?.textContent).toBe("Amount paid")
    expect(screen.getByText(/Paid on/)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Paid" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View receipt for SO-26-ABCDEF" })).toBeTruthy()
    expect(screen.queryByText(/Paid £99\.00/)).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("No payment recorded yet.")).toBeNull()
    expect(screen.getByText("Order total £99.00")).toBeTruthy()
  })

  it("uses the stored due obligation for a mixed order and does not subtract receipts", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [
          obligation({ state: "PAID", amountMinor: 4000 }),
          obligation({ state: "DUE", amountMinor: 9900 }),
        ],
        receipts: [receipt(4000, "cd")],
      })],
    })]} />)
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£99.00")
    expect(document.querySelector(".payments-outstanding")?.previousElementSibling?.textContent).toBe("Amount due today")
    expect(screen.getByText(/Paid £40\.00/)).toBeTruthy()
    expect(screen.getByText("Order total £99.00")).toBeTruthy()
    expect(document.body.textContent).not.toContain("£59.00")
    expect(screen.getAllByText("Amount due today")).toHaveLength(1)
    expect(screen.getByRole("heading", { name: "Payment required" })).toBeTruthy()
    cleanup()

    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [
          obligation({ state: "PAID", amountMinor: 4000 }),
          obligation({ state: "DUE", amountMinor: 5900 }),
        ],
        receipts: [receipt(4000, "ef")],
      })],
    })]} />)
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£59.00")
    expect(screen.getByText("Order total £99.00")).toBeTruthy()
    expect(screen.getAllByText("Amount due today")).toHaveLength(1)
    expect(document.body.textContent).not.toContain("£19.00")
  })

  it("does not turn a failed or unconfirmed payment into an outstanding balance", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({ obligations: [obligation({ state: "FAILED" })] })],
    })]} />)
    expect(orderTotal().previousElementSibling?.textContent).toBe("Order total")
    expect(screen.getByRole("heading", { name: "Payment was not completed" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Try secure checkout again" })).toBeTruthy()
    expect(screen.getByText("The last attempt did not complete. You can try again when secure checkout is available.")).toBeTruthy()
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.getByText("No payment recorded yet.")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/payment has been received/i)
    cleanup()

    render(<PaymentsView focused cases={[item({
      orders: [order({ obligations: [obligation({ state: "COLLECTING" })] })],
    })]} />)
    expect(screen.getByRole("heading", { name: "Payment pending" })).toBeTruthy()
    expect(screen.getByText("We're confirming this payment. It is not marked paid.")).toBeTruthy()
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(orderTotal().textContent).toBe("£99.00")
    expect(document.body.textContent).not.toMatch(/payment has been received/i)
  })

  it("labels a void obligation as void and leaves the order total unchanged", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({ obligations: [obligation({ state: "VOID" })] })],
      actions: [],
    })]} />)
    expect(orderTotal().previousElementSibling?.textContent).toBe("Order total")
    expect(orderTotal().textContent).toBe("£99.00")
    expect(screen.getByRole("heading", { name: "Void" })).toBeTruthy()
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("button", { name: /Pay|checkout/i })).toBeNull()
    expect(screen.getByText("No payment was recorded.")).toBeTruthy()
  })

  it("does not show an outstanding balance for a Managed success fee that has not been earned", async () => {
    render(<PaymentsView focused cases={[item({
      serviceTrack: "MANAGED",
      orders: [order({
        paymentModel: "SUCCESS_FEE",
        obligations: [],
        receipts: [],
      })],
      actions: [],
    })]} />)
    expect(orderTotal().textContent).toBe("£0.00")
    expect(orderTotal().previousElementSibling?.textContent).toBe("Payable today")
    expect(screen.getByText("Agreed success fee")).toBeTruthy()
    expect(screen.getByText("£99.00")).toBeTruthy()
    expect(screen.getByText("No payment due")).toBeTruthy()
    expect(screen.getByText("Payment required only after the contractually defined and verified successful restoration.")).toBeTruthy()
    expect(screen.getByText("No automatic card charge.")).toBeTruthy()
    expect(screen.queryByText("No payment has been collected. No charge is due yet.")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByRole("button", { name: /Pay|checkout|invoice/i })).toBeNull()
    expect(screen.getByText("No payment was recorded.")).toBeTruthy()
    expect(screen.getByText(/invoiced only after the contractually defined and verified successful restoration/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/arrears/i)
    expect(document.body.textContent).toMatch(/not an outstanding balance/)
    expect(document.body.textContent).toMatch(/Payable today £0\.00/)
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    for (const width of [320, 390, 768, 1024, 1440]) {
      writeFileSync(`${OUT}/customer-payments-unearned-${width}.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-payments-unearned — ${width}px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:${width}px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    }
  })

  it("derives Managed success-fee wording from invoice, payment and receipt state", async () => {
    const managed = (
      obligations: PaymentOrder["obligations"],
      receipts: PaymentOrder["receipts"] = [],
    ) => item({
      serviceTrack: "MANAGED",
      orders: [order({ paymentModel: "SUCCESS_FEE", obligations, receipts })],
      actions: [],
    })
    const zeroDueWithPayableInvoice = /Payable today £0\.00[\s\S]*currently an outstanding balance|currently an outstanding balance[\s\S]*Payable today £0\.00/
    cleanup()
    render(<PaymentsView focused cases={[managed([obligation({ kind: "success_fee", invoice: { status: "ISSUED", hostedAvailable: true } })])]} />)
    expect(screen.getByText("Invoice issued")).toBeTruthy()
    expect(screen.getByText("Payment is due on this issued invoice.")).toBeTruthy()
    expect(document.querySelector(".payments-outstanding")?.previousElementSibling?.textContent).toBe("Amount due today")
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£99.00")
    expect(document.body.textContent).toMatch(/currently an outstanding balance/)
    expect(document.body.textContent).toMatch(/Amount due today £99\.00/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
    expect(document.body.textContent).not.toMatch(zeroDueWithPayableInvoice)
    expect(screen.queryByText("No payment has been collected")).toBeNull()
    cleanup()
    render(<PaymentsView focused cases={[managed([obligation({ kind: "success_fee", state: "COLLECTING", invoice: { status: "ISSUED", hostedAvailable: true } })])]} />)
    expect(screen.getAllByText("Payment pending").length).toBeGreaterThan(0)
    expect(document.body.textContent).toMatch(/currently an outstanding balance/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
    cleanup()
    render(<PaymentsView focused cases={[managed([obligation({ kind: "success_fee", state: "FAILED", invoice: { status: "ISSUED", hostedAvailable: true } })])]} />)
    expect(screen.getAllByText("Payment unsuccessful").length).toBeGreaterThan(0)
    expect(document.body.textContent).toMatch(/currently an outstanding balance/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
    cleanup()
    render(<PaymentsView focused cases={[managed([obligation({ kind: "success_fee", state: "PAID", invoice: { status: "PAID", hostedAvailable: false } })], [receipt(9900, "ab")])]} />)
    expect(screen.getAllByText("Payment collected").length).toBeGreaterThan(0)
    expect(screen.getByText("This payment has been collected.")).toBeTruthy()
    expect(screen.queryByText("No payment has been collected")).toBeNull()
    expect(screen.queryByText("No charge is due yet.")).toBeNull()
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
    expect(document.body.textContent).toMatch(/not an outstanding balance/)
    cleanup()
    render(<PaymentsView focused cases={[managed([obligation({ kind: "success_fee", state: "VOID", invoice: { status: "VOID", hostedAvailable: false } })])]} />)
    expect(screen.getAllByText("Invoice voided").length).toBeGreaterThan(0)
    expect(document.body.textContent).toMatch(/not an outstanding balance/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
    cleanup()
    render(<PaymentsView focused cases={[managed(
      [obligation({ kind: "success_fee", state: "DUE", invoice: { status: "ISSUED", hostedAvailable: true } })],
      [receipt(9900, "ab")],
    )]} />)
    expect(screen.getByText("Invoice issued")).toBeTruthy()
    expect(screen.queryByText("Payment collected")).toBeNull()
    expect(screen.getByText("Payment is due on this issued invoice.")).toBeTruthy()
    expect(document.body.textContent).toMatch(/currently an outstanding balance/)
    expect(document.body.textContent).not.toMatch(/Payable today £0\.00/)
  })

  it("lists every receipt and does not replace them with one inferred balance", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({
        obligations: [obligation({ state: "PAID" })],
        receipts: [receipt(5000, "11"), receipt(4900, "22")],
      })],
      actions: [],
    })]} />)
    expect(screen.getByText(/Paid £50\.00/)).toBeTruthy()
    expect(screen.getByText(/Paid £49\.00/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "View receipt 1 for SO-26-ABCDEF" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View receipt 2 for SO-26-ABCDEF" })).toBeTruthy()
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("Amount paid")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(orderTotal().previousElementSibling?.textContent).toBe("Order total")
    expect(orderTotal().textContent).toBe("£99.00")
    expect(document.body.textContent).not.toContain("£1.00")
  })

  it("shows no outstanding figure when nothing is payable and nothing has been paid", async () => {
    render(<PaymentsView focused cases={[item({
      orders: [order({ obligations: [], receipts: [] })],
      actions: [],
    })]} />)
    expect(orderTotal().previousElementSibling?.textContent).toBe("Order total")
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.queryByText("Outstanding")).toBeNull()
    expect(screen.queryByText(/Paid £/)).toBeNull()
    expect(screen.getByText("No payment was recorded.")).toBeTruthy()
  })

  it("does not treat one receipt as proof the order is paid", async () => {
    render(<PaymentsView cases={[item({
      orders: [order({
        obligations: [obligation({ state: "DUE" })],
        receipts: [receipt(9900, "ab")],
      })],
    })]} focused={false} />)
    expect(screen.getByRole("heading", { name: "Payment required" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Paid" })).toBeNull()
    expect(document.querySelector(".payments-outstanding")?.textContent).toBe("£99.00")
    expect(screen.getByText(/Paid £99\.00/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Pay £99.00 securely" })).toBeTruthy()
    expect(screen.queryByText("£0.00")).toBeNull()
  })

  it("groups several orders under one case and keeps separate cards", async () => {
    render(<PaymentsView cases={[item({
      orders: [
        order({ serviceName: "Guided Relaunch", obligations: [obligation({ state: "PAID" })], receipts: [receipt(9900, "aa")] }),
        order({
          orderRef: "SO-26-SECOND",
          serviceName: "Profile Recovery",
          amountMinor: 14900,
          obligations: [obligation({ state: "DUE", amountMinor: 14900 })],
          receipts: [],
        }),
      ],
      actions: [{ selector, kind: "guided_payment", orderRef: "SO-26-SECOND" }],
    })]} focused={false} />)
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Bakery" })).toBeTruthy()
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1)
    expect(screen.getByRole("heading", { level: 3, name: "Guided Relaunch" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Profile Recovery" })).toBeTruthy()
    expect(screen.getAllByText("Service order: SO-26-ABCDEF").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Service order: SO-26-SECOND").length).toBeGreaterThan(0)
    expect(document.querySelectorAll(".payments-order")).toHaveLength(2)
    expect(document.querySelector(".payments-case-identity")).toBeNull()
    expect(screen.getAllByText("Harbour Bakery")).toHaveLength(1)
    expect(screen.queryByRole("link", { name: /View payments for/ })).toBeNull()
  })

  it("gives each case its own card without repeating a case heading", async () => {
    render(<PaymentsView cases={[
      item({
        reference: "PR-26-AAAAAA",
        businessName: "Harbour Bakery",
        orders: [order({ serviceName: "Guided Relaunch", obligations: [obligation({ state: "PAID" })], receipts: [receipt(9900, "aa")] })],
        actions: [],
      }),
      item({
        reference: "PR-26-BBBBBB",
        businessName: "North Lane Studio",
        orders: [order({
          orderRef: "SO-26-BBBBBB",
          serviceName: "Profile Recovery",
          obligations: [obligation({ state: "DUE" })],
          receipts: [],
        })],
      }),
    ]} focused={false} />)
    expect(screen.getByRole("heading", { name: "Payments" })).toBeTruthy()
    expect(screen.getByText("Your payments and receipts.")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Guided Relaunch" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Profile Recovery" })).toBeTruthy()
    expect(screen.getByText("Harbour Bakery · PR-26-AAAAAA")).toBeTruthy()
    expect(screen.getByText("North Lane Studio · PR-26-BBBBBB")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "PR-26-AAAAAA" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Harbour Bakery" })).toBeNull()
    expect(document.querySelectorAll(".payments-order")).toHaveLength(2)
    expect(document.querySelectorAll(".payments-case-identity")).toHaveLength(0)
  })

  it("shows a No payment due card when a case has no order", async () => {
    render(<PaymentsView cases={[item({ orders: [], actions: [] })]} focused={false} />)
    expect(screen.getByRole("heading", { name: "No payment due" })).toBeTruthy()
    expect(screen.getByText("There isn't a payment for Harbour Bakery (PR-26-ABCDEF) yet.")).toBeTruthy()
    expect(document.querySelector(".payments-empty-card")).toBeTruthy()
    expect(document.querySelector(".payments-order")).toBeNull()
    expect(document.querySelector(".payments-case-identity")).toBeNull()
  })

  it("keeps commercial offer notices distinct for preparing vs verification-pending", async () => {
    const notice = {
      offerRef: "VC-26-AB2347",
      product: "Telloya" as const,
      totalMinor: 4900,
      cadence: "MONTH" as const,
      guardChargeMinor: null,
      state: "preparing" as const,
    }
    render(<PaymentsView cases={[]} focused={false} commercialNotices={[notice]} />)
    expect(screen.getByRole("heading", { name: "Accepted offers" })).toBeTruthy()
    expect(screen.getAllByText(/Nothing has been paid and the service has not started/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/We're checking your payment/)).toBeNull()
    expect(screen.queryByRole("button", { name: /Continue to secure payment|Pay/i })).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialNotices={[{ ...notice, state: "started" }]} />)
    expect(screen.getByText(/We're checking your payment\. Your payment is not yet confirmed/)).toBeTruthy()
    expect(screen.getAllByText(/don't start another payment/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/Nothing has been paid/)
    expect(screen.queryByRole("button", { name: /Continue to secure payment|Pay|Try/i })).toBeNull()
  })

  it("lists commercial settlement receipts with view and download actions without breaking guided receipts", async () => {
    const commercialSelector = `cm-${"ef".repeat(32)}`
    render(<PaymentsView
      cases={[item({
        orders: [order({
          obligations: [obligation({ state: "PAID" })],
          receipts: [receipt(9900, "aa")],
        })],
        actions: [],
      })]}
      focused={false}
      commercialReceipts={[{
        selector: commercialSelector,
        transactionRef: "CM-26-8E894A",
        product: "Telloya",
        planTier: "Growth",
        amountMinor: 4900,
        currency: "GBP",
        paidAt: "2026-12-01T12:00:00.000Z",
        recordedAt: "2026-12-01T12:00:00.000Z",
        businessName: "ABC Plumbing",
      }]}
    />)
    expect(screen.getByRole("heading", { name: "Telloya & Complete receipts" })).toBeTruthy()
    expect(screen.getByText("Telloya Growth · CM-26-8E894A")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View receipt" }).getAttribute("href")).toBe(
      `/portal/payments/commercial-receipt?selector=${commercialSelector}`,
    )
    expect(
      screen.getByRole("link", { name: "Download PDF", hidden: false }).getAttribute("href"),
    ).toBe(`/api/portal/payments/commercial-receipt?selector=${commercialSelector}`)
    expect(screen.getByRole("link", { name: /View receipt for SO-26-ABCDEF/ }).getAttribute("href")).toContain(
      "/portal/payments/receipt?selector=",
    )
    expect(screen.getByRole("link", { name: /Download PDF for SO-26-ABCDEF/ }).getAttribute("href")).toContain(
      "/api/portal/payments/receipt?selector=",
    )
  })

  it("shows paid subscription status, payment attention, and assisted cancellation without a new checkout", async () => {
    const billing = {
      offerRef: "VC-26-HBRBK2",
      product: "Telloya" as const,
      planTier: "Basic" as const,
      businessName: "Harbour Bakery",
      amountMinor: 4900,
      currency: "GBP" as const,
      cadence: "MONTH" as const,
      state: "ACTIVE" as const,
      requestedCancelAtPeriodEnd: false,
      cancelAtPeriodEnd: false,
      periodStart: "2026-12-02T18:44:33.000Z",
      periodEnd: "2027-01-02T18:44:33.000Z",
    }
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[billing]} />)
    expect(screen.getByRole("heading", { name: "Telloya & Complete subscriptions" })).toBeTruthy()
    expect(screen.getByText("Subscription active")).toBeTruthy()
    expect(screen.getByText(/Agreed amount £49\.00 monthly/)).toBeTruthy()
    expect(screen.getByText(/Paid through 2 January 2027/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Email us to request cancellation" }).getAttribute("href")).toBe("mailto:contact@profilerelaunch.com")
    expect(screen.getByText(/Email is a request only/)).toBeTruthy()
    expect(screen.getByText(/does not confirm cancellation/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Pay|Checkout|Cancel now/i })).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{ ...billing, state: "PAST_DUE" }]} />)
    expect(screen.getByText("Payment needs attention")).toBeTruthy()
    expect(screen.getByText(/not a cancellation request/)).toBeTruthy()
    expect(screen.getByText(/Paid through 2 January 2027/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya" }).getAttribute("href")).toBe("mailto:contact@profilerelaunch.com")
    expect(screen.queryByRole("link", { name: /secure payment|Checkout/i })).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{
      ...billing,
      state: "PAST_DUE",
      requestedCancelAtPeriodEnd: true,
    }]} />)
    expect(screen.getByText("Payment needs attention")).toBeTruthy()
    expect(screen.getByText(/has not confirmed an end date/)).toBeTruthy()
    expect(screen.getByText(/Paid through 2 January 2027/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "View messages" }).getAttribute("href")).toBe("/portal/messages?product=telloya")
    expect(screen.queryByText(/not a cancellation request/)).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{
      ...billing,
      state: "PAST_DUE",
      cancelAtPeriodEnd: true,
    }]} />)
    expect(screen.getByText("Payment needs attention")).toBeTruthy()
    expect(screen.getByText(/confirmed cancellation at the end of the paid period/)).toBeTruthy()
    expect(screen.getByText(/Paid through 2 January 2027/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya" }).getAttribute("href")).toBe("mailto:contact@profilerelaunch.com")
    expect(screen.queryByText(/not a cancellation request/)).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{
      ...billing,
      state: "ACTIVE",
      requestedCancelAtPeriodEnd: true,
    }]} />)
    expect(screen.getByText("Cancellation requested")).toBeTruthy()
    expect(screen.getByText(/has not confirmed an end date/)).toBeTruthy()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{
      ...billing,
      state: "CANCEL_AT_PERIOD_END",
      cancelAtPeriodEnd: true,
    }]} />)
    expect(screen.getByText("Cancellation confirmed")).toBeTruthy()
    expect(screen.getByText(/Paid through 2 January 2027/)).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Email us to request cancellation" })).toBeNull()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{ ...billing, state: "CANCELED" }]} />)
    expect(screen.getByText("Subscription ended")).toBeTruthy()

    cleanup()
    render(<PaymentsView cases={[]} focused={false} commercialBilling={[{ ...billing, state: "PAUSED" }]} />)
    expect(screen.getByText("Subscription paused")).toBeTruthy()
    expect(screen.getByText(/does not show whether the receptionist is answering live calls/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya" }).getAttribute("href")).toBe("mailto:contact@profilerelaunch.com")
    expect(screen.queryByRole("link", { name: /Messages/i })).toBeNull()
  })
})
