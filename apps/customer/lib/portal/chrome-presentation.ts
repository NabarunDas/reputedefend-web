import { isSharedPortalPath, type PortalProductContext } from "./product-context"
import type { TelloyaNavPhase } from "./telloya/nav-phase"

/**
 * Request-scoped product chrome. The product query is allowlisted and is not
 * itself an entitlement. Header, footer, and the portal shell all use this.
 */
export type PortalChromeDecision = {
  pathname: string
  requestedProduct: PortalProductContext | null
  /** A commercial read ran for this URL. False means this page did not check. */
  telloyaResolved: boolean
  telloyaEntitled: boolean
  phase: TelloyaNavPhase
  setupReferences: string[]
}

export function chromeDecisionKey(decision: PortalChromeDecision) {
  return [
    decision.pathname,
    decision.requestedProduct ?? "",
    decision.telloyaResolved ? "1" : "0",
    decision.telloyaEntitled ? "1" : "0",
    decision.phase,
    decision.setupReferences.join(","),
  ].join("\0")
}

/**
 * An unresolved page, such as Recovery, must not wipe a Telloya verification
 * already done in this document. A resolved denial replaces it.
 */
export function mergePortalChromeDecision(current: PortalChromeDecision, next: PortalChromeDecision): PortalChromeDecision {
  if (next.telloyaResolved || !current.telloyaEntitled) return next
  return {
    ...next,
    telloyaEntitled: true,
    telloyaResolved: true,
    phase: current.phase,
    setupReferences: current.setupReferences,
  }
}

export function isTelloyaAppPath(pathname: string | null): boolean {
  return pathname === "/portal/telloya"
    || !!pathname?.startsWith("/portal/telloya/")
    || pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || !!pathname?.startsWith("/portal/onboarding/offer/")
    || pathname === "/portal/onboarding/setup"
    || !!pathname?.startsWith("/portal/onboarding/setup/")
}

/** Telloya header and compact footer. A shared query alone does not qualify. */
export function telloyaWorkspaceChrome(
  pathname: string | null,
  product: PortalProductContext | null,
  entitled: boolean,
): boolean {
  if (isTelloyaAppPath(pathname)) return true
  if (!pathname || !isSharedPortalPath(pathname)) return false
  if (pathname.includes("/visual") && product === "telloya") return true
  return product === "telloya" && entitled
}

export type PortalChromePresentation = {
  shellPath: string
  product: PortalProductContext | null
  phase: TelloyaNavPhase
  setupReferences: string[]
  pendingVerification: boolean
}

function entitledSharedProduct(
  pathname: string,
  requested: PortalProductContext | null,
  entitled: boolean,
): PortalProductContext | null {
  if (!isSharedPortalPath(pathname)) return requested
  if (requested === "telloya") return entitled ? "telloya" : null
  return requested
}

/**
 * Chooses the shell for this URL.
 * A server decision for the current path wins, including an explicit denial.
 * An already verified Telloya session keeps that shell across Telloya and
 * shared Telloya URLs. Entering Telloya without a verification keeps the
 * previous shell until one check returns.
 */
export function presentPortalChrome(input: {
  pathname: string
  requested: PortalProductContext | null
  decision: PortalChromeDecision
  held: PortalChromeDecision
}): PortalChromePresentation {
  const { pathname, requested, decision, held } = input
  const visualTelloya = pathname.includes("/visual")
    && isSharedPortalPath(pathname)
    && (requested === "telloya" || (requested === null && decision.pathname === pathname && decision.requestedProduct === "telloya"))
  if (visualTelloya) {
    const source = decision.pathname === pathname ? decision : held
    return {
      shellPath: pathname,
      product: "telloya",
      phase: source.phase,
      setupReferences: source.setupReferences,
      pendingVerification: false,
    }
  }

  if (decision.pathname === pathname && requested === decision.requestedProduct) {
    return {
      shellPath: pathname,
      product: entitledSharedProduct(pathname, decision.requestedProduct, decision.telloyaEntitled),
      phase: decision.phase,
      setupReferences: decision.setupReferences,
      pendingVerification: false,
    }
  }

  if (held.pathname === pathname && held.requestedProduct === requested) {
    return {
      shellPath: pathname,
      product: entitledSharedProduct(pathname, held.requestedProduct, held.telloyaEntitled),
      phase: held.phase,
      setupReferences: held.setupReferences,
      pendingVerification: false,
    }
  }

  const continuingTelloya = held.telloyaEntitled && (
    isTelloyaAppPath(pathname)
    || (isSharedPortalPath(pathname) && (requested === "telloya" || (requested === null && held.requestedProduct === "telloya")))
  )
  if (continuingTelloya) {
    return {
      shellPath: pathname,
      product: isSharedPortalPath(pathname) ? "telloya" : requested,
      phase: held.phase,
      setupReferences: held.setupReferences,
      pendingVerification: false,
    }
  }

  if (isSharedPortalPath(pathname) && requested === "telloya" && held.pathname) {
    return {
      shellPath: held.pathname,
      product: entitledSharedProduct(held.pathname, held.requestedProduct, held.telloyaEntitled),
      phase: held.phase,
      setupReferences: held.setupReferences,
      pendingVerification: true,
    }
  }

  return {
    shellPath: pathname,
    product: isSharedPortalPath(pathname) && requested === "telloya" ? null : requested,
    phase: "unknown",
    setupReferences: [],
    pendingVerification: false,
  }
}
