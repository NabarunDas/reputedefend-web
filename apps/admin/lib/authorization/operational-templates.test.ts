import { describe, expect, it } from "vitest"
import {
  approvedOperativeTemplate,
  issuableTemplate,
  issuableTemplates,
  meadowWordingForbidden,
  NO_OPERATIVE_TEMPLATE_NOTICE,
  OPERATIONAL_TEMPLATES,
  operativeTemplates,
  renderOperationalTemplate,
  templateById,
  unapprovedDraftWording,
} from "./operational-templates"

describe("operational templates", () => {
  it("keeps drafts for owner review and has no operative production wording", () => {
    expect(OPERATIONAL_TEMPLATES.filter(item => item.status === "APPROVED_OPERATIVE")).toEqual([])
    expect(operativeTemplates("SERVICE_AGREEMENT")).toEqual([])
    expect(operativeTemplates("CASE_MANAGEMENT_PERMISSION")).toEqual([])
    expect(issuableTemplates("SERVICE_AGREEMENT", false)).toEqual([])
    expect(NO_OPERATIVE_TEMPLATE_NOTICE).toMatch(/owner review/)
    expect(NO_OPERATIVE_TEMPLATE_NOTICE).toMatch(/Meadow DEV wording is never a production template/)
  })

  it("fills case details without Meadow wording or Google credential requests", () => {
    const agreement = templateById("oa-managed-service-agreement-v1-draft")
    const permission = templateById("oa-managed-case-permission-v1-draft")
    expect(agreement).toBeTruthy()
    expect(permission).toBeTruthy()
    const rendered = renderOperationalTemplate(agreement!, {
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
    })
    expect(rendered.operative).toBe(false)
    expect(rendered.body).toContain("RV-26-QATEST")
    expect(rendered.body).toContain("North Harbour Clinic")
    expect(rendered.body).toContain("High Street")
    expect(rendered.body).toContain("separate from the paid-service agreement")
    expect(rendered.body).not.toMatch(/password|OTP|one-time code|recovery code/i)
    expect(meadowWordingForbidden(rendered.body)).toBe(false)
    expect(meadowWordingForbidden("DEV E2E – Meadow Test Clinic RV-26-KVCR8E")).toBe(true)
    const permissionRendered = renderOperationalTemplate(permission!, {
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: null,
    })
    expect(permissionRendered.body).toContain("does not grant Google access")
    expect(permissionRendered.scope).not.toContain("High Street")
  })

  it("refuses draft wording and draft identities as operative issuance", () => {
    expect(unapprovedDraftWording("This draft is for owner review. It is not an approved production contract.")).toBe(true)
    expect(unapprovedDraftWording("This is the owner-approved service wording for this exact case snapshot.")).toBe(false)
    expect(approvedOperativeTemplate("oa-managed-service-agreement-v1-draft", "OA-DRAFT-2026-12-26.1", "SERVICE_AGREEMENT")).toBeNull()
    expect(issuableTemplate("oa-managed-service-agreement-v1-draft", "OA-DRAFT-2026-12-26.1", "SERVICE_AGREEMENT", true)).toBeNull()
  })

  it("isolates DEV fictional templates and stamps issued identity", () => {
    const isolated = issuableTemplate(
      "oa-managed-service-agreement-v1-dev-isolated",
      "OA-DEV-ISOLATED-2026-12-26.1",
      "SERVICE_AGREEMENT",
      true,
    )
    expect(isolated).toBeTruthy()
    expect(issuableTemplate(
      "oa-managed-service-agreement-v1-dev-isolated",
      "OA-DEV-ISOLATED-2026-12-26.1",
      "SERVICE_AGREEMENT",
      false,
    )).toBeNull()
    const rendered = renderOperationalTemplate(isolated!, {
      caseRef: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
    })
    expect(rendered.operative).toBe(true)
    expect(rendered.body).toContain("DEV-only fictional agreement")
    expect(rendered.body).toContain("Issued operational template: oa-managed-service-agreement-v1-dev-isolated OA-DEV-ISOLATED-2026-12-26.1")
    expect(unapprovedDraftWording(rendered.body)).toBe(false)
    expect(meadowWordingForbidden(rendered.body)).toBe(false)
  })
})
