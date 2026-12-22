import { describe, expect, it } from "vitest"

import { CALL_INSTRUCTIONS, NO_ACCENT_PREFERENCE, NO_DIRECT_CONTACT } from "./preference-instruction-map"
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
    const greeting = mapSetupPreferenceToCommercial(shortGreeting, locationId)
    expect(greeting.ok).toBe(false)
    if (greeting.ok) return
    expect(greeting.missing.map(item => item.path)).toEqual(["receptionist.greeting"])
    const missingHours = completeAnswers()
    missingHours.hours.openingHours = defaultWeeklyHours().slice(0, 6)
    const hours = mapSetupPreferenceToCommercial(missingHours, locationId)
    expect(hours.ok).toBe(false)
    if (hours.ok) return
    expect(hours.missing.map(item => item.label)).toEqual(["Opening hours"])
    const noDetails = completeAnswers()
    noDetails.calls.enquiryDetails = []
    expect(mapSetupPreferenceToCommercial(noDetails, locationId).ok).toBe(false)
  })

  it("maps ABC Plumbing's confirmed selections without storing enum codes or inventing facts", () => {
    const answers = emptyQuestionnaireAnswers()
    answers.hours.timezone = "Europe/London"
    answers.hours.openingHours = defaultWeeklyHours()
    answers.receptionist.greeting = "Thank you for calling ABC Plumbing. How can I help you today?"
    answers.receptionist.voicePresentation = "no_preference"
    answers.receptionist.spokenLanguage = "en-GB"
    answers.receptionist.accent = null
    answers.calls.directContactRules = null
    answers.calls.callbackRequests = "offer_callback"
    answers.calls.urgentEnquiries = "escalate_urgently"
    answers.calls.escalation = "share_approved_contact"
    answers.hours.urgentRules = null
    answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling"]
    const mapped = mapSetupPreferenceToCommercial(answers, locationId)
    expect(mapped.ok).toBe(true)
    if (!mapped.ok) return
    expect(mapped.preferences.accent).toBe(NO_ACCENT_PREFERENCE)
    expect(mapped.preferences.callbackInstructions).toBe(CALL_INSTRUCTIONS.offer_callback)
    expect(mapped.preferences.urgentRules).toBe(CALL_INSTRUCTIONS.escalate_urgently)
    expect(mapped.preferences.directContactRules).toBe(NO_DIRECT_CONTACT)
    expect(mapped.preferences.callbackInstructions).not.toBe("offer_callback")
    expect(mapped.preferences.urgentRules).not.toBe("escalate_urgently")
    expect(mapped.outstanding.map(item => item.path)).toEqual(["calls.directContactRules"])
    expect(mapped.preferences.greeting).toBe(answers.receptionist.greeting)
    expect(mapped.preferences.openingHours).toHaveLength(7)
  })

  it("maps structured callback windows and does not invent them from holiday notes", () => {
    const none = completeAnswers()
    none.hours.holidayNotes = "Weekdays 9am–5pm"
    none.hours.exceptionalHours = "Open 10:00–14:00 on 24 December."
    none.hours.callbackWindows = null
    none.calls.callbackRequests = "offer_callback"
    const empty = mapSetupPreferenceToCommercial(none, locationId)
    expect(empty.ok).toBe(true)
    if (!empty.ok) return
    expect(empty.preferences.callbackWindows).toEqual([])
    expect(empty.preferences.callbackInstructions).toContain("No preferred callback time was approved")
    expect(empty.preferences.callbackInstructions).not.toContain("Weekdays 9am–5pm")
    expect(empty.preferences.exceptionalHours).toBe("Open 10:00–14:00 on 24 December.")
    expect(empty.preferences.exceptionalHours).not.toContain("Weekdays 9am–5pm")

    const withWindows = completeAnswers()
    withWindows.hours.holidayNotes = "Closed on bank holidays."
    withWindows.hours.exceptionalHours = null
    withWindows.calls.callbackRequests = "offer_callback"
    withWindows.hours.callbackWindows = [
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "fri", starts: "09:00", ends: "17:00" },
    ]
    const mapped = mapSetupPreferenceToCommercial(withWindows, locationId)
    expect(mapped.ok).toBe(true)
    if (!mapped.ok) return
    expect(mapped.preferences.callbackWindows).toEqual([
      { day: "monday", starts: "09:00", ends: "17:00" },
      { day: "friday", starts: "09:00", ends: "17:00" },
    ])
    expect(mapped.preferences.callbackInstructions).toContain("Offer a callback only inside these approved windows: Monday 09:00–17:00, Friday 09:00–17:00")
    expect(mapped.preferences.callbackInstructions).toContain("not a guaranteed appointment")
    expect(mapped.preferences.callbackInstructions).not.toContain("No preferred callback time was approved")
    expect(mapped.preferences.exceptionalHours).toBe("Closed on bank holidays.")

    const invalid = completeAnswers()
    invalid.hours.callbackWindows = [{ day: "mon", starts: "17:00", ends: "09:00" }]
    expect(mapSetupPreferenceToCommercial(invalid, locationId).ok).toBe(false)

    const other = "33333333-3333-4333-8333-333333333333"
    const override = mapSetupPreferenceToCommercial(completeAnswers(), locationId, [{
      locationId,
      locationName: "Yard",
      hours: {
        callbackWindows: [{ day: "sat", starts: "10:00", ends: "12:00" }],
        holidayNotes: "Showroom closed bank holidays.",
      },
    }])
    expect(override.ok).toBe(true)
    if (!override.ok) return
    expect(override.preferences.callbackWindows).toEqual([{ day: "saturday", starts: "10:00", ends: "12:00" }])
    const kept = mapSetupPreferenceToCommercial(completeAnswers(), other, [{
      locationId,
      locationName: "Yard",
      hours: { callbackWindows: [{ day: "sat", starts: "10:00", ends: "12:00" }] },
    }])
    expect(kept.ok).toBe(true)
    if (!kept.ok) return
    expect(kept.preferences.callbackWindows).toEqual([])
  })

  it("uses a location override and blocks that location when its hours were cleared", () => {
    const answers = completeAnswers()
    const other = "33333333-3333-4333-8333-333333333333"
    const cleared = mapSetupPreferenceToCommercial(answers, locationId, [{
      locationId,
      locationName: "Yard",
      hours: { openingHours: null },
    }])
    expect(cleared.ok).toBe(false)
    const kept = mapSetupPreferenceToCommercial(answers, other, [{
      locationId,
      locationName: "Yard",
      hours: { openingHours: null },
    }])
    expect(kept.ok).toBe(true)
  })
})
