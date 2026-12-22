/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { emptyQuestionnaireAnswers } from "@/lib/commercial/setup-questionnaire-types"
import { SetupConsultationPanel, SetupPreferenceReviewPanel } from "./setup-enrichment-panels"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}))

afterEach(() => {
  cleanup()
  refresh.mockReset()
})

const item: SetupQueueItem = {
  reference: "VC-26-F6HQ9S",
  customerName: "Alex Test",
  businessId: "a033a000-0000-4000-8000-000000000011",
  businessName: "Willowbrook Plumbing",
  product: "Telloya",
  plan: "Growth",
  monthlyPriceMinor: 8899,
  currency: "GBP",
  locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "Main depot" }],
  guardLocationCount: 0,
  guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-12-21T00:00:00.000Z",
  periodEnd: "2027-01-21T00:00:00.000Z",
  operationalStatus: "setup_started",
  customerDisplay: "Setup in progress",
  message: null,
  paymentConfirmedAt: "2026-12-21T12:00:00.000Z",
  nextAction: "Arrange setup consultation",
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  subscriptionVersion: 4,
  customerId: "a033a000-0000-4000-8000-0000000000a1",
  onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
  onboardingVersion: 2,
  setupStartedAt: "2026-12-21T13:00:00.000Z",
  preferenceProgress: null,
  configurationProgress: null,
  allocationProgress: null,
  forwardingProgress: null,
  questionnaireStatus: "submitted",
  questionnaireUpdatedAt: "2026-12-21T14:00:00.000Z",
  questionnaireStep: "review",
  questionnaireRecordVersion: 3,
  assistanceStatus: "none",
  assistanceUpdatedAt: null,
  assistanceRecordVersion: null,
  consultationStatus: "to_arrange",
  consultationArrangedAt: null,
  consultationRecordVersion: 0,
  preferenceReviewStatus: "none",
  preferenceReviewVersion: null,
  preferenceReviewRecordVersion: null,
  configurationReadinessStatus: null,
  setupFilter: "preferences_preparing",
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "Test call and verification", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

function consultationView(status: "to_arrange" | "arranged", recordVersion: number) {
  return {
    subscriptionId: item.subscriptionId,
    customerId: item.customerId,
    businessId: item.businessId,
    onboardingRequestId: item.onboardingRequestId,
    status,
    recordVersion,
    arrangedAt: status === "arranged" ? "2026-12-23T15:00:00.000Z" : null,
    arrangedTimezone: "Europe/London",
    contactMethod: "telephone" as const,
    meetingDetails: status === "arranged" ? "Call the depot." : null,
    customerNotes: null,
    internalNotes: null,
    outstandingInformation: null,
    agreedNextActions: null,
    reviewedQuestionnaireVersion: null,
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    updatedAt: "2026-12-22T10:00:00.000Z",
    events: [],
  }
}

describe("Admin consultation panel", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    let uuid = 0
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => {
        uuid += 1
        return `00000000-0000-4000-8000-${String(uuid).padStart(12, "0")}`
      }),
    })
  })

  it("refreshes the consultation record after a successful arrange without a manual reload", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => consultationView("to_arrange", 0) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ message: "Consultation arranged.", recordVersion: 1 }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => consultationView("arranged", 1) })
    render(<SetupConsultationPanel item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Manage consultation" }))
    expect(await screen.findByLabelText("Date and time")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: "2026-12-23T15:00" } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(fetchMock.mock.calls[1][0]).toBe("/api/commercial/setup-consultation")
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).operation).toBe("arrange")
    expect(String(fetchMock.mock.calls[2][0])).toContain("/api/commercial/setup-consultation?subscriptionId=")
    expect(await screen.findByText("Consultation arranged.")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Arranged")
    expect(refresh).toHaveBeenCalled()
  })

  it("keeps entered details after a failed save", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => consultationView("to_arrange", 0) })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ message: "We couldn’t update the consultation." }),
      })
    render(<SetupConsultationPanel item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Manage consultation" }))
    expect(await screen.findByLabelText("Date and time")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: "2026-12-23T15:00" } })
    fireEvent.change(screen.getByLabelText("Meeting details"), { target: { value: "Keep this note." } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    expect(await screen.findByText("We couldn’t update the consultation.")).toBeTruthy()
    expect(screen.getByLabelText("Meeting details")).toHaveValue("Keep this note.")
    expect(screen.getByLabelText("Date and time")).toHaveValue("2026-12-23T15:00")
  })
})

describe("confirmed preference correction route", () => {
  it("explains how to correct a confirmed snapshot without overwriting history", () => {
    const answers = emptyQuestionnaireAnswers()
    render(
      <SetupPreferenceReviewPanel
        item={{ ...item, consultationStatus: "completed" }}
        persistMode="local"
        fixture={{
          status: "ready",
          subscriptionId: item.subscriptionId!,
          reference: item.reference,
          consultationStatus: "completed",
          consultationRecordVersion: 2,
          reviewedQuestionnaireVersion: 3,
          outstandingInformation: null,
          agreedNextActions: null,
          questionnaireRecordVersion: 4,
          questionnaireStatus: "submitted",
          currentQuestionnaireAnswers: answers,
          currentQuestionnaireUncertainty: {},
          currentLocationOverrides: [],
          review: {
            id: "a033a000-0000-4000-8000-000000000099",
            reviewVersion: 1,
            recordVersion: 2,
            status: "confirmed",
            questionnaireRecordVersion: 3,
            consultationRecordVersion: 2,
            reviewedQuestionnaireVersion: 3,
            answers,
            uncertainty: {},
            locationOverrides: [],
            completeness: { blocking: [], incomplete: [], optional: [], publishable: true },
            outstandingInformation: null,
            agreedNextActions: null,
            publishedAt: "2026-12-21T16:00:00.000Z",
            confirmedAt: "2026-12-21T17:00:00.000Z",
            updatedAt: "2026-12-21T17:00:00.000Z",
          },
          versions: [{
            reviewVersion: 1,
            recordVersion: 2,
            status: "confirmed",
            publishedAt: "2026-12-21T16:00:00.000Z",
            confirmedAt: "2026-12-21T17:00:00.000Z",
            supersededByReviewVersion: null,
          }],
          changeRequests: [],
          configurationReadiness: null,
        }}
      />,
    )
    expect(screen.getByText(/Confirmed snapshot stays as history/)).toBeTruthy()
    expect(screen.getByText(/Prepare from questionnaire and publish for the customer to reconfirm/)).toBeTruthy()
  })
})
