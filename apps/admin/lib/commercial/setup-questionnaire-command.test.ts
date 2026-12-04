import { describe, expect, it } from "vitest"
import { emptyQuestionnaireAnswers, parseAdminSetupQuestionnaireSavePayload } from "./setup-questionnaire-parsers"

describe("admin setup questionnaire save payload", () => {
  const valid = {
    subscriptionId: "a033a000-0000-4000-8000-000000000031",
    expectedVersion: 2,
    currentStep: "review",
    answers: emptyQuestionnaireAnswers(),
    uncertainty: { "business.website": true },
    locationOverrides: [],
  }

  it("accepts a valid assisted save payload", () => {
    expect(parseAdminSetupQuestionnaireSavePayload(valid)).toEqual(valid)
  })

  it("rejects missing subscription or bad version", () => {
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, subscriptionId: "nope" })).toBeNull()
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, expectedVersion: -1 })).toBeNull()
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, currentStep: "activate" })).toBeNull()
  })

  it("rejects malformed answers and uncertainty", () => {
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, answers: { unexpected: true } })).toBeNull()
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, uncertainty: { bad: false } })).toBeNull()
    expect(parseAdminSetupQuestionnaireSavePayload({ ...valid, locationOverrides: "nope" })).toBeNull()
  })
})
