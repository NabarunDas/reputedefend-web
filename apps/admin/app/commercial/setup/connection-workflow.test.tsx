// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { ConnectionLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { ConnectionVerification } from "./connection-verification"

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))

const high = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"
const dock = "d2d2d2d2-d2d2-42d2-82d2-d2d2d2d2d2d2"

function place(overrides: Partial<ConnectionLocation> = {}): ConnectionLocation {
  return {
    locationId: high,
    locationName: "High Street",
    configurationVersion: 1,
    receptionistName: "Alex",
    agentRef: "agent_test",
    businessNumber: null,
    allocatedNumber: "+441632960111",
    providerBinding: null,
    acceptanceStatus: "accepted",
    forwardingStatus: "shared",
    forwardingMode: "UNANSWERED",
    instructionText: "Do not enable call forwarding yet. Your receptionist is still being prepared and tested.",
    verificationStatus: "pending",
    verificationVersion: 1,
    failureReason: null,
    routingVerified: false,
    callProcessing: "not_recorded",
    releaseId: null,
    releaseReady: false,
    releaseBlockers: ["business_number", "unsafe_instruction", "provider_admission"],
    ...overrides,
  }
}

function queue(locations: ConnectionLocation[]): SetupQueueItem {
  return {
    reference: "VC-26-W6WUPJ",
    customerName: "Alex Begin",
    subscriptionId: "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1",
    subscriptionVersion: 4,
    checklist: [],
    nextAction: "Telephone connection verification",
    financialStatus: "verified",
    operationalStatus: "setup_started",
    setupFilter: "ready",
    connectionProgress: {
      verifiedCount: 0,
      locationCount: locations.length,
      forwardingEvidence: "unavailable",
      dependency: "Forwarding is not verified.",
      locations,
    },
    forwardingProgress: {
      sharedCount: locations.length,
      reviewCount: 0,
      draftCount: 0,
      locationCount: locations.length,
      locations: locations.map(location => ({
        locationId: location.locationId,
        locationName: location.locationName,
        status: "shared" as const,
        instructionVersion: 1,
        allocationId: null,
        allocationVersion: 1,
        configurationVersion: location.configurationVersion,
        preferenceVersion: 1,
        provisionVersion: 1,
        agentRef: location.agentRef,
        e164: location.allocatedNumber,
        forwardingMode: "UNANSWERED" as const,
        carrierKnown: true,
        carrierName: "EE",
        customerTelephone: location.businessNumber,
        instructionText: location.instructionText,
        instructionRevision: "guide-0001",
        attestation: null,
        sharedAt: "2026-12-01T00:00:00.000Z",
      })),
    },
  } as unknown as SetupQueueItem
}

