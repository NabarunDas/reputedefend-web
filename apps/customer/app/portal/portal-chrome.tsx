"use client"

import Image from "next/image"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PortalIdleGuard } from "./idle-guard"
import { PortalNav } from "./portal-nav"
import { ProductSwitch } from "./product-switch"
import { isSharedPortalPath, parseProductContext } from "@/lib/portal/product-context"
import { selectPortalShell, workspaceHeading } from "./portal-shell"
import { SignOutButton } from "./sign-out-button"
import { loadTelloyaNavPhaseAction, type TelloyaNavState } from "./telloya/telloya-phase-action"
import type { TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"
import { TelloyaNav, TelloyaPhaseProvider, TelloyaTabBar } from "./telloya/telloya-nav"

function telloyaVisualDestination(surface: string | null): string {
  if (surface === "calls") return "Calls"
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

/**
 * Route-aware portal chrome. Session checks stay in each page. This only
 * chooses which navigation the customer sees, using the path already known
 * on the server so the Recovery tabs do not appear on My Products.
 *
 * Telloya product workspaces keep Switch product and rely on the header
 * account menu for Account / Sign out — no duplicate chrome.
 */
export function PortalChrome({
  hub,
  children,
}: {
  hub: boolean
  children: ReactNode
}) {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  const requestedProduct = parseProductContext(search.get("product"))
  const visualShared = pathname.includes("/visual") && requestedProduct === "telloya" && isSharedPortalPath(pathname)
  const telloyaDecision = requestedProduct !== "telloya" || !isSharedPortalPath(pathname)
    ? false
    : visualShared
      ? true
      : null
  const [telloyaRead, setTelloyaRead] = useState<{ path: string; allowed: boolean } | null>(null)
  useEffect(() => {
    if (telloyaDecision !== null) return
    let live = true
    loadTelloyaNavPhaseAction().then((next: TelloyaNavState | TelloyaNavPhase) => {
      if (!live) return
      const phase = typeof next === "string" ? next : next.phase
      setTelloyaRead({
        path: pathname,
        allowed: phase === "setup" || phase === "operational" || phase === "history",
      })
    }).catch(() => {
      if (live) setTelloyaRead({ path: pathname, allowed: false })
    })
    return () => { live = false }
  }, [pathname, telloyaDecision])
  const telloyaAllowed = telloyaDecision !== null
    ? telloyaDecision
    : telloyaRead?.path === pathname && telloyaRead.allowed
  const effectiveProduct = requestedProduct === "telloya"
    ? telloyaAllowed || visualShared ? "telloya" : null
    : requestedProduct
  // Dev visual fixtures mirror the hub-on product chrome even when the hub
  // flag is off locally, so offer/product QA does not inherit Recovery tabs.
  const visualFixture = process.env.NODE_ENV !== "production"
    && (
      pathname === "/portal/products/visual"
      || pathname === "/portal/account/visual"
      || pathname === "/portal/messages/visual"
      || pathname === "/portal/payments/commercial-receipt/visual"
      || pathname === "/portal/onboarding/offer/visual"
      || pathname === "/portal/onboarding/visual"
      ||       pathname === "/portal/onboarding/setup/visual"
      || pathname === "/portal/onboarding/setup/questionnaire/visual"
      || pathname === "/portal/onboarding/setup/preferences/visual"
      || pathname === "/portal/onboarding/setup/receptionist/visual"
      || pathname === "/portal/onboarding/setup/connection/visual"
      || pathname === "/portal/telloya/visual"
      || pathname.startsWith("/portal/telloya/visual/")
    )
  const shell = selectPortalShell(pathname, hub || visualFixture, effectiveProduct)
  const heading = workspaceHeading(pathname, shell)
  const telloyaVisual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const contextTitle = telloyaVisual
    ? telloyaVisualDestination(search.get("surface"))
    : heading.destination
  const navMode = shell === "guard" || shell === "recovery" || shell === "account"
    ? shell
    : shell === "onboarding"
      ? "account"
      : "legacy"
  const workspace = shell === "recovery" || shell === "guard" || shell === "account" || shell === "onboarding" || shell === "telloya"
  const telloyaShell = shell === "telloya"
  const telloyaSetup = pathname.startsWith("/portal/onboarding/setup")
  const telloyaShared = telloyaShell && isSharedPortalPath(pathname)
  const telloyaApp = telloyaShell && (isTelloyaOperationalPath(pathname) || telloyaSetup || telloyaShared)
  const launcher = shell === "launcher"

  const [menuPath, setMenuPath] = useState<string | null>(null)
  const open = telloyaApp && menuPath === pathname
  const narrow = useNarrowDrawer()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const returnFocus = useRef(false)

  useEffect(() => {
    if (!telloyaApp) return
    document.body.classList.toggle("telloya-nav-open", open)
    return () => document.body.classList.remove("telloya-nav-open")
  }, [open, telloyaApp])

  useEffect(() => {
    if (!open || !narrow || !telloyaApp) return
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
  }, [open, narrow, telloyaApp])

  useEffect(() => {
    if (open || !returnFocus.current) return
    returnFocus.current = false
    toggleRef.current?.focus()
  }, [open])

  function closeMenu(restoreFocus: boolean) {
    if (restoreFocus) returnFocus.current = true
    setMenuPath(null)
  }

  if (telloyaApp) {
    const backgroundInert = narrow && open ? true : undefined
    return (
      <TelloyaPhaseProvider>
        <div className={open ? "portal-shell portal-shell-telloya telloya-app is-nav-open" : "portal-shell portal-shell-telloya telloya-app"}>
        <div className="telloya-app-bar" inert={backgroundInert}>
          <Image className="telloya-app-logo" src="/brand/telloya-connected-t-lockup.webp" alt="Telloya" width={132} height={36} priority />
          <button
            ref={toggleRef}
            type="button"
            className="telloya-nav-toggle"
            aria-expanded={open}
            aria-controls="telloya-sidebar"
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
          id="telloya-sidebar"
          className="telloya-sidebar"
          inert={narrow && !open ? true : undefined}
          aria-hidden={narrow && !open ? true : undefined}
        >
          <TelloyaNav onNavigate={() => closeMenu(false)} />
        </aside>
        {visualFixture ? null : <PortalIdleGuard />}
        <div className="portal-private telloya-app-main" inert={backgroundInert}>{children}</div>
        <TelloyaTabBar
          onMore={() => (open ? closeMenu(true) : setMenuPath(pathname))}
        />
        </div>
      </TelloyaPhaseProvider>
    )
  }

  return (
    <div className={launcher ? "portal-shell portal-shell-launcher" : telloyaShell ? "portal-shell portal-shell-telloya" : "portal-shell"}>
      {launcher ? null : (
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
      <div className="portal-private">{children}</div>
    </div>
  )
}
