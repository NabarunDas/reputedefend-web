// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PortalChrome } from "./portal-chrome"

const nav = vi.hoisted(() => ({ pathname: "/portal/messages", search: "" }))
const phase = vi.hoisted(() => vi.fn(async () => "unknown" as string))

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("next/image", () => ({
  default: () => null,
}))
vi.mock("./telloya/telloya-phase-action", () => ({
  loadTelloyaNavPhaseAction: phase,
}))

afterEach(() => {
  cleanup()
  phase.mockReset().mockResolvedValue("unknown")
})

describe("shared portal product context", () => {
  it("keeps a direct shared URL on the neutral account shell", () => {
    nav.pathname = "/portal/messages"
    nav.search = ""
    render(<PortalChrome hub><p>Messages</p></PortalChrome>)
    expect(screen.queryByRole("link", { name: "Cases" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Setup Centre" })).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account")
  })

  it("uses Telloya setup navigation when the shared visual context is pending", () => {
    nav.pathname = "/portal/account/visual"
    nav.search = "product=telloya&state=pending"
    render(<PortalChrome hub={false}><p>Account</p></PortalChrome>)
    expect(screen.getByRole("link", { name: "Setup Centre" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
    expect(screen.queryByRole("link", { name: "Cases" })).toBeNull()
    expect(phase).not.toHaveBeenCalled()
  })

  it("uses the operational Telloya navigation for an entitled shared route and ignores an invalid product", async () => {
    nav.pathname = "/portal/payments"
    nav.search = "product=telloya"
    phase.mockResolvedValue("operational")
    const { unmount } = render(<PortalChrome hub><p>Billing</p></PortalChrome>)
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Calls" }).length).toBeGreaterThan(0))
    expect(screen.getAllByRole("link", { name: "Messages" }).some(link => link.getAttribute("href") === "/portal/messages?product=telloya")).toBe(true)
    unmount()

    nav.search = "product=nope"
    render(<PortalChrome hub><p>Billing</p></PortalChrome>)
    expect(screen.queryByRole("link", { name: "Calls" })).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account")
  })

  it("keeps Recovery navigation when the shared route names Recovery", () => {
    nav.pathname = "/portal/payments"
    nav.search = "product=recovery"
    render(<PortalChrome hub><p>Billing</p></PortalChrome>)
    expect(screen.getByRole("link", { name: "Cases" })).toHaveAttribute("href", "/portal/cases")
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages?product=recovery")
  })
})
