/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it, vi } from "vitest"
import { forwardRef, useImperativeHandle, type ForwardedRef } from "react"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD } from "@/lib/security/turnstile-public"
import { EnquiryForm } from "./enquiry-form"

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

function fillHomepageEnquiry() {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Alex Morgan" } })
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alex@example.com" } })
  fireEvent.change(screen.getByLabelText("What do you need help with?"), { target: { value: "profile-recovery" } })
  fireEvent.change(screen.getByLabelText("How can we help?"), { target: { value: "The profile was suspended on Monday." } })
}

describe("ProfileRelaunch homepage enquiry Turnstile widget", () => {
  it("does not render the widget when Turnstile is disabled", () => {
    render(<EnquiryForm />)
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
  })

  it("attaches a fresh token, keeps entered values after a failed check, and does not create a paid order", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, message: "Please complete the security check and try again." }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<EnquiryForm turnstile={{ siteKey: "site-marketing-live" }} />)
    expect(screen.getByTestId("turnstile-widget")).toHaveAttribute("data-action", TURNSTILE_ACTIONS.marketingEnquiry)
    fillHomepageEnquiry()
    fireEvent.click(screen.getByRole("button", { name: "Send enquiry" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    expect(screen.getByRole("alert")).toHaveTextContent("Please complete the security check and try again.")
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>
    expect(body[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
    expect(body.source).toBe("homepage")
    expect(body.service).toBe("profile-recovery")
    expect(body.fullName).toBe("Alex Morgan")
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Morgan")
    expect(screen.getByLabelText("How can we help?")).toHaveValue("The profile was suspended on Monday.")
    expect(screen.getByText(/does not create a paid order/)).toBeInTheDocument()
    expect(turnstile.reset).toHaveBeenCalled()
  })
})
