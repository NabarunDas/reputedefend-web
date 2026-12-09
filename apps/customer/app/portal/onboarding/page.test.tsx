import { beforeEach, describe, expect, it, vi } from "vitest"

const gate = vi.hoisted(() => vi.fn(() => true))
const hub = vi.hoisted(() => vi.fn(() => false))
const session = vi.hoisted(() => vi.fn(async () => null as { customerId: string } | null))
const load = vi.hoisted(() => vi.fn())
const handover = vi.hoisted(() => vi.fn(async (): Promise<{ status: string; subscriptions?: unknown }> => ({ status: "unavailable" })))

vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`REDIRECT:${path}`) },
}))
vi.mock("@/lib/portal/config", () => ({ portalAvailable: gate }))
vi.mock("@/lib/portal/products-hub", () => ({ productsHubEnabled: hub }))
vi.mock("@/lib/portal/session", () => ({ getPortalSession: session }))
vi.mock("@/lib/portal/onboarding/load", () => ({ loadOnboardingStatus: load }))
vi.mock("@/lib/portal/onboarding/handover", () => ({ loadSetupHandover: handover }))

describe("setup progress route", () => {
  beforeEach(() => {
    gate.mockReset().mockReturnValue(true)
    hub.mockReset().mockReturnValue(false)
    session.mockReset().mockResolvedValue(null)
    load.mockReset()
    handover.mockReset().mockResolvedValue({ status: "unavailable" })
  })

  it("stays behind the portal gate and the products hub", async () => {
    const { default: Page } = await import("./page")
    gate.mockReturnValue(false)
    await expect(Page()).rejects.toThrow("REDIRECT:/")
    expect(load).not.toHaveBeenCalled()

    gate.mockReturnValue(true)
    await expect(Page()).rejects.toThrow("REDIRECT:/login")
    expect(load).not.toHaveBeenCalled()

    session.mockResolvedValueOnce({ customerId: "customer-1" })
    await expect(Page()).rejects.toThrow("REDIRECT:/portal")
    expect(load).not.toHaveBeenCalled()

    hub.mockReturnValue(true)
    await expect(Page()).rejects.toThrow("REDIRECT:/login")
    expect(load).not.toHaveBeenCalled()

    session.mockResolvedValueOnce({ customerId: "customer-1" })
    await expect(Page()).rejects.toThrow("REDIRECT:/portal/products")
    expect(load).not.toHaveBeenCalled()

    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    load.mockResolvedValueOnce({ status: "unauthenticated" })
    await expect(Page()).rejects.toThrow("REDIRECT:/login")

    load.mockResolvedValueOnce({ status: "unavailable" })
    const unavailable = await Page()
    expect(unavailable.props).toEqual({})

    load.mockResolvedValueOnce({ status: "ready", requests: [] })
    const ready = await Page()
    expect(ready.props.requests).toEqual([])
    vi.unstubAllEnvs()
  })

  it("sends a paid setup journey to Setup Centre and an active service to the dashboard", async () => {
    const { default: Page } = await import("./page")
    hub.mockReturnValue(true)
    session.mockResolvedValue({ customerId: "customer-1" })
    vi.stubEnv("CUSTOMER_ONBOARDING_STATUS_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
    const request = {
      product: "Telloya",
      stage: "awaiting_customer",
      statusLabel: "Offer accepted",
      waitingFor: "you",
      customerActionRequired: true,
      businessName: "ABC Plumbing",
      locations: ["High Street"],
      completed: ["Offer accepted"],
      nextStep: "Payment follows.",
      receivedAt: "2026-11-01T09:00:00.000Z",
      updatedAt: "2026-11-02T09:00:00.000Z",
      offerRef: "VC-26-AB2347",
      offerState: "accepted",
    }
    load.mockResolvedValue({ status: "ready", requests: [request] })
    handover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        reference: "VC-26-AB2347",
        businessName: "ABC Plumbing",
        plan: "Growth",
        financialStatus: "verified",
        operationalStatus: "setup_started",
      }],
    })
    await expect(Page()).rejects.toThrow("REDIRECT:/portal/onboarding/setup")

    handover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        reference: "VC-26-AB2347",
        businessName: "ABC Plumbing",
        plan: "Growth",
        financialStatus: "verified",
        operationalStatus: "active",
      }],
    })
    await expect(Page()).resolves.toBeTruthy()
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    await expect(Page()).rejects.toThrow("REDIRECT:/portal/telloya")

    load.mockResolvedValue({
      status: "ready",
      requests: [request, { ...request, offerRef: "VC-26-CD4568", businessName: "Harbour Bakery" }],
    })
    await expect(Page()).resolves.toBeTruthy()
    vi.unstubAllEnvs()
  })
})
