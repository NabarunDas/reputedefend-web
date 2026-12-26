/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it, vi } from "vitest"
import { forwardRef, useImperativeHandle, type ForwardedRef } from "react"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD } from "@/lib/security/turnstile-public"
import { ContactForm } from "./contact-form"

vi.mock("next/link", () => ({
  default({ href, children }: { href: string; children: React.ReactNode }) {
    return <a href={href}>{children}</a>
  },
}))

const turnstile = vi.hoisted(() => ({
  waitForToken: vi.fn(async () => "fresh-widget-token"),
  reset: vi.fn(),
}))

vi.mock("@/lib/security/turnstile-widget", () => ({
  TurnstileField: forwardRef(function MockTurnstile(
    { action }: { action: string },
    ref: ForwardedRef<{ waitForToken: () => Promise<string>; reset: () => void }>,
  ) {
    useImperativeHandle(ref, () => ({
      waitForToken: turnstile.waitForToken,
      reset: turnstile.reset,
    }))
    return <div data-testid="turnstile-widget" data-action={action} />
  }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  turnstile.waitForToken.mockReset()
  turnstile.waitForToken.mockResolvedValue("fresh-widget-token")
  turnstile.reset.mockReset()
})

function fillContact() {
  fireEvent.change(screen.getByLabelText(/^Name$/), { target: { value: "Alex Morgan" } })
  fireEvent.change(screen.getByLabelText(/^Email$/), { target: { value: "alex@example.com" } })
  fireEvent.change(screen.getByLabelText(/^Subject$/), { target: { value: "general-question" } })
  fireEvent.change(screen.getByLabelText(/^Message$/), { target: { value: "Please explain the service." } })
}

describe("ProfileRelaunch contact Turnstile widget", () => {
  it("does not render the widget when Turnstile is disabled", () => {
    render(<ContactForm />)
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
  })

  it("attaches a fresh token and keeps entered values after a failed check", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: { body?: string }) => {
      JSON.parse(String(init?.body))
      return {
        ok: false,
        status: 403,
        json: async () => ({ ok: false, message: "Please complete the security check and try again." }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ContactForm turnstile={{ siteKey: "site-marketing-live" }} />)
    expect(screen.getByTestId("turnstile-widget")).toHaveAttribute("data-action", TURNSTILE_ACTIONS.marketingContact)
    fillContact()
    fireEvent.click(screen.getByRole("button", { name: "Send message" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>
    expect(body[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
    expect(body.source).toBe("contact")
    expect(body.fullName).toBe("Alex Morgan")
    expect(screen.getByLabelText(/^Name$/)).toHaveValue("Alex Morgan")
    expect(screen.getByLabelText(/^Message$/)).toHaveValue("Please explain the service.")
    expect(screen.getByRole("alert").textContent).toMatch(/try again|still on this page/i)
    expect(screen.queryByRole("heading", { name: /received/i })).not.toBeInTheDocument()
    expect(turnstile.reset).toHaveBeenCalled()
  })
})
