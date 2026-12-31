"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { AdminNav } from "./admin-nav"
import { EnquiryLineProvider, useEnquiryLine } from "./admin-enquiry-line"
import { breadcrumbsFor, workspaceForPath } from "./admin-nav-model"
import { SignOut } from "./sign-out"
import { ConnectivityNotice } from "../../../lib/connectivity-notice"

const logo = {
  src: "/brand/profile-relaunch-logo.png",
  lightSrc: "/brand/profile-relaunch-logo-light.png",
  alt: "ProfileRelaunch",
  width: 1932,
  height: 446,
} as const

const collapsedListeners = new Set<() => void>()

function collapsedSidebar() {
  return window.localStorage.getItem("admin-sidebar") === "collapsed"
}

function subscribeCollapsed(listener: () => void) {
  collapsedListeners.add(listener)
  return () => collapsedListeners.delete(listener)
}

function toggleCollapsedSidebar() {
  window.localStorage.setItem("admin-sidebar", collapsedSidebar() ? "open" : "collapsed")
  collapsedListeners.forEach(listener => listener())
}

function useNarrowDrawer() {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const query = window.matchMedia("(max-width: 900px)")
    const apply = () => setNarrow(query.matches)
    apply()
    query.addEventListener("change", apply)
    return () => query.removeEventListener("change", apply)
  }, [])
  return narrow
}

export function AdminShell({ children, environment = null }: { children: ReactNode; environment?: "DEV" | null }) {
  return <EnquiryLineProvider>
    <AdminShellFrame environment={environment}>{children}</AdminShellFrame>
  </EnquiryLineProvider>
}

function AdminShellFrame({ children, environment = null }: { children: ReactNode; environment?: "DEV" | null }) {
  const pathname = usePathname()
  const enquiryLine = useEnquiryLine()
  const navContext = enquiryLine ? { enquiryLine } : {}
  const [menuPath, setMenuPath] = useState<string | null>(null)
  const collapsed = useSyncExternalStore(subscribeCollapsed, collapsedSidebar, () => false)
  const open = menuPath === pathname
  const narrow = useNarrowDrawer()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    document.body.classList.toggle("nav-open", open)
    return () => document.body.classList.remove("nav-open")
  }, [open])
  useEffect(() => {
    if (!open || !narrow) return
    const sidebar = sidebarRef.current
    const focusable = "a[href], button:not([disabled]), summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled])"
    const drawerControls = () => {
      const nodes: HTMLElement[] = []
      if (toggleRef.current) nodes.push(toggleRef.current)
      const backdrop = document.querySelector<HTMLElement>(".nav-backdrop")
      if (backdrop) nodes.push(backdrop)
      if (sidebar) nodes.push(...sidebar.querySelectorAll<HTMLElement>(focusable))
      return nodes
    }
    const insideDrawer = (node: Node | null) => {
      if (!node) return false
      if (toggleRef.current === node) return true
      if (node instanceof HTMLElement && node.classList.contains("nav-backdrop")) return true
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
  }, [open, narrow])
  useEffect(() => {
    if (open || !returnFocus.current) return
    returnFocus.current = false
    toggleRef.current?.focus()
  }, [open])
  function closeMenu(restoreFocus: boolean) {
    if (restoreFocus) returnFocus.current = true
    setMenuPath(null)
  }

  const visualFixture = pathname.includes("/visual")
  if (pathname === "/login") {
    return <main id="main-content" className="login-main" tabIndex={-1}>
      {visualFixture ? null : <ConnectivityNotice />}
      {children}
    </main>
  }

  const backgroundInert = narrow && open ? true : undefined
  const workspace = workspaceForPath(pathname, navContext)
  const crumbs = breadcrumbsFor(pathname, navContext)
  return <div className={`admin-shell${open ? " is-nav-open" : ""}${collapsed ? " is-sidebar-collapsed" : ""}`} data-workspace={workspace}>
    <header className="admin-header">
      <button
        ref={toggleRef}
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="admin-sidebar"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => (open ? closeMenu(true) : setMenuPath(pathname))}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      <nav className="header-crumbs" aria-label="Breadcrumb" inert={backgroundInert}>
        <ol>
          {crumbs.map((crumb, index) => <li key={`${crumb.href}-${crumb.label}`}>
            {index === crumbs.length - 1 ? <span>{crumb.label}</span> : <Link href={crumb.href}>{crumb.label}</Link>}
          </li>)}
        </ol>
      </nav>
      <div className="header-actions" inert={backgroundInert}>
        <form action="/search" method="get" role="search" className="header-search">
          <label className="sr-only" htmlFor="global-search">Search records</label>
          <input id="global-search" name="q" minLength={2} maxLength={100} placeholder="Cases, clients, businesses" autoComplete="off" />
          <button type="submit" aria-label="Search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="6" /><path d="M16 16l4 4" /></svg>
          </button>
        </form>
        {environment === "DEV" ? <p className="env-badge"><span className="sr-only">Environment </span>DEV</p> : null}
        <div className="account-chip">
          <span className="account-mark" aria-hidden="true">AD</span>
          <SignOut variant="header" />
        </div>
      </div>
    </header>
    {open && <button type="button" className="nav-backdrop" aria-label="Dismiss navigation" onClick={() => closeMenu(true)} />}
    <aside
      ref={sidebarRef}
      id="admin-sidebar"
      className="admin-sidebar"
      inert={narrow && !open ? true : undefined}
      aria-hidden={narrow && !open ? true : undefined}
    >
      <div className="sidebar-brand">
        {/* Static public files: the proxy cannot use /_next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo.lightSrc} alt="" width={logo.width} height={logo.height} />
        <p>ProfileRelaunch HQ</p>
        <button type="button" className="drawer-close" onClick={() => closeMenu(true)}>Close navigation</button>
        <button type="button" className="sidebar-collapse" aria-pressed={collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggleCollapsedSidebar}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {collapsed
              ? <path d="M14 6l6 6-6 6M4 12h16" />
              : <path d="M10 6 4 12l6 6M20 12H4" />}
          </svg>
        </button>
      </div>
      <AdminNav pathname={pathname} onNavigate={() => closeMenu(false)} />
      <Link className="sidebar-help" href="/administration" onClick={() => closeMenu(false)}>Administration</Link>
    </aside>
    <main id="main-content" className="admin-main" tabIndex={-1} inert={backgroundInert}>
      {visualFixture ? null : <ConnectivityNotice />}
      {children}
    </main>
  </div>
}
