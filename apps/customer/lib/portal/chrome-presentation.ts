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
  dashboardPreview: boolean
}

export function chromeDecisionKey(decision: PortalChromeDecision) {
  return [
    decision.pathname,
    decision.requestedProduct ?? "",
    decision.telloyaResolved ? "1" : "0",
    decision.telloyaEntitled ? "1" : "0",
    decision.phase,
    decision.setupReferences.join(","),
    decision.dashboardPreview ? "1" : "0",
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
    dashboardPreview: current.dashboardPreview,
  }
}

export function isTelloyaAppPath(pathname: string | null): boolean {
  return pathname === "/portal/telloya"
    || !!pathname?.startsWith("/portal/telloya/")
    || pathname === "/portal/onboarding/setup"
    || !!pathname?.startsWith("/portal/onboarding/setup/")
}

export function isRecoveryAppPath(pathname: string | null): boolean {
  return pathname === "/portal/recovery"
    || !!pathname?.startsWith("/portal/recovery/")
    || pathname === "/portal/cases"
    || !!pathname?.startsWith("/portal/cases/")
    || pathname === "/portal/documents"
    || !!pathname?.startsWith("/portal/documents/")
    || pathname === "/portal/permissions"
    || !!pathname?.startsWith("/portal/permissions/")
}

/** Recovery forest header and compact footer. Shared routes default to Recovery unless Telloya or Guard is selected. */
export function recoveryWorkspaceChrome(
  pathname: string | null,
  product: PortalProductContext | null,
): boolean {
  if (isRecoveryAppPath(pathname)) return true
  if (!pathname || !isSharedPortalPath(pathname)) return false
  return product !== "telloya" && product !== "guard"
}

export function isTelloyaJourneyPath(pathname: string | null): boolean {
  return pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || !!pathname?.startsWith("/portal/onboarding/offer/")
}

/**
 * Product for header, footer, and shared links. An explicit query wins.
 * Otherwise the server decision for this path is authoritative, including a
 * Telloya offer loaded without `?product=telloya`.
 */
export function chromeRequestedProduct(input: {
  pathname: string | null
  explicitQuery: boolean
  queryProduct: PortalProductContext | null
  snapshotProduct: PortalProductContext | null
  snapshotPathname: string | null
}): PortalProductContext | null {
  if (input.explicitQuery) return input.queryProduct
  if (input.pathname && input.snapshotPathname === input.pathname) return input.snapshotProduct
  return null
}

/** Telloya header and compact footer. A shared query alone does not qualify. */
export function telloyaWorkspaceChrome(
  pathname: string | null,
  product: PortalProductContext | null,
  entitled: boolean,
): boolean {
  if (isTelloyaAppPath(pathname)) return true
  if (isTelloyaJourneyPath(pathname) && product === "telloya") return true
  if (!pathname || !isSharedPortalPath(pathname)) return false
  if (pathname.includes("/visual") && product === "telloya") return true
  return product === "telloya" && entitled
}

export type PortalChromePresentation = {
  shellPath: string
  product: PortalProductContext | null
  phase: TelloyaNavPhase
  setupReferences: string[]
  dashboardPreview: boolean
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

function sameUrl(snapshot: PortalChromeDecision, pathname: string, requested: PortalProductContext | null) {
  return snapshot.pathname === pathname && snapshot.requestedProduct === requested
}

/**
 * Recovery, Guard, the launcher, and a shared URL without Telloya are an
 * explicit product boundary. A missing or invalid product query is neutral.
 */
export function isExplicitNonTelloya(pathname: string, requested: PortalProductContext | null) {
  if (isTelloyaAppPath(pathname)) return false
  if (isTelloyaJourneyPath(pathname)) return requested !== "telloya"
  if (isSharedPortalPath(pathname)) return requested !== "telloya"
  return true
}

function needsFreshTelloyaRead(pathname: string, requested: PortalProductContext | null) {
  if (pathname.includes("/visual")) return false
  if (isTelloyaAppPath(pathname)) return true
  return isSharedPortalPath(pathname) && requested === "telloya"
}

/** Product carried by Telloya's own pages onto Messages, Account, and payments. */
export function sharedLinkProduct(
  pathname: string | null,
  requested: PortalProductContext | null,
  explicitQuery: boolean,
): PortalProductContext | null {
  if (explicitQuery) return requested
  if (pathname && isTelloyaAppPath(pathname)) return "telloya"
  if (pathname && isTelloyaJourneyPath(pathname) && requested === "telloya") return "telloya"
  return null
}

function fromResolved(pathname: string, snapshot: PortalChromeDecision): PortalChromePresentation {
  const denied = snapshot.telloyaResolved && !snapshot.telloyaEntitled
    && (isTelloyaAppPath(pathname) || (isSharedPortalPath(pathname) && snapshot.requestedProduct === "telloya"))
  if (denied) {
    return {
      shellPath: isSharedPortalPath(pathname) ? pathname : "/portal/account",
      product: null,
      phase: "unknown",
      setupReferences: [],
      dashboardPreview: false,
      pendingVerification: false,
    }
  }
  return {
    shellPath: pathname,
    product: entitledSharedProduct(pathname, snapshot.requestedProduct, snapshot.telloyaEntitled),
    phase: snapshot.phase,
    setupReferences: snapshot.setupReferences,
    dashboardPreview: snapshot.dashboardPreview,
    pendingVerification: false,
  }
}

/**
 * Chooses the shell for this URL.
 * Layouts keep the first server decision, so a newer held resolution wins
 * when the customer returns to that first URL. An explicit other product
 * leaves Telloya immediately. Entering Telloya without a resolution for
 * this URL keeps the last coherent shell until one check returns.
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
      dashboardPreview: source.dashboardPreview,
      pendingVerification: false,
    }
  }

  if (isExplicitNonTelloya(pathname, requested)) {
    return {
      shellPath: pathname,
      product: isSharedPortalPath(pathname) ? requested : null,
      phase: "unknown",
      setupReferences: [],
      dashboardPreview: false,
      pendingVerification: false,
    }
  }

  const layoutUnchanged = chromeDecisionKey(held) === chromeDecisionKey(decision)
  if (sameUrl(held, pathname, requested) && held.telloyaResolved) return fromResolved(pathname, held)
  if (sameUrl(decision, pathname, requested) && decision.telloyaResolved && layoutUnchanged) return fromResolved(pathname, decision)

  if (needsFreshTelloyaRead(pathname, requested)) {
    if (held.telloyaEntitled) {
      return {
        shellPath: pathname,
        product: isSharedPortalPath(pathname) ? "telloya" : requested,
        phase: held.phase,
        setupReferences: held.setupReferences,
        dashboardPreview: held.dashboardPreview,
        pendingVerification: true,
      }
    }
    const previous = held.pathname || pathname
    return {
      shellPath: previous,
      product: entitledSharedProduct(previous, held.requestedProduct, held.telloyaEntitled),
      phase: held.phase,
      setupReferences: held.setupReferences,
      dashboardPreview: held.dashboardPreview,
      pendingVerification: true,
    }
  }

  if (sameUrl(decision, pathname, requested)) return fromResolved(pathname, decision)
  if (sameUrl(held, pathname, requested)) return fromResolved(pathname, held)

  return {
    shellPath: pathname,
    product: isSharedPortalPath(pathname) && requested === "telloya" ? null : requested,
    phase: "unknown",
    setupReferences: [],
    dashboardPreview: false,
    pendingVerification: false,
  }
}
