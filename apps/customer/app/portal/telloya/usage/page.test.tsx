/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { telloyaUsageFixture } from "@/lib/portal/telloya/fixtures"

vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`)
  },
}))

vi.mock("@/lib/portal/config", () => ({
  portalAvailable: () => process.env.CUSTOMER_PORTAL_ENABLED === "true",
}))

vi.mock("@/lib/portal/session", () => ({
  getPortalSession: async () => (session.present ? { customerId: "customer" } : null),
}))

const loadTelloyaUsage = vi.fn()
vi.mock("@/lib/portal/telloya/load", () => ({
  loadTelloyaUsage: (...args: unknown[]) => loadTelloyaUsage(...args),
}))

const readSetupHandover = vi.fn()
const loadSetupHandover = vi.fn()
vi.mock("@/lib/portal/onboarding/handover", () => ({
  readSetupHandover: (...args: unknown[]) => readSetupHandover(...args),
  loadSetupHandover: (...args: unknown[]) => loadSetupHandover(...args),
}))

import TelloyaUsagePage from "./page"

const session = { present: true }
const FOREIGN = `tl-${"ab".repeat(32)}`
const OWNED = `tl-${"cd".repeat(32)}`
const ownSetup = {
  status: "ready" as const,
  subscriptions: [{
    reference: "VC-26-HARBOUR",
    product: "Telloya",
    financialStatus: "verified",
    operationalStatus: "awaiting_verification",
    periodStart: "2020-01-01T00:00:00.000Z",
    periodEnd: "2099-01-01T00:00:00.000Z",
  }],
}

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  loadTelloyaUsage.mockReset()
  readSetupHandover.mockReset()
  loadSetupHandover.mockReset()
  session.present = true
})

function enableWorkspace() {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
  vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
}

describe("Telloya usage route authorization", () => {
  it("sends a Recovery-only customer without a Telloya purchase to My Products", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "unauthorized" })
    readSetupHandover.mockResolvedValue({ status: "ready", subscriptions: [] })
    await expect(TelloyaUsagePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/portal/products")
    expect(loadSetupHandover).not.toHaveBeenCalled()
    expect(readSetupHandover).toHaveBeenCalledTimes(1)
  })

  it("redirects an explicit foreign selector even when the session owns a different setup subscription", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "unauthorized" })
    readSetupHandover.mockResolvedValue(ownSetup)
    await expect(TelloyaUsagePage({
      searchParams: Promise.resolve({ location: FOREIGN }),
    })).rejects.toThrow("redirect:/portal/products")
    expect(loadTelloyaUsage).toHaveBeenCalledWith(FOREIGN)
    expect(readSetupHandover).not.toHaveBeenCalled()
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("rejects empty, whitespace, and repeated location params before the usage RPC", async () => {
    enableWorkspace()
    readSetupHandover.mockResolvedValue(ownSetup)
    const malformed: Array<string | string[]> = ["", "   ", [FOREIGN], [FOREIGN, "garbage"], "not-a-selector"]
    for (const location of malformed) {
      loadTelloyaUsage.mockReset()
      readSetupHandover.mockClear()
      await expect(TelloyaUsagePage({
        searchParams: Promise.resolve({ location }),
      })).rejects.toThrow("redirect:/portal/products")
      expect(loadTelloyaUsage).not.toHaveBeenCalled()
      expect(readSetupHandover).not.toHaveBeenCalled()
      expect(loadSetupHandover).not.toHaveBeenCalled()
    }
  })

  it("sends a signed-out visitor with a malformed location to login without the usage RPC", async () => {
    enableWorkspace()
    session.present = false
    await expect(TelloyaUsagePage({
      searchParams: Promise.resolve({ location: "" }),
    })).rejects.toThrow("redirect:/login")
    expect(loadTelloyaUsage).not.toHaveBeenCalled()
    expect(readSetupHandover).not.toHaveBeenCalled()
  })

  it("shows authorized usage for a valid explicit selector without a setup fallback", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "ready", data: telloyaUsageFixture("active") })
    render(await TelloyaUsagePage({
      searchParams: Promise.resolve({ location: OWNED }),
    }))
    expect(screen.getByText("94 min")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Continue setup" })).toBeNull()
    expect(loadTelloyaUsage).toHaveBeenCalledWith(OWNED)
    expect(readSetupHandover).not.toHaveBeenCalled()
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("fails closed when the paid pre-activation proof is unavailable", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "unauthorized" })
    readSetupHandover.mockResolvedValue({ status: "unavailable" })
    render(await TelloyaUsagePage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByRole("heading", { name: "We couldn’t load usage" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Continue setup" })).toBeNull()
    expect(screen.queryByText(/still being set up/i)).toBeNull()
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("sends a signed-out visitor to login and does not read handover", async () => {
    enableWorkspace()
    session.present = false
    loadTelloyaUsage.mockResolvedValue({ status: "unauthenticated" })
    await expect(TelloyaUsagePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login")
    expect(readSetupHandover).not.toHaveBeenCalled()
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("keeps the closed workspace when the Telloya flag is off", async () => {
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "false")
    render(await TelloyaUsagePage({
      searchParams: Promise.resolve({ location: "" }),
    }))
    expect(screen.getByRole("heading", { name: "Telloya is not available yet" })).toBeTruthy()
    expect(loadTelloyaUsage).not.toHaveBeenCalled()
    expect(readSetupHandover).not.toHaveBeenCalled()
  })

  it("sends a signed-out visitor to login when the workspace flag is off", async () => {
    vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
    vi.stubEnv("CUSTOMER_PRODUCTS_HUB_ENABLED", "true")
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "")
    session.present = false
    await expect(TelloyaUsagePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login")
    expect(loadTelloyaUsage).not.toHaveBeenCalled()
  })

  it("keeps the setup panel and payments link for a verified owned pre-activation subscription", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "unauthorized" })
    readSetupHandover.mockResolvedValue(ownSetup)
    render(await TelloyaUsagePage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByRole("heading", { name: "Usage & billing" })).toBeTruthy()
    expect(screen.getByText(/still being set up/i)).toBeTruthy()
    expect(screen.getByRole("link", { name: "View payments and receipts" })).toHaveAttribute("href", "/portal/payments?product=telloya")
    expect(screen.getByRole("link", { name: "Continue setup" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("sends an expired paid period to My Products instead of the setup panel", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "unauthorized" })
    readSetupHandover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        ...ownSetup.subscriptions[0],
        periodStart: "2025-01-01T00:00:00.000Z",
        periodEnd: "2025-12-31T00:00:00.000Z",
      }],
    })
    await expect(TelloyaUsagePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/portal/products")
    expect(readSetupHandover).toHaveBeenCalledTimes(1)
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("shows authorized active and suspended usage without a setup fallback", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "ready", data: telloyaUsageFixture("active") })
    render(await TelloyaUsagePage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText("94 min")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Continue setup" })).toBeNull()
    expect(readSetupHandover).not.toHaveBeenCalled()

    cleanup()
    loadTelloyaUsage.mockResolvedValue({ status: "ready", data: telloyaUsageFixture("suspended") })
    render(await TelloyaUsagePage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText(/paused while this Telloya service is suspended/i)).toBeTruthy()
    expect(screen.getByText("26 min")).toBeTruthy()
    expect(readSetupHandover).not.toHaveBeenCalled()
    expect(loadSetupHandover).not.toHaveBeenCalled()
  })

  it("keeps a ready pending usage projection instead of inventing setup from unauthorized", async () => {
    enableWorkspace()
    loadTelloyaUsage.mockResolvedValue({ status: "ready", data: telloyaUsageFixture("pending") })
    render(await TelloyaUsagePage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText(/after Telloya is live/i)).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Continue setup" })).toBeNull()
    expect(readSetupHandover).not.toHaveBeenCalled()
  })
})
