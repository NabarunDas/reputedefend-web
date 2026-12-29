// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AdminShell } from "./admin-shell"
import "@testing-library/jest-dom/vitest"

let pathname = "/"
vi.mock("next/navigation", () => ({ usePathname: () => pathname }))
vi.mock("next/link", () => ({
  default({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) {
    return <a href={href} {...props}>{children}</a>
  },
}))

afterEach(() => cleanup())

describe("admin shell", () => {
  it("keeps the login route free of workspace navigation and the admin email", () => {
    pathname = "/login"
    const { container } = render(<AdminShell><p>Sign-in card</p></AdminShell>)
    expect(screen.queryByRole("navigation", { name: "Admin workspace" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Open menu" })).toBeNull()
    expect(container.textContent).not.toContain("admin@profilerelaunch.com")
    expect(screen.getByText("Sign-in card")).toBeTruthy()
  })

  it("keeps search in the header and the workspace destinations in the sidebar", () => {
    pathname = "/"
    const { container } = render(<AdminShell><h1>Today</h1></AdminShell>)
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Sign out all devices" })).toBeNull()
    expect(screen.getAllByText("ProfileRelaunch HQ").length).toBeGreaterThan(0)
    const nav = screen.getByRole("navigation", { name: "Admin workspace" })
    expect(nav.querySelector("a[href='/search']")).toBeNull()
    const search = screen.getByRole("search")
    expect(search.tagName).toBe("FORM")
    expect(search).toHaveAttribute("action", "/search")
    expect(screen.getByRole("textbox", { name: "Search records" })).toHaveAttribute("placeholder", "Cases, clients, businesses")
    expect(screen.getByRole("link", { name: "Business overview" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("link", { name: "Business overview" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "ProfileRelaunch" })).toHaveAttribute("href", "/recovery")
    expect(screen.getByRole("link", { name: "Telloya" })).toHaveAttribute("href", "/telloya")
    expect(screen.queryByRole("link", { name: "ProfileRelaunch enquiries" })).toBeNull()
    expect(screen.getByRole("link", { name: "Business settings", hidden: true })).toHaveAttribute("href", "/settings")
    expect(screen.getByRole("link", { name: "Security and audit", hidden: true })).toHaveAttribute("href", "/security")
    expect(screen.getByRole("link", { name: "Privacy and retention", hidden: true })).toHaveAttribute("href", "/privacy")
    expect(screen.getByRole("link", { name: "Complaints", hidden: true })).toHaveAttribute("href", "/complaints")
    expect(screen.getByRole("link", { name: "Incidents", hidden: true })).toHaveAttribute("href", "/incidents")
    expect(screen.getByRole("link", { name: "Documents", hidden: true })).toHaveAttribute("href", "/documents")
    expect(screen.getByRole("link", { name: "Inbox" })).toHaveAttribute("href", "/inbox")
    expect(screen.getByRole("link", { name: "Reports" })).toHaveAttribute("href", "/reports")
    expect(container.textContent).not.toContain("admin@profilerelaunch.com")
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/administration")
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content")
    expect(container.textContent).not.toMatch(/Payments/)
  })

  it("opens and closes the mobile navigation from the button and the backdrop", () => {
    pathname = "/cases"
    render(<AdminShell><h1>Cases</h1></AdminShell>)
    const toggle = screen.getByRole("button", { name: "Open menu" })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(toggle).toHaveAttribute("aria-controls", "admin-sidebar")
    fireEvent.click(toggle)
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByRole("button", { name: "Dismiss navigation" }))
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }))
    fireEvent.click(screen.getByRole("button", { name: "Close menu" }))
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false")
  })

  it("opens an inactive disclosure without closing the drawer, and closes the drawer when a destination is chosen", () => {
    pathname = "/complaints/complaint-1"
    render(<AdminShell><h1>Complaint</h1></AdminShell>)
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }))
    expect(screen.queryByText("Administration", { selector: "summary" })).toBeNull()
    expect(screen.getByRole("link", { name: "Complaints" })).toBeVisible()
    expect(screen.getByRole("link", { name: "Complaints" })).toHaveAttribute("aria-current", "page")
    fireEvent.click(screen.getByText("Finance", { selector: "summary" }))
    expect(screen.getByText("Finance", { selector: "summary" }).closest("details")).toHaveAttribute("open")
    expect(screen.getByRole("link", { name: "Finance overview" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByRole("link", { name: "Finance overview" }))
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false")
  })

  it("keeps keyboard focus inside the open mobile drawer", () => {
    pathname = "/cases"
    const previous = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    render(<AdminShell><button type="button">Page action</button></AdminShell>)
    const sidebar = document.getElementById("admin-sidebar")
    const main = screen.getByRole("main")
    const search = screen.getByRole("textbox", { name: "Search records" })
    const pageAction = screen.getByRole("button", { name: "Page action" })
    expect(sidebar).toHaveAttribute("aria-hidden", "true")
    expect(sidebar).toHaveAttribute("inert")
    expect(main).not.toHaveAttribute("inert")

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }))
    expect(sidebar).not.toHaveAttribute("inert")
    expect(sidebar).toContainElement(document.activeElement as HTMLElement)
    expect(main).toHaveAttribute("inert")
    expect(search.closest("[inert]")).toBeTruthy()
    expect(pageAction.closest("[inert]")).toBeTruthy()
    search.focus()
    expect(sidebar).toContainElement(document.activeElement as HTMLElement)
    expect(document.activeElement).not.toBe(search)
    expect(document.activeElement).not.toBe(pageAction)

    const links = sidebar?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []
    links[links.length - 1]?.focus()
    fireEvent.keyDown(document, { key: "Tab" })
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close menu" }))
    expect(document.activeElement).not.toBe(search)
    expect(document.activeElement).not.toBe(pageAction)

    fireEvent.keyDown(document, { key: "Escape" })
    const toggle = screen.getByRole("button", { name: "Open menu" })
    expect(toggle).toHaveFocus()
    expect(sidebar).toHaveAttribute("inert")
    expect(main).not.toHaveAttribute("inert")

    fireEvent.click(toggle)
    fireEvent.click(screen.getByRole("button", { name: "Dismiss navigation" }))
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveFocus()
    expect(main).not.toHaveAttribute("inert")

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }))
    fireEvent.click(screen.getByRole("link", { name: "Active cases" }))
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("button", { name: "Open menu" })).not.toHaveFocus()
    if (previous) window.matchMedia = previous
    else delete (window as { matchMedia?: unknown }).matchMedia
  })

  it("leaves the desktop sidebar in the normal tab order", () => {
    pathname = "/cases"
    const previous = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    render(<AdminShell><button type="button">Page action</button></AdminShell>)
    const sidebar = document.getElementById("admin-sidebar")
    const search = screen.getByRole("textbox", { name: "Search records" })
    const pageAction = screen.getByRole("button", { name: "Page action" })
    expect(sidebar).not.toHaveAttribute("inert")
    expect(screen.getByRole("main")).not.toHaveAttribute("inert")
    expect(search.closest("[inert]")).toBeNull()
    search.focus()
    expect(document.activeElement).toBe(search)
    pageAction.focus()
    expect(document.activeElement).toBe(pageAction)
    fireEvent.keyDown(document, { key: "Tab" })
    expect(document.activeElement).toBe(pageAction)
    if (previous) window.matchMedia = previous
    else delete (window as { matchMedia?: unknown }).matchMedia
  })

  it("does not give search results a sidebar current page", () => {
    pathname = "/search"
    render(<AdminShell><h1>Search</h1></AdminShell>)
    expect(screen.getByRole("search")).toHaveAttribute("action", "/search")
    expect(screen.getAllByRole("link").some(link => link.getAttribute("aria-current") === "page")).toBe(false)
  })
})
