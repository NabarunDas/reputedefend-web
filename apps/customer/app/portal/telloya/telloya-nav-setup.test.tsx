// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { TelloyaNav, TelloyaPhaseProvider, TelloyaTabBar } from "./telloya-nav"

const nav = vi.hoisted(() => ({ pathname: "/portal/onboarding/setup", search: "" }))

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}))

afterEach(() => {
  cleanup()
  nav.search = ""
})

describe("Telloya setup navigation", () => {
  it("links telephone connection to the entitled subscription instead of reloading Setup Centre", () => {
    nav.pathname = "/portal/onboarding/setup"
    render(
      <TelloyaPhaseProvider initial={{ phase: "setup", setupReferences: ["VC-26-W6WUPJ"], dashboardPreview: false }}>
        <TelloyaNav />
      </TelloyaPhaseProvider>,
    )
    const link = screen.getByRole("link", { name: "Telephone connection" })
    expect(link).toHaveAttribute("href", "/portal/onboarding/setup/VC-26-W6WUPJ/connection")
    expect(screen.getByRole("link", { name: "Setup Centre" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.queryByRole("link", { name: "Dashboard preview" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
  })

  it("places Dashboard preview above Setup Centre for the named review and keeps it in the mobile bar", () => {
    nav.pathname = "/portal/onboarding/setup"
    render(
      <TelloyaPhaseProvider initial={{ phase: "setup", setupReferences: ["VC-26-W6WUPJ"], dashboardPreview: true }}>
        <>
          <TelloyaNav />
          <TelloyaTabBar onMore={() => undefined} />
        </>
      </TelloyaPhaseProvider>,
    )
    const preview = screen.getAllByRole("link", { name: "Dashboard preview" })
    expect(preview[0]).toHaveAttribute("href", "/portal/telloya")
    const items = screen.getAllByRole("link").map(link => link.textContent)
    const sidebarPreview = items.indexOf("Dashboard preview")
    const setup = items.indexOf("Setup Centre")
    expect(sidebarPreview).toBeGreaterThanOrEqual(0)
    expect(sidebarPreview).toBeLessThan(setup)
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Enquiries" })).toBeNull()
  })

  it("keeps Dashboard and Call history after suspension", () => {
    nav.pathname = "/portal/telloya/calls"
    render(
      <TelloyaPhaseProvider initial={{ phase: "history", setupReferences: [], dashboardPreview: false }}>
        <TelloyaNav />
      </TelloyaPhaseProvider>,
    )
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByRole("link", { name: "Call history" })).toHaveAttribute("href", "/portal/telloya/calls")
    expect(screen.getByRole("link", { name: "Enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
    expect(screen.queryByRole("link", { name: "Setup Centre" })).toBeNull()
  })

  it("uses Dashboard and Call history for an active customer and ignores a stale preview flag", () => {
    nav.pathname = "/portal/telloya"
    render(
      <TelloyaPhaseProvider initial={{ phase: "operational", setupReferences: [], dashboardPreview: true }}>
        <TelloyaNav />
      </TelloyaPhaseProvider>,
    )
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByRole("link", { name: "Call history" })).toHaveAttribute("href", "/portal/telloya/calls")
    expect(screen.getByRole("link", { name: "Enquiries" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "My receptionist" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Dashboard preview" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Setup Centre" })).toBeNull()
  })

  it("shows the preview on the local review fixture without a server flag", () => {
    nav.pathname = "/portal/telloya/visual"
    nav.search = "state=review"
    render(
      <TelloyaPhaseProvider initial={{ phase: "unknown", setupReferences: [], dashboardPreview: false }}>
        <TelloyaNav />
      </TelloyaPhaseProvider>,
    )
    expect(screen.getByRole("link", { name: "Dashboard preview" })).toHaveAttribute("href", "/portal/telloya/visual?state=review")
    expect(screen.getByRole("link", { name: "Setup Centre" })).toHaveAttribute("href", "/portal/onboarding/setup/visual?state=review")
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
  })
})
