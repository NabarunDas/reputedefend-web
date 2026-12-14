/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { telloyaOverviewFixture } from "@/lib/portal/telloya/fixtures"
import { paidTestSubscriptionMayReview } from "@/lib/portal/telloya/dev-review"

vi.mock("next/image", () => ({
  default: (props: { alt?: string; src: string }) => <img alt={props.alt ?? ""} src={props.src} />,
}))

vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`)
  },
  usePathname: () => "/portal/telloya",
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/lib/portal/config", () => ({
  portalAvailable: () => true,
}))

vi.mock("@/lib/portal/session", () => ({
  getPortalSession: async () => ({ customerId: "customer" }),
}))

const loadTelloyaOverview = vi.fn()
const loadTelloyaCalls = vi.fn()
const loadTelloyaUsage = vi.fn()
vi.mock("@/lib/portal/telloya/load", () => ({
  loadTelloyaOverview: (...args: unknown[]) => loadTelloyaOverview(...args),
  loadTelloyaCalls: (...args: unknown[]) => loadTelloyaCalls(...args),
  loadTelloyaUsage: (...args: unknown[]) => loadTelloyaUsage(...args),
}))

const NAMED = "VC-26-W6WUPJ"
const subscription = {
  reference: NAMED,
  financialStatus: "verified" as const,
  operationalStatus: "awaiting_verification" as const,
}

vi.mock("@/lib/portal/telloya/dev-review-load", () => ({
  loadDevWorkspaceReview: async () => {
    const { paidTestSubscriptionMayReview: mayReview, devWorkspaceReviewOverview: overviewFor } = await import("@/lib/portal/telloya/dev-review")
    if (!mayReview(subscription)) return null
    return {
      overview: overviewFor({
        businessName: "ABC Plumbing",
        planLabel: "Basic plan",
        asOf: "2026-12-14T09:00:00.000Z",
      }),
      summaries: [{
        locationId: "a033a000-0000-4000-8000-000000000024",
        summary: "Controlled test. The caller asked about a leak.",
        label: "controlled_test" as const,
        callerName: "Jamie",
        serviceRequested: "Leaking pipe",
      }],
    }
  },
}))

import TelloyaOverviewPage from "./page"

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  loadTelloyaOverview.mockReset()
  loadTelloyaCalls.mockReset()
  loadTelloyaUsage.mockReset()
  subscription.reference = NAMED
  subscription.financialStatus = "verified"
  subscription.operationalStatus = "awaiting_verification"
})

function enableWorkspace() {
  vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
  vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
}

function enableReview() {
  enableWorkspace()
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("NODE_ENV", "production")
  vi.stubEnv("CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW", "true")
  vi.stubEnv("CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE", NAMED)
}

function pendingOverview() {
  return {
    status: "ready" as const,
    data: {
      ...telloyaOverviewFixture("pending"),
      status: "pending" as const,
      statusLabel: "Pending",
    },
  }
}

describe("Telloya overview route", () => {
  it("shows the DEV review for a pending authorized workspace when the named paid subscription is eligible", async () => {
    enableReview()
    loadTelloyaOverview.mockResolvedValue(pendingOverview())
    loadTelloyaCalls.mockResolvedValue({ status: "ready", data: { items: [], total: 0, limit: 3, offset: 0, hasMore: false } })
    render(await TelloyaOverviewPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText("DEV review · not active")).toBeTruthy()
    expect(screen.getByText("Controlled test")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Leaking pipe" })).toBeTruthy()
    expect(screen.getByText("Jamie")).toBeTruthy()
    expect(screen.getByText(/Live activity and usage are unavailable until this service is activated/)).toBeTruthy()
    expect(screen.queryByRole("link", { name: "View enquiries" })).toBeNull()
    expect(loadTelloyaCalls).not.toHaveBeenCalled()
    expect(paidTestSubscriptionMayReview(subscription)).toBe(true)
  })

  it("keeps the ordinary pending overview when the review flag is off", async () => {
    enableWorkspace()
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW", "false")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE", NAMED)
    loadTelloyaOverview.mockResolvedValue(pendingOverview())
    loadTelloyaCalls.mockResolvedValue({ status: "ready", data: { items: [], total: 0, limit: 3, offset: 0, hasMore: false } })
    loadTelloyaUsage.mockResolvedValue({ status: "unavailable" })
    render(await TelloyaOverviewPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText("DEV review · not active")).toBeNull()
    expect(screen.getByText("Pending")).toBeTruthy()
    expect(screen.queryByText("Jamie")).toBeNull()
  })

  it("keeps the ordinary pending overview for another tenant", async () => {
    enableReview()
    subscription.reference = "VC-26-AB2347"
    loadTelloyaOverview.mockResolvedValue(pendingOverview())
    loadTelloyaCalls.mockResolvedValue({ status: "ready", data: { items: [], total: 0, limit: 3, offset: 0, hasMore: false } })
    loadTelloyaUsage.mockResolvedValue({ status: "unavailable" })
    render(await TelloyaOverviewPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText("DEV review · not active")).toBeNull()
    expect(screen.getByText("Pending")).toBeTruthy()
  })

  it("keeps an active workspace even when the review flags are set", async () => {
    enableReview()
    loadTelloyaOverview.mockResolvedValue({ status: "ready", data: telloyaOverviewFixture("active") })
    loadTelloyaCalls.mockResolvedValue({ status: "ready", data: { items: [], total: 0, limit: 3, offset: 0, hasMore: false } })
    loadTelloyaUsage.mockResolvedValue({ status: "unavailable" })
    render(await TelloyaOverviewPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText("DEV review · not active")).toBeNull()
    expect(screen.getByText("Active")).toBeTruthy()
    expect(loadTelloyaCalls).toHaveBeenCalled()
  })

  it("stays on the ordinary pending overview in production", async () => {
    enableWorkspace()
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW", "true")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE", NAMED)
    loadTelloyaOverview.mockResolvedValue(pendingOverview())
    loadTelloyaCalls.mockResolvedValue({ status: "ready", data: { items: [], total: 0, limit: 3, offset: 0, hasMore: false } })
    loadTelloyaUsage.mockResolvedValue({ status: "unavailable" })
    render(await TelloyaOverviewPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText("DEV review · not active")).toBeNull()
    expect(screen.getByText("Pending")).toBeTruthy()
    expect(screen.queryByText("Jamie")).toBeNull()
  })
})
