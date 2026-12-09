"use client"

import { usePathname, useSearchParams } from "next/navigation"

const items = [
  { label: "Overview", href: "/portal/telloya", surface: "overview", icon: "home" },
  { label: "Calls", href: "/portal/telloya/calls", surface: "calls", icon: "phone" },
  { label: "Enquiries", href: "/portal/telloya/enquiries", surface: "enquiries", icon: "inbox" },
  { label: "My receptionist", href: "/portal/telloya/settings", surface: "settings", icon: "gear" },
  { label: "Usage & billing", href: "/portal/telloya/usage", surface: "usage", icon: "chart" },
] as const

const account = [
  { label: "Billing", href: "/portal/payments", icon: "card" },
  { label: "Support", href: "/portal/messages", icon: "mail" },
  { label: "Documents", href: "/portal/documents", icon: "file" },
  { label: "Account", href: "/portal/account", icon: "user" },
] as const

type IconName = (typeof items)[number]["icon"] | (typeof account)[number]["icon"] | "support"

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

function NavIcon({ name }: { name: IconName }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  }
  if (name === "home") {
    return (
      <svg {...common}>
        <path d="M4 10.5 12 4l8 6.5" />
        <path d="M6.5 9.75V20h11V9.75" />
      </svg>
    )
  }
  if (name === "phone") {
    return (
      <svg {...common}>
        <path d="M7.5 4.5h3l1.2 3.2-1.9 1.2a12.5 12.5 0 0 0 5.3 5.3l1.2-1.9 3.2 1.2v3a1.5 1.5 0 0 1-1.6 1.5A15.5 15.5 0 0 1 4.5 6.1a1.5 1.5 0 0 1 1.5-1.6Z" />
      </svg>
    )
  }
  if (name === "inbox") {
    return (
      <svg {...common}>
        <path d="M4.5 13.5 6.2 5.8A1.5 1.5 0 0 1 7.7 4.5h8.6a1.5 1.5 0 0 1 1.5 1.3l1.7 7.7" />
        <path d="M4.5 13.5h4.2l1.1 2h4.4l1.1-2h4.2V19a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 19v-5.5Z" />
      </svg>
    )
  }
  if (name === "chart") {
    return (
      <svg {...common}>
        <path d="M5 19V10" />
        <path d="M12 19V5" />
        <path d="M19 19v-7" />
      </svg>
    )
  }
  if (name === "card") {
    return (
      <svg {...common}>
        <rect x="3.5" y="6.5" width="17" height="11" rx="1.5" />
        <path d="M3.5 10.5h17" />
      </svg>
    )
  }
  if (name === "mail") {
    return (
      <svg {...common}>
        <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
        <path d="m4.5 7.5 7.5 6 7.5-6" />
      </svg>
    )
  }
  if (name === "file") {
    return (
      <svg {...common}>
        <path d="M7 4.5h7l4.5 4.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V6A1.5 1.5 0 0 1 7 4.5Z" />
        <path d="M14 4.5V9h4.5" />
      </svg>
    )
  }
  if (name === "user") {
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="3.25" />
        <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
      </svg>
    )
  }
  if (name === "support") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8" />
        <path d="M9.5 9.5a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5" />
        <path d="M12 17h.01" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M4.8 6.8l1.6 1.6M17.6 15.6l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 17.2l1.6-1.6M17.6 8.4l1.6-1.6" />
    </svg>
  )
}

export function TelloyaNav({
  onNavigate,
  id,
}: {
  onNavigate?: () => void
  id?: string
}) {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  const visual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const visualSurface = search.get("surface")
  const location = search.get("location")

  return (
    <nav className="telloya-nav" aria-label="Telloya workspace" id={id}>
      <ul className="telloya-nav-list">
        {items.map(item => {
          const href = visual ? visualHref(item.surface) : withLocation(item.href, location)
          const active = current(pathname, item.href, item.surface, visualSurface, visual)
          return (
            <li key={item.surface}>
              <a
                className="telloya-nav-link"
                href={href}
                onClick={onNavigate}
                {...(active ? { "aria-current": "page" as const } : {})}
              >
                <span className="telloya-nav-icon"><NavIcon name={item.icon} /></span>
                <span className="telloya-nav-label">{item.label}</span>
              </a>
            </li>
          )
        })}
      </ul>
      <div className="telloya-nav-shared">
        <p className="telloya-nav-shared-label">Your account</p>
        <ul className="telloya-nav-shared-list">
          {account.map(item => (
            <li key={item.href}>
              <a className="telloya-nav-shared-link" href={item.href} onClick={onNavigate}>
                <span className="telloya-nav-icon"><NavIcon name={item.icon} /></span>
                <span className="telloya-nav-label">{item.label}</span>
              </a>
            </li>
          ))}
        </ul>
        <a className="telloya-nav-support" href="/portal/messages" onClick={onNavigate}>
          <span className="telloya-nav-icon"><NavIcon name="support" /></span>
          <span>Contact support</span>
        </a>
      </div>
    </nav>
  )
}
