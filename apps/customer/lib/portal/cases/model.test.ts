import { describe, expect, it } from "vitest"
import { presentAttention, presentCase, presentDashboardHero, publishedPackReferences, customerCaseState, caseTypeLabel, dashboardHistoryCounts, serviceLabel, formatPortalDate, formatPortalDateTime, attentionIntro, calmActiveCopy, statusLabel } from "./model"
import type { CustomerCaseRow } from "./parse"

const base: CustomerCaseRow = {
  reference: "PR-26-ABCDEF",
  caseType: "PROFILE_RECOVERY",
  serviceTrack: "UNDECIDED",
  businessName: "Harbour Bakery",
  locationName: "High Street",
  status: "UNDER_REVIEW",
  workStage: "EVIDENCE_COLLECTION",
  submittedAt: "2026-10-08T12:00:00.000Z",
  closedAt: null,
  attentionItems: [],
}

describe("customer case presentation", () => {
  it("maps case type and service labels and hides an undecided track", () => {
    expect(caseTypeLabel("PROFILE_RECOVERY")).toBe("Profile Recovery")
    expect(caseTypeLabel("REVIEW_PROTECTION")).toBe("Review Protection")
    expect(serviceLabel("GUIDED")).toBe("Guided service")
    expect(serviceLabel("GUIDED", "PROFILE_RECOVERY")).toBe("Guided Relaunch")
    expect(serviceLabel("GUIDED", "REVIEW_PROTECTION")).toBe("Guided Review")
    expect(serviceLabel("MANAGED")).toBe("Managed service")
    expect(serviceLabel("MANAGED", "PROFILE_RECOVERY")).toBe("Managed Relaunch")
    expect(serviceLabel("MANAGED", "REVIEW_PROTECTION")).toBe("Managed Review")
    expect(serviceLabel("UNDECIDED")).toBeNull()
  })

  it("formats dates in UK form", () => {
    expect(formatPortalDate("2026-10-08T12:00:00.000Z")).toBe("8 October 2026")
    expect(formatPortalDateTime("2026-10-04T12:00:00.000Z")).toBe("4 Oct 2026, 13:00")
    expect(formatPortalDateTime("2026-01-15T00:30:00Z")).toBe("15 Jan 2026, 00:30")
    expect(formatPortalDateTime("2026-10-25T00:30:00Z")).toBe("25 Oct 2026, 01:30")
  })

  it("resolves coarse state in the required order", () => {
    const attention = [{ code: "QUOTE_ACCEPTANCE" as const, expiresAt: "2026-10-08T12:00:00.000Z" }]
    expect(customerCaseState("CANCELLED", "FINISHED", 1)).toBe("CANCELLED")
    expect(customerCaseState("CLOSED", "FINISHED", 1)).toBe("COMPLETE")
    expect(customerCaseState("AWAITING_CUSTOMER", "EVIDENCE_COLLECTION", 1)).toBe("ACTION_NEEDED")
    expect(customerCaseState("UNDER_REVIEW", "WAITING_GOOGLE", 0)).toBe("WAITING_GOOGLE")
    expect(customerCaseState("UNDER_REVIEW", "SUBMITTED", 0)).toBe("SUBMITTED")
    expect(customerCaseState("RECEIVED", "INITIAL_REVIEW", 0)).toBe("RECEIVED")
    expect(customerCaseState("RECEIVED", "EVIDENCE_COLLECTION", 0)).toBe("IN_PROGRESS")
    expect(customerCaseState("UNDER_REVIEW", "INITIAL_REVIEW", 0)).toBe("IN_PROGRESS")
    expect(customerCaseState("AWAITING_CUSTOMER", "PAYMENT_REQUIRED", 0)).toBe("IN_PROGRESS")
    expect(customerCaseState("RECOMMENDATION_READY", "ASSESSMENT_READY", 0)).toBe("IN_PROGRESS")
    expect(statusLabel("ACTION_NEEDED")).toBe("Action needed")
    expect(statusLabel(customerCaseState("UNDER_REVIEW", "WAITING_GOOGLE", 0))).toBe("Waiting for Google")
    expect(presentCase({ ...base, status: "CLOSED", workStage: "FINISHED", closedAt: "2026-10-09T12:00:00.000Z", attentionItems: attention }).statusLabel).toBe("Complete")
    expect(presentCase({ ...base, status: "CANCELLED", workStage: "FINISHED", attentionItems: attention }).statusLabel).toBe("Cancelled")
  })

  it("uses the eight attention sentences and does not hand raw enums to the presented case", () => {
    const due = "2026-10-08T12:00:00.000Z"
    expect(presentAttention({ code: "EVIDENCE_REQUIRED", dueAt: due }, "PR-26-ABCDEF")).toEqual({
      label: "Upload evidence",
      timing: "Requested by 8 October 2026",
      support: "Upload the requested evidence in your customer portal.",
      href: "/portal/cases/PR-26-ABCDEF/documents",
      actionLabel: "Upload evidence for PR-26-ABCDEF",
    })
    expect(presentAttention({ code: "EVIDENCE_REQUIRED", dueAt: null }).timing).toBeNull()
    expect(presentAttention({ code: "EVIDENCE_REQUIRED", dueAt: null }).href).toBeNull()
    const portalActions = [
      ["QUOTE_ACCEPTANCE", "Review your quote", "Review your quote in the customer portal."],
      ["SERVICE_AGREEMENT", "Accept your service agreement", "Review your Service Agreement in the customer portal."],
      ["CASE_PERMISSION", "Confirm case-management permission", "Review your case management permission in the customer portal."],
    ] as const
    const actionLabels = {
      QUOTE_ACCEPTANCE: "Review your service for PR-26-ABCDEF",
      SERVICE_AGREEMENT: "Accept the service agreement for PR-26-ABCDEF",
      CASE_PERMISSION: "Confirm case-management permission for PR-26-ABCDEF",
    } as const
    const fragments = {
      QUOTE_ACCEPTANCE: "#quote",
      SERVICE_AGREEMENT: "#agreement",
      CASE_PERMISSION: "#permission",
    } as const
    for (const [code, label, support] of portalActions) {
      expect(presentAttention({ code, expiresAt: due }, "PR-26-ABCDEF")).toEqual({
        label,
        timing: "Available until 8 October 2026",
        support,
        href: `/portal/cases/PR-26-ABCDEF/service${fragments[code]}`,
        actionLabel: actionLabels[code],
      })
      expect(presentAttention({ code, expiresAt: due }).href).toBeNull()
      expect(presentAttention({ code, expiresAt: due }, "PR-26-PERMIS").href).toBeNull()
      expect(presentAttention({ code, expiresAt: due }, "PR-26-PERMIS").actionLabel).toBeNull()
    }
    const paymentActions = [
      ["GUIDED_PAYMENT", "Complete your payment"],
      ["MANAGED_PAYMENT_SETUP", "Managed fee follows verified successful removal"],
      ["PAYMENT_RECOVERY", "Complete payment authentication"],
      ["INVOICE_PAYMENT", "Pay your invoice"],
    ] as const
    const paymentSupport = {
      GUIDED_PAYMENT: "Complete your payment in the customer portal.",
      MANAGED_PAYMENT_SETUP: "The Managed success fee is invoiced only after the contractually defined and verified successful removal. No automatic card charge.",
      PAYMENT_RECOVERY: "Complete payment authentication in the customer portal.",
      INVOICE_PAYMENT: "Open your invoice from the customer portal.",
    } as const
    for (const [code, label] of paymentActions) {
      expect(presentAttention({ code, expiresAt: due }, "PR-26-ABCDEF")).toEqual({
        label,
        timing: "Available until 8 October 2026",
        support: paymentSupport[code],
        href: "/portal/cases/PR-26-ABCDEF/payments",
        actionLabel: "Open payments for PR-26-ABCDEF",
      })
      expect(presentAttention({ code, expiresAt: due }).href).toBeNull()
    }
    expect(presentAttention({ code: "MANAGED_PAYMENT_SETUP", expiresAt: due }, "PR-26-ABCDEF", "PROFILE_RECOVERY")).toMatchObject({
      label: "Managed fee follows verified successful restoration",
      support: "The Managed success fee is invoiced only after the contractually defined and verified successful restoration. No automatic card charge.",
    })
    expect(presentAttention({ code: "MANAGED_PAYMENT_SETUP", expiresAt: due }, "RV-26-ABCDEF", "REVIEW_PROTECTION")).toMatchObject({
      label: "Managed fee follows verified successful removal",
      support: "The Managed success fee is invoiced only after the contractually defined and verified successful removal. No automatic card charge.",
    })
    const presented = presentCase({ ...base, serviceTrack: "MANAGED", attentionItems: [{ code: "QUOTE_ACCEPTANCE", expiresAt: due }] })
    expect(presented).toMatchObject({
      caseTypeLabel: "Profile Recovery",
      serviceLabel: "Managed Relaunch",
      statusLabel: "Action needed",
      startedLabel: "Started 8 October 2026",
    })
    expect(JSON.stringify(presented)).not.toMatch(/PROFILE_RECOVERY|UNDER_REVIEW|EVIDENCE_COLLECTION|QUOTE_ACCEPTANCE|UNDECIDED/)
  })

  it("pluralises the dashboard sentences", () => {
    expect(attentionIntro(1)).toBe("One of your cases has a step for you.")
    expect(attentionIntro(2)).toBe("Some of your cases have steps for you.")
    expect(calmActiveCopy(1)).toBe("We're working on your active case. No action needed from you. Our team is handling the next step.")
    expect(calmActiveCopy(2)).toBe("We're working on your active cases. No action needed from you. Our team is handling the next step.")
  })

  it("derives pack availability from published Guided files, not CLOSED status", () => {
    expect(publishedPackReferences([
      { reference: "PR-26-ABCDEF", serviceTrack: "GUIDED" },
      { reference: "PR-26-ABCDEF", serviceTrack: "GUIDED" },
      { reference: "PR-26-MANAGE", serviceTrack: "MANAGED" },
    ])).toEqual(["PR-26-ABCDEF"])
    const closed = { ...base, status: "CLOSED" as const, workStage: "FINISHED" as const, serviceTrack: "GUIDED" as const }
    const active = { ...base, reference: "PR-26-NEWCASE", attentionItems: [] }
    expect(presentDashboardHero({ attention: [], recent: [closed] })?.title).toBe("View outcome and case summary")
    expect(presentDashboardHero({
      attention: [],
      recent: [closed],
      publishedPackRefs: new Set(["PR-26-ABCDEF"]),
    })?.title).toBe("Your submission pack is ready")
    expect(presentDashboardHero({
      attention: [],
      recent: [closed, active],
      publishedPackRefs: new Set(["PR-26-ABCDEF"]),
    })).toMatchObject({ title: "We're reviewing your request", href: "/portal/cases/PR-26-NEWCASE" })
    expect(presentDashboardHero({
      attention: [{ ...active, attentionItems: [{ code: "EVIDENCE_REQUIRED", dueAt: "2026-10-20T12:00:00.000Z" }] }],
      recent: [closed],
      publishedPackRefs: new Set(["PR-26-ABCDEF"]),
    })?.title).toBe("Upload evidence")
    expect(presentDashboardHero({
      attention: [],
      recent: [{
        ...base,
        reference: "RV-26-KVCR8E",
        serviceTrack: "MANAGED",
        workStage: "AUTHORIZATION_REQUIRED",
        attentionItems: [],
      }],
    })).toMatchObject({
      title: "We're setting up your service",
      kind: "setup",
      badge: "Service setup",
      body: "No action needed from you. Our team is handling the next step.",
    })
    expect(presentDashboardHero({
      attention: [{
        ...base,
        caseType: "REVIEW_PROTECTION",
        serviceTrack: "MANAGED",
        attentionItems: [{ code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" }],
      }],
      recent: [],
    })).toMatchObject({
      title: "Accept your service agreement",
      kind: "action",
      href: "/portal/cases/PR-26-ABCDEF/service#agreement",
      actionLabel: "Accept the service agreement for PR-26-ABCDEF",
    })
    expect(presentDashboardHero({
      attention: [{
        ...base,
        attentionItems: [{ code: "CASE_PERMISSION", expiresAt: "2026-10-20T12:00:00.000Z" }],
      }],
      recent: [],
    })).toMatchObject({
      title: "Confirm case-management permission",
      kind: "action",
      actionLabel: "Confirm case-management permission for PR-26-ABCDEF",
    })
    expect(JSON.stringify(presentDashboardHero({
      attention: [{
        ...base,
        attentionItems: [{ code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" }],
      }],
      recent: [],
    }))).not.toMatch(/We'll let you know when your next action is ready/)
    expect(dashboardHistoryCounts([
      { ...base, status: "CLOSED", workStage: "FINISHED", closedAt: "2026-10-09T12:00:00.000Z" },
    ], 1)).toEqual({ completed: 1, cancelled: 0, complete: true })
    expect(dashboardHistoryCounts([
      { ...base, status: "CLOSED", workStage: "FINISHED", closedAt: "2026-10-09T12:00:00.000Z" },
    ], 4)).toEqual({ completed: 1, cancelled: 0, complete: false })
    expect(presentDashboardHero({
      attention: [],
      recent: [{ ...closed, status: "CANCELLED" }],
      publishedPackRefs: new Set(["PR-26-ABCDEF"]),
    })?.title).toBe("This case is closed")
  })
})
