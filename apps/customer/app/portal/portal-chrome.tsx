"use client"

import Image from "next/image"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PortalIdleGuard } from "./idle-guard"
import { PortalNav } from "./portal-nav"
import { ProductSwitch } from "./product-switch"
import { isSharedPortalPath, parseProductContext, type PortalProductContext } from "@/lib/portal/product-context"
import { presentPortalChrome, chromeDecisionKey, type PortalChromeDecision } from "@/lib/portal/chrome-presentation"
import { selectPortalShell, workspaceHeading } from "./portal-shell"
import { SignOutButton } from "./sign-out-button"
import { loadTelloyaNavPhaseAction, type TelloyaNavState } from "./telloya/telloya-phase-action"
import type { TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"
import { TelloyaNav, TelloyaPhaseProvider, TelloyaTabBar } from "./telloya/telloya-nav"
import { RecoveryNav, RecoveryTabBar } from "./recovery/recovery-nav"
import { GuardNav, GuardTabBar } from "./guard/guard-nav"
import { useAdoptPortalChrome, usePortalChromeMemory } from "./portal-chrome-provider"
import { ConnectivityNotice } from "../../../../lib/connectivity-notice"

function telloyaVisualDestination(surface: string | null): string {
  if (surface === "calls") return "Call history"
  if (surface === "enquiries" || surface === "enquiry") return "Enquiries"
  if (surface === "usage") return "Usage"
  if (surface === "settings") return "Settings"
  return "Dashboard"
}

function isTelloyaOperationalPath(pathname: string) {
  return pathname === "/portal/telloya" || pathname.startsWith("/portal/telloya/")
}

function useNarrowDrawer() {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const query = window.matchMedia("(max-width: 760px)")
    const apply = () => setNarrow(query.matches)
    apply()
    query.addEventListener("change", apply)
    return () => query.removeEventListener("change", apply)
  }, [])
  return narrow
}

function asNavState(value: TelloyaNavState | TelloyaNavPhase): TelloyaNavState {
  if (typeof value === "string") {
    return {
      phase: value,
      setupReferences: [],
      dashboardPreview: false,
      entitlementKnown: value !== "unknown",
    }
  }
  return {
    ...value,
    dashboardPreview: value.dashboardPreview === true,
    entitlementKnown: value.entitlementKnown !== false,
  }
}

/**
 * Route-aware portal chrome. Session checks stay in each page. This only
 * chooses which navigation the customer sees.
 *
 * The server decision is painted first. A verified Telloya shell stays
 * mounted across Telloya and shared Telloya URLs. Loading stays in the
 * content area.
 */
export function PortalChrome({
  hub,
  decision,
  children,
}: {
  hub: boolean
  decision: PortalChromeDecision
  children: ReactNode
}) {
  const pathname = usePathname() ?? decision.pathname
  const search = useSearchParams()
  const requested = parseProductContext(search.get("product")) ?? decision.requestedProduct
  return (
    <PortalChromeFrame pathname={pathname} requested={requested} surface={search.get("surface")} decision={decision} hub={hub}>
      {children}
    </PortalChromeFrame>
  )
}

