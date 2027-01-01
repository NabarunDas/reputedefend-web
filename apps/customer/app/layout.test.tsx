// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { customerHeaderLogoSizes } from "@/lib/brand"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"

const nav = vi.hoisted(() => ({ pathname: "/", search: "" }))
const headerPath = vi.hoisted(() => ({ value: "" }))

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "--font-body" }),
  Manrope: () => ({ variable: "--font-display" }),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => name === "x-customer-pathname" ? headerPath.value : null }),
  cookies: async () => ({ get: () => undefined }),
}))

vi.mock("next/image", () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // Test double only. The app uses next/image.
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} className={className} />
  ),
}))

import { CustomerFooter } from "@/components/customer-footer"
import { CustomerHeader } from "@/components/customer-header"
import { PortalChromeProvider } from "@/app/portal/portal-chrome-provider"
import RootLayout, { metadata } from "./layout"

afterEach(() => {
  cleanup()
  nav.pathname = "/"
  nav.search = ""
  headerPath.value = ""
})

describe("customer layout", () => {
  it("uses the approved logo, essential footer links, and no tracking", async () => {
    const { container } = render(await RootLayout({ children: <p>Secure page</p> }))
    const homes = screen.getAllByRole("link", { name: "ProfileRelaunch home" })
    const home = homes.find(link => link.getAttribute("href") === "https://profilerelaunch.com")
    expect(home).toBeTruthy()
    expect(home).not.toHaveAttribute("target")
    expect(home?.querySelector("img")).toHaveAttribute("src", "/brand/profile-relaunch-logo.png")
    const back = screen.getByRole("link", { name: "Back to ProfileRelaunch" })
    expect(back).toHaveAttribute("href", "https://profilerelaunch.com")
    expect(back).not.toHaveAttribute("target")

    const footer = screen.getByRole("navigation", { name: "ProfileRelaunch" })
    expect([...footer.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual([
      "https://profilerelaunch.com/",
      "https://profilerelaunch.com/contact",
      "https://profilerelaunch.com/privacy",
      "https://profilerelaunch.com/terms",
    ])
    expect(document.body.textContent).toContain("Restore visibility. Protect your reputation.")
    expect(document.body.textContent).toMatch(/© \d{4} ProfileRelaunch\./)
    expect(document.body.textContent).toContain("ProfileRelaunch is independent of Google.")
    expect(document.querySelector(".customer-footer img")).toHaveAttribute("src", "/brand/profile-relaunch-logo-light.png")
    expect(container.textContent).not.toMatch(/Cookie Settings|Get Help|Admin/)
    expect(container.innerHTML).not.toMatch(/googletagmanager|google-analytics|gtag\(|GTM-/)
    expect(container.querySelector("script")).toBeNull()
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main-content")
    expect(container.querySelector("main")).toHaveClass("customer-main")
    expect(container.querySelector("main")).toHaveAttribute("tabindex", "-1")
    expect(container.querySelector("header.brand")).toBeNull()
  })

  it("replaces the marketing return link with the account menu on portal pages only", async () => {
    nav.pathname = "/portal"
    headerPath.value = "/portal"
    render(await RootLayout({ children: <p>Portal</p> }))
    expect(screen.queryByRole("link", { name: "Back to ProfileRelaunch" })).toBeNull()
    expect(screen.getByRole("button", { name: "Account menu" })).toBeEnabled()
    expect(screen.getAllByRole("link", { name: "ProfileRelaunch home" }).some(link => link.getAttribute("href") === "https://profilerelaunch.com")).toBe(true)
    cleanup()

    nav.pathname = "/portal/documents"
    render(<CustomerHeader accountName="Aarshav Das" />)
    expect(screen.getByRole("button", { name: "Account menu for Aarshav Das" })).toBeEnabled()
    expect(screen.queryByText("Harbour Bakery")).toBeNull()
    expect(screen.queryByText("Customer Portal")).toBeNull()
    cleanup()

    nav.pathname = "/"
    const { container } = render(<CustomerHeader accountName="Aarshav Das" />)
    expect(screen.getByRole("link", { name: "Back to ProfileRelaunch" })).toBeTruthy()
    expect(container.textContent).not.toContain("Aarshav Das")
    expect(container.textContent).not.toContain("My account")
    expect(container.textContent).not.toContain("Customer Portal")
    expect(screen.queryByRole("button", { name: /Account menu/ })).toBeNull()
  })

  it("keeps the customer app out of search indexes and off marketing metadata", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false, noarchive: true })
    expect(metadata.referrer).toBe("no-referrer")
    expect(metadata.title).toEqual({ default: "ProfileRelaunch", template: "%s | ProfileRelaunch" })
    expect(metadata.openGraph).toBeUndefined()
    expect(JSON.stringify(metadata.icons)).toContain("/icon.png")
    expect(JSON.stringify(metadata.icons)).toContain("/apple-icon.png")
    const source = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8")
    expect(source).toContain('from "next/font/google"')
    expect(source).toContain("Inter")
    expect(source).toContain("Manrope")
    expect(source).toContain('variable: "--font-body"')
    expect(source).toContain('variable: "--font-display"')
    expect(source).toContain("bodyFont.variable")
    expect(source).toContain("displayFont.variable")
    expect(source).not.toMatch(/analytics|googletagmanager|gtag|openGraph/i)
  })

  it("optimises both logos in the browser and leaves remote images unconfigured", () => {
    const header = readFileSync(join(process.cwd(), "components/customer-header.tsx"), "utf8")
    const footer = readFileSync(join(process.cwd(), "components/customer-footer.tsx"), "utf8")
    const config = readFileSync(join(process.cwd(), "next.config.mjs"), "utf8")
    expect(header).not.toContain("unoptimized")
    expect(footer).not.toContain("unoptimized")
    expect(header).toContain("customerHeaderLogoSizes")
    expect(header).not.toContain("160px")
    expect(customerHeaderLogoSizes).toBe("(max-width: 377px) 136px, (max-width: 577px) 36vw, 208px")
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    expect(css).toMatch(/\.customer-header \.customer-logo \{[^}]*width:\s*clamp\(136px,\s*36vw,\s*208px\)/)
    expect(footer).toContain('sizes="180px"')
    expect(header).toContain("width={logoSize.width}")
    expect(header).toContain("height={logoSize.height}")
    expect(footer).toContain("width={logoSize.width}")
    expect(footer).toContain("height={logoSize.height}")
    expect(config).not.toMatch(/remotePatterns|images\.domains/)
  })

  it("uses compact Telloya app chrome on Telloya workspace paths", () => {
    nav.pathname = "/portal/telloya"
    const { container: headerContainer } = render(<CustomerHeader />)
    expect(headerContainer.querySelector("header")).toHaveClass("is-telloya-app")
    expect(screen.getByRole("link", { name: "Telloya home" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByRole("link", { name: "Telloya home" }).querySelector("img")).toHaveAttribute(
      "src",
      "/brand/telloya-connected-t-lockup.webp",
    )
    expect(screen.getByRole("button", { name: "Switch product" })).toBeEnabled()
    cleanup()

    render(<CustomerFooter />)
    expect(document.querySelector(".customer-footer")).toHaveClass("is-portal-compact")
    expect(screen.getByRole("navigation", { name: "Legal" })).toBeTruthy()
    expect(screen.queryByText("Restore visibility. Protect your reputation.")).toBeNull()
    expect(document.body.textContent).toMatch(/© \d{4} ProfileRelaunch\. Independent of Google\./)
  })

  it("uses Telloya chrome for an entitled shared page and keeps a query from granting it", () => {
    nav.pathname = "/portal/messages"
    nav.search = "product=telloya"
    render(
      <PortalChromeProvider decision={{
        pathname: "/portal/messages",
        requestedProduct: "telloya",
        telloyaResolved: true,
        telloyaEntitled: true,
        phase: "operational",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/messages" initialProduct="telloya" initialEntitled />
        <CustomerFooter initialPathname="/portal/messages" initialProduct="telloya" initialEntitled />
      </PortalChromeProvider>,
    )
    expect(document.querySelector("header")).toHaveClass("is-telloya-app")
    expect(document.querySelector(".customer-footer")).toHaveClass("is-portal-compact")
    expect(screen.queryByText("Restore visibility. Protect your reputation.")).toBeNull()
    cleanup()

    nav.pathname = "/portal/account"
    render(
      <>
        <CustomerHeader initialPathname="/portal/account" initialProduct="telloya" initialEntitled={false} />
        <CustomerFooter initialPathname="/portal/account" initialProduct="telloya" initialEntitled={false} />
      </>,
    )
    expect(document.querySelector("header")).not.toHaveClass("is-telloya-app")
    expect(document.querySelector("header")).toBeTruthy()
    expect(document.querySelector("header a.customer-logo-link")).toHaveAttribute("href", "https://profilerelaunch.com")
    expect(document.querySelector(".customer-footer")).not.toHaveClass("is-portal-compact")
    expect(screen.getByText("Restore visibility. Protect your reputation.")).toBeTruthy()
  })

  it("keeps Telloya on the header Account link and a denial or a removed query clears it", () => {
    nav.pathname = "/portal/telloya"
    nav.search = ""
    render(
      <PortalChromeProvider decision={{
        pathname: "/portal/telloya",
        requestedProduct: null,
        telloyaResolved: true,
        telloyaEntitled: true,
        phase: "operational",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/telloya" initialEntitled />
      </PortalChromeProvider>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
    cleanup()

    nav.pathname = "/portal/messages"
    nav.search = "product=telloya"
    render(
      <PortalChromeProvider decision={{
        pathname: "/portal/messages",
        requestedProduct: "telloya",
        telloyaResolved: true,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/messages" initialProduct="telloya" initialEntitled />
        <CustomerFooter initialPathname="/portal/messages" initialProduct="telloya" initialEntitled />
      </PortalChromeProvider>,
    )
    expect(document.querySelector("header")).not.toHaveClass("is-telloya-app")
    expect(document.querySelector(".customer-footer")).not.toHaveClass("is-portal-compact")
    cleanup()

    nav.search = ""
    render(
      <PortalChromeProvider decision={{
        pathname: "/portal/telloya",
        requestedProduct: null,
        telloyaResolved: true,
        telloyaEntitled: true,
        phase: "operational",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/messages" initialProduct="telloya" initialEntitled />
      </PortalChromeProvider>,
    )
    expect(document.querySelector("header")).not.toHaveClass("is-telloya-app")
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/portal/account")
  })

  it("uses Recovery application chrome on the recovery visual fixture", () => {
    nav.pathname = "/portal/recovery/visual"
    nav.search = "state=agreement"
    const { container } = render(
      <PortalChromeProvider decision={{
        pathname: "/portal/recovery/visual",
        requestedProduct: null,
        telloyaResolved: false,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/recovery/visual" />
      </PortalChromeProvider>,
    )
    expect(container.querySelector("header")).toHaveClass("is-recovery-app")
    expect(screen.getByRole("link", { name: "ProfileRelaunch home" })).toHaveAttribute("href", "/portal/recovery")
    expect(screen.getByRole("button", { name: "Switch product" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Switch product" }))
    expect(screen.getByRole("menuitem", { name: "Telloya" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByRole("menuitem", { name: "Recovery & Review Support" })).toHaveAttribute("href", "/portal/recovery")
    expect(screen.getByRole("menuitem", { name: "My Products" })).toHaveAttribute("href", "/portal/products")
  })

  it("keeps one compact branded header with Account and Sign out on the Telloya journey", () => {
    nav.pathname = "/portal/onboarding"
    const { container } = render(
      <PortalChromeProvider decision={{
        pathname: "/portal/onboarding",
        requestedProduct: null,
        telloyaResolved: false,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/onboarding" />
      </PortalChromeProvider>,
    )
    expect(container.querySelector("header.customer-header")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Account menu" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" }).getAttribute("href")).toMatch(/^\/portal\/account/)
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeEnabled()
  })

  it("keeps one compact branded header with Account and Sign out on a commercial proposal", () => {
    nav.pathname = "/portal/onboarding/offer/VC-26-T49EBU"
    const { container } = render(
      <PortalChromeProvider decision={{
        pathname: "/portal/onboarding/offer/VC-26-T49EBU",
        requestedProduct: null,
        telloyaResolved: false,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader initialPathname="/portal/onboarding/offer/VC-26-T49EBU" />
      </PortalChromeProvider>,
    )
    expect(container.querySelector("header.customer-header")).toBeTruthy()
    expect(container.querySelector("header")).not.toHaveClass("is-telloya-app")
    expect(screen.getByRole("button", { name: "Account menu" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/portal/account")
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeEnabled()
  })

  it("keeps Telloya chrome on an email proposal without a product query", () => {
    nav.pathname = "/portal/onboarding/offer/VC-26-T49EBU"
    nav.search = ""
    const { container } = render(
      <PortalChromeProvider decision={{
        pathname: "/portal/onboarding/offer/VC-26-T49EBU",
        requestedProduct: "telloya",
        telloyaResolved: false,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      }}>
        <CustomerHeader
          initialPathname="/portal/onboarding/offer/VC-26-T49EBU"
          initialProduct="telloya"
        />
        <CustomerFooter
          initialPathname="/portal/onboarding/offer/VC-26-T49EBU"
          initialProduct="telloya"
        />
      </PortalChromeProvider>,
    )
    expect(container.querySelector("header")).toHaveClass("is-telloya-app")
    expect(screen.getByRole("link", { name: "Telloya home" })).toBeTruthy()
    expect(document.querySelector(".customer-footer")).toHaveClass("is-portal-compact")
    expect(document.body.textContent).toMatch(/© \d{4} ProfileRelaunch\. Independent of Google\./)
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }))
    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
  })

  it("hides the marketing header and uses a compact footer on login routes", () => {
    nav.pathname = "/login"
    headerPath.value = "/login"
    const { container } = render(<CustomerHeader initialPathname="/login" />)
    expect(container.querySelector("header")).toBeNull()
    cleanup()

    render(<CustomerFooter initialPathname="/login" />)
    expect(document.querySelector(".customer-footer")).toHaveClass("is-login-compact")
    expect(screen.getByRole("navigation", { name: "Legal" })).toBeTruthy()
    expect([...screen.getByRole("navigation", { name: "Legal" }).querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual([
      "https://profilerelaunch.com/privacy",
      "https://profilerelaunch.com/terms",
    ])
    expect(screen.queryByText("Restore visibility. Protect your reputation.")).toBeNull()
    expect(document.querySelector(".customer-footer img")).toBeNull()
  })
})
