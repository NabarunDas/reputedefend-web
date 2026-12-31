/** @vitest-environment jsdom */
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import CustomerError from "./error"

afterEach(() => cleanup())

describe("customer route error", () => {
  it("offers retry and a way back without repeating the error", () => {
    const reset = vi.fn()
    render(<CustomerError error={Object.assign(new Error("internal"), { digest: "abc123" })} reset={reset} />)
    expect(screen.getByRole("heading", { name: "We couldn’t load this page" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back to your dashboard" }).getAttribute("href")).toBe("/portal")
    expect(document.body.textContent).not.toMatch(/digest|stack|sql|pg_|supabase|rpc|abc123|internal/i)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(reset).toHaveBeenCalledTimes(1)
  })
})
