// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PortalChrome } from "./portal-chrome"
import { PortalChromeProvider } from "./portal-chrome-provider"
import type { PortalChromeDecision } from "@/lib/portal/chrome-presentation"
import type { PortalProductContext } from "@/lib/portal/product-context"
import type { TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"

const nav = vi.hoisted(() => ({ pathname: "/portal/messages", search: "" }))
const phase = vi.hoisted(() => vi.fn(async () => ({ phase: "unknown" as TelloyaNavPhase, setupReferences: [] as string[], dashboardPreview: false })))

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

function decision(input: {
  pathname: string
  product?: PortalProductContext | null
  entitled?: boolean
  resolved?: boolean
  phase?: TelloyaNavPhase
  setupReferences?: string[]
  dashboardPreview?: boolean
}): PortalChromeDecision {
  return {
    pathname: input.pathname,
    requestedProduct: input.product ?? null,
    telloyaResolved: input.resolved ?? false,
    telloyaEntitled: input.entitled ?? false,
    phase: input.phase ?? "unknown",
    setupReferences: input.setupReferences ?? [],
    dashboardPreview: input.dashboardPreview ?? false,
  }
}

function renderChrome(value: PortalChromeDecision, child: React.ReactNode, hub = true) {
  return render(
    <PortalChromeProvider decision={value}>
      <PortalChrome hub={hub} decision={value}>{child}</PortalChrome>
    </PortalChromeProvider>,
  )
}

afterEach(() => {
  cleanup()
  phase.mockReset().mockResolvedValue({ phase: "unknown", setupReferences: [], dashboardPreview: false })
})

describe("shared portal product context", () => {
  it("uses Recovery chrome on a shared URL without a product", () => {
    nav.pathname = "/portal/messages"
    nav.search = ""
    renderChrome(decision({ pathname: "/portal/messages" }), <p>Messages</p>)
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Setup Centre" })).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=recovery")
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(phase).not.toHaveBeenCalled()
  })

  it("uses Telloya setup navigation when the shared visual context is pending", () => {
    nav.pathname = "/portal/account/visual"
    nav.search = "product=telloya&state=pending"
    renderChrome(decision({ pathname: "/portal/account/visual", product: "telloya" }), <p>Account</p>, false)
    expect(screen.getAllByRole("link", { name: "Setup Centre" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
    expect(screen.queryByRole("link", { name: "Cases" })).toBeNull()
    expect(phase).not.toHaveBeenCalled()
  })

  it("paints the operational Telloya shell on the first render of an entitled shared route", () => {
    nav.pathname = "/portal/payments"
    nav.search = "product=telloya"
    const { container } = renderChrome(decision({
      pathname: "/portal/payments",
      product: "telloya",
      entitled: true,
      resolved: true,
      phase: "operational",
    }), <p>Billing</p>)
    expect(screen.getAllByRole("link", { name: "Call history" }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link", { name: "Messages" }).some(link => link.getAttribute("href") === "/portal/messages?product=telloya")).toBe(true)
    expect(container.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(container.querySelector(".portal-bar")).toBeNull()
    expect(container.querySelector(".portal-content-pending")).toBeNull()
    expect(phase).not.toHaveBeenCalled()
  })

  it("does not keep Telloya chrome when Telloya was requested and is not entitled", () => {
    nav.pathname = "/portal/messages"
    nav.search = "product=telloya"
    renderChrome(decision({
      pathname: "/portal/messages",
      product: "telloya",
      entitled: false,
      resolved: true,
    }), <p>Messages</p>)
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=recovery")
    expect(phase).not.toHaveBeenCalled()
  })

  it("ignores an invalid product query", () => {
    nav.pathname = "/portal/payments"
    nav.search = "product=nope"
    renderChrome(decision({ pathname: "/portal/payments" }), <p>Billing</p>)
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=recovery")
  })

  it("keeps Recovery navigation when the shared route names Recovery", () => {
    nav.pathname = "/portal/payments"
    nav.search = "product=recovery"
    renderChrome(decision({ pathname: "/portal/payments", product: "recovery" }), <p>Billing</p>)
    expect(screen.getAllByRole("link", { name: "My cases" }).some(link => link.getAttribute("href") === "/portal/cases")).toBe(true)
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages?product=recovery")
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()
  })

  it("keeps the Telloya sidebar mounted when moving from Usage to Messages before the next server render", async () => {
    nav.pathname = "/portal/telloya/usage"
    nav.search = ""
    const usage = decision({
      pathname: "/portal/telloya/usage",
      entitled: true,
      resolved: true,
      phase: "operational",
    })
    const { rerender } = renderChrome(usage, <p>Usage</p>)
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()

    phase.mockResolvedValue({ phase: "operational", setupReferences: [], dashboardPreview: false })
    nav.pathname = "/portal/messages"
    nav.search = "product=telloya"
    rerender(
      <PortalChromeProvider decision={usage}>
        <PortalChrome hub decision={usage}><p>Messages</p></PortalChrome>
      </PortalChromeProvider>,
    )
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("aria-current", "page")
    expect(document.querySelector(".portal-bar")).toBeNull()
    await waitFor(() => expect(phase).toHaveBeenCalledTimes(1))
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
  })

  it("keeps the previous shell until one verification when Telloya is opened without a prior grant", async () => {
    nav.pathname = "/portal/cases"
    nav.search = ""
    const cases = decision({ pathname: "/portal/cases" })
    const { rerender } = renderChrome(cases, <p>Cases</p>)
    expect(screen.getAllByRole("link", { name: "My cases" }).length).toBeGreaterThan(0)

    phase.mockResolvedValue({ phase: "operational", setupReferences: [], dashboardPreview: false })
    nav.pathname = "/portal/messages"
    nav.search = "product=telloya"
    rerender(
      <PortalChromeProvider decision={cases}>
        <PortalChrome hub decision={cases}><p>Messages</p></PortalChrome>
      </PortalChromeProvider>,
    )
    expect(screen.getAllByRole("link", { name: "My cases" }).length).toBeGreaterThan(0)
    expect(document.getElementById("recovery-sidebar")).toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Call history" }).length).toBeGreaterThan(0))
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(phase).toHaveBeenCalledTimes(1)
  })

  it("loads setup navigation when a persistent layout enters native Telloya", async () => {
    nav.pathname = "/portal/products"
    nav.search = ""
    const products = decision({ pathname: "/portal/products" })
    const { rerender } = renderChrome(products, <p>Products</p>)
    expect(document.querySelector(".telloya-sidebar")).toBeNull()
    expect(document.querySelector(".portal-bar")).toBeNull()

    phase.mockResolvedValue({ phase: "setup", setupReferences: ["VC-26-W6WUPJ"], dashboardPreview: false })
    nav.pathname = "/portal/onboarding/setup"
    rerender(
      <PortalChromeProvider decision={products}>
        <PortalChrome hub decision={products}><p>Setup</p></PortalChrome>
      </PortalChromeProvider>,
    )
    expect(document.querySelector(".telloya-sidebar")).toBeNull()
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Setup Centre" }).length).toBeGreaterThan(0))
    expect(screen.queryByRole("link", { name: "Dashboard preview" })).toBeNull()
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=telloya")
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(phase).toHaveBeenCalledTimes(1)
  })

  it("keeps the newer phase when the customer returns to the layout's original URL", async () => {
    nav.pathname = "/portal/telloya"
    nav.search = ""
    const original = decision({
      pathname: "/portal/telloya",
      entitled: true,
      resolved: true,
      phase: "operational",
    })
    const { rerender } = renderChrome(original, <p>Overview</p>)
    expect(screen.getAllByRole("link", { name: "Call history" }).length).toBeGreaterThan(0)

    phase.mockResolvedValue({ phase: "setup", setupReferences: ["VC-26-W6WUPJ"], dashboardPreview: false })
    nav.pathname = "/portal/onboarding/setup"
    rerender(
      <PortalChromeProvider decision={original}>
        <PortalChrome hub decision={original}><p>Setup</p></PortalChrome>
      </PortalChromeProvider>,
    )
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Setup Centre" }).length).toBeGreaterThan(0))

    let release: (value: { phase: TelloyaNavPhase; setupReferences: string[]; dashboardPreview: boolean }) => void = () => {}
    phase.mockReturnValue(new Promise(resolve => { release = resolve }))
    nav.pathname = "/portal/telloya"
    rerender(
      <PortalChromeProvider decision={original}>
        <PortalChrome hub decision={original}><p>Overview</p></PortalChrome>
      </PortalChromeProvider>,
    )
    expect(screen.getAllByRole("link", { name: "Setup Centre" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("link", { name: "Call history" })).toBeNull()
    expect(document.querySelector(".portal-bar")).toBeNull()
    release({ phase: "operational", setupReferences: [], dashboardPreview: false })
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Call history" }).length).toBeGreaterThan(0))
    expect(document.querySelector(".portal-bar")).toBeNull()
  })

  it("leaves Telloya when a shared URL drops the product query", () => {
    nav.pathname = "/portal/telloya"
    nav.search = ""
    const telloya = decision({
      pathname: "/portal/telloya",
      entitled: true,
      resolved: true,
      phase: "operational",
    })
    const { rerender } = renderChrome(telloya, <p>Overview</p>)
    nav.pathname = "/portal/messages"
    nav.search = ""
    rerender(
      <PortalChromeProvider decision={telloya}>
        <PortalChrome hub decision={telloya}><p>Messages</p></PortalChrome>
      </PortalChromeProvider>,
    )
    expect(document.querySelector(".telloya-sidebar")).toBeTruthy()
    expect(document.querySelector(".portal-bar")).toBeNull()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account?product=recovery")
    expect(phase).not.toHaveBeenCalled()
  })

  it("hides the portal Account panel above a Telloya proposal and keeps it on Complete", () => {
    nav.pathname = "/portal/onboarding/offer/VC-26-T49EBU"
    nav.search = "product=telloya"
    const telloya = renderChrome(decision({
      pathname: "/portal/onboarding/offer/VC-26-T49EBU",
      product: "telloya",
    }), <p>Proposal</p>)
    expect(telloya.container.querySelector(".portal-bar")).toBeNull()
    expect(telloya.container.querySelector(".is-offer-proposal")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Switch product" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()

    cleanup()
    nav.search = ""
    const untaggedTelloya = renderChrome(decision({
      pathname: "/portal/onboarding/offer/VC-26-T49EBU",
      product: "telloya",
    }), <p>Email proposal</p>)
    expect(untaggedTelloya.container.querySelector(".portal-bar")).toBeNull()
    expect(untaggedTelloya.container.querySelector(".is-offer-proposal")).toBeTruthy()

    cleanup()
    const complete = renderChrome(decision({
      pathname: "/portal/onboarding/offer/VC-26-T49EBU",
    }), <p>Complete proposal</p>)
    expect(complete.container.querySelector(".portal-bar")).toBeTruthy()
    expect(complete.container.querySelector(".is-offer-proposal")).toBeTruthy()
  })

  it("hides the portal Account panel on the Telloya journey and keeps it on Complete progress", () => {
    nav.pathname = "/portal/onboarding"
    nav.search = "product=telloya"
    const telloya = renderChrome(decision({
      pathname: "/portal/onboarding",
      product: "telloya",
    }), <p>Journey</p>)
    expect(telloya.container.querySelector(".portal-bar")).toBeNull()
    expect(telloya.container.querySelector(".is-journey-progress")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Switch product" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()

    cleanup()
    nav.search = ""
    const complete = renderChrome(decision({
      pathname: "/portal/onboarding",
    }), <p>Complete journey</p>)
    expect(complete.container.querySelector(".portal-bar")).toBeTruthy()
    expect(complete.container.querySelector(".is-journey-progress")).toBeTruthy()
  })

  it("paints Recovery application chrome on the recovery visual fixture without the hub flag", () => {
    nav.pathname = "/portal/recovery/visual"
    nav.search = "state=agreement"
    const { container } = renderChrome(decision({ pathname: "/portal/recovery/visual" }), <p>Dashboard</p>, false)
    expect(container.querySelector(".telloya-app")).toBeTruthy()
    expect(container.querySelector("#recovery-sidebar")).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "Dashboard" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "My Products" })).toHaveAttribute("href", "/portal/products")
    expect(container.querySelector(".portal-bar")).toBeNull()
  })

  it("paints Recovery application chrome on the payments visual fixture for product=recovery", () => {
    nav.pathname = "/portal/payments/visual"
    nav.search = "product=recovery&state=recovery"
    const { container } = renderChrome(
      decision({ pathname: "/portal/payments/visual", product: "recovery" }),
      <p>Payments</p>,
      false,
    )
    expect(container.querySelector(".telloya-app")).toBeTruthy()
    expect(container.querySelector("#recovery-sidebar")).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "Payments" })[0]).toHaveAttribute("href", "/portal/payments?product=recovery")
    expect(container.querySelector(".portal-bar")).toBeNull()
  })
})
