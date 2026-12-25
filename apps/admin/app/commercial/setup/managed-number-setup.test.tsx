// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { ManagedNumberSetupPanel } from "./managed-number-setup"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}))

const subscriptionId = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const locationId = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"

const item = {
  subscriptionId,
  subscriptionVersion: 2,
  locations: [{ locationId, locationName: "High Street" }],
} as SetupQueueItem

function posted(call: unknown): Record<string, unknown> {
  if (!Array.isArray(call) || call[1] == null || typeof call[1] !== "object") throw new Error("missing request")
  return JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>
}

function setupRead(overrides: Record<string, unknown> = {}) {
  return {
    status: "ready",
    recordVersion: 2,
    preferredDiallingArea: "Birmingham",
    destinationMobileE164: "+447700900941",
    assignedNumberE164: "+441632960941",
    providerAllocationRef: "T750067",
    configurationStatus: "configured",
    testResult: "pending",
    routingTestStatus: "open",
    routingTestExpiresAt: "2026-12-24T13:00:00.000Z",
    routingTestCallerE164: "+447700900942",
    providerVerified: true,
    providerSource: "asterisk_voipline_attested",
    agentRef: "agent_setup_list01",
    agentVersion: 1,
    locationId,
    routingEvidenceComplete: false,
    routingFacets: [{ facet: "mobile_acceptance", callId: "call_listed_ok01" }],
    routingCalls: [
      {
        callId: "call_listed_ok01",
        outcome: "accepted",
        durationSeconds: 40,
        retellConnected: false,
        startedAt: "2026-12-24T12:00:00.000Z",
        recordedFacets: ["mobile_acceptance"],
      },
      {
        callId: "call_listed_ai01",
        outcome: "ai",
        durationSeconds: 25,
        retellConnected: true,
        startedAt: "2026-12-24T12:03:00.000Z",
        recordedFacets: ["ai_fallback"],
      },
    ],
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  refresh.mockReset()
  vi.unstubAllGlobals()
})

