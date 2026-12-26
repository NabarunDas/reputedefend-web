"use client"

import { usePathname } from "next/navigation"
import { PortalLink } from "@/components/portal-link"
import { marketingOrigin } from "@/lib/brand"
import { withProductContext } from "@/lib/portal/product-context"

type IconName = "home" | "cases" | "file" | "shield" | "card" | "mail" | "user"

const workspace = [
  { label: "Dashboard", href: "/portal/recovery", surface: "dashboard", icon: "home" as const },
  { label: "My cases", href: "/portal/cases", surface: "cases", icon: "cases" as const },
  { label: "Documents", href: "/portal/documents", surface: "documents", icon: "file" as const },
  { label: "Permissions", href: "/portal/permissions", surface: "permissions", icon: "shield" as const },
] as const

const account = [
  { label: "Payments", href: "/portal/payments", surface: "payments", icon: "card" as const },
  { label: "Messages", href: "/portal/messages", surface: "messages", icon: "mail" as const },
  { label: "Account", href: "/portal/account", surface: "account", icon: "user" as const },
] as const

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
  if (name === "cases") {
    return (
      <svg {...common}>
        <rect x="4.5" y="5.5" width="15" height="13" rx="1.5" />
        <path d="M8 9.5h8M8 13h5" />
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
  if (name === "shield") {
    return (
      <svg {...common}>
        <path d="M12 3.5 5.5 6.2v5.4c0 4.1 2.8 6.7 6.5 8.4 3.7-1.7 6.5-4.3 6.5-8.4V6.2L12 3.5Z" />
        <path d="m9.5 12 1.8 1.8 3.4-3.6" />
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
  return (
    <svg {...common}>
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
    </svg>
  )
}

function linked(href: string) {
  return withProductContext(href, "recovery")
}

function activeSurface(pathname: string): string {
  if (pathname === "/portal/recovery" || pathname.startsWith("/portal/recovery/")) return "dashboard"
  if (pathname === "/portal/permissions" || pathname.startsWith("/portal/permissions/")) return "permissions"
  if (pathname === "/portal/documents" || pathname.startsWith("/portal/documents/")) return "documents"
  if (pathname === "/portal/cases" || pathname.startsWith("/portal/cases/")) return "cases"
  if (pathname === "/portal/payments" || pathname.startsWith("/portal/payments/")) return "payments"
  if (pathname === "/portal/messages" || pathname.startsWith("/portal/messages/")) return "messages"
  if (pathname === "/portal/account" || pathname.startsWith("/portal/account/")) return "account"
  return ""
}

export function RecoveryNav({ onNavigate, id }: { onNavigate?: () => void; id?: string }) {
  const pathname = usePathname() ?? ""
  const active = activeSurface(pathname)
  return (
    <nav className="telloya-nav" aria-label="Recovery workspace" id={id}>
      <p className="ty-nav-label">Your workspace</p>
      <ul className="telloya-nav-list">
        {workspace.map(item => (
          <li key={item.surface}>
            <PortalLink
              className="telloya-nav-link"
              href={linked(item.href)}
              onClick={onNavigate}
              {...(active === item.surface ? { "aria-current": "page" as const } : {})}
            >
              <span className="telloya-nav-icon"><NavIcon name={item.icon} /></span>
              <span className="telloya-nav-label">{item.label}</span>
            </PortalLink>
          </li>
        ))}
      </ul>
      <p className="ty-nav-label">Your products</p>
      <ul className="telloya-nav-list">
        <li>
          <PortalLink className="telloya-nav-link" href="/portal/products" onClick={onNavigate}>
            <span className="telloya-nav-label">My Products</span>
          </PortalLink>
        </li>
      </ul>
      <div className="telloya-nav-shared">
        <p className="telloya-nav-shared-label">Your account</p>
        <ul className="telloya-nav-shared-list">
          {account.map(item => (
            <li key={item.href}>
              <PortalLink
                className="telloya-nav-shared-link"
                href={linked(item.href)}
                onClick={onNavigate}
                {...(active === item.surface ? { "aria-current": "page" as const } : {})}
              >
                <span className="telloya-nav-icon"><NavIcon name={item.icon} /></span>
                <span className="telloya-nav-label">{item.label}</span>
              </PortalLink>
            </li>
          ))}
        </ul>
      </div>
      <div className="ty-help">
        <b>Need a hand?</b>
        <PortalLink href={`${marketingOrigin}/contact`}>Contact support</PortalLink>
      </div>
    </nav>
  )
}

export function RecoveryTabBar({ onMore }: { onMore: () => void }) {
  const pathname = usePathname() ?? ""
  const active = activeSurface(pathname)
  const tabs = workspace.slice(0, 3)
  const moreCurrent = active !== "" && !tabs.some(item => item.surface === active)
  const moreLabel = moreCurrent
    ? active === "permissions"
      ? "Permissions"
      : active === "payments"
        ? "Payments"
        : active === "messages"
          ? "Messages"
          : active === "account"
            ? "Account"
            : "More"
    : null
  return (
    <nav className="telloya-tabbar" aria-label="Recovery sections">
      {tabs.map(item => (
        <PortalLink
          key={item.surface}
          href={linked(item.href)}
          {...(active === item.surface ? { "aria-current": "page" as const } : {})}
        >
          {item.label}
        </PortalLink>
      ))}
      <button
        type="button"
        onClick={onMore}
        {...(moreCurrent ? { "aria-current": "true" as const } : {})}
      >
        More
        {moreLabel ? <span className="sr-only">, {moreLabel}</span> : null}
      </button>
    </nav>
  )
}
