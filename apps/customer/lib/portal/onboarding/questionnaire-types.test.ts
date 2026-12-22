import { describe, expect, it } from "vitest"
import {
  approvedFaqEntries,
  appendCallbackWindows,
  buildQuestionnaireReview,
  emptyQuestionnaireAnswers,
  formatCallbackWindows,
  formatFaqEntriesForReview,
  isCompleteFaqEntry,
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  acceptSuggestedOpeningHours,
  defaultWeeklyHours,
  questionnaireProgress,
  removeCallbackWindow,
  suggestedQuestionnaireAnswers,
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

  it("preserves partially completed FAQ entries when saving and resuming drafts", () => {
    const parsed = parseQuestionnaireAnswers({
      business: {
        faqs: [
          { question: "Do you cover evenings?", answer: "Yes, for emergencies." },
          { question: "Do you offer quotes?", answer: "" },
          { question: "", answer: "We can call you back." },
          { question: "", answer: "" },
        ],
      },
    })
    expect(parsed?.business.faqs).toEqual([
      { question: "Do you cover evenings?", answer: "Yes, for emergencies." },
      { question: "Do you offer quotes?", answer: "" },
      { question: "", answer: "We can call you back." },
      { question: "", answer: "" },
    ])
    expect(isCompleteFaqEntry(parsed!.business.faqs[0]!)).toBe(true)
    expect(isCompleteFaqEntry(parsed!.business.faqs[1]!)).toBe(false)
    expect(approvedFaqEntries(parsed!.business.faqs)).toEqual([
      { question: "Do you cover evenings?", answer: "Yes, for emergencies." },
    ])
    expect(formatFaqEntriesForReview(parsed!.business.faqs)).toContain("Incomplete:")
    expect(formatFaqEntriesForReview(parsed!.business.faqs)).toContain("Do you offer quotes?")
    const resumed = parseQuestionnaireAnswers({ business: { faqs: parsed!.business.faqs } })
    expect(resumed?.business.faqs).toEqual(parsed?.business.faqs)
  })

  it("rejects over-long FAQ sides without dropping other valid cards silently", () => {
    expect(parseQuestionnaireAnswers({
      business: {
        faqs: [{ question: "x".repeat(201), answer: "Fine answer" }],
      },
    })).toBeNull()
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

  it("enforces enquiry detail limits without silent truncation", () => {
    const tooMany = Array.from({ length: 9 }, (_, index) => `Field ${index + 1} xx`)
    expect(parseQuestionnaireAnswers({ calls: { enquiryDetails: tooMany } })).toBeNull()
    expect(parseQuestionnaireAnswers({
      calls: { enquiryDetails: ["Caller name", "caller name"] },
    })).toBeNull()
    expect(parseQuestionnaireAnswers({
      calls: { enquiryDetails: ["Caller name", "Telephone number", "Custom site access code"] },
    })?.calls.enquiryDetails).toEqual(["Caller name", "Telephone number", "Custom site access code"])
  })

  it("validates location overrides and rejects unexpected nested fields", () => {
    const locationId = "a033a100-0000-4000-8000-000000000021"
    expect(parseQuestionnaireLocationOverrides([])).toEqual([])
    expect(parseQuestionnaireLocationOverrides([
      { locationId, locationName: "High Street", hours: { timezone: "Europe/London" } },
    ])).toEqual([
      { locationId, locationName: "High Street", hours: expect.objectContaining({ timezone: "Europe/London" }) },
    ])
    expect(parseQuestionnaireLocationOverrides([
      { locationId, locationName: "High Street", unexpected: true },
    ])).toBeNull()
    expect(parseQuestionnaireLocationOverrides([
      { locationId, locationName: "High Street", hours: { unexpected: true } },
    ])).toBeNull()
    expect(parseQuestionnaireLocationOverrides([
      { locationId, locationName: "High Street", calls: { newEnquiries: "not-supported" } },
    ])).toBeNull()
    expect(parseQuestionnaireLocationOverrides([
      { locationId, locationName: "High Street" },
    ], new Set(["someone-else"]))).toBeNull()
  })

  it("rejects unsupported call-handling preference codes", () => {
    expect(parseQuestionnaireAnswers({
      calls: { newEnquiries: "capture_details_and_message" },
    })?.calls.newEnquiries).toBe("capture_details_and_message")
    expect(parseQuestionnaireAnswers({
      calls: { newEnquiries: "not-a-supported-preference" },
    })).toBeNull()
  })

  it("does not treat suggested defaults as completed review answers", () => {
    const prepopulate = {
      tradingName: "Harbour Bakery",
      contactName: "Alex",
      contactEmail: "alex@example.com",
      contactPhone: null,
      locations: [],
      timezoneHint: "Europe/London",
    }
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    const review = buildQuestionnaireReview(baseline, {}, baseline)
    expect(review.every(section => !section.complete)).toBe(true)
    const edited = {
      ...baseline,
      business: { ...baseline.business, description: "Fresh bread every morning." },
    }
    const progress = questionnaireProgress(edited, {}, baseline)
    expect(progress.answeredSections).toBe(1)
    expect(buildQuestionnaireReview(edited, { "business.description": true }, baseline)[0]?.fields
      .find(field => field.key === "business.description")?.kind).toBe("needs_help")
  })

  it("stores structured callback windows separately from holiday notes", () => {
    const parsed = parseQuestionnaireAnswers({
      hours: {
        holidayNotes: "Closed on bank holidays.",
        exceptionalHours: "Open 10:00–14:00 on 24 December.",
        callbackWindows: [
          { day: "mon", starts: "09:00", ends: "17:00" },
          { day: "tue", starts: "09:00", ends: "17:00" },
        ],
      },
    })
    expect(parsed?.hours.holidayNotes).toBe("Closed on bank holidays.")
    expect(parsed?.hours.exceptionalHours).toBe("Open 10:00–14:00 on 24 December.")
    expect(parsed?.hours.callbackWindows).toEqual([
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "tue", starts: "09:00", ends: "17:00" },
    ])
    expect(formatCallbackWindows(parsed?.hours.callbackWindows)).toBe("Monday 09:00–17:00; Tuesday 09:00–17:00")
    expect(parseQuestionnaireAnswers({
      hours: { callbackWindows: [{ day: "mon", starts: "17:00", ends: "09:00" }] },
    })).toBeNull()
    expect(parseQuestionnaireAnswers({
      hours: { callbackWindows: "Weekdays 9am–5pm" },
    })).toBeNull()
    expect(parseQuestionnaireAnswers({ hours: { callbackWindows: null } })?.hours.callbackWindows).toBeNull()
  })

  it("adds optional callback windows without inventing them", () => {
    expect(appendCallbackWindows(null, ["mon", "tue", "wed", "thu", "fri"], "09:00", "17:00")).toEqual({
      ok: true,
      windows: [
        { day: "mon", starts: "09:00", ends: "17:00" },
        { day: "tue", starts: "09:00", ends: "17:00" },
        { day: "wed", starts: "09:00", ends: "17:00" },
        { day: "thu", starts: "09:00", ends: "17:00" },
        { day: "fri", starts: "09:00", ends: "17:00" },
      ],
    })
    expect(appendCallbackWindows(null, [], "09:00", "17:00")).toEqual({ ok: false, reason: "days" })
    expect(appendCallbackWindows(null, ["mon"], "17:00", "09:00")).toEqual({ ok: false, reason: "time" })
    expect(removeCallbackWindow([{ day: "mon", starts: "09:00", ends: "17:00" }], 0)).toBeNull()
    const review = buildQuestionnaireReview(emptyQuestionnaireAnswers(), {}, emptyQuestionnaireAnswers())
    expect(review.find(section => section.step === "hours")?.fields.find(field => field.key === "hours.callbackWindows")?.label)
      .toBe("Preferred callback windows")
    expect(review.find(section => section.step === "hours")?.fields.find(field => field.key === "hours.holidayNotes")?.label)
      .toBe("Holiday notes")
  })

  it("persists suggested opening hours unchanged when the customer accepts them", () => {
    const answers = emptyQuestionnaireAnswers()
    expect(answers.hours.openingHours).toBeNull()
    const accepted = acceptSuggestedOpeningHours(answers)
    expect(accepted.hours.openingHours).toEqual(defaultWeeklyHours())
    expect(acceptSuggestedOpeningHours(accepted)).toBe(accepted)
  })
})