function posted(call: unknown): {
  operation?: string
  locationId?: string
  customerTelephone?: string
  carrierName?: string
  activationText?: string
  restorationText?: string
  provider?: string
  lineType?: string
} {
  if (!Array.isArray(call) || call[1] == null || typeof call[1] !== "object") throw new Error("missing request")
  return JSON.parse(String((call[1] as RequestInit).body)) as {
    operation?: string
    locationId?: string
    customerTelephone?: string
    carrierName?: string
    activationText?: string
    restorationText?: string
    provider?: string
    lineType?: string
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("connection workflow corrections", () => {
  it("keeps one location's draft off the next location and submits only the selected location", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "The business number and revert instruction are recorded." }), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={queue([
      place(),
      place({ locationId: dock, locationName: "Dock", allocatedNumber: "+441632960222", configurationVersion: 2 }),
    ])} />)
    expect(screen.queryByRole("link", { name: /forwarding step/i })).toBeNull()
    expect(screen.getAllByRole("link").every(link => !link.getAttribute("href")?.includes("stage=forwarding"))).toBe(true)
    fireEvent.change(screen.getByLabelText("Telephone provider"), { target: { value: "High Street Telecom" } })
    fireEvent.change(screen.getByLabelText("Business number"), { target: { value: "+441111111111" } })
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: dock } })
    expect(screen.getByLabelText("Telephone provider")).toHaveValue("EE")
    expect(screen.getByLabelText("Business number")).toHaveValue("")
    fireEvent.change(screen.getByLabelText("Telephone provider"), { target: { value: "BT" } })
    fireEvent.click(screen.getByRole("button", { name: "Record the connection instruction" }))
    expect(screen.getByText("Enter the customer's business number, including the country code.")).toBeInTheDocument()
    expect(screen.getByText("Choose landline, mobile, or business telephone system.")).toBeInTheDocument()
    expect(screen.getByText("Describe how the customer turns forwarding on.")).toBeInTheDocument()
    expect(screen.getByText("Describe how the customer turns forwarding off and restores the previous setting.")).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(posted).some(body => body.operation === "record_preparation")).toBe(false)
    expect(screen.getAllByText(/assistance or draft only/).length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText("Telephone provider"), { target: { value: "BT Business" } })
    fireEvent.click(screen.getByRole("checkbox", { name: /customer’s telephone provider/ }))
    fireEvent.change(screen.getByLabelText("Business number"), { target: { value: "+441242555010" } })
    fireEvent.change(screen.getByLabelText("Service type"), { target: { value: "mobile" } })
    fireEvent.change(screen.getByLabelText("Forwarding activation"), { target: { value: "In the BT app, turn unanswered-call forwarding on." } })
    fireEvent.change(screen.getByLabelText("Restoration"), { target: { value: "Switch it off in the BT app." } })
    fireEvent.click(screen.getByRole("checkbox", { name: /turn forwarding off and restore the previous setting/ }))
    fireEvent.click(screen.getByRole("button", { name: "Record the connection instruction" }))
    await waitFor(() => expect(fetchMock.mock.calls.map(posted).some(body => body.operation === "record_preparation")).toBe(true))
    const preparation = fetchMock.mock.calls.map(posted).find(body => body.operation === "record_preparation")
    expect(preparation).toMatchObject({
      locationId: dock,
      carrierName: "BT Business",
      customerTelephone: "+441242555010",
      activationText: "In the BT app, turn unanswered-call forwarding on.",
      restorationText: "Switch it off in the BT app.",
      provider: "twilio",
      lineType: "mobile",
    })
    expect(preparation?.customerTelephone).not.toBe("+441111111111")
    expect(JSON.stringify(preparation)).not.toContain("High Street Telecom")
    expect(preparation?.restorationText?.length).toBeLessThan(160)
  })

  it("saves an incomplete draft without recording the instruction", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "The draft is saved for this location. The answering number was not released, and forwarding is not verified.", forwardingVerified: false, live: false }), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={queue([place()])} />)
    fireEvent.change(screen.getByLabelText("Telephone provider"), { target: { value: "O2" } })
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }))
    await waitFor(() => expect(fetchMock.mock.calls.map(posted).some(body => body.operation === "save_preparation_draft")).toBe(true))
    const draft = fetchMock.mock.calls.map(posted).find(body => body.operation === "save_preparation_draft")
    expect(draft).toMatchObject({ locationId: high, carrierName: "O2" })
    expect(fetchMock.mock.calls.map(posted).some(body => body.operation === "record_preparation")).toBe(false)
    expect(screen.getByText(/answering number was not released/)).toBeInTheDocument()
    expect(screen.getByText(/forwarding is not verified/)).toBeInTheDocument()
  })

  it("tells a signed-out operator that nothing was released", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "Staff sign-in is required." }), { status: 401, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<ConnectionVerification item={queue([place()])} />)
    fireEvent.change(screen.getByLabelText("Telephone provider"), { target: { value: "EE" } })
    fireEvent.click(screen.getByRole("checkbox", { name: /customer’s telephone provider/ }))
    fireEvent.change(screen.getByLabelText("Business number"), { target: { value: "+441242555010" } })
    fireEvent.change(screen.getByLabelText("Service type"), { target: { value: "mobile" } })
    fireEvent.change(screen.getByLabelText("Forwarding activation"), { target: { value: "Turn it on." } })
    fireEvent.change(screen.getByLabelText("Restoration"), { target: { value: "Switch it off." } })
    fireEvent.click(screen.getByRole("checkbox", { name: /turn forwarding off and restore the previous setting/ }))
    fireEvent.click(screen.getByRole("button", { name: "Record the connection instruction" }))
    expect(await screen.findByText(/Staff sign-in is required. Nothing was released, and forwarding is not verified./)).toBeInTheDocument()
    expect(screen.queryByText(/forwarding is verified/i)).toBeNull()
  })

  it("shows the forwarded-call check as a system blocker", () => {
    render(<ConnectionVerification item={queue([place({
      businessNumber: "+441242555010",
      instructionText: "Forward unanswered calls from +441242555010 to +441632960111. If this controlled test fails, turn forwarding off with the telephone provider so calls return to the business number. This note does not verify the connection.",
      releaseId: "a033a000-0000-4000-8000-000000000044",
      releaseBlockers: [],
      verificationStatus: "forwarding_confirmed",
    })])} />)
    expect(screen.getAllByText(/physical test stays deferred/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/marks forwarding as verified/).length).toBeGreaterThan(0)
  })
})
