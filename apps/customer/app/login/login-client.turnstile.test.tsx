// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { LoginClient } from "./login-client"

const turnstile = vi.hoisted(() => ({
  waitForToken: vi.fn(async () => "customer-widget-token"),
  reset: vi.fn(),
}))

vi.mock("../../../../lib/security/turnstile-widget", () => ({
  TurnstileField: React.forwardRef(function MockTurnstile(_props: unknown, ref: React.ForwardedRef<{ waitForToken: () => Promise<string>; reset: () => void }>) {
    React.useImperativeHandle(ref, () => ({
      waitForToken: turnstile.waitForToken,
      reset: turnstile.reset,
    }))
    return React.createElement("div", { "data-testid": "turnstile" })
  }),
}))

vi.mock("next/image", () => ({
  default: ({ alt, src, className }: { alt?: string; src: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt ?? ""} src={src} className={className} />
  ),
}))

const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReset()
  turnstile.waitForToken.mockReset()
  turnstile.waitForToken.mockResolvedValue("customer-widget-token")
  turnstile.reset.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("portal login Turnstile", () => {
  it("does not load the widget when Turnstile is disabled", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "If this email is linked to a ProfileRelaunch account, we've sent an eight-digit code." }),
    })
    render(<LoginClient />)
    expect(screen.queryByTestId("turnstile")).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "alex@example.com" } })
    fireEvent.click(screen.getByRole("button", { name: "Send sign-in code" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(turnstile.waitForToken).not.toHaveBeenCalled()
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ email: "alex@example.com" })
  })

  it("does not start a second OTP send while the first click is still waiting for Turnstile", async () => {
    let release: (token: string) => void = () => {}
    turnstile.waitForToken.mockReturnValue(new Promise<string>(resolve => { release = resolve }))
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "If this email is linked to a ProfileRelaunch account, we've sent an eight-digit code." }),
    })
    render(<LoginClient turnstile={{ siteKey: "site-customer-live" }} />)
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "alex@example.com" } })
    const send = screen.getByRole("button", { name: "Send sign-in code" })
    fireEvent.click(send)
    fireEvent.click(send)
    expect(turnstile.waitForToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    release("customer-widget-token")
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      email: "alex@example.com",
      turnstileToken: "customer-widget-token",
    })
  })

  it("keeps the typed email after a Turnstile failure and does not challenge verify", async () => {
    turnstile.waitForToken.mockResolvedValue("")
    render(<LoginClient turnstile={{ siteKey: "site-customer-live" }} />)
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "alex@example.com" } })
    fireEvent.click(screen.getByRole("button", { name: "Send sign-in code" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/security check/)
    expect(screen.getByLabelText("Email address")).toHaveValue("alex@example.com")
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
