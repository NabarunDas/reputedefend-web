import { afterEach, describe, expect, it, vi } from "vitest"
import { caseDestination } from "@/lib/case-flow/destinations"
import type { CaseNextAction } from "@/lib/case-flow/model"
import { actionPanelLabel, actionPanelTarget, caseProgressionControlsExpanded } from "./presentation"

const CASE_ID = "55555555-5555-4555-8555-555555555555"

const DEV = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "develop",
  SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
}

const PRODUCTION = {
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "develop",
  SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co",
}

const OTHER_PREVIEW = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "cursor/other-branch-8c12",
  SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
}

function stubLane(env: Record<string, string>) {
  vi.stubEnv("VERCEL_ENV", env.VERCEL_ENV)
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", env.VERCEL_GIT_COMMIT_REF)
  vi.stubEnv("SUPABASE_URL", env.SUPABASE_URL)
}

function action(id: CaseNextAction["id"], destination = caseDestination("CASE", CASE_ID)): CaseNextAction {
  return {
    id,
    label: "Verify Google Manager access",
    description: "Confirm that Google Manager access is recorded.",
    owner: "ADMIN",
    state: "ACTION_REQUIRED",
    priorityBand: "ADMIN_ACTION",
    dueAt: null,
    overdue: false,
    destination,
    reasonCodes: [],
  }
}

afterEach(() => { vi.unstubAllEnvs() })

describe("actionPanelTarget", () => {
  it("sends Google access verification to the Journey activation panel on DEV Preview", () => {
    stubLane(DEV)
    const target = actionPanelTarget(action("VERIFY_MANAGER_ACCESS"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#google-access`,
      label: "Open Google access verification",
    })
    expect(actionPanelLabel(action("VERIFY_MANAGER_ACCESS"))).toBe("Open Google access verification")
  })

  it("keeps Google access verification on the case cockpit in Production", () => {
    stubLane(PRODUCTION)
    const target = actionPanelTarget(action("VERIFY_MANAGER_ACCESS"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}#google-access`,
      label: "Open Google access verification",
    })
  })

  it("keeps Google access verification on the case cockpit on other Preview branches", () => {
    stubLane(OTHER_PREVIEW)
    const target = actionPanelTarget(action("VERIFY_MANAGER_ACCESS"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}#google-access`,
      label: "Open Google access verification",
    })
  })

  it("sends Complete business screening to the Journey verification workspace on DEV Preview", () => {
    stubLane(DEV)
    const target = actionPanelTarget(action("COMPLETE_BUSINESS_SCREENING"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/journey?step=VERIFICATION#journey-workspace`,
      label: "Complete business screening",
    })
  })

  it("sends evidence review to the Journey evidence step on DEV Preview", () => {
    stubLane(DEV)
    const target = actionPanelTarget(action("REVIEW_EVIDENCE"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/journey?step=EVIDENCE_REVIEW`,
      label: "Review submitted evidence",
    })
  })

  it("keeps a dedicated evidence destination on the evidence workspace", () => {
    stubLane(PRODUCTION)
    const target = actionPanelTarget(
      action("RESOLVE_EVIDENCE_THREAT", caseDestination("CASE_EVIDENCE", CASE_ID)),
      CASE_ID,
    )
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/evidence`,
      label: "Review submitted evidence",
    })
  })

  it("sends agreement issuance to the agreements panel on DEV Preview", () => {
    stubLane(DEV)
    const target = actionPanelTarget(action("ISSUE_SERVICE_AGREEMENT"), CASE_ID)
    expect(target?.href).toBe(`/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#issue-service-agreement`)
    expect(target?.label).toBe("Issue service agreement")
  })

  it("sends waiting-for-acceptance to the issued action, not the creation form", () => {
    stubLane(DEV)
    expect(actionPanelTarget(action("WAIT_FOR_SERVICE_AGREEMENT"), CASE_ID)?.href)
      .toBe(`/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#waiting-service-agreement`)
    expect(actionPanelTarget(action("WAIT_FOR_CASE_PERMISSION"), CASE_ID)?.href)
      .toBe(`/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#waiting-case-permission`)
    expect(actionPanelTarget(action("ISSUE_CASE_PERMISSION"), CASE_ID)?.href)
      .toBe(`/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#issue-case-permission`)
  })

  it("expands Progress case only for a CaseFlow progression performed in that section", () => {
    expect(caseProgressionControlsExpanded({ ...action("ADVANCE_TO_PREPARATION"), priorityBand: "PROGRESSION" })).toBe(true)
    expect(caseProgressionControlsExpanded({ ...action("ADVANCE_TO_ASSESSMENT"), priorityBand: "PROGRESSION" })).toBe(true)
    expect(caseProgressionControlsExpanded(action("REVIEW_NEW_CASE"))).toBe(false)
    expect(caseProgressionControlsExpanded({ ...action("REVIEW_OUTCOME"), priorityBand: "ADMIN_ACTION" })).toBe(false)
    expect(caseProgressionControlsExpanded({ ...action("CREATE_PREPARED_PACK"), priorityBand: "PROGRESSION" })).toBe(false)
    expect(caseProgressionControlsExpanded({ ...action("CREATE_QUOTE"), priorityBand: "JOURNEY" })).toBe(false)
    expect(caseProgressionControlsExpanded(null)).toBe(false)
  })

  it("sends agreement issuance to the cockpit authorisation section in Production", () => {
    stubLane(PRODUCTION)
    const target = actionPanelTarget(action("ISSUE_SERVICE_AGREEMENT"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}#case-authorisation`,
      label: "Issue service agreement",
    })
  })
})
