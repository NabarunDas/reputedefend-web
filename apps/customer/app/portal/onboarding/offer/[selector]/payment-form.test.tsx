// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"

const navigation = vi.hoisted(() => ({ urls: [] as string[] }))
vi.mock("../../../../../../../lib/payments/stripe-url", async () => {
  const actual = await vi.importActual<typeof import("../../../../../../../lib/payments/stripe-url")>(
    "../../../../../../../lib/payments/stripe-url",
  )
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

import { ContinueToSecurePayment } from "./payment-form"

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  navigation.urls = []
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("ContinueToSecurePayment", () => {
  it("redirects only to a trusted Checkout URL and never claims payment or entitlement", async () => {
    const checkoutUrl = "https://checkout.stripe.com/c/pay/cs_test_abc"
    let release: (value: { ok: boolean; json: () => Promise<{ status: string; checkoutUrl: string }> }) => void = () => {}
    fetchMock.mockImplementation(() => new Promise(resolve => { release = resolve }))
    const { container } = render(<ContinueToSecurePayment selector="VC-26-AB2347" />)
    const form = container.querySelector("form")
    fireEvent.click(screen.getByRole("button", { name: "Continue to secure payment" }))
    expect(form).toHaveAttribute("aria-busy", "true")
    expect(screen.getByRole("button", { name: "Opening secure payment…" })).toHaveAttribute("aria-busy", "true")
    release({
      ok: true,
      json: async () => ({ status: "ready", checkoutUrl }),
    })

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(fetchMock.mock.calls[0][0]).toBe("/api/portal/onboarding/payment")
    expect(JSON.parse(String(init.body))).toEqual({ selector: "VC-26-AB2347" })
    expect((init.headers as Record<string, string>)["idempotency-key"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    expect(navigation.urls).toEqual([checkoutUrl])
    expect(screen.queryByRole("alert")).toBeNull()
    expect(document.body.textContent).not.toMatch(/paid|ACTIVE|entitlement|workspace is live/i)
  })

  it("shows nothing-paid preparing copy when Checkout is not ready and rejects untrusted URLs", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "preparing",
        message: "Payment setup is being prepared. Nothing has been paid and the service has not started.",
      }),
    })
    render(<ContinueToSecurePayment selector="VC-26-AB2347" />)
    fireEvent.click(screen.getByRole("button", { name: "Continue to secure payment" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Nothing has been paid/)
    expect(navigation.urls).toEqual([])

    cleanup()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ status: "ready", checkoutUrl: "https://evil.example/checkout" }),
    })
    render(<ContinueToSecurePayment selector="VC-26-AB2347" />)
    fireEvent.click(screen.getByRole("button", { name: "Continue to secure payment" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Nothing has been paid/)
    expect(navigation.urls).toEqual([])
  })
})
