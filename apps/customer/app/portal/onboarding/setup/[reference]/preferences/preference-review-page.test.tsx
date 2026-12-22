// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { defaultWeeklyHours, suggestedQuestionnaireAnswers } from "@/lib/portal/onboarding/questionnaire-types"
import { PreferenceReviewPage } from "./preference-review-page"

vi.mock("next/image", () => ({
  default: (props: { alt: string }) => <img alt={props.alt} />,
}))

const fetchMock = vi.fn()

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
})

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
})

function answers() {
  const baseline = suggestedQuestionnaireAnswers({
    tradingName: "ABC Plumbing",
    contactName: "Alex Customer",
    contactEmail: "alex@example.com",
    contactPhone: null,
    locations: [{ locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" }],
    timezoneHint: "Europe/London",
  })
  return {
    ...baseline,
    hours: { ...baseline.hours, openingHours: defaultWeeklyHours() },
    receptionist: { ...baseline.receptionist, personality: "professional" as const, receptionistName: "Maya" },
    calls: { ...baseline.calls, newEnquiries: "capture_details_and_message" },
    business: {
      ...baseline.business,
      faqs: [{ question: "Do you cover evenings?", answer: "Yes, until 8pm on weekdays." }],
    },
  }
}

describe("PreferenceReviewPage", () => {
  it("confirms published preferences without claiming the receptionist is live", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Your preferences are confirmed. Technical setup comes next — your receptionist is not operational yet." }),
    })
    render(
      <PreferenceReviewPage
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        product="Telloya"
        customerState="ready_for_review"
        review={{
          status: "ready_for_review",
          reviewVersion: 1,
          recordVersion: 2,
          answers: answers(),
          uncertainty: {},
          locationOverrides: [],
          outstandingInformation: null,
          agreedNextActions: null,
          publishedAt: "2026-12-04T10:00:00.000Z",
          confirmedAt: null,
        }}
        openChangeRequest={null}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your AI receptionist, ready for your review" })).toBeTruthy()
    expect(screen.getByText(/Do you cover evenings/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Confirm my receptionist preferences" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      selector: "VC-26-W6WUPJ",
      operation: "confirm",
      expectedReviewVersion: 1,
    })
    expect(await screen.findByRole("heading", { name: /technical setup comes next/i })).toBeTruthy()
    expect(screen.getAllByText(/technical setup comes next/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/operational receptionist/i)).toBeNull()
  })

  it("sends a change request without treating it as confirmation", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Your change request is with the setup team." }),
    })
    render(
      <PreferenceReviewPage
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        product="Telloya"
        customerState="ready_for_review"
        review={{
          status: "ready_for_review",
          reviewVersion: 2,
          recordVersion: 3,
          answers: answers(),
          uncertainty: {},
          locationOverrides: [],
          outstandingInformation: null,
          agreedNextActions: null,
          publishedAt: "2026-12-04T10:00:00.000Z",
          confirmedAt: null,
        }}
        openChangeRequest={null}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }))
    fireEvent.change(screen.getByLabelText("What needs adjusting?"), {
      target: { value: "Please use a calmer greeting." },
    })
    fireEvent.click(screen.getByRole("button", { name: "Send change request" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      operation: "request_changes",
      notes: "Please use a calmer greeting.",
      expectedReviewVersion: 2,
    })
  })

  it("reviews holiday notes and callback windows as separate fields", () => {
    const current = answers()
    current.hours.holidayNotes = "Closed on bank holidays."
    current.hours.callbackWindows = [
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "tue", starts: "09:00", ends: "17:00" },
    ]
    render(
      <PreferenceReviewPage
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        product="Telloya"
        customerState="ready_for_review"
        review={{
          status: "ready_for_review",
          reviewVersion: 1,
          recordVersion: 2,
          answers: current,
          uncertainty: {},
          locationOverrides: [{
            locationId: "a033a000-0000-4000-8000-000000000024",
            locationName: "Main depot",
            hours: { holidayNotes: "Depot closed 25 December.", callbackWindows: [{ day: "sat", starts: "10:00", ends: "12:00" }] },
          }],
          outstandingInformation: null,
          agreedNextActions: null,
          publishedAt: "2026-12-04T10:00:00.000Z",
          confirmedAt: null,
        }}
        openChangeRequest={null}
      />,
    )
    expect(screen.getByText("Holiday notes")).toBeTruthy()
    expect(screen.getByText("Closed on bank holidays.")).toBeTruthy()
    expect(screen.getByText("Preferred callback windows")).toBeTruthy()
    expect(screen.getByText("Monday 09:00–17:00; Tuesday 09:00–17:00")).toBeTruthy()
    expect(screen.getByText(/Holiday notes: Depot closed 25 December/)).toBeTruthy()
    expect(screen.getByText(/Preferred callback windows: Saturday 10:00–12:00/)).toBeTruthy()
  })
})