describe("Managed number setup observations", () => {
  it("records caller identity and two-way audio against listed calls without a call id field", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify(setupRead()), { status: 200, headers: { "content-type": "application/json" } })
      }
      const body = JSON.parse(String(init.body)) as { facet?: string }
      const complete = body.facet === "two_way_audio"
      return new Response(JSON.stringify({
        message: complete
          ? "Controlled routing tests are complete for this dedicated number. Continue demonstration and approval. Do not allocate a separate Retell conversation-test number. Live answering stays off."
          : "The observed controlled routing test is recorded against this dedicated number. Live answering stays off.",
        status: "ready",
        facet: body.facet,
        callId: "call_listed_ok01",
        complete,
        live: false,
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ManagedNumberSetupPanel item={item} />)
    await waitFor(() => expect(screen.getByRole("heading", { name: "Completed routing test calls" })).toBeInTheDocument())
    expect(screen.getByText(/accepted · 40 sec · 2026-12-24T12:00:00.000Z · Retell not connected/i)).toBeInTheDocument()
    expect(screen.getByText(/ai · 25 sec · 2026-12-24T12:03:00.000Z · Retell connected/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/call id/i)).toBeNull()
    expect(screen.queryByRole("textbox", { name: /call id/i })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Confirm caller identity" }))
    await waitFor(() => expect(screen.getByText(/The observed controlled routing test is recorded/)).toBeInTheDocument())
    const identity = posted(fetchMock.mock.calls.find(call => {
      if (call[1]?.method !== "POST") return false
      return posted(call).facet === "caller_identity"
    }))
    expect(identity).toMatchObject({
      operation: "confirm_observation",
      subscriptionId,
      expectedVersion: 2,
      locationId,
      callId: "call_listed_ok01",
      facet: "caller_identity",
      observedCaller: "+447700900942",
      attestation: "Operator observed this controlled routing test on the dedicated DID.",
    })
    fireEvent.click(screen.getByRole("button", { name: "Confirm two-way audio" }))
    await waitFor(() => expect(screen.getAllByText(/Controlled routing tests are complete for this dedicated number/).length).toBeGreaterThan(0))
    const audio = posted(fetchMock.mock.calls.find(call => {
      if (call[1]?.method !== "POST") return false
      return posted(call).facet === "two_way_audio"
    }))
    expect(audio).toMatchObject({
      operation: "confirm_observation",
      callId: "call_listed_ok01",
      facet: "two_way_audio",
      audioObservation: "two_way",
    })
    expect(screen.queryByRole("button", { name: "Confirm caller identity" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Confirm two-way audio" })).toBeNull()
    expect(screen.getAllByText(/Continue demonstration and approval/).length).toBeGreaterThan(0)
  })

  it("records successful AI fallback against the listed Retell-connected call", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify(setupRead({
          routingFacets: [{ facet: "mobile_acceptance", callId: "call_listed_ok01" }],
          routingCalls: [
            {
              callId: "call_listed_ai01",
              outcome: "ai",
              durationSeconds: 25,
              retellConnected: true,
              startedAt: "2026-12-24T12:03:00.000Z",
              recordedFacets: [],
            },
          ],
        })), { status: 200, headers: { "content-type": "application/json" } })
      }
      return new Response(JSON.stringify({
        message: "The observed controlled routing test is recorded against this dedicated number. Live answering stays off.",
        status: "ready",
        facet: "ai_fallback",
        callId: "call_listed_ai01",
        complete: false,
        live: false,
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ManagedNumberSetupPanel item={item} />)
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm AI answered" })).toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Confirm AI answered" }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[1]?.method === "POST")).toBe(true))
    expect(posted(fetchMock.mock.calls.find(call => call[1]?.method === "POST"))).toMatchObject({
      operation: "confirm_observation",
      callId: "call_listed_ai01",
      facet: "ai_fallback",
      retellObservation: "answered",
    })
  })

  it("lists a zero-duration unanswered mobile call and confirms AI against that call, not the accepted conversation", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify(setupRead({
          routingFacets: [{ facet: "mobile_acceptance", callId: "call_listed_ok01" }],
          routingCalls: [
            {
              callId: "call_listed_ok01",
              outcome: "accepted",
              durationSeconds: 40,
              retellConnected: false,
              startedAt: "2026-12-24T12:00:00.000Z",
              recordedFacets: ["mobile_acceptance"],
              eligibleFacets: ["caller_identity", "two_way_audio"],
            },
            {
              callId: "call_listed_na01",
              outcome: "no_answer",
              durationSeconds: 0,
              retellConnected: false,
              startedAt: "2026-12-24T12:05:00.000Z",
              recordedFacets: [],
              eligibleFacets: ["ai_fallback"],
            },
          ],
        })), { status: 200, headers: { "content-type": "application/json" } })
      }
      const body = JSON.parse(String(init.body)) as { facet?: string }
      return new Response(JSON.stringify({
        message: "The observed controlled routing test is recorded against this dedicated number. Live answering stays off.",
        status: "ready",
        facet: body.facet,
        callId: body.facet === "ai_fallback" ? "call_listed_na01" : "call_listed_ok01",
        complete: false,
        live: false,
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<ManagedNumberSetupPanel item={item} />)
    await waitFor(() => expect(screen.getByText(/no answer · 0 sec · 2026-12-24T12:05:00.000Z · Retell not connected/i)).toBeInTheDocument())
    expect(screen.getByText(/accepted · 40 sec · 2026-12-24T12:00:00.000Z · Retell not connected/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Confirm AI answered" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Confirm AI answered" }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => call[1]?.method === "POST")).toBe(true))
    expect(posted(fetchMock.mock.calls.find(call => call[1]?.method === "POST"))).toMatchObject({
      operation: "confirm_observation",
      callId: "call_listed_na01",
      facet: "ai_fallback",
      retellObservation: "answered",
    })
    fireEvent.click(screen.getByRole("button", { name: "Confirm caller identity" }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(2))
    expect(posted(fetchMock.mock.calls.filter(call => call[1]?.method === "POST")[1])).toMatchObject({
      operation: "confirm_observation",
      callId: "call_listed_ok01",
      facet: "caller_identity",
    })
  })
})
