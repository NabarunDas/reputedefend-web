import { beforeEach, describe, expect, it, vi } from "vitest"

const gate = vi.hoisted(() => vi.fn(() => true))
const hub = vi.hoisted(() => vi.fn(() => false))
const session = vi.hoisted(() => vi.fn(async () => null as { customerId: string } | null))
const loadDashboard = vi.hoisted(() => vi.fn())
const loadDocuments = vi.hoisted(() => vi.fn())
const loadPayments = vi.hoisted(() => vi.fn())
const loadName = vi.hoisted(() => vi.fn(async () => "Ada Okonkwo"))

vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`REDIRECT:${path}`) },
}))
vi.mock("@/lib/portal/config", () => ({ portalAvailable: gate }))
vi.mock("@/lib/portal/products-hub", () => ({ productsHubEnabled: hub }))
vi.mock("@/lib/portal/session", () => ({ getPortalSession: session }))
vi.mock("@/lib/portal/cases/queries", () => ({ loadCustomerDashboard: loadDashboard }))
vi.mock("@/lib/portal/documents/queries", () => ({ loadCustomerDocuments: loadDocuments }))
vi.mock("@/lib/portal/payments/queries", () => ({ loadCustomerPayments: loadPayments }))
vi.mock("@/lib/portal/account/header", () => ({ loadPortalHeaderName: loadName }))

const readyDashboard = {
  status: "ready" as const,
  dashboard: {
    summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
    attentionCases: [],
    recentCases: [],
  },
}

function pack(reference: string, serviceTrack: "GUIDED" | "MANAGED") {
  return {
    reference,
    caseType: "PROFILE_RECOVERY" as const,
    serviceTrack,
    businessName: "Harbour Bakery",
    locationName: "High Street",
    selector: "pd-1",
    title: "Pack",
    filename: "pack.pdf",
    contentType: "application/pdf",
    sizeBytes: 1000,
    publishedAt: "2026-10-09T12:00:00.000Z",
  }
}

function documentsReady(documents: ReturnType<typeof pack>[] = []) {
  return { status: "ready" as const, documents: { needs: [], submissions: [], documents } }
}

describe("Recovery dashboard pack loading", () => {
  beforeEach(() => {
    gate.mockReset().mockReturnValue(true)
    hub.mockReset().mockReturnValue(false)
    session.mockReset().mockResolvedValue({ customerId: "customer-1" })
    loadDashboard.mockReset().mockResolvedValue(readyDashboard)
    loadDocuments.mockReset().mockResolvedValue(documentsReady())
    loadPayments.mockReset().mockResolvedValue({ status: "ready", payments: { cases: [] } })
    loadName.mockReset().mockResolvedValue("Ada Okonkwo")
  })

  it("loads published Guided packs on /portal when the product hub is off", async () => {
    const { default: Page } = await import("./page")
    loadDocuments.mockResolvedValueOnce(documentsReady([
      pack("PR-26-ABCDEF", "GUIDED"),
      pack("PR-26-ABCDEF", "GUIDED"),
      pack("PR-26-MANAGE", "MANAGED"),
    ]))
    const view = await Page()
    expect(view.props.publishedPackRefs).toEqual(["PR-26-ABCDEF"])
    expect(loadDashboard).toHaveBeenCalled()
    expect(loadDocuments).toHaveBeenCalled()
  })

  it("does not treat unpublished or Managed-only files as Recovery packs on /portal", async () => {
    const { default: Page } = await import("./page")
    loadDocuments.mockResolvedValueOnce(documentsReady())
    expect((await Page()).props.publishedPackRefs).toEqual([])
    loadDocuments.mockResolvedValueOnce(documentsReady([pack("PR-26-MANAGE", "MANAGED")]))
    expect((await Page()).props.publishedPackRefs).toEqual([])
  })

  it("does not load Recovery packs on /portal while the product hub is on", async () => {
    hub.mockReturnValue(true)
    const { default: Page } = await import("./page")
    await expect(Page()).rejects.toThrow("REDIRECT:/portal/products")
    expect(loadDashboard).not.toHaveBeenCalled()
    expect(loadDocuments).not.toHaveBeenCalled()
  })

  it("loads the same published Guided packs on /portal/recovery when the product hub is on", async () => {
    hub.mockReturnValue(true)
    const { default: Page } = await import("./recovery/page")
    loadDocuments.mockResolvedValueOnce(documentsReady([
      pack("PR-26-ABCDEF", "GUIDED"),
      pack("PR-26-NEWCASE", "GUIDED"),
      pack("PR-26-MANAGE", "MANAGED"),
    ]))
    const view = await Page()
    expect(view.props.context).toBe("Recovery & Review Support / Dashboard")
    expect(view.props.publishedPackRefs).toEqual(["PR-26-ABCDEF", "PR-26-NEWCASE"])
    expect(loadDashboard).toHaveBeenCalled()
    expect(loadDocuments).toHaveBeenCalled()
  })

  it("does not treat unpublished or Managed-only files as Recovery packs on /portal/recovery", async () => {
    hub.mockReturnValue(true)
    const { default: Page } = await import("./recovery/page")
    loadDocuments.mockResolvedValueOnce(documentsReady())
    expect((await Page()).props.publishedPackRefs).toEqual([])
    loadDocuments.mockResolvedValueOnce(documentsReady([pack("PR-26-MANAGE", "MANAGED")]))
    expect((await Page()).props.publishedPackRefs).toEqual([])
  })

  it("does not load Recovery packs on /portal/recovery while the product hub is off", async () => {
    const { default: Page } = await import("./recovery/page")
    await expect(Page()).rejects.toThrow("REDIRECT:/portal")
    expect(loadDashboard).not.toHaveBeenCalled()
    expect(loadDocuments).not.toHaveBeenCalled()
  })

  it("sends both Recovery routes to login when published documents are unauthenticated", async () => {
    loadDocuments.mockResolvedValue({ status: "unauthenticated" })
    const { default: PortalPage } = await import("./page")
    await expect(PortalPage()).rejects.toThrow("REDIRECT:/login")
    hub.mockReturnValue(true)
    const { default: RecoveryPage } = await import("./recovery/page")
    await expect(RecoveryPage()).rejects.toThrow("REDIRECT:/login")
  })

  it("sends both Recovery routes to login when payments are unauthenticated", async () => {
    loadPayments.mockResolvedValue({ status: "unauthenticated" })
    const { default: PortalPage } = await import("./page")
    await expect(PortalPage()).rejects.toThrow("REDIRECT:/login")
    hub.mockReturnValue(true)
    const { default: RecoveryPage } = await import("./recovery/page")
    await expect(RecoveryPage()).rejects.toThrow("REDIRECT:/login")
  })

  it("does not infer £0.00 when the payments projection is unavailable", async () => {
    loadPayments.mockResolvedValue({ status: "unavailable" })
    const { default: PortalPage } = await import("./page")
    expect((await PortalPage()).props.amountDue).toEqual({ amount: "—", due: false, known: false })
  })

  it("fails closed to an empty pack list when published documents are unavailable", async () => {
    loadDocuments.mockResolvedValue({ status: "unavailable" })
    const { default: PortalPage } = await import("./page")
    expect((await PortalPage()).props.publishedPackRefs).toEqual([])
    hub.mockReturnValue(true)
    const { default: RecoveryPage } = await import("./recovery/page")
    expect((await RecoveryPage()).props.publishedPackRefs).toEqual([])
  })
})
