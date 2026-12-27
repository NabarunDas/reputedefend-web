// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { RemainingJourneyPanel } from "./remaining-journey-panel"
import type { RemainingJourneyEvent } from "@/lib/dev-qa/remaining-journey"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}))

afterEach(() => cleanup())

function event(step: RemainingJourneyEvent["step"]): RemainingJourneyEvent {
  return { step, at: "2026-06-01T12:00:00.000Z", note: `SIMULATED / DEV QA ONLY remaining-journey | step=${step} | Isolated rehearsal.`, simulated: true }
}

describe("remaining journey panel", () => {
  it("labels the isolated harness and withholds outcomes until pending is recorded", () => {
    render(<RemainingJourneyPanel caseId="55555555-5555-4555-8555-555555555555" caseRef="RV-26-QATEST" version={4} events={[]} />)
    expect(screen.getByRole("heading", { name: /SIMULATED \/ DEV QA ONLY — isolated remaining-journey harness/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Record Case preparation" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Record Successful outcome" })).toBeNull()
    expect(screen.getByText(/does not grant genuine authorisation/)).toBeTruthy()
    expect(screen.getByText(/does not exercise the customer-facing workflow or billing commands/)).toBeTruthy()
    expect(screen.getByText(/Functional coverage of those transitions is separate/)).toBeTruthy()
  })

  it("shows both simulated outcomes after pending is recorded", () => {
    render(<RemainingJourneyPanel
      caseId="55555555-5555-4555-8555-555555555555"
      caseRef="RV-26-QATEST"
      version={4}
      events={[
        event("case_preparation"),
        event("internal_review_and_approval"),
        event("simulated_submission"),
        event("pending_outcome"),
      ]}
    />)
    expect(screen.getByText(/Pending outcome/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Record Successful outcome" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Record Unsuccessful outcome" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Record Case closure" })).toBeNull()
  })
})
