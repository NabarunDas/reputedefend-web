// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PortalAccountMenu } from "./portal-account-menu"

const nav = vi.hoisted(() => ({ pathname: "/portal/onboarding/setup" }))
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/app/portal/portal-chrome-provider", () => ({
  usePortalChromeMemory: () => ({ pathname: "", requestedProduct: null }),
}))

afterEach(() => {
  cleanup()
  nav.pathname = "/portal/onboarding/setup"
})

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn())
})

function openMenu(focus: "first" | "last" = "first") {
  const trigger = screen.getByRole("button", { name: "Account menu for Ada" })
  fireEvent.keyDown(trigger, { key: focus === "last" ? "ArrowUp" : "Enter" })
  return trigger
}

describe("PortalAccountMenu", () => {
  it("opens on Enter and focuses the first enabled item", () => {
    render(<PortalAccountMenu accountName="Ada" />)
    const trigger = openMenu()
    expect(screen.getByRole("menu", { name: "Account" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveFocus()
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("menuitem", { name: "Help" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeTruthy()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it("opens on ArrowUp and focuses the last enabled item", () => {
    render(<PortalAccountMenu accountName="Ada" />)
    openMenu("last")
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it("cycles Account, Help and Sign out with arrows, Home and End", () => {
    render(<PortalAccountMenu accountName="Ada" />)
    openMenu()
    fireEvent.keyDown(document, { key: "ArrowDown" })
    expect(screen.getByRole("menuitem", { name: "Help" })).toHaveFocus()
    fireEvent.keyDown(document, { key: "ArrowDown" })
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus()
    fireEvent.keyDown(document, { key: "ArrowDown" })
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveFocus()
    fireEvent.keyDown(document, { key: "End" })
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus()
    fireEvent.keyDown(document, { key: "Home" })
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveFocus()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it("restores the trigger on Escape", () => {
    render(<PortalAccountMenu accountName="Ada" />)
    const trigger = openMenu()
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it("moves Tab and Shift+Tab to the next and previous controls, not BODY", () => {
    render(
      <>
        <a href="/portal">Skip</a>
        <PortalAccountMenu accountName="Ada" />
        <a href="/portal/onboarding/setup">Setup Centre</a>
      </>,
    )
    openMenu()
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveFocus()
    fireEvent.keyDown(document, { key: "Tab" })
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull()
    expect(screen.getByRole("link", { name: "Setup Centre" })).toHaveFocus()
    expect(document.body).not.toHaveFocus()
    expect(screen.getByRole("button", { name: "Account menu for Ada" })).not.toHaveFocus()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()

    openMenu()
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true })
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull()
    expect(screen.getByRole("link", { name: "Skip" })).toHaveFocus()
    expect(document.body).not.toHaveFocus()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it("closes on outside click without stealing destination focus", () => {
    render(
      <>
        <PortalAccountMenu accountName="Ada" />
        <button type="button">Outside</button>
      </>,
    )
    openMenu()
    const outside = screen.getByRole("button", { name: "Outside" })
    outside.focus()
    fireEvent.pointerDown(outside)
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull()
    expect(outside).toHaveFocus()
  })

  it("closes when the route changes without moving focus to the trigger", () => {
    const view = render(<PortalAccountMenu accountName="Ada" />)
    const trigger = openMenu()
    expect(screen.getByRole("menu", { name: "Account" })).toBeTruthy()
    nav.pathname = "/portal/account"
    view.rerender(<PortalAccountMenu accountName="Ada" />)
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull()
    expect(trigger).not.toHaveFocus()
  })
})
