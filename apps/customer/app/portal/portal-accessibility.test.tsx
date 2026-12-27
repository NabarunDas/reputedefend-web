// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import PortalLayout from "./layout"
import { PortalHome, PortalUnavailable } from "./portal-home"
import { CasesUnavailable, CasesView } from "./cases/cases-view"
import { DocumentsUnavailable, DocumentsView } from "./documents/documents-view"
import { CaseDocumentsUnavailable } from "./cases/[reference]/documents/case-documents"
import { CaseUnavailable } from "./cases/[reference]/case-workspace"
import { ServiceUnavailable } from "./cases/[reference]/service/service-view"
import { PaymentsUnavailable, PaymentsView } from "./payments/payments-view"
import { PermissionsUnavailable, PermissionsView } from "./permissions/permissions-view"
import { GuardUnavailable, GuardView } from "./guard/guard-view"
import { MessagesUnavailable, MessagesView } from "./messages/messages-view"
import { AccountUnavailable, AccountView } from "./account/account-view"
import { LoginClient } from "../login/login-client"
import { ProductsLoading, ProductsView } from "./products/products-view"
import { presentProducts } from "@/lib/portal/products/present"
import { CustomerHeader } from "@/components/customer-header"

const nav = vi.hoisted(() => ({ pathname: "/portal" }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("next/image", () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // Test double only. The app uses next/image.
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} className={className} />
  ),
}))

afterEach(() => {
  cleanup()
  nav.pathname = "/portal"
  vi.unstubAllEnvs()
})

function oneHeading(name: string | RegExp) {
  const headings = screen.getAllByRole("heading", { level: 1 })
  expect(headings).toHaveLength(1)
  expect(headings[0].textContent).toMatch(name)
  expect(document.querySelector("[tabindex='1'], [tabindex='2']")).toBeNull()
  for (const control of document.querySelectorAll("a, button, input, select, textarea")) {
    expect((control.getAttribute("aria-label") || control.textContent || (control as HTMLInputElement).labels?.length || control.id).toString().trim().length).toBeGreaterThan(0)
  }
}

