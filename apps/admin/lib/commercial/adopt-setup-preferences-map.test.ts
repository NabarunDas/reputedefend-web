import { describe, expect, it } from "vitest"

import { defaultWeeklyHours, emptyQuestionnaireAnswers } from "./setup-questionnaire-types"
import { mapSetupPreferenceToCommercial } from "./adopt-setup-preferences-map"

const locationId = "22222222-2222-4222-8222-222222222222"

function completeAnswers() {
  const answers = emptyQuestionnaireAnswers()
  answers.hours.timezone = "Europe/London"
  answers.hours.openingHours = defaultWeeklyHours()
  answers.hours.exceptionalHours = "Bank holidays follow Sunday hours."
  answers.hours.outOfHours = "Take a message and say the business is closed."
  answers.hours.urgentRules = "There is no emergency cover. Take a message for the next day."
  answers.receptionist.greeting = "Thank you for calling Harbour Bakery today."
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.accent = "British"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.calls.callbackRequests = "Offer a callback only inside the stated windows."
  answers.calls.directContactRules = "Pass the caller to the business only when they ask."
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
  return answers
}

describe("map SETUP-04 preferences into commercial configuration", () => {
  it("maps weekday short names and keeps required copy without inventing greeting text", () => {
    const mapped = mapSetupPreferenceToCommercial(completeAnswers(), locationId)
    expect(mapped.ok).toBe(true)
    if (!mapped.ok) return
    expect(mapped.preferences.timezone).toBe("Europe/London")
    expect(mapped.preferences.openingHours).toHaveLength(7)
    expect(mapped.preferences.openingHours[0]).toMatchObject({ day: "monday", closed: false, opens: "09:00" })
    expect(mapped.preferences.openingHours[6]).toMatchObject({ day: "sunday", closed: true, opens: null })
    expect(mapped.preferences.greeting).toBe("Thank you for calling Harbour Bakery today.")
    expect(mapped.preferences.enquiryDetails).toEqual(["Caller name", "Telephone number", "Reason for calling"])
  })

  it("denies incomplete greeting, hours and enquiry-detail snapshots rather than padding them", () => {
    const shortGreeting = completeAnswers()
    shortGreeting.receptionist.greeting = "Hi"
    expect(mapSetupPreferenceToCommercial(shortGreeting, locationId)).toEqual({
      ok: false,
      reason: "incomplete_preferences",
    })
    const missingHours = completeAnswers()
    missingHours.hours.openingHours = defaultWeeklyHours().slice(0, 6)
    expect(mapSetupPreferenceToCommercial(missingHours, locationId).ok).toBe(false)
    const noDetails = completeAnswers()
    noDetails.calls.enquiryDetails = []
    expect(mapSetupPreferenceToCommercial(noDetails, locationId).ok).toBe(false)
  })
})
