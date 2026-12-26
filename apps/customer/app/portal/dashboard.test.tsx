// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PortalHome, PortalUnavailable } from "./portal-home"
import type { CustomerCaseRow, CustomerDashboard } from "@/lib/portal/cases/parse"

const submittedAt = "2026-10-08T12:00:00.000Z"

function row(overrides: Partial<CustomerCaseRow> = {}): CustomerCaseRow {
  return {
    reference: "PR-26-ABCDEF",
    caseType: "PROFILE_RECOVERY",
    serviceTrack: "GUIDED",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    status: "UNDER_REVIEW",
    workStage: "EVIDENCE_COLLECTION",
    submittedAt,
    closedAt: null,
    attentionItems: [{ code: "QUOTE_ACCEPTANCE", expiresAt: "2026-10-20T12:00:00.000Z" }],
    ...overrides,
  }
}

function dashboard(overrides: Partial<CustomerDashboard> = {}): CustomerDashboard {
  return {
    summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
    attentionCases: [],
    recentCases: [],
    ...overrides,
  }
}

afterEach(cleanup)

describe("customer dashboard", () => {
  it("shows the no-case copy and only the three summary terms", () => {
    render(<PortalHome dashboard={dashboard()} />)
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Tell us about your business" })).toHaveAttribute("href", "https://profilerelaunch.com/get-help")
    expect(screen.getByRole("heading", { level: 2, name: "No active cases" })).toBeTruthy()
    expect(screen.getByText("When you start a ProfileRelaunch case, it will appear here.")).toBeTruthy()
    const terms = screen.getAllByRole("term").map(item => item.textContent)
    expect(terms).toEqual(["Active cases", "Action required", "Amount due today", "Completed cases"])
    expect(screen.getAllByRole("definition").map(item => item.textContent)).toEqual(["0", "0", "£0.00", "0"])
    expect(screen.queryByRole("link", { name: "View all cases" })).toBeNull()
    expect(document.body.textContent).not.toMatch(/revenue|success rate/)
  })

  it("offers a progress action when active cases have no usable obligation", () => {
    const active = row({ attentionItems: [], serviceTrack: "UNDECIDED", locationName: null })
    render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 2, attentionCases: 0, previousCases: 0 },
      recentCases: [active, { ...active, reference: "RV-26-ABCDEF", caseType: "REVIEW_PROTECTION" }],
    })} />)
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Bakery" })).toBeTruthy()
    expect(screen.getByText("We're working on your case")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Nothing needed from you right now" })).toBeNull()
    expect(screen.queryByText("Undecided")).toBeNull()
    expect(screen.queryByText("everything is on track")).toBeNull()
  })

  it("describes one attention case without a fake action", () => {
    const item = row()
    render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
      attentionCases: [item],
      recentCases: [item],
    })} />)
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Bakery" })).toBeTruthy()
    expect(screen.getAllByText("Review your quote").length).toBeGreaterThan(0)
    expect(screen.getAllByText("PR-26-ABCDEF").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Harbour Bakery").length).toBeGreaterThan(0)
    expect(screen.getAllByText("High Street").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Profile Recovery").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Action needed").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Review your quote").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Available until 20 October 2026").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Review your quote in the customer portal.").length).toBeGreaterThan(0)
    const review = screen.getAllByRole("link", { name: "Review your service for PR-26-ABCDEF" })
    expect(review.length).toBeGreaterThan(0)
    expect(review[0]).toHaveAttribute("href", "/portal/cases/PR-26-ABCDEF/service")
    const viewCase = screen.getAllByRole("link", { name: "View case PR-26-ABCDEF" })
    expect(viewCase.length).toBeGreaterThan(0)
    expect(viewCase[0]).toHaveAttribute("href", "/portal/cases/PR-26-ABCDEF")
    expect(viewCase[0].textContent).toMatch(/View case/)
    expect(screen.queryByRole("button")).toBeNull()
    expect(document.body.textContent).not.toMatch(/QUOTE_ACCEPTANCE|UNDER_REVIEW|EVIDENCE_COLLECTION|issue description/)
  })

  it("pluralises several attention cases and links to the active list when more exist", () => {
    const items = ["PR-26-AAAAA2", "PR-26-AAAAA3", "PR-26-AAAAA4", "PR-26-AAAAA5", "PR-26-AAAAA6"].map(reference => row({ reference, attentionItems: [] }))
    items[0].attentionItems = [{ code: "EVIDENCE_REQUIRED", dueAt: "2026-10-08T12:00:00.000Z" }]
    render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 6, attentionCases: 6, previousCases: 1 },
      attentionCases: items,
      recentCases: items.slice(0, 3),
    })} />)
    expect(screen.getAllByText("Upload evidence").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Requested by 8 October 2026").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "View all active cases" })).toHaveAttribute("href", "/portal/cases?view=active")
    expect(screen.getAllByRole("list").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "Your cases" })).toBeTruthy()
  })

  it("keeps previous cases visible when nothing is active", () => {
    const previous = row({
      status: "CLOSED",
      workStage: "FINISHED",
      closedAt: "2026-10-09T12:00:00.000Z",
      attentionItems: [],
      serviceTrack: "MANAGED",
    })
    render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 0, attentionCases: 0, previousCases: 1 },
      recentCases: [previous],
    })} />)
    expect(screen.queryByRole("heading", { name: "No active cases" })).toBeNull()
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Bakery" })).toBeTruthy()
    expect(screen.getByText("View outcome and case summary")).toBeTruthy()
    expect(screen.getByText("Complete")).toBeTruthy()
    expect(screen.getByText("Managed Review")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View all cases" })).toHaveAttribute("href", "/portal/cases?view=all")
  })

  it("surfaces a published Guided pack, and does not invent one from CLOSED status", () => {
    const previous = row({
      status: "CLOSED",
      workStage: "FINISHED",
      closedAt: "2026-10-09T12:00:00.000Z",
      attentionItems: [],
      serviceTrack: "GUIDED",
      businessName: "Riverside Test Services",
    })
    const { unmount } = render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 0, attentionCases: 0, previousCases: 1 },
      recentCases: [previous],
    })} />)
    expect(screen.queryByText("Your submission pack is ready")).toBeNull()
    expect(screen.getByRole("heading", { level: 2, name: "Riverside Test Services" })).toBeTruthy()
    expect(screen.getByText("View outcome and case summary")).toBeTruthy()
    unmount()
    render(<PortalHome
      dashboard={dashboard({
        summary: { activeCases: 0, attentionCases: 0, previousCases: 1 },
        recentCases: [previous],
      })}
      publishedPackRefs={["PR-26-ABCDEF"]}
    />)
    expect(screen.getByRole("heading", { level: 2, name: "Riverside Test Services" })).toBeTruthy()
    expect(screen.getByText("Your submission pack is ready")).toBeTruthy()
    expect(screen.getAllByText("Riverside Test Services").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "View and download pack" })).toHaveAttribute("href", "/portal/cases/PR-26-ABCDEF/documents")
    expect(screen.queryByRole("heading", { name: "Nothing needed from you right now" })).toBeNull()
  })

  it("keeps a current obligation and an active case ahead of an older published pack", () => {
    const closed = row({
      status: "CLOSED",
      workStage: "FINISHED",
      closedAt: "2026-09-09T12:00:00.000Z",
      attentionItems: [],
      serviceTrack: "GUIDED",
      businessName: "Old Harbour",
    })
    const active = row({
      reference: "PR-26-NEWCASE",
      status: "UNDER_REVIEW",
      workStage: "PREPARATION",
      attentionItems: [],
      businessName: "New Harbour",
    })
    const { unmount } = render(<PortalHome
      dashboard={dashboard({
        summary: { activeCases: 1, attentionCases: 0, previousCases: 1 },
        recentCases: [closed, active],
      })}
      publishedPackRefs={["PR-26-ABCDEF"]}
    />)
    expect(screen.getByRole("heading", { level: 2, name: "New Harbour" })).toBeTruthy()
    expect(screen.getByText("We're working on your case")).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "View case PR-26-NEWCASE" })[0]).toHaveAttribute("href", "/portal/cases/PR-26-NEWCASE")
    expect(screen.queryByText("Your submission pack is ready")).toBeNull()
    unmount()
    const attention = row({
      reference: "PR-26-NEWCASE",
      attentionItems: [{ code: "EVIDENCE_REQUIRED", dueAt: "2026-10-20T12:00:00.000Z" }],
      businessName: "New Harbour",
    })
    render(<PortalHome
      dashboard={dashboard({
        summary: { activeCases: 1, attentionCases: 1, previousCases: 1 },
        attentionCases: [attention],
        recentCases: [closed, attention],
      })}
      publishedPackRefs={["PR-26-ABCDEF", "PR-26-NEWCASE"]}
    />)
    expect(screen.getByRole("heading", { level: 2, name: "New Harbour" })).toBeTruthy()
    expect(screen.getAllByText("Upload evidence").length).toBeGreaterThan(0)
    expect(screen.queryByText("Your submission pack is ready")).toBeNull()
  })

  it("does not advertise a pack for a cancelled case", () => {
    const cancelled = row({
      status: "CANCELLED",
      workStage: "FINISHED",
      attentionItems: [],
      serviceTrack: "GUIDED",
    })
    render(<PortalHome
      dashboard={dashboard({
        summary: { activeCases: 0, attentionCases: 0, previousCases: 1 },
        recentCases: [cancelled],
      })}
      publishedPackRefs={["PR-26-ABCDEF"]}
    />)
    expect(screen.queryByText("Your submission pack is ready")).toBeNull()
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Bakery" })).toBeTruthy()
    expect(screen.getByText("This case is closed")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View all cases" })).toHaveAttribute("href", "/portal/cases?view=all")
  })

  it("greets the signed-in customer and leaves the fallback unnamed", () => {
    const { unmount } = render(<PortalHome dashboard={dashboard()} accountName="Aarshav Das" />)
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back, Aarshav Das" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Documents" })).toBeNull()
    unmount()
    render(<PortalHome dashboard={dashboard()} accountName="My account" />)
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeTruthy()
  })

  it("keeps workspace destinations in navigation, not in the dashboard body", () => {
    render(<PortalHome dashboard={dashboard({
      summary: { activeCases: 1, attentionCases: 0, previousCases: 0 },
      recentCases: [row({ attentionItems: [] })],
    })} />)
    expect(screen.queryByRole("link", { name: "Documents" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Payments" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Messages" })).toBeNull()
    expect(screen.queryByRole("link", { name: /Guard/ })).toBeNull()
    expect(screen.getByRole("heading", { name: "Your cases" })).toBeTruthy()
  })

  it("shows a load failure instead of an empty workspace", () => {
    render(<PortalUnavailable />)
    expect(screen.getByRole("heading", { level: 1, name: "We couldn't load your customer space" })).toBeTruthy()
    expect(screen.getByText("Refresh the page and try again. If the problem continues, contact ProfileRelaunch.")).toBeTruthy()
    expect(screen.queryByText("When you start a ProfileRelaunch case, it will appear here.")).toBeNull()
    expect(screen.queryByText("customer_portal_dashboard_v1")).toBeNull()
  })
})