describe("assembled portal accessibility", () => {
  it("gives login one heading, a labelled email field, and an alert on failure", async () => {
    render(<LoginClient />)
    oneHeading("Welcome back.")
    expect(screen.getByLabelText("Email address")).toBeTruthy()
    fireEvent.submit(screen.getByRole("button", { name: "Send sign-in code" }).closest("form")!)
    expect(screen.getByRole("alert").textContent).toMatch(/email/i)
    expect(screen.getByRole("button", { name: "Send sign-in code" })).toBeEnabled()
  })

  it("marks the current portal destination and gives each surface one heading", async () => {
    async function check(pathname: string, heading: string, view: React.ReactElement) {
      nav.pathname = pathname
      const { unmount } = render(await PortalLayout({ children: view }))
      oneHeading(heading)
      const current = screen.getByRole("navigation", { name: "Customer portal" }).querySelector("[aria-current='page']")
      expect(current).toBeTruthy()
      expect(current?.getAttribute("href")).toBeTruthy()
      expect(document.querySelector("h1")).toBeTruthy()
      unmount()
    }
    const emptyDashboard = { summary: { activeCases: 0, attentionCases: 0, previousCases: 0 }, attentionCases: [], recentCases: [] }
    await check("/portal", "Welcome back", <PortalHome dashboard={emptyDashboard} />)
    await check("/portal", "We couldn't load your customer space", <PortalUnavailable />)
    await check("/portal/cases", "Cases", <CasesView view="active" page={{ cases: [], nextCursor: null }} />)
    await check("/portal/cases", "Cases", <CasesUnavailable />)
    await check("/portal/documents", "Documents", <DocumentsView documents={{ needs: [], submissions: [], documents: [] }} />)
    await check("/portal/documents", "We couldn't load your documents", <DocumentsUnavailable />)
    await check("/portal/cases/PR-26-AAAAAA", "We couldn't load this case", <CaseUnavailable />)
    await check("/portal/cases/PR-26-AAAAAA/documents", "We couldn't load documents for this case", <CaseDocumentsUnavailable />)
    await check("/portal/cases/PR-26-AAAAAA/service", "We couldn't load service details", <ServiceUnavailable />)
    await check("/portal/payments", "Payments", <PaymentsView cases={[]} focused={false} />)
    await check("/portal/payments", "We couldn't load payments", <PaymentsUnavailable />)
    await check("/portal/guard", "Relaunch Guard", <GuardView locations={[]} focused={false} />)
    await check("/portal/guard", "We couldn't load Relaunch Guard", <GuardUnavailable />)
    await check("/portal/messages", "Messages", <MessagesView portalContext={"a".repeat(32)} page={{ threads: [], complete: true, nextCursor: null }} earlier={false} />)
    await check("/portal/messages", "Messages", <MessagesUnavailable />)
    await check("/portal/account", "Account", <AccountView account={{ name: "Alex Customer", email: `${"a".repeat(80)}@example.com`, phone: null, emailVerified: true, phoneVerified: false }} />)
    await check("/portal/account", "Account", <AccountUnavailable />)
  })

  it("keeps one My Products heading and hides workspace navigation on the launcher", async () => {
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    nav.pathname = "/portal/products"
    render(<>
      <CustomerHeader />
      {await PortalLayout({ children: <ProductsView products={presentProducts({
        recovery: { status: "unavailable" },
        guard: { status: "unavailable" },
      })} /> })}
    </>)
    oneHeading("My Products")
    expect(screen.queryByRole("navigation", { name: "Customer portal" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Cases" })).toBeNull()
    expect(screen.queryByText("My ProfileRelaunch")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/portal/account")
    expect(screen.queryByText("Ada Okonkwo")).toBeNull()
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled()
    cleanup()
    nav.pathname = "/portal/products"
    render(await PortalLayout({ children: <ProductsLoading />}))
    oneHeading("My Products")
    expect(screen.queryByRole("navigation", { name: "Customer portal" })).toBeNull()
    vi.unstubAllEnvs()
  })

  it("marks the current workspace when the hub is open", async () => {
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    nav.pathname = "/portal/recovery"
    const recovery = render(await PortalLayout({ children: <PortalHome dashboard={{ summary: { activeCases: 0, attentionCases: 0, previousCases: 0 }, attentionCases: [], recentCases: [] }} context="Recovery & Review Support / Dashboard" />}))
    const dashboards = screen.getAllByRole("link", { name: "Dashboard" })
    expect(dashboards.some(link => link.getAttribute("href") === "/portal/recovery")).toBe(true)
    expect(dashboards.some(link => link.getAttribute("aria-current") === "page")).toBe(true)
    expect(screen.queryByRole("link", { name: "Back to My Products" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Relaunch Guard" })).toBeNull()
    expect(screen.getByText("Recovery & Review Support / Dashboard")).toBeTruthy()
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(screen.getByRole("navigation", { name: "Recovery workspace" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "My Products" })).toHaveAttribute("href", "/portal/products")
    recovery.unmount()
    nav.pathname = "/portal/guard"
    const guard = render(await PortalLayout({ children: <GuardView locations={[]} focused={false} />}))
    expect(screen.getByRole("navigation", { name: "Relaunch Guard workspace" })).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "Dashboard" }).some(link =>
      link.getAttribute("href") === "/portal/guard" && link.getAttribute("aria-current") === "page",
    )).toBe(true)
    expect(screen.queryByRole("link", { name: "Cases" })).toBeNull()
    guard.unmount()
    nav.pathname = "/portal/account"
    render(await PortalLayout({ children: <AccountView account={{ name: "Alex Customer", email: "alex@example.com", phone: null, emailVerified: true, phoneVerified: false }} />}))
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("navigation", { name: "Customer portal" })).toBeTruthy()
    expect(screen.queryByRole("navigation", { name: "Recovery workspace" })).toBeNull()
    expect(screen.getByRole("link", { name: "My Products" })).toHaveAttribute("href", "/portal/products")
    expect(screen.queryByRole("link", { name: "Back to My Products" })).toBeNull()
    vi.unstubAllEnvs()
  })

  it("keeps the Telloya account heading labelled at a compact layout", async () => {
    nav.pathname = "/portal/account"
    render(await PortalLayout({
      children: <AccountView account={{ name: "Alex Customer", email: "alex@example.com", phone: null, emailVerified: true, phoneVerified: false }} product="telloya" />,
    }))
    oneHeading("Account")
    expect(screen.getByText("These are the contact details on your Telloya account.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toBeTruthy()
    expect(document.querySelector("[tabindex='1'], [tabindex='2']")).toBeNull()
  })

  it("gives Permissions one labelled heading and named controls", () => {
    nav.pathname = "/portal/permissions"
    const { unmount } = render(<PermissionsView page={{ cases: [], nextCursor: null }} />)
    oneHeading("Permissions")
    unmount()
    render(<PermissionsUnavailable />)
    oneHeading("We couldn't load your permissions")
  })
})
