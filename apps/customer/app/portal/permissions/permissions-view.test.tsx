// @vitest-environment jsdom
import React from "react"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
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
    expect(screen.getByText(/ProfileRelaunch will act next/)).toBeTruthy()
    expect(screen.queryByText("Waiting for ProfileRelaunch")).toBeNull()
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-QATEST/service")
    expect(screen.getByText("Google access")).toBeTruthy()
    expect(screen.getByText(/never ask for a Google password/)).toBeTruthy()
  })

  it("shows Not issued yet for agreements and does not invent Google access when records loaded empty", () => {
    render(<PermissionsView
      page={{ cases: [row()], nextCursor: null }}
      records={{ "RV-26-QATEST": { loaded: true, agreement: null, permission: null } }}
    />)
    expect(screen.getAllByText("Not issued yet").length).toBe(2)
    expect(screen.getByText("Not required yet")).toBeTruthy()
    expect(screen.getByText(/No action required from you/)).toBeTruthy()
    expect(screen.queryByText(/^No action required$/)).toBeNull()
  })

  it("keeps a required permission as the primary action", () => {
    render(<PermissionsView page={{
      cases: [row({
        attentionItems: [{ code: "CASE_PERMISSION", expiresAt: "2026-10-20T12:00:00.000Z" }],
      })],
      nextCursor: null,
    }} />)
    expect(screen.getAllByText(/Confirm case-management permission/).length).toBeGreaterThan(0)
    expect(screen.getByText(/You need to:/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Confirm case-management permission for RV-26-QATEST" }))
      .toHaveAttribute("href", "/portal/cases/RV-26-QATEST/service#permission")
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = [
      readFileSync(join(process.cwd(), "app/globals.css"), "utf8"),
      readFileSync(join(process.cwd(), "app/telloya-design.css"), "utf8"),
    ].join("\n")
    for (const width of [320, 390, 768, 1024, 1440]) {
      writeFileSync(`${OUT}/customer-permissions-${width}.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-permissions — ${width}px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:${width}px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    }
  })

  it("does not treat AUTHORIZATION_REQUIRED as accepted without agreement records", () => {
    const card = presentPermissionCard(row(), { loaded: true, agreement: null, permission: null })
    expect(card.agreement).toBe("not_issued")
    expect(card.permission).toBe("not_issued")
    expect(card.google).toBe("not_yet_required")
    expect(card.outstanding).toBe("No action required from you")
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
    })).toMatchObject({ agreement: "revoked", permission: "unavailable", google: "unknown", historicalActivation: false })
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

  it("does not infer Not required yet for a historically activated case without a permission record", () => {
    const omitted = presentPermissionCard(row({ workStage: "READY_TO_SUBMIT" }), {
      loaded: true,
      agreement: null,
      permission: null,
    })
    expect(omitted.historicalActivation).toBe(true)
    expect(omitted.permission).toBe("not_issued")
    expect(omitted.google).toBe("unknown")

    const unverified = presentPermissionCard(row({ workStage: "READY_TO_SUBMIT" }), {
      loaded: true,
      agreement: null,
      permission: null,
      google: { status: "unverified" },
    })
    expect(unverified.google).toBe("unverified")
    expect(unverified.google).not.toBe("not_yet_required")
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
    expect(card.google).toBe("unknown")
    expect(card.historicalActivation).toBe(true)
    expect(card.outstanding).toBe("Status not yet confirmed")
  })

  it("uses the case Google record instead of the work stage", () => {
    const accepted = {
      title: "Case-management permission",
      body: "Body",
      scope: "Scope text for this case.",
      versionNumber: 1,
      status: "accepted" as const,
      acceptedAt: submittedAt,
      canAccept: false,
      canDecline: false,
    }
    const verified = presentPermissionCard(row({ workStage: "READY_TO_SUBMIT" }), {
      loaded: true,
      agreement: { ...accepted, title: "Service agreement" },
      permission: accepted,
      google: { status: "verified" },
    })
    expect(verified.google).toBe("verified")
    expect(verified.historicalActivation).toBe(true)
    expect(verified.outstanding).toBe("No action required from you")

    const revoked = presentPermissionCard(row({ workStage: "FINISHED" }), {
      loaded: true,
      agreement: { ...accepted, title: "Service agreement" },
      permission: accepted,
      google: { status: "revoked" },
    })
    expect(revoked.google).toBe("revoked")
    expect(revoked.historicalActivation).toBe(true)

    const unverified = presentPermissionCard(row(), {
      loaded: true,
      agreement: { ...accepted, title: "Service agreement" },
      permission: accepted,
      google: { status: "unverified" },
    })
    expect(unverified.google).toBe("unverified")
    expect(unverified.outstanding).toBe("No action required from you")
  })
})
