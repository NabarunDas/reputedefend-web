/** @vitest-environment jsdom */
import React from "react"
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import AdminLoading from "./loading"

describe("admin route loading", () => {
  it("keeps the workspace shell and announces a real loading status", () => {
    const { container } = render(<AdminLoading />)
    expect(screen.getByRole("heading", { name: "Loading" })).toBeTruthy()
    expect(screen.getByRole("status").textContent).toContain("This should only take a moment.")
    expect(container.querySelector(".page")).toBeTruthy()
    expect(container.querySelector(".admin-loading-skeleton")).toBeTruthy()
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/digest|stack|sql|pg_|supabase|rpc/i)
  })
})
