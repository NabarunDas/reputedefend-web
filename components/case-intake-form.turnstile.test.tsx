/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it, vi } from "vitest"
import { forwardRef, useImperativeHandle, type ForwardedRef } from "react"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD } from "@/lib/security/turnstile-public"
import { CaseIntakeForm } from "./case-intake-form"

const turnstile = vi.hoisted(() => ({
  waitForToken: vi.fn(async () => "fresh-widget-token"),
  reset: vi.fn(),
}))

vi.mock("next/link", () => ({
  default({ href, children }: { href: string; children: React.ReactNode }) {
    return <a href={href}>{children}</a>
  },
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

const validDetails = "The profile was suspended on Monday after a verification prompt. We have the original notice and have not tried another appeal yet."
const SUBMISSION_KEY = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  turnstile.waitForToken.mockReset()
  turnstile.waitForToken.mockResolvedValue("fresh-widget-token")
  turnstile.reset.mockReset()
})

function continueStep() {
  fireEvent.click(screen.getByRole("button", { name: "Continue" }))
}

function fillAboutYou() {
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Alex Morgan" } })
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alex@example.com" } })
  fireEvent.change(screen.getByLabelText("Business name"), { target: { value: "Harbour Bakery" } })
  fireEvent.change(screen.getByLabelText("Country"), { target: { value: "Ireland" } })
}

function reachReview(initialSupportModel: "guided" | "" = "") {
  render(
    <CaseIntakeForm
      initialService="profile-recovery"
      initialSupportModel={initialSupportModel}
      turnstile={{ siteKey: "site-marketing-live" }}
    />,
  )
  continueStep()
  fillAboutYou()
  continueStep()
  fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: validDetails } })
  continueStep()
}

describe("ProfileRelaunch Get Help Turnstile widget", () => {
  it("does not render the widget on earlier steps or when Turnstile is disabled", () => {
    render(<CaseIntakeForm initialService="profile-recovery" />)
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
    continueStep()
    continueStep()
    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument()
  })

  it("attaches a case-intake token, preserves the CTA support preference, and keeps entered values after a failed check", async () => {
    vi.spyOn(window.crypto, "randomUUID").mockReturnValue(SUBMISSION_KEY as ReturnType<Crypto["randomUUID"]>)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, message: "Please complete the security check and try again." }),
    })
    vi.stubGlobal("fetch", fetchMock)
    reachReview("guided")
    expect(screen.getByTestId("turnstile-widget")).toHaveAttribute("data-action", TURNSTILE_ACTIONS.marketingCaseIntake)
    expect(screen.getByText("Preferred support").parentElement).toHaveTextContent(/Guided/)
    fireEvent.click(screen.getByRole("checkbox", { name: /accurate/i }))
    fireEvent.click(screen.getByRole("checkbox", { name: /privacy/i }))
    fireEvent.click(screen.getByRole("button", { name: "Submit assessment" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>
    expect(body[TURNSTILE_TOKEN_FIELD]).toBe("fresh-widget-token")
    expect(body.source).toBe("get-help")
    expect(body.service).toBe("profile-recovery")
    expect(body.supportModel).toBe("guided")
    expect(body.submissionKey).toBe(SUBMISSION_KEY)
    expect(screen.getByRole("heading", { name: "Review and send" })).toBeInTheDocument()
    expect(screen.getByRole("alert").textContent).toMatch(/try again|still on this page/i)
    expect(screen.queryByText(/case reference/i)).not.toBeInTheDocument()
    expect(turnstile.reset).toHaveBeenCalled()
  })
})
