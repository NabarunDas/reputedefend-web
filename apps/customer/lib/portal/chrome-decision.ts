import "server-only"
import { cache } from "react"
import { headers } from "next/headers"
import { loadTelloyaNavState } from "@/app/portal/telloya/telloya-nav-state"
import { loadCommercialOffer } from "@/lib/portal/onboarding/offer-load"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { isTelloyaAppPath, type PortalChromeDecision } from "./chrome-presentation"
import { isSharedPortalPath, parseProductContext } from "./product-context"

function needsTelloyaRead(pathname: string, product: PortalChromeDecision["requestedProduct"]) {
  if (pathname.includes("/visual")) return false
  if (isTelloyaAppPath(pathname)) return true
  return isSharedPortalPath(pathname) && product === "telloya"
}

function offerRefFromPath(pathname: string): string | null {
  const match = /^\/portal\/onboarding\/offer\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})$/.exec(pathname)
  if (!match || !OFFER_REF.test(match[1])) return null
  return match[1]
}

async function productFromLoadedOffer(pathname: string): Promise<PortalChromeDecision["requestedProduct"]> {
  const selector = offerRefFromPath(pathname)
  if (!selector) return productFromTelloyaVisualJourney(pathname)
  try {
    const offer = await loadCommercialOffer(selector)
    return "product" in offer && offer.product === "Telloya" ? "telloya" : null
  } catch {
    return null
  }
}

/** Local visual fixtures are Telloya-only and are not served in production. */
function productFromTelloyaVisualJourney(pathname: string): PortalChromeDecision["requestedProduct"] {
  if (process.env.NODE_ENV === "production") return null
  if (pathname === "/portal/onboarding/visual" || pathname === "/portal/onboarding/offer/visual") return "telloya"
  return null
}

/** Resolve the product shell before the first byte of portal HTML. */
export const resolvePortalChromeDecision = cache(async (): Promise<PortalChromeDecision> => {
  let headerList: Awaited<ReturnType<typeof headers>> | null = null
  try {
    headerList = await headers()
  } catch {
    headerList = null
  }
  const pathname = headerList?.get("x-customer-pathname") ?? ""
  const requestedProduct = parseProductContext(headerList?.get("x-customer-product"))
    ?? await productFromLoadedOffer(pathname)
  if (!needsTelloyaRead(pathname, requestedProduct)) {
    return { pathname, requestedProduct, telloyaResolved: false, telloyaEntitled: false, phase: "unknown", setupReferences: [], dashboardPreview: false }
  }
  const state = await loadTelloyaNavState()
  const telloyaEntitled = state.phase === "setup" || state.phase === "operational" || state.phase === "history"
  return {
    pathname,
    requestedProduct,
    telloyaResolved: telloyaEntitled || state.entitlementKnown === true,
    telloyaEntitled,
    phase: state.phase,
    setupReferences: state.setupReferences,
    dashboardPreview: state.dashboardPreview,
  }
})
