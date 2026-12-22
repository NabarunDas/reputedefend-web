// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import {
  defaultWeeklyHours,
  suggestedQuestionnaireAnswers,
} from "@/lib/commercial/setup-questionnaire-types"
import { SetupQuestionnaireForm } from "./setup-questionnaire-form"

afterEach(() => cleanup())

const locations = [
  { locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" },
  { locationId: "a033a000-0000-4000-8000-000000000022", locationName: "Dock" },
]

const prepopulate = {
  tradingName: "Harbour Bakery",
  contactName: "Alex Baker",
  contactEmail: "alex@example.com",
  contactPhone: null,
  locations,
  timezoneHint: "Europe/London",
}

describe("Admin questionnaire form", () => {
  it("shows six sections, prepopulated answers, hours, FAQ, and location overrides without JSON editors", async () => {
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    render(
      <SetupQuestionnaireForm
        subscriptionId="a033a000-0000-4000-8000-000000000031"
        reference="VC-26-HND2AB"
        selectedLocations={locations}
        persistMode="local"
        events={[]}
        draft={{
          status: "draft",
          recordVersion: 3,
          currentStep: "hours",
          answers: {
            ...baseline,
            business: {
              ...baseline.business,
              description: "Neighbourhood bakery.",
              faqs: [{ question: "Do you take cake orders?", answer: "Yes." }],
            },
            hours: { ...baseline.hours, openingHours: defaultWeeklyHours() },
            receptionist: { ...baseline.receptionist, accent: null },
          },
          uncertainty: { "receptionist.accent": true },
          locationOverrides: [],
          submittedAt: null,
          updatedAt: "2026-12-01T10:00:00.000Z",
          actorKind: "customer",
        }}
      />,
    )
    expect(screen.getByRole("heading", { name: "Setup questionnaire" })).toBeTruthy()
    expect(screen.getByText("Business information")).toBeTruthy()
    expect(screen.getByText("Opening hours")).toBeTruthy()
    expect(screen.getByText("Receptionist preferences")).toBeTruthy()
    expect(screen.getByText("Call handling")).toBeTruthy()
    expect(screen.getByText("FAQ question and answer builder")).toBeTruthy()
    expect(screen.getByText("Notification preferences")).toBeTruthy()
    expect(screen.getByLabelText("Trading name")).toHaveValue("Harbour Bakery")
    expect(screen.getByDisplayValue("Neighbourhood bakery.")).toBeTruthy()
    expect(screen.getByLabelText("Monday closed")).toBeTruthy()
    expect(screen.getByDisplayValue("Do you take cake orders?")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Add location override" })).toBeTruthy()
    expect(screen.getByText("5 unanswered · 1 uncertain")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Answers \(JSON\)|Uncertainty \(JSON\)|Location overrides \(JSON/)
    fireEvent.click(screen.getByRole("button", { name: "Add location override" }))
    expect(screen.getByRole("group", { name: "High Street" })).toBeTruthy()
    expect(screen.getByText("1 Dec 2026, 10:00")).toBeTruthy()
    expect(screen.getByText("Customer")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save assisted draft" }))
    await waitFor(() => {
      expect(screen.getByText(/Questionnaire draft saved/)).toBeTruthy()
    })
    expect(screen.getByText("Staff")).toBeTruthy()
    expect(screen.queryByText("Customer")).toBeNull()
  })
})
