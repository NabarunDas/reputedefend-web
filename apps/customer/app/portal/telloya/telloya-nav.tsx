"use client"

import { usePathname, useSearchParams } from "next/navigation"

const items = [
  { label: "Dashboard", href: "/portal/telloya", surface: "overview" },
  { label: "Calls", href: "/portal/telloya/calls", surface: "calls" },
  { label: "Enquiries", href: "/portal/telloya/enquiries", surface: "enquiries" },
  { label: "Usage", href: "/portal/telloya/usage", surface: "usage" },
  { label: "Settings", href: "/portal/telloya/settings", surface: "settings" },
] as const

function withLocation(href: string, location: string | null) {
  if (!location || !/^tl-[0-9a-f]{64}$/.test(location)) return href
  const join = href.includes("?") ? "&" : "?"
  return `${href}${join}location=${encodeURIComponent(location)}`
}

function visualHref(surface: string) {
  if (surface === "overview") return "/portal/telloya/visual"
  if (surface === "enquiries") return "/portal/telloya/visual?surface=enquiries"
  return `/portal/telloya/visual?surface=${surface}`
}

function current(pathname: string, href: string, surface: string, visualSurface: string | null, visual: boolean) {
  if (visual) {
    if (surface === "overview") return !visualSurface || visualSurface === "overview"
    if (surface === "enquiries") return visualSurface === "enquiries" || visualSurface === "enquiry"
    return visualSurface === surface
  }
  if (href === "/portal/telloya") return pathname === "/portal/telloya"
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function TelloyaNav() {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  const visual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const visualSurface = search.get("surface")
  const location = search.get("location")

  return (
    <nav className="telloya-nav" aria-label="Telloya workspace">
      <ul className="telloya-nav-list">
        {items.map(item => {
          const href = visual ? visualHref(item.surface) : withLocation(item.href, location)
          const active = current(pathname, item.href, item.surface, visualSurface, visual)
          return (
            <li key={item.surface}>
              <a
                className="telloya-nav-link"
                href={href}
                {...(active ? { "aria-current": "page" as const } : {})}
              >
                {item.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
