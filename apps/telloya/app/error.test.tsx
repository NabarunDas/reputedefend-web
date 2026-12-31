/** @vitest-environment jsdom */
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import TelloyaError from "./error"

vi.mock("next/link", () => ({
  default({ href, children }: { href: string; children: React.ReactNode }) {
    return <a href={href}>{children}</a>
  },
}))

afterEach(() => cleanup())

describe("telloya route error", () => {
  it("offers retry and a way home without repeating the error", () => {
    const reset = vi.fn()
    render(<TelloyaError error={Object.assign(new Error("internal"), { digest: "abc123" })} reset={reset} />)
    expect(screen.getByRole("heading", { name: "We couldn’t load this page" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back home" }).getAttribute("href")).toBe("/")
    expect(document.body.textContent).not.toMatch(/digest|stack|sql|pg_|supabase|rpc|abc123|internal/i)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(reset).toHaveBeenCalledTimes(1)
  })
})
