// @vitest-environment jsdom
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { ukDate } from "@/lib/admin/activity"
import { AuthorizationPanel } from "./authorization-forms"
import type { CaseAuthorization } from "@/lib/authorization/model"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("../../records/forms", () => ({
  CommandForm: ({ children, submitLabel }: { children?: React.ReactNode; submitLabel: string }) => <form>{children}<button type="submit">{submitLabel}</button></form>,
  Reason: ({ label = "Reason for this change" }: { label?: string }) => <label>{label}<textarea name="reason" /></label>,
}))

afterEach(() => cleanup())

const data = {
  caseId: "55555555-5555-4555-8555-555555555555",
  reference: "PR-1",
  customerId: "22222222-2222-4222-8222-222222222222",
  businessId: "33333333-3333-4333-8333-333333333333",
  locationId: "44444444-4444-4444-8444-444444444444",
  track: "MANAGED",
  stage: "AUTHORIZATION_REQUIRED",
  emailMasked: "a***@example.com",
  membershipStatus: "verified",
  readiness: {
    businessAuthorityVerified: true, customerEmailVerified: true, serviceAgreementAccepted: false,
    caseManagementPermissionActive: false, managerAccessVerified: false, managedTrack: true, authorizationReady: false,
  },
  readinessNote: "not payment",
  agreements: [],
  authorizations: [],
  actions: [],
  managerAccess: null,
} as CaseAuthorization

