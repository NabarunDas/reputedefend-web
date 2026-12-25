// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it, vi } from "vitest"
import { forwardRef, useImperativeHandle, type ForwardedRef } from "react"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD } from "@shared/security/turnstile-public"
import { TelloyaEnquiryForm } from "./telloya-enquiry-form"

const turnstile = vi.hoisted(() => ({
  waitForToken: vi.fn(async () => "fresh-widget-token"),
  reset: vi.fn(),
}))

vi.mock("@shared/security/turnstile-widget", () => ({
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
  fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), { target: { value: "Harbour Plumbing" } })
  const country = screen.getByRole("combobox", { name: /^Country/ })
  fireEvent.change(country, { target: { value: "United Kingdom" } })
  fireEvent.blur(country)
  fireEvent.change(screen.getByRole("combobox", { name: /Business type or trade/ }), { target: { value: "Plumbing" } })
  fireEvent.change(screen.getByRole("textbox", { name: /Contact name/ }), { target: { value: "Ada Lovelace" } })
  fireEvent.change(screen.getByRole("textbox", { name: /^Email/ }), { target: { value: "ada@example.com" } })
  fireEvent.change(screen.getByRole("textbox", { name: /Phone number/ }), { target: { value: "+447700900123" } })
  fireEvent.click(screen.getByRole("checkbox", { name: /privacy notice/ }))
}

describe("Telloya enquiry Turnstile widget", () => {
  it("does not render the widget when Turnstile is disabled", () => {
    render(
      <TelloyaEnquiryForm
        capabilities={{ submissionEnabled: true }}
        initialPlanTier="growth"
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }))
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
  })

  it("does not render the widget on the first enquiry step", () => {
    render(
      <TelloyaEnquiryForm
        capabilities={{ submissionEnabled: true }}
        initialPlanTier="growth"
        turnstile={{ siteKey: "site-telloya-live" }}
      />,
    )
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }))
    expect(screen.getByTestId("turnstile-widget")).toHaveAttribute("data-action", TURNSTILE_ACTIONS.telloyaEnquiry)
  })

  it("attaches a fresh token on enquiry submit and keeps the submission key on retry", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("timeout"), { name: "TimeoutError" }))
      .mockResolvedValueOnce({
        json: async () => ({ ok: true, enquiryRef: "TY-26-ABCDEF", receiptEmailStatus: "sent" }),
      })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <TelloyaEnquiryForm
        capabilities={{ submissionEnabled: true }}
        initialPlanTier="growth"
        turnstile={{ siteKey: "site-telloya-live" }}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }))
    fillContact()
    fireEvent.click(screen.getByRole("button", { name: "Submit enquiry" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/timed out/)
    expect(screen.getByRole("textbox", { name: /Business name/ })).toHaveValue("Harbour Plumbing")
    fireEvent.click(screen.getByRole("button", { name: "Submit enquiry" }))
    await screen.findByText("We've received your enquiry. Our team will review the details and get in touch.")
    const first = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
    const second = JSON.parse(String(fetchMock.mock.calls[1][1].body)) as Record<string, unknown>
    expect(first[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
    expect(second[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
    expect(second.submissionKey).toBe(first.submissionKey)
    expect(turnstile.reset).toHaveBeenCalled()
  })

  it("does not start a second enquiry while the first submit is waiting for Turnstile", async () => {
    let release: (token: string) => void = () => {}
    turnstile.waitForToken.mockReturnValue(new Promise<string>(resolve => { release = resolve }))
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ ok: true, enquiryRef: "TY-26-ABCDEF", receiptEmailStatus: "sent" }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <TelloyaEnquiryForm
        capabilities={{ submissionEnabled: true }}
        initialPlanTier="growth"
        turnstile={{ siteKey: "site-telloya-live" }}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }))
    fillContact()
    const submit = screen.getByRole("button", { name: "Submit enquiry" })
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(turnstile.waitForToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    release("fresh-widget-token")
    await screen.findByText("We've received your enquiry. Our team will review the details and get in touch.")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("uses the demo action for a personalised demonstration request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ ok: true, enquiryRef: "TY-26-ABCDEF", receiptEmailStatus: "sent", leadConversion: false }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <TelloyaEnquiryForm
        capabilities={{ submissionEnabled: true }}
        initialRequestIntent="personalised-demo"
        turnstile={{ siteKey: "site-telloya-live" }}
      />,
    )
    expect(screen.getByTestId("turnstile-widget")).toHaveAttribute("data-action", TURNSTILE_ACTIONS.telloyaDemo)
    fillContact()
    fireEvent.click(screen.getByRole("button", { name: "Request demonstration" }))
    await screen.findByRole("heading", { name: "Your demo request is in!" })
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
    expect(body.requestIntent).toBe("personalised-demo")
    expect(body[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
  })
})
