"use client"

import { Fragment, useState } from "react"
import Link from "next/link"
import { useEnquiryLine } from "./admin-enquiry-line"
import {
  activeNavGroup,
  linksIn,
  adminNavigation,
  workspaceForPath,
  workspaceHomes,
  type NavGroup,
  type NavLink,
  type NavMatchContext,
  type NavSubgroup,
} from "./admin-nav-model"

const lineOfBusiness = new Set(["recovery", "guard", "telloya"])

/**
 * The sidebar.
 *
 * A group that contains the current page is a static expanded section. It is
 * not a disclosure, so the current destination cannot be collapsed out of
 * sight. Every other group is a native disclosure the operator can open and
 * close on this page. Nothing remembers that click: the next route decides
 * again which group, if any, is the static one. The group title is never a
 * link and never the current page. Exactly one child link carries
 * `aria-current`, and only when its own match rule says so.
 */
function navContext(enquiryLine: ReturnType<typeof useEnquiryLine>): NavMatchContext {
  return enquiryLine ? { enquiryLine } : {}
}

export function AdminNav({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const context = navContext(useEnquiryLine())
  return <nav className="admin-nav" aria-label="Admin workspace">
    <ul className="admin-nav-list">
      {adminNavigation.map(entry => <Fragment key={entry.kind === "link" ? entry.href : entry.id}>
        {entry.kind === "group" && entry.id === "recovery" ? <li className="admin-nav-section"><p>Business lines</p></li> : null}
        {entry.kind === "group" && entry.id === "customers" ? <li className="admin-nav-section"><p>Shared services</p></li> : null}
        <li className="admin-nav-item">
          {entry.kind === "link"
            ? <NavAnchor link={entry} pathname={pathname} context={context} onNavigate={onNavigate} />
            : lineOfBusiness.has(entry.id)
              ? <LobRow key={`${entry.id}:${pathname}`} group={entry} pathname={pathname} context={context} onNavigate={onNavigate} />
              : <NavDisclosure key={`${entry.id}:${pathname}`} group={entry} pathname={pathname} context={context} onNavigate={onNavigate} />}
        </li>
      </Fragment>)}
    </ul>
  </nav>
}

function LobRow({ group, pathname, context, onNavigate }: { group: NavGroup; pathname: string; context: NavMatchContext; onNavigate?: () => void }) {
  const home = workspaceHomes[group.id as keyof typeof workspaceHomes]
  if (workspaceForPath(pathname, context) !== group.id) {
    return <Link href={home} className="admin-nav-link is-area" onClick={onNavigate}>
      <NavIcon id={group.id} />
      {group.label}
    </Link>
  }
  return <div className={`admin-nav-group is-${group.weight} is-active is-static`}>
    <p className="admin-nav-group-label"><NavIcon id={group.id} />{group.label}</p>
    <NavGroupChildren group={group} pathname={pathname} context={context} onNavigate={onNavigate} />
  </div>
}

function NavAnchor({ link, pathname, context, onNavigate, nested = false }: { link: NavLink; pathname: string; context: NavMatchContext; onNavigate?: () => void; nested?: boolean }) {
  return <Link
    href={link.href}
    className={nested ? "admin-nav-link is-nested" : `admin-nav-link is-${link.weight}`}
    aria-label={link.accessibleName}
    aria-current={link.match(pathname, context) ? "page" : undefined}
    onClick={onNavigate}
  >
    {nested ? null : <NavIcon id={link.href} />}
    {link.label}
  </Link>
}

function NavDisclosure({ group, pathname, context, onNavigate }: { group: NavGroup; pathname: string; context: NavMatchContext; onNavigate?: () => void }) {
  const active = linksIn(group).some(item => item.match(pathname, context))
  const openWithWorkspace = lineOfBusiness.has(group.id) && workspaceForPath(pathname, context) === group.id
  if (active || openWithWorkspace) {
    return <div className={`admin-nav-group is-${group.weight} is-active is-static`}>
      <p className="admin-nav-group-label"><NavIcon id={group.id} />{group.label}</p>
      <NavGroupChildren group={group} pathname={pathname} context={context} onNavigate={onNavigate} />
    </div>
  }
  return <InactiveNavGroup group={group} pathname={pathname} context={context} onNavigate={onNavigate} />
}

function InactiveNavGroup({ group, pathname, context, onNavigate }: { group: NavGroup; pathname: string; context: NavMatchContext; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false)
  return <details className={`admin-nav-group is-${group.weight}`} open={open}>
    <summary onClick={event => {
      event.preventDefault()
      setOpen(current => !current)
    }}>
      <NavIcon id={group.id} />
      {group.label}
    </summary>
    <NavGroupChildren group={group} pathname={pathname} context={context} onNavigate={onNavigate} />
  </details>
}

function NavGroupChildren({ group, pathname, context, onNavigate }: { group: NavGroup; pathname: string; context: NavMatchContext; onNavigate?: () => void }) {
  if (group.children.every(child => child.kind === "link")) {
    return <ul className="admin-nav-children">
      {group.children.map(child => child.kind === "link" && <li key={child.href}>
        <NavAnchor link={child} pathname={pathname} context={context} onNavigate={onNavigate} nested />
      </li>)}
    </ul>
  }
  return <>
    {group.children.map(child => child.kind === "subgroup" && <NavSubgroupView key={child.label} subgroup={child} pathname={pathname} context={context} onNavigate={onNavigate} />)}
  </>
}

function NavSubgroupView({ subgroup, pathname, context, onNavigate }: { subgroup: NavSubgroup; pathname: string; context: NavMatchContext; onNavigate?: () => void }) {
  return <div className="admin-nav-subgroup">
    <p className="admin-nav-subgroup-label">{subgroup.label}</p>
    <ul className="admin-nav-children">
      {subgroup.children.map(child => <li key={child.href}>
        <NavAnchor link={child} pathname={pathname} context={context} onNavigate={onNavigate} nested />
      </li>)}
    </ul>
  </div>
}

const iconPaths: Record<string, string> = {
  "/": "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z",
  recovery: "M12 3v3M12 18v3M4.9 6.5l2.1 2.1M17 15.4l2.1 2.1M3 12h3M18 12h3M4.9 17.5l2.1-2.1M17 8.6l2.1-2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  guard: "M12 3 5 6v5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z",
  telloya: "M5 16a7 7 0 0 1 14 0M8 16v2a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-2M12 6v3",
  customers: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 19a5 5 0 0 1 10 0M13 19a4 4 0 0 1 8 0",
  finance: "M4 7h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 11h16M8 15h3",
  administration: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 3v2M12 19v2M4.9 5.5l1.5 1.5M17.6 17l1.5 1.5M3 12h2M19 12h2M4.9 18.5l1.5-1.5M17.6 7 19.1 5.5",
  "/inbox": "M4 6h16v12H4zM4 7l8 6 8-6",
  "/work": "M8 6h8M8 12h8M8 18h5",
  "/reports": "M5 19V5M5 19h14M8 15l3-4 2 2 4-6",
  "/documents": "M7 3h7l5 5v13H7zM14 3v5h5",
  "/enquiries": "M5 6h14M5 12h14M5 18h9",
  "/cases": "M6 4h12v16H6zM9 8h6M9 12h6",
  "/recovery/completed": "M5 12l4 4 10-10",
  "/telloya/pipeline": "M4 16l5-5 3 3 8-8",
  "/telloya/setup": "M12 3v4M8 7h8M6 11h12v8H6z",
  "/telloya/services": "M5 16a7 7 0 0 1 14 0",
  "/telloya/calls": "M7 5h3l2 4-2 1a12 12 0 0 0 5 5l1-2 4 2v3a2 2 0 0 1-2 2A16 16 0 0 1 5 7a2 2 0 0 1 2-2z",
  "/guard/enquiries": "M5 6h14M5 12h14M5 18h9",
  "/guard/onboarding": "M12 3v4M8 7h8M6 11h12v8H6z",
  "/guard/businesses": "M4 20V9l8-5 8 5v11H4z",
  "/guard/checks": "M5 12l4 4 10-10",
  "/settings": "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  "/commercial": "M6 6h12v12H6zM6 10h12",
  "/records/duplicates": "M8 8h10v10H8zM6 6h10v10",
  "/privacy": "M12 3 5 6v5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z",
  "/complaints": "M6 6h12v9H9l-3 3z",
  "/incidents": "M12 4v8M12 16h.01",
  "/security": "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  "/activity": "M4 12h4l2-5 4 10 2-5h4",
  "/operations/jobs": "M5 19V5M5 19h14M8 15l3-4 2 2 4-6",
  "/settings/templates": "M7 3h7l5 5v13H7z",
  "/administration/catalogue": "M6 6h12v12H6zM6 10h12",
}

function NavIcon({ id }: { id: string }) {
  const d = iconPaths[id] ?? "M5 12h14"
  return <svg className="nav-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
}

/** Re-exported so a caller can ask which group the current route opens, without reading the JSX. */
export { activeNavGroup }
