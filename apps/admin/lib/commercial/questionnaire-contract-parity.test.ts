import { describe, expect, it } from "vitest"
import * as admin from "./questionnaire/types"
import * as customer from "../../../customer/lib/portal/onboarding/questionnaire-types"

const payload = {
  business: {
    tradingName: "Harbour Bakery",
    description: "Neighbourhood bakery.",
    faqs: [
      { question: "Do you take cake orders?", answer: "Yes, with two days’ notice." },
      { question: "Do you deliver?", answer: "" },
    ],
  },
  hours: { timezone: "Europe/London" },
  receptionist: { accent: "Southern English", spokenLanguage: "en-GB" },
  calls: {
    newEnquiries: "capture_details_and_message",
    enquiryDetails: ["Caller name", "Telephone number", "Reason for calling"],
  },
  notifications: {
    primaryRecipientName: "Alex Baker",
    primaryRecipientEmail: "alex@example.com",
  },
}

const overrides = [
  {
    locationId: "a033a100-0000-4000-8000-000000000021",
    locationName: "High Street",
    hours: { timezone: "Europe/London" },
  },
]

describe("customer and Admin questionnaire contract parity", () => {
  it("parses the same answers, uncertainty, and location overrides", () => {
    expect(admin.parseQuestionnaireAnswers(payload)).toEqual(customer.parseQuestionnaireAnswers(payload))
    expect(admin.parseQuestionnaireUncertainty({ "receptionist.accent": true }))
      .toEqual(customer.parseQuestionnaireUncertainty({ "receptionist.accent": true }))
    expect(admin.parseQuestionnaireLocationOverrides(overrides))
      .toEqual(customer.parseQuestionnaireLocationOverrides(overrides))
  })

  it("rejects the same invalid payloads", () => {
    expect(admin.parseQuestionnaireAnswers({ business: { unknown: true } })).toBeNull()
    expect(customer.parseQuestionnaireAnswers({ business: { unknown: true } })).toBeNull()
    expect(admin.parseQuestionnaireUncertainty({ bad: true })).toBeNull()
    expect(customer.parseQuestionnaireUncertainty({ bad: true })).toBeNull()
    expect(admin.parseQuestionnaireLocationOverrides([
      { locationId: overrides[0].locationId, locationName: "High Street", unexpected: true },
    ])).toBeNull()
    expect(customer.parseQuestionnaireLocationOverrides([
      { locationId: overrides[0].locationId, locationName: "High Street", unexpected: true },
    ])).toBeNull()
  })

  it("keeps suggested defaults from counting as completed answers", () => {
    const prepopulate = {
      tradingName: "Harbour Bakery",
      contactName: "Alex",
      contactEmail: "alex@example.com",
      contactPhone: null,
      locations: [],
      timezoneHint: "Europe/London",
    }
    const adminBaseline = admin.suggestedQuestionnaireAnswers(prepopulate)
    const customerBaseline = customer.suggestedQuestionnaireAnswers(prepopulate)
    expect(adminBaseline).toEqual(customerBaseline)
    expect(admin.buildQuestionnaireReview(adminBaseline, {}, adminBaseline).every(section => !section.complete)).toBe(true)
    expect(customer.buildQuestionnaireReview(customerBaseline, {}, customerBaseline).every(section => !section.complete)).toBe(true)
  })
})
