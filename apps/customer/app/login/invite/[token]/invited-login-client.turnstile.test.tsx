// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { InvitedLoginClient } from "./invited-login-client"

const turnstile = vi.hoisted(() => ({
  waitForToken: vi.fn(async () => "invite-widget-token"),
  reset: vi.fn(),
}))

vi.mock("../../../../../../lib/security/turnstile-widget", () => ({
  TurnstileField: React.forwardRef(function MockTurnstile(
    props: { action?: string },
    ref: React.ForwardedRef<{ waitForToken: () => Promise<string>; reset: () => void }>,
  ) {
    React.useImperativeHandle(ref, () => ({
      waitForToken: turnstile.waitForToken,
      reset: turnstile.reset,
    }))
    return React.createElement("div", { "data-testid": "turnstile", "data-action": props.action })
  }),
}))

const fetchMock = vi.fn()
const token = "ab".repeat(32)

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReset()
  turnstile.waitForToken.mockReset()
  turnstile.waitForToken.mockResolvedValue("invite-widget-token")
  turnstile.reset.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("invited login Turnstile", () => {
  it("does not load the widget when Turnstile is disabled", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "If this invitation is still valid, we've sent an eight-digit code." }),
    })
    render(<InvitedLoginClient token={token} />)
    expect(screen.queryByTestId("turnstile")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(turnstile.waitForToken).not.toHaveBeenCalled()
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
    expect(body.turnstileToken).toBeUndefined()
    expect(body.token).toBe(token)
  })

  it("does not start a second OTP send while the first click is waiting for Turnstile", async () => {
    let release: (value: string) => void = () => {}
    turnstile.waitForToken.mockReturnValue(new Promise<string>(resolve => { release = resolve }))
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "If this invitation is still valid, we've sent an eight-digit code." }),
    })
    render(<InvitedLoginClient token={token} turnstile={{ siteKey: "site-customer-live" }} />)
    const send = screen.getByRole("button", { name: "Email me a sign-in code" })
    fireEvent.click(send)
    fireEvent.click(send)
    expect(turnstile.waitForToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    release("invite-widget-token")
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
    expect(body.turnstileToken).toBe("invite-widget-token")
    expect(body.token).toBe(token)
    expect(screen.getByTestId("turnstile")).not.toHaveAttribute("data-cdata")
  })
})
