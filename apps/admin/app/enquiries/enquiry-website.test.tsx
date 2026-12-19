// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { EnquiryWebsiteRow } from "./enquiry-website"

afterEach(() => cleanup())

describe("Enquiry website row", () => {
  it("links a safe stored website and keeps the stored value visible", () => {
    render(<dl><EnquiryWebsiteRow value="https://harbour.example" /></dl>)
    const link = screen.getByRole("link", { name: /harbour\.example/ })
    expect(link.getAttribute("href")).toBe("https://harbour.example/")
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.textContent).toContain("new tab")
  })

  it("shows a stored website as plain text when it cannot safely be linked", () => {
    const { container } = render(<dl><EnquiryWebsiteRow value="www.willowbrookplumbing.example" /></dl>)
    expect(screen.getByText("Website")).toBeTruthy()
    expect(screen.getByText("www.willowbrookplumbing.example")).toBeTruthy()
    expect(container.querySelector("a")).toBeNull()
  })

  it("does not render javascript or credentialed URLs as links", () => {
    const { rerender, container } = render(<dl><EnquiryWebsiteRow value="javascript:alert(1)" /></dl>)
    expect(screen.getByText("javascript:alert(1)")).toBeTruthy()
    expect(container.querySelector("a")).toBeNull()
    rerender(<dl><EnquiryWebsiteRow value="https://user:password@example.com" /></dl>)
    expect(screen.getByText("https://user:password@example.com")).toBeTruthy()
    expect(container.querySelector("a")).toBeNull()
  })

  it("omits an empty website", () => {
    const { container } = render(<dl><EnquiryWebsiteRow value="  " /></dl>)
    expect(container.textContent).toBe("")
  })
})
