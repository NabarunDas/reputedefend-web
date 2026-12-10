// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { TelloyaNav, TelloyaPhaseProvider } from "./telloya-nav"

const nav = vi.hoisted(() => ({ pathname: "/portal/onboarding/setup" }))

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("./telloya-phase-action", () => ({
  loadTelloyaNavPhaseAction: vi.fn(async () => ({
    phase: "setup",
    setupReferences: ["VC-26-W6WUPJ"],
  })),
}))

afterEach(() => cleanup())

describe("Telloya setup navigation", () => {
  it("links telephone connection to the entitled subscription instead of reloading Setup Centre", async () => {
    nav.pathname = "/portal/onboarding/setup"
    render(<TelloyaPhaseProvider><TelloyaNav /></TelloyaPhaseProvider>)
    const link = await screen.findByRole("link", { name: "Telephone connection" })
    expect(link).toHaveAttribute("href", "/portal/onboarding/setup/VC-26-W6WUPJ/connection")
    expect(screen.getByRole("link", { name: "Setup Centre" })).toHaveAttribute("href", "/portal/onboarding/setup")
  })
})