describe("authorization panel", () => {
  it("keeps Manager access independent and never asks for a Google password or OTP", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={data} />)
    expect(screen.getByRole("heading", { name: "Agreements & permissions" })).toBeTruthy()
    expect(screen.getByText(/Use only owner-approved service wording/)).toBeTruthy()
    expect(screen.getByText(/Never request or record the customer's Google password/)).toBeTruthy()
    expect(document.querySelector("input[type=password], input[autocomplete=one-time-code], input[name=password], input[name=otp]")).toBeNull()
    expect(screen.queryByPlaceholderText(/password|one-time|otp/i)).toBeNull()
    expect(document.body.textContent).not.toMatch(/Customer accepted|Mark as paid|Submit to Google/i)
    expect(screen.getByText(/Managed authorisation readiness/)).toBeTruthy()
  })
  it("shows the exact issued snapshot for Admin review", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      agreements: [{
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "SERVICE_AGREEMENT",
        versionNumber: 1,
        title: "Managed recovery service agreement",
        body: "Exact owner-approved body for this snapshot.",
        scope: "Restore the listed Google Business Profile for this case only.",
        contentHash: "ab".repeat(32),
        createdAt: "2026-09-18T12:00:00.000Z",
      }],
    }} />)
    expect(screen.getByText("Exact owner-approved body for this snapshot.")).toBeTruthy()
    expect(screen.getByText(new RegExp(`SHA-256 ${"ab".repeat(32)}`))).toBeTruthy()
    expect(screen.getByText(/Service agreement · version 1/)).toBeTruthy()
    expect(screen.getByText(`Created ${ukDate("2026-09-18T12:00:00.000Z")}`)).toBeTruthy()
    expect(screen.queryByText(/^SERVICE_AGREEMENT ·/)).toBeNull()
  })
  it("shows human-readable permission labels and UK dates, with technical codes in audit information", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      authorizations: [{
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "CASE_MANAGEMENT_PERMISSION",
        status: "ACTIVE",
        acceptedAt: "2026-09-18T12:00:00.000Z",
        acceptedEmailMasked: "a***@example.com",
        source: "CUSTOMER_OTP",
        agreementVersionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        recordVersion: 1,
        revokedAt: null,
      }],
      managerAccess: {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        status: "VERIFIED",
        accessLevel: "MANAGER",
        verifiedAt: "2026-09-18T12:00:00.000Z",
        evidence: "Recorded from the Google listing.",
        recordVersion: 1,
        revokedAt: null,
      },
    }} />)
    expect(screen.getByRole("heading", { name: "Case-management permission · Active" })).toBeTruthy()
    expect(screen.getByText(`Accepted ${ukDate("2026-09-18T12:00:00.000Z")} · a***@example.com · Customer email verification`)).toBeTruthy()
    expect(screen.getByText(/Business authority · Verified/)).toBeTruthy()
    expect(screen.getByText("Current: Verified · Manager")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "CASE_MANAGEMENT_PERMISSION · ACTIVE" })).toBeNull()
    expect(screen.getByText("Kind CASE_MANAGEMENT_PERMISSION")).toBeTruthy()
    expect(screen.getByText("Source CUSTOMER_OTP")).toBeTruthy()
  })
  it("marks Managed permission and Manager access as not applicable on Guided cases", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      track: "GUIDED",
      readiness: { ...data.readiness, managedTrack: false, authorizationReady: false },
    }} />)
    expect(screen.getByText(/not applicable on this Guided case/)).toBeTruthy()
    expect(screen.queryByText(/Record Manager access verified/)).toBeNull()
    expect(screen.queryByRole("option", { name: "Case-management permission" })).toBeNull()
    expect(screen.getByText(/Create service agreement action/)).toBeTruthy()
  })
  it("offers a customer case-access link without inventing a dashboard", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      actions: [{
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "CASE_ACCESS",
        status: "OPEN",
        expiresAt: "2026-09-30T12:00:00.000Z",
        createdAt: "2026-09-28T12:00:00.000Z",
        agreementVersionId: null,
        authorizationId: null,
        recordVersion: 1,
      }],
    }} />)
    expect(screen.getByText("Issue customer case-access link")).toBeTruthy()
    expect(screen.getByText(/An open case-access action already exists/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/dashboard|billing|upload evidence/i)
  })
  it("offers labelled DEV QA simulation only on the designated fixture", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      reference: "RV-26-QATEST",
      readiness: { ...data.readiness, serviceAgreementAccepted: true, caseManagementPermissionActive: true },
    }} />)
    expect(screen.getByText(/DEV QA ONLY — record a case-scoped rehearsal note/)).toBeTruthy()
    expect(screen.getByText(/not write genuine Google verification/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Record simulated rehearsal note" })).toBeTruthy()
    expect(screen.getByText(/Owner review draft/)).toBeTruthy()
    expect(screen.queryByText("Select a draft for owner review")).toBeNull()
  })
  it("offers labelled DEV isolated templates on a Harbour QA case when the server allows them", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      reference: "RV-26-ZEPMNB",
    }} allowDevIsolated />)
    expect(screen.getAllByText(/DEV isolated/).length).toBeGreaterThan(0)
    expect(screen.getByText(/DEV isolated fixture wording is available/)).toBeTruthy()
    expect(screen.queryByText(/No approved operative template is available. Draft wording/)).toBeNull()
    expect(screen.queryByText(/No approved operative template is selectable/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/Meadow Test Clinic/)
    expect(document.body.textContent).not.toContain("harbour@example.com")
  })

  it("preselects case-management permission when that is the recommended next action", () => {
    render(<AuthorizationPanel
      caseId={data.caseId}
      data={data}
      recommendedKind="CASE_MANAGEMENT_PERMISSION"
    />)
    expect((screen.getByLabelText("Agreement kind") as HTMLSelectElement).value).toBe("CASE_MANAGEMENT_PERMISSION")
    expect(screen.getByRole("button", { name: "Create case-management permission" })).toBeTruthy()
    expect(screen.getByText("Create service agreement or case-management permission action").closest("details")?.open).toBe(true)
  })

  it("shows the issued waiting action instead of opening the creation form", () => {
    const agreementId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    render(<AuthorizationPanel
      caseId={data.caseId}
      data={{
        ...data,
        agreements: [{
          id: agreementId,
          kind: "SERVICE_AGREEMENT",
          versionNumber: 1,
          title: "Managed recovery service agreement",
          body: "Exact owner-approved body for this snapshot.",
          scope: "Restore the listed Google Business Profile for this case only.",
          contentHash: "ab".repeat(32),
          createdAt: "2026-09-18T12:00:00.000Z",
        }],
        actions: [{
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          kind: "AGREEMENT_ACCEPTANCE",
          status: "OPEN",
          expiresAt: "2099-09-30T12:00:00.000Z",
          createdAt: "2026-09-28T12:00:00.000Z",
          agreementVersionId: agreementId,
          authorizationId: null,
          recordVersion: 1,
        }],
      }}
      waitingKind="SERVICE_AGREEMENT"
      nowIso="2026-09-29T12:00:00.000Z"
    />)
    expect(screen.getByRole("heading", { name: "Waiting for customer acceptance" })).toBeTruthy()
    expect(screen.getByText(/A service agreement action has already been issued/)).toBeTruthy()
    expect(document.getElementById("waiting-service-agreement")).toBeTruthy()
    expect(screen.getByText("Create service agreement or case-management permission action").closest("details")?.open).toBeFalsy()
    expect(screen.queryByText(/Create service agreement or case-management permission action/)?.closest("details")?.querySelector("form")).toBeTruthy()
  })

  it("keeps the permission waiting card on the issued permission action", () => {
    const permissionId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    render(<AuthorizationPanel
      caseId={data.caseId}
      data={{
        ...data,
        agreements: [{
          id: permissionId,
          kind: "CASE_MANAGEMENT_PERMISSION",
          versionNumber: 1,
          title: "Case-management permission",
          body: "Exact owner-approved permission wording.",
          scope: "This permission covers only this case.",
          contentHash: "cd".repeat(32),
          createdAt: "2026-09-18T12:00:00.000Z",
        }],
        actions: [{
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          kind: "AGREEMENT_ACCEPTANCE",
          status: "OPEN",
          expiresAt: "2099-09-30T12:00:00.000Z",
          createdAt: "2026-09-28T12:00:00.000Z",
          agreementVersionId: permissionId,
          authorizationId: null,
          recordVersion: 1,
        }],
      }}
      waitingKind="CASE_MANAGEMENT_PERMISSION"
    />)
    expect(document.getElementById("waiting-case-permission")).toBeTruthy()
    expect(screen.getByText(/A case-management permission action has already been issued/)).toBeTruthy()
    expect(screen.getByText("Create service agreement or case-management permission action").closest("details")?.open).toBeFalsy()
  })

  it("does not treat an expired issued action as still outstanding acceptance", () => {
    const agreementId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    render(<AuthorizationPanel
      caseId={data.caseId}
      data={{
        ...data,
        agreements: [{
          id: agreementId,
          kind: "SERVICE_AGREEMENT",
          versionNumber: 1,
          title: "Managed recovery service agreement",
          body: "Exact owner-approved body for this snapshot.",
          scope: "Restore the listed Google Business Profile for this case only.",
          contentHash: "ab".repeat(32),
          createdAt: "2026-09-18T12:00:00.000Z",
        }],
        actions: [{
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          kind: "AGREEMENT_ACCEPTANCE",
          status: "OPEN",
          expiresAt: "2026-09-20T12:00:00.000Z",
          createdAt: "2026-09-18T12:00:00.000Z",
          agreementVersionId: agreementId,
          authorizationId: null,
          recordVersion: 1,
        }],
      }}
      waitingKind="SERVICE_AGREEMENT"
      nowIso="2026-09-21T12:00:00.000Z"
    />)
    expect(screen.getByText(/This issued service agreement action has expired/)).toBeTruthy()
    expect(screen.getByText("Create service agreement or case-management permission action").closest("details")?.open).toBeFalsy()
  })

  it("does not offer isolated templates from the case reference alone", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      reference: "RV-26-QATEST",
    }} />)
    expect(screen.queryByText(/DEV isolated/)).toBeNull()
  })

  it("does not offer simulated Google access on the preserved Meadow case", () => {
    render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      reference: "RV-26-KVCR8E",
      readiness: { ...data.readiness, serviceAgreementAccepted: true, caseManagementPermissionActive: true },
    }} />)
    expect(screen.getByText(/Meadow DEV case is preserved/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Record simulated Manager access" })).toBeNull()
  })

  it("writes authorization panel HTML at the review viewports", () => {
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    mkdirSync(OUT, { recursive: true })
    const view = render(<AuthorizationPanel caseId={data.caseId} data={{
      ...data,
      reference: "RV-26-QATEST",
      readiness: { ...data.readiness, serviceAgreementAccepted: true, caseManagementPermissionActive: true },
    }} allowDevIsolated />)
    const body = view.container.innerHTML
    expect(body).toContain("DEV isolated")
    expect(body).toContain("Owner review draft")
    expect(body).not.toContain("Meadow Test Clinic")
    for (const width of [320, 390, 768, 1024, 1440]) {
      writeFileSync(`${OUT}/admin-authorization-${width}.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>admin-authorization — ${width}px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:${width}px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${body}</div></body></html>`)
    }
    writeFileSync(`${OUT}/admin-authorization-1440-zoom200.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>admin-authorization — 1440px zoom 200</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:1440px;margin:0 auto;padding:1.5rem;zoom:2}</style>
</head><body><div class="preview-frame">${body}</div></body></html>`)
    view.unmount()
  })
})