function PortalChromeFrame({
  pathname,
  requested,
  surface,
  decision,
  hub,
  children,
}: {
  pathname: string
  requested: PortalProductContext | null
  surface: string | null
  decision: PortalChromeDecision
  hub: boolean
  children: ReactNode
}) {
  const held = usePortalChromeMemory()
  const adopt = useAdoptPortalChrome()
  const decisionKey = chromeDecisionKey(decision)
  const seenDecision = useRef(decisionKey)
  useEffect(() => {
    if (seenDecision.current === decisionKey) return
    seenDecision.current = decisionKey
    adopt(decision)
  }, [adopt, decision, decisionKey])
  const presentation = presentPortalChrome({ pathname, requested, decision, held })
  const shell = selectPortalShell(
    presentation.shellPath,
    hub || visualFixturePath(pathname),
    presentation.product,
  )
  const heading = workspaceHeading(presentation.shellPath, shell)
  const telloyaVisual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const contextTitle = telloyaVisual
    ? telloyaVisualDestination(surface)
    : heading.destination
  const navMode = shell === "guard" || shell === "recovery" || shell === "account"
    ? shell
    : shell === "onboarding"
      ? "account"
      : "legacy"
  const workspace = shell === "recovery" || shell === "guard" || shell === "account" || shell === "onboarding" || shell === "telloya"
  const telloyaShell = shell === "telloya"
  const telloyaSetup = presentation.shellPath.startsWith("/portal/onboarding/setup")
  const telloyaShared = telloyaShell && isSharedPortalPath(presentation.shellPath)
  const telloyaApp = telloyaShell && (isTelloyaOperationalPath(presentation.shellPath) || telloyaSetup || telloyaShared)
  const recoveryApp = shell === "recovery"
  const guardApp = shell === "guard"
  const launcher = shell === "launcher"
  const offerProposal = pathname.startsWith("/portal/onboarding/offer/")
    || presentation.shellPath.startsWith("/portal/onboarding/offer/")
  const journeyProgress = pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || presentation.shellPath === "/portal/onboarding"
    || presentation.shellPath === "/portal/onboarding/visual"
  const compactTelloyaChrome = telloyaShell && (offerProposal || journeyProgress)
  const visualFixture = visualFixturePath(pathname)
  const navState: TelloyaNavState = {
    phase: presentation.phase,
    setupReferences: presentation.setupReferences,
    dashboardPreview: presentation.dashboardPreview,
    entitlementKnown: presentation.phase !== "unknown" || decision.telloyaResolved || held.telloyaResolved,
  }

  useEffect(() => {
    if (visualFixture) return
    const hash = window.location.hash.replace(/^#/, "")
    const frame = window.requestAnimationFrame(() => {
      if (hash) {
        const target = document.getElementById(hash)
        if (target) {
          target.scrollIntoView({ block: "start" })
          return
        }
      }
      window.scrollTo(0, 0)
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      document.querySelectorAll(".telloya-app-main, .portal-private, .customer-main").forEach(node => {
        if (node instanceof HTMLElement) node.scrollTop = 0
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [pathname, visualFixture])

  useEffect(() => {
    if (!presentation.pendingVerification) return
    let live = true
    loadTelloyaNavPhaseAction().then(next => {
      if (!live) return
      const state = asNavState(next)
      const allowed = state.phase === "setup" || state.phase === "operational" || state.phase === "history"
      adopt({
        pathname,
        requestedProduct: requested,
        telloyaResolved: allowed || state.entitlementKnown === true,
        telloyaEntitled: allowed,
        phase: state.phase,
        setupReferences: state.setupReferences,
        dashboardPreview: state.dashboardPreview,
      })
    }).catch(() => {
      if (!live) return
      adopt({
        pathname,
        requestedProduct: requested,
        telloyaResolved: false,
        telloyaEntitled: false,
        phase: "unknown",
        setupReferences: [],
        dashboardPreview: false,
      })
    })
    return () => { live = false }
  }, [presentation.pendingVerification, adopt, pathname, requested])

  const [menuPath, setMenuPath] = useState<string | null>(null)
  const productApp = telloyaApp || recoveryApp || guardApp
  const open = productApp && menuPath === pathname
  const narrow = useNarrowDrawer()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const returnFocus = useRef(false)

  useEffect(() => {
    if (!productApp) return
    document.body.classList.toggle("telloya-nav-open", open)
    return () => document.body.classList.remove("telloya-nav-open")
  }, [open, productApp])

  useEffect(() => {
    if (!open || !narrow || !productApp) return
    const sidebar = sidebarRef.current
    const focusable = "a[href], button:not([disabled]), summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled])"
    const drawerControls = () => {
      const nodes: HTMLElement[] = []
      if (toggleRef.current) nodes.push(toggleRef.current)
      const backdrop = document.querySelector<HTMLElement>(".telloya-nav-backdrop")
      if (backdrop) nodes.push(backdrop)
      if (sidebar) nodes.push(...sidebar.querySelectorAll<HTMLElement>(focusable))
      return nodes
    }
    const insideDrawer = (node: Node | null) => {
      if (!node) return false
      if (toggleRef.current === node) return true
      if (node instanceof HTMLElement && node.classList.contains("telloya-nav-backdrop")) return true
      return !!sidebar?.contains(node)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        returnFocus.current = true
        setMenuPath(null)
        return
      }
      if (event.key !== "Tab") return
      const nodes = drawerControls()
      if (!nodes.length) return
      const index = nodes.indexOf(document.activeElement as HTMLElement)
      event.preventDefault()
      const next = event.shiftKey
        ? nodes[(index <= 0 ? nodes.length : index) - 1]
        : nodes[index === -1 || index === nodes.length - 1 ? 0 : index + 1]
      next.focus()
    }
    const onFocusIn = (event: FocusEvent) => {
      if (insideDrawer(event.target as Node)) return
      sidebar?.querySelector<HTMLElement>("a[href], button, summary")?.focus()
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("focusin", onFocusIn)
    sidebar?.querySelector<HTMLElement>("a[href], button, summary")?.focus()
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("focusin", onFocusIn)
    }
  }, [open, narrow, productApp])

  useEffect(() => {
    if (open || !returnFocus.current) return
    returnFocus.current = false
    toggleRef.current?.focus()
  }, [open])

  function closeMenu(restoreFocus: boolean) {
    if (restoreFocus) returnFocus.current = true
    setMenuPath(null)
  }

  if (productApp) {
    const backgroundInert = narrow && open ? true : undefined
    const sidebarId = telloyaApp ? "telloya-sidebar" : guardApp ? "guard-sidebar" : "recovery-sidebar"
    return (
      <TelloyaPhaseProvider initial={navState}>
        <div className={open ? "portal-shell portal-shell-telloya telloya-app is-nav-open" : "portal-shell portal-shell-telloya telloya-app"}>
        <div className="telloya-app-bar" inert={backgroundInert}>
          {telloyaApp ? (
            <Image className="telloya-app-logo" src="/brand/telloya-connected-t-lockup.webp" alt="Telloya" width={132} height={36} priority />
          ) : (
            <Image className="telloya-app-logo recovery-app-logo" src="/brand/profile-relaunch-logo-light.png" alt="ProfileRelaunch" width={168} height={39} priority />
          )}
          <button
            ref={toggleRef}
            type="button"
            className="telloya-nav-toggle"
            aria-expanded={open}
            aria-controls={sidebarId}
            onClick={() => (open ? closeMenu(true) : setMenuPath(pathname))}
          >
            {open ? "Close" : "Menu"}
          </button>
          <div className="telloya-app-bar-copy">
            <p className="portal-context-title">{contextTitle}</p>
          </div>
        </div>
        {open ? (
          <button
            type="button"
            className="telloya-nav-backdrop"
            aria-label="Dismiss navigation"
            onClick={() => closeMenu(true)}
          />
        ) : null}
        <aside
          ref={sidebarRef}
          id={sidebarId}
          className="telloya-sidebar"
          inert={narrow && !open ? true : undefined}
          aria-hidden={narrow && !open ? true : undefined}
        >
          {telloyaApp
            ? <TelloyaNav onNavigate={() => closeMenu(false)} />
            : guardApp
              ? <GuardNav onNavigate={() => closeMenu(false)} />
              : <RecoveryNav onNavigate={() => closeMenu(false)} />}
        </aside>
        {visualFixture ? null : <PortalIdleGuard />}
        <div className="portal-private telloya-app-main" inert={backgroundInert}>
          {visualFixture ? null : <ConnectivityNotice />}
          {children}
        </div>
        {telloyaApp ? (
          <TelloyaTabBar onMore={() => (open ? closeMenu(true) : setMenuPath(pathname))} />
        ) : guardApp ? (
          <GuardTabBar onMore={() => (open ? closeMenu(true) : setMenuPath(pathname))} />
        ) : (
          <RecoveryTabBar onMore={() => (open ? closeMenu(true) : setMenuPath(pathname))} />
        )}
        </div>
      </TelloyaPhaseProvider>
    )
  }

  return (
    <div className={[
      launcher ? "portal-shell portal-shell-launcher" : telloyaShell ? "portal-shell portal-shell-telloya" : "portal-shell",
      offerProposal ? "is-offer-proposal" : "",
      journeyProgress ? "is-journey-progress" : "",
    ].filter(Boolean).join(" ")}>
      {launcher || compactTelloyaChrome ? null : (
        <div className="portal-bar">
          <div className="portal-context">
            <div className="portal-context-copy">
              {heading.product ? <p className="portal-context-product">{heading.product}</p> : null}
              <p className="portal-context-title">{contextTitle}</p>
            </div>
            <div className="portal-context-actions">
              {workspace && !visualFixture ? <ProductSwitch /> : null}
              {telloyaShell ? null : <SignOutButton />}
            </div>
          </div>
          {telloyaShell ? null : <PortalNav mode={navMode} />}
        </div>
      )}
      {visualFixture ? null : <PortalIdleGuard />}
      <div className="portal-private">
        {visualFixture ? null : <ConnectivityNotice />}
        {children}
      </div>
    </div>
  )
}

function visualFixturePath(pathname: string) {
  return process.env.NODE_ENV !== "production"
    && (
      pathname === "/portal/products/visual"
      || pathname === "/portal/account/visual"
      || pathname === "/portal/messages/visual"
      || pathname === "/portal/payments/visual"
      || pathname === "/portal/payments/commercial-receipt/visual"
      || pathname === "/portal/onboarding/offer/visual"
      || pathname === "/portal/onboarding/visual"
      || pathname === "/portal/onboarding/setup/visual"
      || pathname === "/portal/onboarding/setup/questionnaire/visual"
      || pathname === "/portal/onboarding/setup/preferences/visual"
      || pathname === "/portal/onboarding/setup/receptionist/visual"
      || pathname === "/portal/onboarding/setup/connection/visual"
      || pathname === "/portal/telloya/visual"
      || pathname.startsWith("/portal/telloya/visual/")
      || pathname === "/portal/recovery/visual"
      || pathname === "/portal/permissions/visual"
      || pathname === "/portal/cases/visual"
    )
}
