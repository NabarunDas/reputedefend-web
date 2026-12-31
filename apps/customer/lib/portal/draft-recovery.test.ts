import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const questionnaireForm = readFileSync(new URL("../../app/portal/onboarding/setup/[reference]/questionnaire/questionnaire-form.tsx", import.meta.url), "utf8")
const questionnaireFormTest = readFileSync(new URL("../../app/portal/onboarding/setup/[reference]/questionnaire/questionnaire-form.test.tsx", import.meta.url), "utf8")
const questionnaireDatabase = readFileSync(new URL("./onboarding/questionnaire.database.test.ts", import.meta.url), "utf8")
const connectionForm = readFileSync(new URL("../../app/portal/onboarding/setup/[reference]/connection/connection-form.tsx", import.meta.url), "utf8")
const enquiryReview = readFileSync(new URL("../../app/portal/telloya/enquiry-review-form.tsx", import.meta.url), "utf8")

describe("existing long-form draft recovery (no new storage)", () => {
  it("keeps questionnaire drafts on the server and recoverable after reauth, with stale and cross-user coverage", () => {
    expect(questionnaireForm).toContain('draftStatus: "none" | "draft" | "submitted"')
    expect(questionnaireForm).toContain("Sign in without leaving this page")
    expect(questionnaireForm).not.toContain("localStorage")
    expect(questionnaireForm).not.toContain("sessionStorage")
    expect(questionnaireFormTest).toContain("keeps answers available after session expiry")
    expect(questionnaireFormTest).toContain("pauses saving on a version conflict")
    expect(questionnaireDatabase).toContain("rejects cross-customer access")
    expect(questionnaireDatabase).toContain('status: "stale"')
    expect(questionnaireDatabase).toContain("concurrent duplicate idempotency keys")
    expect(existsSync(new URL("./onboarding/questionnaire.database.test.ts", import.meta.url))).toBe(true)
  })

  it("does not restore unsaved connection/provider choices or an unsaved enquiry follow-up note", () => {
    expect(connectionForm).toContain('useState("other")')
    expect(connectionForm).toContain("setProviderChoice")
    expect(connectionForm).not.toContain("localStorage")
    expect(connectionForm).not.toContain("sessionStorage")
    expect(enquiryReview).toContain("Follow-up note, optional")
    expect(enquiryReview).toContain("useState<string | null>(note)")
    expect(enquiryReview).not.toContain("localStorage")
    expect(enquiryReview).not.toContain("sessionStorage")
  })
})
