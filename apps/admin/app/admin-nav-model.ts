/**
 * Where an operator goes.
 *
 * One Admin application, four workspaces. Business overview is the front
 * door. ProfileRelaunch, Relaunch Guard and Telloya are the lines of
 * business. Customers, Inbox, Work queue, Finance, Reports and
 * Administration stay available from every workspace.
 *
 * This module does not rename a legacy route, hide a command, or decide who
 * may open a page. A path still has one current destination.
 */

export type NavMatch = (pathname: string) => boolean

export type NavLink = {
  kind: "link"
  href: string
  label: string
  /** Spoken name when the visible label is repeated in another workspace. */
  accessibleName?: string
  /** How loudly the link speaks when it sits at the top level. Nested links are quiet regardless. */
  weight: "primary" | "area" | "utility"
  match: NavMatch
}

export type NavSubgroup = {
  kind: "subgroup"
  label: string
  children: NavLink[]
}

export type NavGroup = {
  kind: "group"
  id: string
  label: string
  weight: "area" | "utility"
  children: Array<NavLink | NavSubgroup>
}

export type NavEntry = NavLink | NavGroup

export type WorkspaceId = "overview" | "recovery" | "guard" | "telloya" | "shared"

/** A path is this section, and not some longer path that merely begins with the same letters. */
function section(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`)
}

/**
 * Guard overview owns `/guard` and any Guard detail that is not Checks or Alerts.
 *
 * A prefix of `/guard` would also claim `/guard/checks` and `/guard/alerts`,
 * and then two links would both be the current page. Those two are matched
 * on their own, more specific, roots.
 */
function guardOverview(pathname: string): boolean {
  return section(pathname, "/guard")
    && !section(pathname, "/guard/checks")
    && !section(pathname, "/guard/alerts")
    && !section(pathname, "/guard/enquiries")
    && !section(pathname, "/guard/onboarding")
    && !section(pathname, "/guard/businesses")
}

/** Commercial quotes and orders stay together. Paid setup belongs to Telloya. */
function commercialOverview(pathname: string): boolean {
  return section(pathname, "/commercial") && !section(pathname, "/commercial/setup")
}

function customers(pathname: string): boolean {
  return section(pathname, "/records") && !section(pathname, "/records/duplicates")
}

function businessSettings(pathname: string): boolean {
  return section(pathname, "/settings") && !section(pathname, "/settings/templates")
}

/** A shortcut into a page another link already owns. It never takes aria-current. */
const shortcut: NavMatch = () => false

const link = (
  href: string,
  label: string,
  weight: NavLink["weight"],
  match: NavMatch = pathname => section(pathname, href),
  accessibleName?: string,
): NavLink => ({ kind: "link", href, label, weight, match, ...(accessibleName ? { accessibleName } : {}) })

export const adminNavigation: readonly NavEntry[] = [
  link("/", "Business overview", "primary", pathname => pathname === "/"),
  {
    kind: "group",
    id: "recovery",
    label: "ProfileRelaunch",
    weight: "area",
    children: [
      link("/recovery", "Overview", "utility", pathname => pathname === "/recovery", "ProfileRelaunch overview"),
      link("/enquiries", "Enquiries", "utility", pathname => section(pathname, "/enquiries"), "ProfileRelaunch enquiries"),
      link("/cases", "Active cases", "utility"),
      link("/recovery/completed", "Completed cases", "utility"),
    ],
  },
  {
    kind: "group",
    id: "guard",
    label: "Relaunch Guard",
    weight: "area",
    children: [
      link("/guard", "Overview", "utility", guardOverview, "Relaunch Guard overview"),
      link("/guard/enquiries", "Enquiries", "utility", pathname => section(pathname, "/guard/enquiries"), "Guard enquiries"),
      link("/guard/onboarding", "Onboarding", "utility", pathname => section(pathname, "/guard/onboarding"), "Guard onboarding"),
      link("/guard/businesses", "Protected businesses", "utility", pathname => section(pathname, "/guard/businesses"), "Protected businesses"),
      link("/guard/checks", "Checks and alerts", "utility", pathname => section(pathname, "/guard/checks") || section(pathname, "/guard/alerts")),
    ],
  },
  {
    kind: "group",
    id: "telloya",
    label: "Telloya",
    weight: "area",
    children: [
      link("/telloya", "Overview", "utility", pathname => pathname === "/telloya", "Telloya overview"),
      link("/telloya/pipeline", "Sales pipeline", "utility"),
      link(
        "/telloya/setup",
        "Customer setup",
        "utility",
        pathname => section(pathname, "/telloya/setup") || section(pathname, "/commercial/setup"),
      ),
      link("/telloya/services", "Services", "utility"),
      link(
        "/telloya/calls",
        "Call operations",
        "utility",
        pathname => section(pathname, "/telloya/calls") || section(pathname, "/operations/telloya"),
      ),
    ],
  },
  {
    kind: "group",
    id: "customers",
    label: "Customers",
    weight: "area",
    children: [
      link("/records/client", "Customer records", "utility", customers),
      link("/documents", "Documents", "utility"),
      link("/records/duplicates", "Duplicate review", "utility"),
    ],
  },
  link("/inbox", "Inbox", "area", pathname => pathname === "/inbox" || section(pathname, "/communications") || section(pathname, "/conversations")),
  link("/work", "Work queue", "area", pathname => pathname === "/work" || section(pathname, "/tasks")),
  {
    kind: "group",
    id: "finance",
    label: "Finance",
    weight: "area",
    children: [
      link("/finance", "Overview", "utility", pathname => pathname === "/finance" || section(pathname, "/money"), "Finance overview"),
      link("/commercial", "Quotes and orders", "utility", commercialOverview),
    ],
  },
  link("/reports", "Reports", "area"),
  {
    kind: "group",
    id: "administration",
    label: "Administration",
    weight: "utility",
    children: [
      link("/administration", "Overview", "utility", pathname => pathname === "/administration", "Administration overview"),
      link("/administration/catalogue", "Business configuration", "utility", pathname => pathname === "/administration/catalogue"),
      link("/settings/templates", "Communication templates", "utility"),
      link("/settings", "Business settings", "utility", businessSettings),
      link("/settings#guard", "Guard settings", "utility", shortcut),
      link("/administration#readiness", "Integration readiness", "utility", shortcut),
      link("/operations/jobs", "System health and jobs", "utility"),
      link("/privacy", "Privacy and retention", "utility"),
      link("/complaints", "Complaints", "utility"),
      link("/incidents", "Incidents", "utility"),
      link("/security", "Security and audit", "utility"),
      link("/activity", "Activity", "utility"),
    ],
  },
]

export const workspaceHomes: Record<Exclude<WorkspaceId, "shared">, string> = {
  overview: "/",
  recovery: "/recovery",
  guard: "/guard",
  telloya: "/telloya",
}

export function linksIn(node: NavLink | NavSubgroup | NavGroup): NavLink[] {
  if (node.kind === "link") return [node]
  if (node.kind === "subgroup") return node.children
  return node.children.flatMap(linksIn)
}

export function allNavLinks(entries: readonly NavEntry[] = adminNavigation): NavLink[] {
  return entries.flatMap(entry => entry.kind === "link" ? [entry] : linksIn(entry))
}

/** The links that own this path. A section anchor does not own the page it sits on. */
export function matchingNavLinks(pathname: string, entries: readonly NavEntry[] = adminNavigation): NavLink[] {
  return allNavLinks(entries).filter(item => item.match(pathname))
}

export function activeNavGroup(pathname: string, entries: readonly NavEntry[] = adminNavigation): NavGroup | undefined {
  return entries.find((entry): entry is NavGroup => entry.kind === "group" && linksIn(entry).some(item => item.match(pathname)))
}

export function workspaceForPath(pathname: string): WorkspaceId {
  if (section(pathname, "/workspace/preview")) {
    if (section(pathname, "/workspace/preview/telloya")) return "telloya"
    if (section(pathname, "/workspace/preview/recovery")) return "recovery"
    if (section(pathname, "/workspace/preview/guard")) return "guard"
    if (pathname === "/workspace/preview") return "overview"
    return "shared"
  }
  if (pathname === "/recovery" || section(pathname, "/recovery") || section(pathname, "/enquiries") || section(pathname, "/cases")) return "recovery"
  if (section(pathname, "/guard")) return "guard"
  if (
    section(pathname, "/telloya")
    || section(pathname, "/commercial/setup")
    || section(pathname, "/operations/telloya")
  ) return "telloya"
  if (pathname === "/" || pathname === "/search") return "overview"
  return "shared"
}

export function breadcrumbsFor(pathname: string): Array<{ href: string; label: string }> {
  const crumbs: Array<{ href: string; label: string }> = [{ href: "/", label: "Business overview" }]
  if (pathname === "/") return crumbs
  if (pathname === "/search") {
    crumbs.push({ href: "/search", label: "Search" })
    return crumbs
  }
  if (section(pathname, "/workspace/preview")) {
    crumbs.push({ href: "/workspace/preview", label: "Synthetic preview" })
    if (section(pathname, "/workspace/preview/telloya/setup")) {
      crumbs.push({ href: "/workspace/preview/telloya", label: "Telloya" }, { href: pathname, label: "Customer setup" })
      return crumbs
    }
    if (section(pathname, "/workspace/preview/telloya/pipeline")) {
      crumbs.push({ href: "/workspace/preview/telloya", label: "Telloya" }, { href: pathname, label: "Sales pipeline" })
      return crumbs
    }
    if (section(pathname, "/workspace/preview/recovery/case")) {
      crumbs.push({ href: "/workspace/preview/recovery", label: "ProfileRelaunch" }, { href: pathname, label: "Case" })
      return crumbs
    }
    const previewLabels: Record<string, string> = {
      "/workspace/preview/telloya": "Telloya",
      "/workspace/preview/recovery": "ProfileRelaunch",
      "/workspace/preview/guard": "Relaunch Guard",
      "/workspace/preview/customers": "Customers",
      "/workspace/preview/finance": "Finance",
      "/workspace/preview/inbox": "Inbox",
      "/workspace/preview/administration": "Administration",
    }
    const label = previewLabels[pathname]
    if (label) crumbs.push({ href: pathname, label })
    return crumbs
  }
  const match = matchingNavLinks(pathname)[0]
  const group = activeNavGroup(pathname)
  if (group) crumbs.push({ href: linksIn(group).find(item => item.match(item.href))?.href ?? match?.href ?? group.id, label: group.label })
  if (match && match.href !== crumbs[crumbs.length - 1]?.href) crumbs.push({ href: match.href, label: match.accessibleName ?? match.label })
  if (section(pathname, "/cases") && pathname !== "/cases") crumbs.push({ href: pathname, label: "Case" })
  if (section(pathname, "/telloya/setup") && pathname !== "/telloya/setup") crumbs.push({ href: pathname, label: "Customer" })
  if (section(pathname, "/guard/checks") && pathname !== "/guard/checks") crumbs.push({ href: pathname, label: "Check" })
  if (section(pathname, "/guard/alerts") && pathname !== "/guard/alerts") crumbs.push({ href: pathname, label: "Alert" })
  return crumbs
}
