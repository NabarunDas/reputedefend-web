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

  it("refreshes after reschedule, complete and cancel without a second save", async () => {
    const arranged = consultationView("arranged", 1)
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => arranged })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ message: "Consultation rescheduled.", recordVersion: 2 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...arranged, recordVersion: 2, arrangedAt: "2026-12-24T16:00:00.000Z" }) })
    render(<SetupConsultationPanel item={{ ...item, consultationStatus: "arranged", consultationRecordVersion: 1 }} />)
    fireEvent.click(screen.getByRole("button", { name: "Manage consultation" }))
    expect(await screen.findByText("Status")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Arranged")
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "reschedule" } })
    fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: "2026-12-24T16:00" } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    await waitFor(() => expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).operation).toBe("reschedule"))
    expect(await screen.findByText("Consultation rescheduled.")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Arranged")
    expect(screen.getByText("Record version").nextElementSibling).toHaveTextContent("2")

    fetchMock.mockReset()
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ message: "Consultation completed.", recordVersion: 3 }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ...arranged,
          status: "completed",
          recordVersion: 3,
          reviewedQuestionnaireVersion: 3,
          completedAt: "2026-12-22T12:00:00.000Z",
        }),
      })
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "complete" } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    await waitFor(() => expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).operation).toBe("complete"))
    expect(await screen.findByText("Consultation completed.")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Completed")

    fetchMock.mockReset()
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ message: "Consultation cancelled.", recordVersion: 4 }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ...arranged,
          status: "cancelled",
          recordVersion: 4,
          cancelledAt: "2026-12-22T12:30:00.000Z",
          cancelReason: "Customer asked to pause.",
        }),
      })
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "cancel" } })
    fireEvent.change(screen.getByLabelText("Cancel reason"), { target: { value: "Customer asked to pause." } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    await waitFor(() => expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).operation).toBe("cancel"))
    expect(await screen.findByText("Consultation cancelled.")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Cancelled")
  })

  it("handles a successful save followed by a failed refresh without repeating the save", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => consultationView("to_arrange", 0) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ message: "Consultation arranged.", recordVersion: 1 }),
      })
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ message: "The consultation could not be read." }) })
      .mockResolvedValueOnce({ ok: true, json: async () => consultationView("arranged", 1) })
    render(<SetupConsultationPanel item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Manage consultation" }))
    expect(await screen.findByLabelText("Date and time")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: "2026-12-23T15:00" } })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    expect(await screen.findByText(/Consultation saved, but the latest record could not be read/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Save consultation action" })).toBeDisabled()
    const saveHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>
    const firstIdempotency = saveHeaders["idempotency-key"]
    fireEvent.click(screen.getByRole("button", { name: "Retry reading consultation" }))
    expect(await screen.findByText("Status")).toBeTruthy()
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent("Arranged")
    expect(screen.getByText("Record version").nextElementSibling).toHaveTextContent("1")
    expect(screen.getByRole("button", { name: "Save consultation action" })).not.toBeDisabled()
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "reschedule" } })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ message: "Consultation rescheduled.", recordVersion: 2 }),
    }).mockResolvedValueOnce({ ok: true, json: async () => consultationView("arranged", 2) })
    fireEvent.click(screen.getByRole("button", { name: "Save consultation action" }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => {
      if (call[0] !== "/api/commercial/setup-consultation") return false
      const headers = call[1]?.headers as Record<string, string> | undefined
      return headers?.["idempotency-key"] !== firstIdempotency && JSON.parse(String(call[1]?.body)).operation === "reschedule"
    })).toBe(true))
    expect(firstIdempotency).toBeTruthy()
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
    expect(screen.getByText(/The saved questionnaire is version 4/)).toBeTruthy()
    expect(screen.getByText(/The consultation reviewed version 3/)).toBeTruthy()
    expect(screen.getByText(/Do not invent a new consultation/)).toBeTruthy()
  })

  it("prepares a new working review with expected version 0 after confirmation", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const answers = emptyQuestionnaireAnswers()
    const fixture = {
      status: "ready" as const,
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
        status: "confirmed" as const,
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
      configurationReadiness: {
        status: "input_ready",
        reviewVersion: 1,
        missingTechnicalPrerequisites: [] as string[],
        derivedAt: "2026-12-21T17:00:00.000Z",
      },
    }
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => fixture })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ message: "Preference review saved.", recordVersion: 1, reviewVersion: 2, reviewStatus: "draft" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ...fixture,
          review: { ...fixture.review, status: "draft", reviewVersion: 2, recordVersion: 1 },
          configurationReadiness: { ...fixture.configurationReadiness, status: "input_blocked" },
        }),
      })
    render(<SetupPreferenceReviewPanel item={{ ...item, consultationStatus: "completed" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Final preferences" }))
    expect(await screen.findByRole("button", { name: "Prepare from questionnaire" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Prepare from questionnaire" }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0] === "/api/commercial/setup-preference-review")).toBe(true))
    const prepared = fetchMock.mock.calls.find(call => call[0] === "/api/commercial/setup-preference-review")
    expect(JSON.parse(String(prepared?.[1]?.body))).toMatchObject({
      operation: "prepare",
      expectedVersion: 0,
    })
  })
})
