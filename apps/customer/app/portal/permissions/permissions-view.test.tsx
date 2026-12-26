// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import { PermissionsView } from "./permissions-view"
import type { CustomerCaseRow } from "@/lib/portal/cases/parse"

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
    expect(screen.getByText("Google Manager access verification")).toBeTruthy()
    expect(screen.getByText("ProfileRelaunch")).toBeTruthy()
    expect(screen.getByText("Waiting for ProfileRelaunch")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View service setup for RV-26-QATEST" })).toHaveAttribute("href", "/portal/cases/RV-26-QATEST/service")
    expect(screen.getByText(/never ask for a Google password/)).toBeTruthy()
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
})
