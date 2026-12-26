import { describe, expect, it } from "vitest"
import { caseDestination } from "@/lib/case-flow/destinations"
import type { CaseNextAction } from "@/lib/case-flow/model"
import { actionPanelLabel, actionPanelTarget } from "./presentation"

const CASE_ID = "55555555-5555-4555-8555-555555555555"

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

describe("actionPanelTarget", () => {
  it("sends Google access verification to the Journey activation panel", () => {
    const target = actionPanelTarget(action("VERIFY_MANAGER_ACCESS"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#google-access`,
      label: "Open Google access verification",
    })
    expect(actionPanelLabel(action("VERIFY_MANAGER_ACCESS"))).toBe("Open Google access verification")
  })

  it("sends evidence review to the Journey evidence step", () => {
    const target = actionPanelTarget(action("REVIEW_EVIDENCE"), CASE_ID)
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/journey?step=EVIDENCE_REVIEW`,
      label: "Review submitted evidence",
    })
  })

  it("keeps a dedicated evidence destination on the evidence workspace", () => {
    const target = actionPanelTarget(
      action("RESOLVE_EVIDENCE_THREAT", caseDestination("CASE_EVIDENCE", CASE_ID)),
      CASE_ID,
    )
    expect(target).toEqual({
      href: `/cases/${CASE_ID}/evidence`,
      label: "Review submitted evidence",
    })
  })

  it("sends agreement issuance to the agreements panel", () => {
    const target = actionPanelTarget(action("ISSUE_SERVICE_AGREEMENT"), CASE_ID)
    expect(target?.href).toBe(`/cases/${CASE_ID}/journey?step=SERVICE_ACTIVATION#agreements-permissions`)
    expect(target?.label).toBe("Issue service agreement")
  })
})
