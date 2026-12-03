import { describe, expect, it } from "vitest"
import {
  emptyQuestionnaireAnswers,
  parseQuestionnaireAnswers,
  parseQuestionnaireUncertainty,
  questionnaireProgress,
} from "./questionnaire-types"

describe("questionnaire contract", () => {
  it("accepts a partial business-and-hours draft and rejects unexpected fields", () => {
    const parsed = parseQuestionnaireAnswers({
      business: {
        tradingName: "ABC Plumbing",
        description: "Local plumbing.",
        faqs: [{ question: "Do you cover evenings?", answer: "Yes, for emergencies." }],
      },
      hours: {
        timezone: "Europe/London",
      },
    })
    expect(parsed?.business.tradingName).toBe("ABC Plumbing")
    expect(parsed?.business.faqs).toHaveLength(1)
    expect(parsed?.hours.timezone).toBe("Europe/London")
    expect(parseQuestionnaireAnswers({ business: { unknown: "x" } })).toBeNull()
  })

  it("keeps uncertainty markers separate from answers", () => {
    expect(parseQuestionnaireUncertainty({ "receptionist.accent": true })).toEqual({
      "receptionist.accent": true,
    })
    expect(parseQuestionnaireUncertainty({ bad: true })).toBeNull()
    const progress = questionnaireProgress(emptyQuestionnaireAnswers(), { "business.description": true })
    expect(progress.unsureCount).toBe(1)
    expect(progress.answeredSections).toBe(0)
  })

  it("enforces enquiry detail limits", () => {
    const tooMany = Array.from({ length: 9 }, (_, index) => `Field ${index + 1} xx`)
    expect(parseQuestionnaireAnswers({ calls: { enquiryDetails: tooMany } })).toBeNull()
    expect(parseQuestionnaireAnswers({
      calls: { enquiryDetails: ["Caller name", "Telephone number", "Reason for calling"] },
    })?.calls.enquiryDetails).toEqual(["Caller name", "Telephone number", "Reason for calling"])
  })
})
