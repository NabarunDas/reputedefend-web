// @vitest-environment jsdom
import React from "react"
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import NotFound from "./not-found"

describe("customer not-found page", () => {
  it("is branded and does not reveal whether another customer's record exists", () => {
    render(<NotFound />)
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back to your dashboard" })).toHaveAttribute("href", "/portal")
    expect(document.body.textContent).not.toMatch(/does not exist|no such case|another customer|not found for this account/i)
    expect(document.body.textContent).not.toMatch(/PR-|RV-|VC-/)
  })
})
