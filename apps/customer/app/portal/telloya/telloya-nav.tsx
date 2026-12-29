"use client"

import { createContext, useContext, type ReactNode } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PortalLink } from "@/components/portal-link"
import { withProductContext } from "@/lib/portal/product-context"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
import type { TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"
import type { TelloyaNavState } from "./telloya-phase-action"

const EMPTY_NAV: TelloyaNavState = { phase: "unknown", setupReferences: [], dashboardPreview: false, entitlementKnown: false }
const TelloyaPhaseContext = createContext<TelloyaNavState>(EMPTY_NAV)
const SETUP_REFERENCE = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/

/** One entitlement read, supplied by the portal shell, for the sidebar and the tab bar. */
export function TelloyaPhaseProvider({ initial, children }: { initial: TelloyaNavState; children: ReactNode }) {
  return <TelloyaPhaseContext.Provider value={initial}>{children}</TelloyaPhaseContext.Provider>
}

const overview = { label: "Dashboard", href: "/portal/telloya", surface: "overview", icon: "home" } as const
const calls = { label: "Call history", href: "/portal/telloya/calls", surface: "calls", icon: "phone" } as const
const enquiries = { label: "Enquiries", href: "/portal/telloya/enquiries", surface: "enquiries", icon: "inbox" } as const
const receptionist = { label: "My receptionist", href: "/portal/telloya/settings", surface: "settings", icon: "gear" } as const
const operationalItems = [overview, calls, enquiries, receptionist] as const

const account = [
  { label: "Usage & billing", href: "/portal/telloya/usage", surface: "usage", icon: "chart" },
  { label: "Messages", href: "/portal/messages", surface: "messages", icon: "mail" },
  { label: "Account", href: "/portal/account", surface: "account", icon: "user" },
] as const

type IconName = "home" | "phone" | "inbox" | "gear" | "chart" | "mail" | "user" | "support" | "card" | "file"
type NavSurface = "setup" | "overview" | "calls" | "enquiries" | "settings" | "connection" | "usage" | "messages" | "account"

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

function phaseForPath(pathname: string, state: string | null, supplied: TelloyaNavPhase): TelloyaNavPhase {
  if (!pathname.includes("/visual")) return supplied
  if (pathname.startsWith("/portal/onboarding/setup")) return "setup"
  if (state === "pending" || state === "review") return "setup"
  if (state === "suspended") return "history"
  return "operational"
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

function useTelloyaPlaces() {
  const navState = useContext(TelloyaPhaseContext)
  const phase = navState.phase
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  const telloyaVisual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const visual = telloyaVisual || pathname.includes("/visual")
  const visualSurface = search.get("surface")
  const visualReview = visual && search.get("state") === "review"
  const location = search.get("location")
  const reference = pathname.match(/^\/portal\/onboarding\/setup\/([^/]+)\//)?.[1]
  const pathReference = reference && !["visual", "questionnaire", "preferences", "receptionist", "connection"].includes(reference) && SETUP_REFERENCE.test(reference)
    ? reference
    : null
  const entitled = navState.setupReferences.filter(item => SETUP_REFERENCE.test(item))
  const setupReference = pathReference ?? (entitled.length === 1 ? entitled[0] : null)
  const resolved = phaseForPath(pathname, search.get("state"), phase)
  const workspace: TelloyaNavPhase = resolved === "unknown"
    ? pathname.startsWith("/portal/onboarding/setup")
      ? "setup"
      : pathname.startsWith("/portal/telloya")
        ? "operational"
        : "unknown"
    : resolved
  const active: NavSurface | "" = pathname.includes("/connection") || visualSurface === "connection"
    ? "connection"
    : pathname.includes("/receptionist") || (workspace !== "operational" && workspace !== "history" && (pathname.includes("/settings") || visualSurface === "settings"))
      ? "settings"
      : pathname.includes("/calls") || visualSurface === "calls"
        ? "calls"
        : pathname.includes("/enquiries") || visualSurface === "enquiries" || visualSurface === "enquiry"
          ? "enquiries"
            : pathname.includes("/usage") || visualSurface === "usage" || pathname.startsWith("/portal/payments")
              ? "usage"
            : pathname.includes("/messages")
              ? "messages"
              : pathname.includes("/account")
                ? "account"
                : (workspace === "operational" || workspace === "history") && (pathname.includes("/settings") || visualSurface === "settings")
                  ? "settings"
                  : pathname === "/portal/telloya" || (telloyaVisual && (!visualSurface || visualSurface === "overview"))
                    ? "overview"
                    : pathname.startsWith("/portal/onboarding/setup")
                      ? "setup"
                      : ""

  const setupHref = visualReview
    ? "/portal/onboarding/setup/visual?state=review"
    : visual && pathname.startsWith("/portal/onboarding/setup")
      ? "/portal/onboarding/setup/visual"
      : "/portal/onboarding/setup"
  const receptionistHref = setupReference
    ? `/portal/onboarding/setup/${setupReference}/receptionist`
    : visual && pathname.startsWith("/portal/onboarding/setup")
      ? "/portal/onboarding/setup/receptionist/visual"
      : null
  const connectionHref = setupReference
    ? `/portal/onboarding/setup/${setupReference}/connection`
    : visual && pathname.startsWith("/portal/onboarding/setup")
      ? "/portal/onboarding/setup/connection/visual"
      : null

  const operational = workspace === "operational" || workspace === "history"
  const previewHref = visualReview ? "/portal/telloya/visual?state=review" : visual ? visualHref("overview") : "/portal/telloya"
  const showPreview = (navState.dashboardPreview || visualReview) && workspace === "setup"
  const primary: { label: string; href: string; surface: NavSurface; icon: IconName }[] = operational
    ? operationalItems.map(item => ({
        ...item,
        href: visual ? visualHref(item.surface) : withLocation(item.href, location),
      }))
    : [
        ...(showPreview ? [{ label: "Dashboard preview", href: previewHref, surface: "overview" as const, icon: "home" as const }] : []),
        { label: "Setup Centre", href: setupHref, surface: "setup", icon: "home" },
        ...(receptionistHref ? [{ label: "Review receptionist", href: receptionistHref, surface: "settings" as const, icon: "gear" as const }] : []),
        ...(connectionHref ? [{ label: "Telephone connection", href: connectionHref, surface: "connection" as const, icon: "phone" as const }] : []),
      ]

  return { active, operational, primary, visual, workspace }
}

export function TelloyaNav({
  onNavigate,
  id,
}: {
  onNavigate?: () => void
  id?: string
}) {
  const { active, operational, primary, visual } = useTelloyaPlaces()
  return (
    <nav className="telloya-nav" aria-label="Telloya workspace" id={id}>
      <p className="ty-nav-label">Your workspace</p>
      <ul className="telloya-nav-list">
        {primary.map(item => (
          <li key={item.surface}>
            <PortalLink
              className="telloya-nav-link"
              href={item.href}
              onClick={onNavigate}
              {...(active === item.surface ? { "aria-current": "page" as const } : {})}
            >
              <span className="telloya-nav-icon"><NavIcon name={item.icon} /></span>
              <span className="telloya-nav-label">{item.label}</span>
            </PortalLink>
          </li>
        ))}
      </ul>
      <div className="telloya-nav-shared">
        <p className="telloya-nav-shared-label">Your account</p>
        <ul className="telloya-nav-shared-list">
          {account.map(item => (
            <li key={item.href}>
              <PortalLink
                className="telloya-nav-shared-link"
                href={visual && item.surface === "usage" ? visualHref("usage") : withProductContext(item.href, "telloya")}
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
        <p>{operational
          ? "Questions about calls or your receptionist can go to the team from here."
          : "We\u2019re here to help you get set up."}</p>
        {telloyaContactHref
          ? <a href={telloyaContactHref}>Contact Telloya support</a>
          : <PortalLink href={withProductContext("/portal/messages", "telloya")}>View messages</PortalLink>}
      </div>
    </nav>
  )
}

export function TelloyaTabBar({
  onMore,
}: {
  onMore: () => void
}) {
  const { active, primary } = useTelloyaPlaces()
  const tabs = primary.slice(0, 3)
  const moreCurrent = active !== "" && !tabs.some(item => item.surface === active)
  const moreLabel = moreCurrent
    ? active === "usage"
      ? "Usage & billing"
      : active === "settings"
        ? "My receptionist"
        : active === "messages"
          ? "Messages"
          : active === "account"
            ? "Account"
            : "More"
    : null
  return (
    <nav className="telloya-tabbar" aria-label="Telloya sections">
      {tabs.map(item => {
        const short = item.label === "Telephone connection" ? "Connection"
          : item.label === "Review receptionist" ? "Review"
          : item.label === "Setup Centre" ? "Setup"
          : item.label === "Dashboard preview" ? "Preview"
          : item.label === "Call history" ? "Calls"
          : item.label
        return (
          <PortalLink
            key={item.surface}
            href={item.href}
            {...(active === item.surface ? { "aria-current": "page" as const } : {})}
          >
            {short === item.label ? item.label : <><span aria-hidden="true">{short}</span><span className="sr-only">{item.label}</span></>}
          </PortalLink>
        )
      })}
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
