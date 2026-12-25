import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"

const state = vi.hoisted(() => vi.fn())
const loadOffer = vi.hoisted(() => vi.fn())
const headerBag = vi.hoisted(() => ({ pathname: "", product: null as string | null }))

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => name === "x-customer-pathname" ? headerBag.pathname : name === "x-customer-product" ? headerBag.product : null,
  }),
}))
vi.mock("@/app/portal/telloya/telloya-nav-state", () => ({
  loadTelloyaNavState: state,
}))
vi.mock("@/lib/portal/onboarding/offer-load", () => ({
  loadCommercialOffer: loadOffer,
}))

import { resolvePortalChromeDecision } from "./chrome-decision"

beforeEach(() => {
  headerBag.pathname = ""
  headerBag.product = null
  state.mockReset()
  loadOffer.mockReset()
  loadOffer.mockResolvedValue({ status: "unavailable" })
})

describe("portal chrome decision", () => {
  it("does not read entitlement for a neutral shared URL or a visual fixture", async () => {
    headerBag.pathname = "/portal/messages"
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({ telloyaEntitled: false, telloyaResolved: false, requestedProduct: null })
    headerBag.pathname = "/portal/account/visual"
    headerBag.product = "telloya"
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({ telloyaEntitled: false, telloyaResolved: false, requestedProduct: "telloya" })
    headerBag.pathname = "/portal/messages"
    headerBag.product = "nope"
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({ requestedProduct: null, telloyaResolved: false })
    expect(state).not.toHaveBeenCalled()
  })

  it("resolves a Telloya shared URL before paint and shares one read in the request", async () => {
    headerBag.pathname = "/portal/account"
    headerBag.product = "telloya"
    state.mockResolvedValue({ phase: "operational", setupReferences: ["VC-26-W6WUPJ"], dashboardPreview: false })
    const [first, second] = await Promise.all([resolvePortalChromeDecision(), resolvePortalChromeDecision()])
    expect(first).toMatchObject({
      pathname: "/portal/account",
      requestedProduct: "telloya",
      telloyaResolved: true,
      telloyaEntitled: true,
      phase: "operational",
      setupReferences: ["VC-26-W6WUPJ"],
      dashboardPreview: false,
    })
    expect(second).toEqual(first)
    expect(state).toHaveBeenCalled()
    const source = readFileSync(new URL("./chrome-decision.ts", import.meta.url), "utf8")
    const reader = readFileSync(new URL("../../app/portal/telloya/telloya-nav-state.ts", import.meta.url), "utf8")
    expect(source).toContain("cache(async")
    expect(reader).toContain("cache(async")
  })

  it("denies a Telloya query when the commercial phase is unknown", async () => {
    headerBag.pathname = "/portal/payments"
    headerBag.product = "telloya"
    state.mockResolvedValue({ phase: "unknown", setupReferences: [], dashboardPreview: false, entitlementKnown: true })
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({ telloyaResolved: true, telloyaEntitled: false })
  })

  it("does not treat a failed entitlement read as a Telloya denial", async () => {
    headerBag.pathname = "/portal/telloya"
    state.mockResolvedValue({ phase: "unknown", setupReferences: [], dashboardPreview: false, entitlementKnown: false })
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({ telloyaResolved: false, telloyaEntitled: false, phase: "unknown" })
  })

  it("uses the loaded offer product when a direct proposal URL has no product query", async () => {
    headerBag.pathname = "/portal/onboarding/offer/VC-26-W6WUPJ"
    loadOffer.mockResolvedValue({ status: "ready", product: "Telloya", offerRef: "VC-26-W6WUPJ" })
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({
      pathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
      requestedProduct: "telloya",
      telloyaResolved: false,
    })
    expect(loadOffer).toHaveBeenCalledWith("VC-26-W6WUPJ")
    expect(state).not.toHaveBeenCalled()

    headerBag.pathname = "/portal/onboarding/offer/VC-26-CD5678"
    loadOffer.mockResolvedValue({ status: "ready", product: "Complete", offerRef: "VC-26-CD5678" })
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({
      pathname: "/portal/onboarding/offer/VC-26-CD5678",
      requestedProduct: null,
      telloyaResolved: false,
    })
  })

  it("treats the local Telloya offer visual as Telloya chrome", async () => {
    headerBag.pathname = "/portal/onboarding/offer/visual"
    await expect(resolvePortalChromeDecision()).resolves.toMatchObject({
      requestedProduct: "telloya",
      telloyaResolved: false,
    })
    expect(loadOffer).not.toHaveBeenCalled()
  })
})
