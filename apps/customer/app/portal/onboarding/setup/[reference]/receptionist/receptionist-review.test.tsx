/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"
import { receptionistReviewState } from "@/lib/portal/onboarding/receptionist-review"
import { ReceptionistReviewForm } from "./receptionist-review"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

afterEach(cleanup)

function location(overrides: Partial<ReceptionistReviewLocation> = {}): ReceptionistReviewLocation {
  return {
    locationId: "a033a000-0000-4000-8000-000000000024",
    locationName: "Willowbrook Plumbing",
    configurationVersion: 1,
    internalQa: "needed",
    demonstrationStatus: "not_arranged",
    arrangedFor: null,
    acceptanceStatus: "awaiting",
    acceptanceComment: null,
    receptionistName: null,
    snapshot: null,
    ...overrides,
  }
}

describe("receptionist review readiness", () => {
  it("treats empty and untested locations as not ready for customer approval", () => {
    expect(receptionistReviewState([])).toBe("none")
    expect(receptionistReviewState([location()])).toBe("none")
    expect(receptionistReviewState([location({
      demonstrationStatus: "approval_requested",
      internalQa: "needed",
    })])).toBe("none")
    expect(receptionistReviewState([location({
      demonstrationStatus: "approval_requested",
      internalQa: "passed",
    })])).toBe("approval_requested")
  })

  it("shows a waiting state without approval when internal testing has not passed", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[]}
      />,
    )
    expect(screen.getByRole("heading", { name: "We're preparing your receptionist" })).toBeTruthy()
    expect(screen.getByText(/You'll be able to review it once these checks are complete/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
    expect(screen.queryByText(/Internal test passed/)).toBeNull()
  })

  it("does not offer approval for a location that has not passed internal testing", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          demonstrationStatus: "approval_requested",
          internalQa: "needed",
          snapshot: {
            greeting: "Good morning.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.getAllByText(/still being prepared/i).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
  })

  it("offers approval only when internal testing passed and the receptionist is ready for review", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          internalQa: "passed",
          demonstrationStatus: "approval_requested",
          receptionistName: "Maya",
          snapshot: {
            greeting: "Good morning, Willowbrook Plumbing.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.getByRole("button", { name: "Approve receptionist" })).toBeTruthy()
  })
})
