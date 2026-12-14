import "server-only"
import { cache } from "react"
import { headers } from "next/headers"
import { loadTelloyaNavState } from "@/app/portal/telloya/telloya-nav-state"
import { isTelloyaAppPath, type PortalChromeDecision } from "./chrome-presentation"
import { isSharedPortalPath, parseProductContext } from "./product-context"

function needsTelloyaRead(pathname: string, product: PortalChromeDecision["requestedProduct"]) {
  if (pathname.includes("/visual")) return false
  if (isTelloyaAppPath(pathname)) return true
  return isSharedPortalPath(pathname) && product === "telloya"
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
  if (!needsTelloyaRead(pathname, requestedProduct)) {
    return { pathname, requestedProduct, telloyaResolved: false, telloyaEntitled: false, phase: "unknown", setupReferences: [], dashboardPreview: false }
  }
  const state = await loadTelloyaNavState()
  const telloyaEntitled = state.phase === "setup" || state.phase === "operational" || state.phase === "history"
  return {
    pathname,
    requestedProduct,
    telloyaResolved: true,
    telloyaEntitled,
    phase: state.phase,
    setupReferences: state.setupReferences,
    dashboardPreview: state.dashboardPreview,
  }
})
