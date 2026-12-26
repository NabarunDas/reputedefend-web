// @vitest-environment jsdom
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PortalHome } from "./portal-home"
import { CaseWorkspace } from "./cases/[reference]/case-workspace"
import { ActionClient } from "../action/[actionId]/action-client"
import type { CustomerCaseRow } from "@/lib/portal/cases/parse"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

const OUT = "/opt/cursor/artifacts/profilerelaunch-recovery-previews"
const css = [
  readFileSync(join(process.cwd(), "app/globals.css"), "utf8"),
  readFileSync(join(process.cwd(), "app/telloya-design.css"), "utf8"),
].join("\n")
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
    attentionItems: [],
    ...overrides,
  }
}

function page(title: string, width: number, body: string, zoom = 1) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — ${width}px</title>
<style>${css}</style>
<style>
  html, body { margin: 0; background: #f7f8f3; }
  .preview-frame { width: ${width}px; margin: 0 auto; zoom: ${zoom}; background: #f7f8f3; }
</style>
</head>
<body>
<div class="preview-frame">${body}</div>
</body>
</html>`
}

describe("Recovery visual previews", () => {
  it("writes dashboard and workspace HTML at the review viewports", () => {
    mkdirSync(OUT, { recursive: true })
    const attention = row({
      attentionItems: [{ code: "EVIDENCE_REQUIRED", dueAt: "2026-10-20T12:00:00.000Z" }],
    })
    const closed = row({
      reference: "PR-26-OLDONE",
      status: "CLOSED",
      workStage: "FINISHED",
      closedAt: "2026-10-09T12:00:00.000Z",
      attentionItems: [],
    })
    const dashboard = renderToStaticMarkup(
      <PortalHome
        dashboard={{
          summary: { activeCases: 1, attentionCases: 1, previousCases: 1 },
          attentionCases: [attention],
          recentCases: [attention, closed],
        }}
        accountName="Alex Morgan"
        publishedPackRefs={["PR-26-ABCDEF"]}
      />,
    )
    const setup = renderToStaticMarkup(
      <PortalHome
        dashboard={{
          summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
          attentionCases: [row({
            reference: "RV-26-KVCR8E",
            caseType: "REVIEW_PROTECTION",
            serviceTrack: "MANAGED",
            businessName: "Meadow Test Clinic",
            locationName: null,
            attentionItems: [{ code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" }],
          })],
          recentCases: [],
        }}
        accountName="Alex"
      />,
    )
    expect(setup).toContain("Accept your service agreement")
    expect(setup).toContain("Accept the service agreement for RV-26-KVCR8E")
    expect(setup).not.toMatch(/We(?:'|&#x27;)ll let you know when your next action is ready/)
    expect(setup).toContain("Managed Review")
    const workspace = renderToStaticMarkup(
      <CaseWorkspace
        detail={{
          found: true,
          case: { ...attention, outcomeCode: null },
          timeline: [{ code: "CASE_RECEIVED", occurredAt: submittedAt }],
          timelineTruncated: false,
        }}
        packHref="/portal/cases/PR-26-ABCDEF/documents"
        packPublished
      />,
    )
    expect(dashboard).toContain("Upload evidence")
    expect(dashboard).not.toContain("Your submission pack is ready")
    expect(workspace).toContain("What happens next")
    expect(workspace).not.toContain("Your pack is ready")
    const widths = [320, 390, 768, 1024, 1440]
    for (const width of widths) {
      writeFileSync(`${OUT}/dashboard-${width}.html`, page("dashboard", width, dashboard))
      writeFileSync(`${OUT}/setup-dashboard-${width}.html`, page("setup-dashboard", width, setup))
      writeFileSync(`${OUT}/workspace-${width}.html`, page("workspace", width, workspace))
    }
    writeFileSync(`${OUT}/dashboard-1440-zoom200.html`, page("dashboard", 1440, dashboard, 2))
    writeFileSync(`${OUT}/workspace-1440-zoom200.html`, page("workspace", 1440, workspace, 2))

    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const otp = render(<ActionClient actionId={actionId} preview={{ phase: "otp", otpSent: true, maskedEmail: "a***@example.com" }} />)
    const invalid = render(<ActionClient actionId={actionId} preview={{ phase: "unavailable", message: "This link is no longer valid." }} />)
    expect(otp.container.textContent).toMatch(/code|verify/i)
    expect(invalid.container.textContent).toMatch(/no longer valid|unavailable|expired/i)
    writeFileSync(`${OUT}/action-otp-390.html`, page("action-otp", 390, otp.container.innerHTML))
    writeFileSync(`${OUT}/action-otp-1440.html`, page("action-otp", 1440, otp.container.innerHTML))
    writeFileSync(`${OUT}/action-invalid-390.html`, page("action-invalid", 390, invalid.container.innerHTML))
    writeFileSync(`${OUT}/action-invalid-1440.html`, page("action-invalid", 1440, invalid.container.innerHTML))
    otp.unmount()
    invalid.unmount()
  }, 20_000)
})
