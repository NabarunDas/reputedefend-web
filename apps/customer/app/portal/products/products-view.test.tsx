// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { presentProducts, type ProductCard } from "@/lib/portal/products/present"
import { ProductsLoading, ProductsView } from "./products-view"

vi.mock("next/image", () => ({
  default: (props: { alt?: string; className?: string; src?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={props.alt ?? ""} className={props.className} src={props.src} />
  ),
}))

const cards: ProductCard[] = presentProducts({
  recovery: { status: "unavailable" },
  guard: { status: "unavailable" },
})

afterEach(cleanup)

function tile(name: string) {
  const heading = screen.getByRole("heading", { name })
  const article = heading.closest("article")
  if (!article) throw new Error(name)
  return article
}

describe("My Products", () => {
  it("uses one heading and does not render the legacy dashboard navigation", () => {
    render(<ProductsView products={cards} accountName="Ada Okonkwo" />)
    const headings = screen.getAllByRole("heading", { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent("My Products")
    expect(screen.getByText("Customer Portal")).toBeTruthy()
    expect(screen.getByText("Welcome, Ada Okonkwo")).toBeTruthy()
    expect(screen.getByText("Your ProfileRelaunch services in one place")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Ada Okonkwo" })).toBeEnabled()
    expect(screen.getByRole("heading", { name: "Discover more" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Status unavailable" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Your services" })).toBeNull()
    expect(screen.getByText("When a service is ready for you, it will appear here.")).toBeTruthy()
    expect(screen.queryByText("My ProfileRelaunch")).toBeNull()
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull()
    expect(document.body.textContent).not.toContain("A sign-in does not start a subscription")
    expect(screen.getByRole("heading", { level: 3, name: "Recovery & Review Support" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Relaunch Guard" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Telloya" })).toBeTruthy()
    expect(screen.getAllByText("Status temporarily unavailable").length).toBeGreaterThan(0)
    expect(screen.queryByText("Not subscribed")).toBeNull()
    expect(screen.queryByRole("link", { name: "Open dashboard" })).toBeNull()
    expect(screen.queryByText("Telloya is not open in your portal yet.")).toBeNull()
    expect(screen.getAllByRole("link", { name: "Learn more" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Email us about Telloya" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(document.body.textContent).not.toMatch(/\b(Active|Paid|Trial|Subscribed)\b/)
  })

  it("links Recovery and Guard only where a real workspace is available", () => {
    render(<ProductsView products={presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
          attentionCases: [{
            reference: "PR-26-ABCDEF",
            caseType: "PROFILE_RECOVERY",
            serviceTrack: "MANAGED",
            businessName: "Harbour Bakery",
            locationName: null,
            status: "UNDER_REVIEW",
            workStage: "EVIDENCE_COLLECTION",
            submittedAt: "2026-10-08T12:00:00.000Z",
            closedAt: null,
            attentionItems: [],
          }],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [{ businessName: "Harbour Bakery", monitoringActive: true }] },
    })} />)
    expect(screen.getByRole("heading", { name: "Your services" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Next for you" })).toBeTruthy()
    const recovery = tile("Recovery & Review Support")
    expect(recovery.querySelector("a")).toHaveAttribute("href", "/portal/recovery")
    expect(recovery.querySelector("a")).toHaveTextContent("Open dashboard")
    const guard = tile("Relaunch Guard")
    expect(guard.querySelector("a")).toHaveAttribute("href", "/portal/guard")
    expect(guard.querySelector("a")).toHaveTextContent("Open dashboard")
    expect(screen.getAllByRole("link", { name: "Open dashboard" }).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText("1 case needs your attention")).toBeTruthy()
    expect(screen.getByText(/Monitoring is recorded for 1 location\./)).toBeTruthy()
    const telloya = tile("Telloya")
    expect(telloya.querySelector('img.products-mark-telloya')).toBeTruthy()
    expect(telloya.querySelector("a")).toHaveAttribute("href", "https://telloya.com")
    expect(telloya.textContent).not.toContain("Open dashboard")
  })

  it("shows a projection status without a subscribe link or a Telloya route", () => {
    render(<ProductsView products={presentProducts({
      recovery: { status: "unavailable" },
      guard: { status: "ready", locations: [{ businessName: "Harbour Bakery", monitoringActive: true }] },
      commercial: {
        reads: { telloya: "ok", guard: "unavailable" },
        businesses: [{
          businessName: "Harbour Bakery",
          telloya: {
            status: "ready_for_provider",
            locations: [
              { locationName: "High Street", status: "active", nextStep: null },
              { locationName: "Dock", status: "ready_for_provider", nextStep: "This location is waiting for provider verification." },
            ],
          },
          guard: { status: "unavailable", locations: [] },
        }],
      },
    })} />)
    expect(screen.getByText("Partially active")).toBeTruthy()
    expect(screen.getAllByText(/Status temporarily unavailable/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Monitoring is recorded for 1 location\./)).toBeTruthy()
    expect(screen.queryByText("Not subscribed")).toBeNull()
    expect(tile("Relaunch Guard").querySelector("a")).toHaveAttribute("href", "/portal/guard")
    expect(tile("Telloya").querySelector("a")).toBeNull()
    expect(document.body.innerHTML).not.toContain("/portal/telloya")
  })

  it("offers discovery and contact actions without opening a dashboard that does not exist", () => {
    render(<ProductsView products={presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [],
      },
    })} />)
    expect(screen.getByText("When a service is ready for you, it will appear here.")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Your services" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Discover more" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Start an assessment" })).toHaveAttribute("href", "https://profilerelaunch.com/get-help")
    expect(screen.getByRole("link", { name: "Enquire about Relaunch Guard" })).toHaveAttribute("href", "https://profilerelaunch.com/get-help")
    expect(screen.getByRole("link", { name: "Email us about Telloya" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getAllByRole("link", { name: "Learn more" }).length).toBeGreaterThanOrEqual(3)
    expect(screen.queryByRole("link", { name: "Open dashboard" })).toBeNull()
    expect(screen.queryByText("Not subscribed")).toBeNull()
  })

  it("prioritises Review your offer in the action-first area", () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    render(<ProductsView products={presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [] },
      onboarding: {
        status: "ready",
        requests: [{
          product: "Telloya",
          stage: "awaiting_customer",
          statusLabel: "Offer prepared",
          waitingFor: "you",
          customerActionRequired: true,
          businessName: "ABC Plumbing",
          locations: ["Workshop"],
          completed: ["Offer recorded"],
          nextStep: "Review the offer.",
          receivedAt: "2026-11-01T09:00:00.000Z",
          updatedAt: "2026-11-01T09:30:00.000Z",
          offerRef: "VC-26-W6WUPJ",
          offerState: "eligible",
        }],
      },
    })} accountName="Alex Owner" />)
    expect(screen.getByRole("heading", { name: "Next for you" })).toBeTruthy()
    const next = screen.getByRole("heading", { name: "Next for you" }).closest("section")
    expect(next?.querySelector("a")?.getAttribute("href")).toBe("/portal/onboarding/offer/VC-26-W6WUPJ")
    expect(next?.querySelector("a")).toHaveTextContent("Review your offer")
    expect(screen.getAllByRole("link", { name: "View progress" })[0]).toHaveAttribute("href", "/portal/onboarding")
    vi.unstubAllEnvs()
  })

  it("has a loading state and comfortable touch, focus, and responsive rules", () => {
    render(<ProductsLoading />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading your products")
    expect(screen.getByRole("heading", { name: "My Products" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Account" })).toBeEnabled()
    expect(screen.queryByRole("navigation", { name: "Customer portal" })).toBeNull()
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    const hub = css.slice(css.indexOf("/* My Products."))
    expect(hub).toContain("min-height: 44px")
    expect(hub).toContain(".products-action:focus-visible")
    expect(hub).toContain("color: var(--paper)")
    expect(hub).toMatch(/@media \(min-width: 768px\)/)
    expect(hub).toMatch(/@media \(min-width: 1024px\)/)
    expect(hub).toContain("products-grid-discover")
    expect(hub).toContain("background: color-mix(in srgb, var(--lime) 24%, var(--surface))")
  })
})
