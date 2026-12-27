// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PermissionsView, presentPermissionCard } from "./permissions-view"
import type { CustomerCaseRow } from "@/lib/portal/cases/parse"
import type { ServiceAgreement } from "@/lib/portal/service/parse"

const submittedAt = "2026-10-08T12:00:00.000Z"

function row(overrides: Partial<CustomerCaseRow> = {}): CustomerCaseRow {
  return {
    reference: "RV-26-QATEST",
    caseType: "REVIEW_PROTECTION",
    serviceTrack: "MANAGED",
    businessName: "North Harbour Clinic",
    locationName: "High Street",
    status: "UNDER_REVIEW",
    workStage: "AUTHORIZATION_REQUIRED",
    submittedAt,
    closedAt: null,
    attentionItems: [],
    ...overrides,
  }
}

afterEach(cleanup)

describe("permissions page", () => {
  it("shows case cards with agreement, permission and Google status", () => {
    render(<PermissionsView page={{
      cases: [row()],
      nextCursor: null,
    }} />)
    expect(screen.getByRole("heading", { name: "North Harbour Clinic" })).toBeTruthy()
    expect(screen.getByText("RV-26-QATEST · Managed Review")).toBeTruthy()
    expect(screen.getAllByText("Status not yet confirmed").length).toBeGreaterThan(0)
    expect(screen.getByText("ProfileRelaunch")).toBeTruthy()
    expect(screen.queryByText("Waiting for ProfileRelaunch")).toBeNull()
    expect(screen.getByRole("link", { name: "Open service and permissions for RV-26-QATEST" })).toHaveAttribute("href", "/portal/cases/RV-26-QATEST/service")
    expect(screen.getByText(/never ask for a Google password/)).toBeTruthy()
  })

  it("shows Not issued yet and No action required when records loaded empty", () => {
    render(<PermissionsView
      page={{ cases: [row()], nextCursor: null }}
      records={{ "RV-26-QATEST": { loaded: true, agreement: null, permission: null } }}
    />)
    expect(screen.getAllByText("Not issued yet").length).toBe(3)
    expect(screen.getByText("No action required")).toBeTruthy()
    expect(screen.queryByText("Status not yet confirmed")).toBeNull()
  })

  it("keeps a required permission as the primary action", () => {
    render(<PermissionsView page={{
      cases: [row({
        attentionItems: [{ code: "CASE_PERMISSION", expiresAt: "2026-10-20T12:00:00.000Z" }],
      })],
      nextCursor: null,
    }} />)
    expect(screen.getByText("Confirm case-management permission")).toBeTruthy()
    expect(screen.getByText("You")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Confirm case-management permission for RV-26-QATEST" }))
      .toHaveAttribute("href", "/portal/cases/RV-26-QATEST/service#permission")
  })

  it("does not treat AUTHORIZATION_REQUIRED as accepted without agreement records", () => {
    const card = presentPermissionCard(row(), { loaded: true, agreement: null, permission: null })
    expect(card.agreement).toBe("not_issued")
    expect(card.permission).toBe("not_issued")
    expect(card.google).toBe("not_issued")
    expect(card.outstanding).toBe("No action required")
  })

  it("shows revoked and expired authorisations from records", () => {
    const revoked: ServiceAgreement = {
      title: "Service agreement",
      body: "Body",
      scope: "Scope text for this case.",
      versionNumber: 1,
      status: "revoked",
      acceptedAt: submittedAt,
      canAccept: false,
      canDecline: false,
    }
    const expired: ServiceAgreement = { ...revoked, status: "unavailable" }
    expect(presentPermissionCard(row({ workStage: "PREPARATION" }), {
      loaded: true,
      agreement: revoked,
      permission: expired,
    })).toMatchObject({ agreement: "revoked", permission: "unavailable", google: "not_issued", historicalActivation: false })
  })

  it("marks Guided Google and case-management permission as not applicable", () => {
    const card = presentPermissionCard(row({
      serviceTrack: "GUIDED",
      workStage: "PAYMENT_REQUIRED",
    }), { loaded: true, agreement: null, permission: null })
    expect(card.permission).toBe("not_applicable")
    expect(card.google).toBe("not_applicable")
    expect(card.historicalActivation).toBe(false)
  })

  it("does not treat later work stages as current Google access", () => {
    const card = presentPermissionCard(row({ workStage: "READY_TO_SUBMIT" }), {
      loaded: true,
      agreement: {
        title: "Service agreement",
        body: "Body",
        scope: "Scope text for this case.",
        versionNumber: 1,
        status: "accepted",
        acceptedAt: submittedAt,
        canAccept: false,
        canDecline: false,
      },
      permission: {
        title: "Case-management permission",
        body: "Body",
        scope: "Scope text for this case.",
        versionNumber: 1,
        status: "accepted",
        acceptedAt: submittedAt,
        canAccept: false,
        canDecline: false,
      },
    })
    expect(card.google).toBe("not_issued")
    expect(card.historicalActivation).toBe(true)
    expect(card.outstanding).toBe("No action required")
  })
})
