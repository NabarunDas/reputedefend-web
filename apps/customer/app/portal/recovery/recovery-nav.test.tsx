// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { RecoveryNav } from "./recovery-nav"

vi.mock("next/navigation", () => ({
  usePathname: () => "/portal/recovery",
}))

describe("Recovery workspace navigation", () => {
  it("keeps product switching available from the Recovery sidebar", () => {
    render(<RecoveryNav />)
    expect(screen.getByRole("link", { name: "My Products" })).toHaveAttribute("href", "/portal/products")
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/portal/recovery")
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/portal/payments?product=recovery")
  })
})
