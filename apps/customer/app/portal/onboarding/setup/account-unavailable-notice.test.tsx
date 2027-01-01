/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"

const enquiry = vi.hoisted(() => ({ contactHref: "mailto:contact@profilerelaunch.com" as string | null }))
vi.mock("@/lib/portal/products/enquiry", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/portal/products/enquiry")>()
  return Object.defineProperty({ ...actual }, "telloyaContactHref", {
    enumerable: true,
    configurable: true,
    get: () => enquiry.contactHref,
  })
})

import { AccountUnavailableNotice } from "./account-unavailable-notice"
import { ACCOUNT_UNAVAILABLE_PAGE_COPY } from "@/lib/portal/onboarding/account-unavailable"

afterEach(() => {
  cleanup()
  enquiry.contactHref = "mailto:contact@profilerelaunch.com"
})

describe("AccountUnavailableNotice", () => {
  it("shows the same dismissible copy and support route for missing and unauthorised destinations", () => {
    render(<AccountUnavailableNotice />)
    expect(screen.getByRole("heading", { name: "This page isn’t available" })).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent(ACCOUNT_UNAVAILABLE_PAGE_COPY)
    const setup = screen.getByRole("link", { name: "Return to your setup" })
    expect(setup).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(setup.getAttribute("href")).not.toMatch(/[?&]/)
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute(
      "href",
      "mailto:contact@profilerelaunch.com",
    )
    expect(document.body.textContent).not.toMatch(/Willowbrook|Hawthorn|VC-26-F6HQ9S/)
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Return to your setup" })).toBeInTheDocument()
  })

  it("keeps return-to-setup when support email is unavailable", () => {
    enquiry.contactHref = null
    render(<AccountUnavailableNotice />)
    expect(screen.queryByRole("link", { name: "Contact Telloya support" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Return to your setup" })).toHaveAttribute("href", "/portal/onboarding/setup")
  })
})
