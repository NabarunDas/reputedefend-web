// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { EnquiryLineProvider } from "./admin-enquiry-line"
import { AdminNav } from "./admin-nav"
import {
  activeNavGroup,
  adminNavigation,
  allNavLinks,
  breadcrumbsFor,
  linksIn,
  matchingNavLinks,
  workspaceForPath,
  type NavGroup,
} from "./admin-nav-model"
import "@testing-library/jest-dom/vitest"

vi.mock("next/link", () => ({
  default({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) {
    return <a href={href} {...props}>{children}</a>
  },
}))

afterEach(() => cleanup())

const legacy: Array<[string, string | null, string | null]> = [
  ["/", "Business overview", null],
  ["/search", null, null],
  ["/enquiries", "ProfileRelaunch enquiries", "ProfileRelaunch"],
  ["/enquiries/new", "ProfileRelaunch enquiries", "ProfileRelaunch"],
  ["/cases", "Active cases", "ProfileRelaunch"],
  ["/cases/case-1", "Active cases", "ProfileRelaunch"],
  ["/cases/case-1/evidence", "Active cases", "ProfileRelaunch"],
  ["/recovery", "ProfileRelaunch overview", "ProfileRelaunch"],
  ["/recovery/completed", "Completed cases", "ProfileRelaunch"],
  ["/guard", "Relaunch Guard overview", "Relaunch Guard"],
  ["/guard/enquiries", "Guard enquiries", "Relaunch Guard"],
  ["/guard/onboarding", "Guard onboarding", "Relaunch Guard"],
  ["/guard/businesses", "Protected businesses", "Relaunch Guard"],
  ["/guard/checks", "Checks and alerts", "Relaunch Guard"],
  ["/guard/checks/obligation-1", "Checks and alerts", "Relaunch Guard"],
  ["/guard/alerts", "Checks and alerts", "Relaunch Guard"],
  ["/guard/alerts/alert-1", "Checks and alerts", "Relaunch Guard"],
  ["/telloya", "Telloya overview", "Telloya"],
  ["/telloya/pipeline", "Sales pipeline", "Telloya"],
  ["/telloya/setup", "Customer setup", "Telloya"],
  ["/telloya/setup/VC-26-W6WUPJ", "Customer setup", "Telloya"],
  ["/commercial/setup", "Customer setup", "Telloya"],
  ["/telloya/services", "Services", "Telloya"],
  ["/telloya/calls", "Call operations", "Telloya"],
  ["/operations/telloya", "Call operations", "Telloya"],
  ["/records/client", "Customer records", "Customers"],
  ["/records/business/new", "Customer records", "Customers"],
  ["/records/duplicates", "Duplicate review", "Customers"],
  ["/documents", "Documents", "Customers"],
  ["/inbox", "Inbox", null],
  ["/communications", "Inbox", null],
  ["/conversations", "Inbox", null],
  ["/work", "Work queue", null],
  ["/tasks", "Work queue", null],
  ["/finance", "Finance overview", "Finance"],
  ["/money", "Finance overview", "Finance"],
  ["/commercial", "Quotes and orders", "Finance"],
  ["/commercial/solicitor-approval", "Quotes and orders", "Finance"],
  ["/reports", "Reports", null],
  ["/reports/open_cases", "Reports", null],
  ["/administration", "Administration overview", "Administration"],
  ["/administration/catalogue", "Business configuration", "Administration"],
  ["/settings", "Business settings", "Administration"],
  ["/settings/templates", "Communication templates", "Administration"],
  ["/privacy", "Privacy and retention", "Administration"],
  ["/security", "Security and audit", "Administration"],
  ["/operations/jobs", "System health and jobs", "Administration"],
  ["/complaints", "Complaints", "Administration"],
  ["/complaints/complaint-1", "Complaints", "Administration"],
  ["/incidents", "Incidents", "Administration"],
  ["/activity", "Activity", "Administration"],
]

function currentLinks() {
  return screen.getAllByRole("link").filter(link => link.getAttribute("aria-current") === "page")
}

function disclosure(name: string) {
  const summary = screen.getByText(name, { selector: "summary" })
  expect(summary.tagName).toBe("SUMMARY")
  expect(summary).not.toHaveAttribute("aria-current")
  const details = summary.closest("details")
  if (!details) throw new Error(`${name} is not a disclosure`)
  return details
}

describe("the navigation model", () => {
  it("leads with the business overview, then the lines of business, then shared services", () => {
    expect(adminNavigation.map(entry => entry.label)).toEqual([
      "Business overview",
      "ProfileRelaunch",
      "Relaunch Guard",
      "Telloya",
      "Customers",
      "Inbox",
      "Work queue",
      "Finance",
      "Reports",
      "Administration",
    ])
  })

  it("gives each line of business its own destinations", () => {
    const group = (id: string) => adminNavigation.find(entry => entry.kind === "group" && entry.id === id) as NavGroup
    expect(linksIn(group("recovery")).map(item => item.label)).toEqual(["Overview", "Enquiries", "Active cases", "Completed cases"])
    expect(linksIn(group("guard")).map(item => item.label)).toEqual(["Overview", "Enquiries", "Onboarding", "Protected businesses", "Checks and alerts"])
    expect(linksIn(group("telloya")).map(item => item.label)).toEqual(["Overview", "Sales pipeline", "Customer setup", "Services", "Call operations"])
    expect(linksIn(group("finance")).map(item => [item.label, item.href])).toEqual([
      ["Overview", "/finance"],
      ["Quotes and orders", "/commercial"],
    ])
    expect(linksIn(group("administration")).map(item => item.label)).toContain("Communication templates")
    expect(linksIn(group("administration")).map(item => item.label)).toContain("Privacy and retention")
    expect(linksIn(group("administration")).map(item => item.label)).toContain("Security and audit")
  })

  it("lets one destination own each legacy route", () => {
    for (const [pathname, label] of legacy) {
      const matches = matchingNavLinks(pathname)
      if (!label) {
        expect(matches).toEqual([])
        continue
      }
      expect(matches.map(item => item.accessibleName ?? item.label)).toEqual([label])
    }
  })

  it("keeps search out of the sidebar and does not invent a second finance or operations home", () => {
    const hrefs = allNavLinks().map(item => item.href)
    expect(hrefs).not.toContain("/search")
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })
})

describe("what the sidebar renders", () => {
  it.each(legacy.filter((entry): entry is [string, string, string | null] => entry[1] !== null))(
    "marks %s as %s",
    (pathname, label, group) => {
      render(<AdminNav pathname={pathname} />)
      const current = currentLinks()
      expect(current).toHaveLength(1)
      expect(current[0]).toHaveAccessibleName(label)
      expect(current[0]).toHaveAttribute("aria-current", "page")
      expect(current[0]).toBeVisible()
      if (group) {
        expect(screen.queryByText(group, { selector: "summary" })).toBeNull()
        expect(screen.getByText(group, { selector: ".admin-nav-group-label" })).toBeVisible()
        expect(activeNavGroup(pathname)?.label).toBe(group)
      }
    },
  )

  it("does not mark a sidebar link current on search", () => {
    render(<AdminNav pathname="/search" />)
    expect(screen.queryAllByRole("link").some(link => link.getAttribute("aria-current") === "page")).toBe(false)
  })

  it("lists every business line and expands only the selected one", () => {
    render(<AdminNav pathname="/" />)
    expect(screen.getByRole("link", { name: "ProfileRelaunch" })).toHaveAttribute("href", "/recovery")
    expect(screen.getByRole("link", { name: "Relaunch Guard" })).toHaveAttribute("href", "/guard")
    expect(screen.getByRole("link", { name: "Telloya" })).toHaveAttribute("href", "/telloya")
    expect(screen.queryByRole("link", { name: "Customer setup" })).toBeNull()
    expect(screen.queryByRole("link", { name: "ProfileRelaunch enquiries" })).toBeNull()
    const details = disclosure("Customers")
    expect(details).not.toHaveAttribute("open")
    fireEvent.click(screen.getByText("Customers", { selector: "summary" }))
    expect(details).toHaveAttribute("open")
    expect(screen.getByRole("link", { name: "Customer records" })).toBeVisible()
    fireEvent.click(screen.getByText("Customers", { selector: "summary" }))
    expect(details).not.toHaveAttribute("open")
  })

  it("shows Telloya destinations only after that workspace is selected", () => {
    render(<AdminNav pathname="/telloya" />)
    expect(screen.getByRole("link", { name: "Customer setup" })).toBeVisible()
    expect(screen.queryByRole("link", { name: "Active cases" })).toBeNull()
    expect(screen.queryByText("ProfileRelaunch", { selector: "summary" })).toBeNull()
  })

  it("keeps the Telloya destinations open on the synthetic preview", () => {
    render(<AdminNav pathname="/workspace/preview/telloya" />)
    const setup = screen.getByRole("link", { name: "Customer setup" })
    expect(setup).toBeVisible()
    expect(setup).not.toHaveAttribute("aria-current")
    expect(screen.queryByText("Telloya", { selector: "summary" })).toBeNull()
  })

  it("keeps Telloya expanded on customer setup, including the legacy paid setup route", () => {
    render(<AdminNav pathname="/commercial/setup" />)
    const setup = screen.getByRole("link", { name: "Customer setup" })
    expect(setup).toHaveAttribute("href", "/telloya/setup")
    expect(setup).toHaveAttribute("aria-current", "page")
    expect(currentLinks()).toHaveLength(1)
    expect(screen.queryByText("Telloya", { selector: "summary" })).toBeNull()
  })

  it("names the workspace in the breadcrumb without a second current page", () => {
    expect(breadcrumbsFor("/workspace/preview/telloya/setup").map(crumb => crumb.label)).toEqual([
      "Business overview",
      "Synthetic preview",
      "Telloya",
      "Customer setup",
    ])
    expect(breadcrumbsFor("/telloya/setup/VC-1").map(crumb => crumb.label)).toEqual([
      "Business overview",
      "Telloya",
      "Customer setup",
      "Customer",
    ])
    expect(breadcrumbsFor("/cases/case-1").map(crumb => crumb.label)).toEqual([
      "Business overview",
      "ProfileRelaunch",
      "Active cases",
      "Overview",
    ])
    expect(breadcrumbsFor("/cases/case-1/journey").map(crumb => crumb.label)).toEqual([
      "Business overview",
      "ProfileRelaunch",
      "Active cases",
      "Journey",
    ])
    expect(workspaceForPath("/commercial/setup")).toBe("telloya")
    expect(workspaceForPath("/cases/case-1")).toBe("recovery")
    expect(workspaceForPath("/guard/alerts/alert-1")).toBe("guard")
    expect(workspaceForPath("/money")).toBe("shared")
    expect(workspaceForPath("/")).toBe("overview")
    expect(workspaceForPath("/workspace/preview")).toBe("overview")
    expect(workspaceForPath("/workspace/preview/telloya")).toBe("telloya")
    expect(workspaceForPath("/workspace/preview/finance")).toBe("shared")
  })

  it("keeps Telloya selected for a Telloya enquiry from source and product, not the URL prefix", () => {
    const pathname = "/enquiries/22222222-2222-4222-8222-222222222222"
    const context = { enquiryLine: "telloya" as const }
    expect(workspaceForPath(pathname, context)).toBe("telloya")
    expect(matchingNavLinks(pathname, adminNavigation, context).map(item => item.accessibleName ?? item.label)).toEqual(["Sales pipeline"])
    expect(breadcrumbsFor(pathname, context).map(crumb => crumb.label)).toEqual([
      "Business overview",
      "Telloya",
      "Sales pipeline",
      "Enquiry",
    ])
    expect(breadcrumbsFor(pathname, context).find(crumb => crumb.label === "Sales pipeline")?.href).toBe("/telloya/pipeline")
    render(<EnquiryLineProvider initial="telloya"><AdminNav pathname={pathname} /></EnquiryLineProvider>)
    const current = currentLinks()
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAccessibleName("Sales pipeline")
    expect(current[0]).toHaveAttribute("href", "/telloya/pipeline")
    expect(screen.getByText("Telloya", { selector: ".admin-nav-group-label" })).toBeVisible()
    expect(screen.queryByText("ProfileRelaunch", { selector: ".admin-nav-group-label" })).toBeNull()
  })

  it("keeps ProfileRelaunch navigation for other enquiry records", () => {
    const pathname = "/enquiries/11111111-1111-4111-8111-111111111111"
    expect(workspaceForPath(pathname)).toBe("recovery")
    expect(workspaceForPath(pathname, { enquiryLine: "recovery" })).toBe("recovery")
    expect(matchingNavLinks(pathname).map(item => item.accessibleName ?? item.label)).toEqual(["ProfileRelaunch enquiries"])
    expect(breadcrumbsFor(pathname).map(crumb => crumb.label)).toEqual([
      "Business overview",
      "ProfileRelaunch",
      "ProfileRelaunch enquiries",
    ])
    expect(breadcrumbsFor(pathname, { enquiryLine: "recovery" }).map(crumb => crumb.label)).toEqual([
      "Business overview",
      "ProfileRelaunch",
      "ProfileRelaunch enquiries",
    ])
    render(<AdminNav pathname={pathname} />)
    expect(currentLinks()[0]).toHaveAccessibleName("ProfileRelaunch enquiries")
    expect(screen.getByText("ProfileRelaunch", { selector: ".admin-nav-group-label" })).toBeVisible()
  })
})
