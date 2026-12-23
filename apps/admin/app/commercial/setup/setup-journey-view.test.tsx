// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import type { SetupCommandFlags } from "@/lib/commercial/setup-command-flags"
import { SetupJourneyView } from "./setup-journey-view"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ status: "ready" }) })))

afterEach(() => cleanup())

const flags: SetupCommandFlags = {
  beginSetupEnabled: false,
  confirmPreferencesEnabled: false,
  confirmAiConfigurationEnabled: false,
  recordNumberAllocationEnabled: false,
  releaseTestNumberEnabled: true,
  recordForwardingInstructionsEnabled: true,
  initiateAgentTestCallEnabled: true,
  verifyAgentTestCallEnabled: false,
  providerLane: "dev",
}

function item(overrides: Partial<SetupQueueItem> = {}): SetupQueueItem {
  return {
    reference: "VC-26-F6HQ9S",
    customerName: "Alex Baker",
    businessId: "a033a000-0000-4000-8000-000000000011",
    businessName: "Willowbrook Dental",
    product: "Telloya",
    plan: "Growth",
    monthlyPriceMinor: 7900,
    currency: "GBP",
    locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" }],
    guardLocationCount: 0,
    guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
    financialStatus: "verified",
    paymentScope: "initial_settlement",
    periodStart: "2026-11-01T00:00:00.000Z",
    periodEnd: "2027-01-01T00:00:00.000Z",
    operationalStatus: "setup_started",
    customerDisplay: "Setup in progress",
    message: null,
    paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
    nextAction: "Record forwarding instructions",
    checklist: [
      { key: "payment", label: "Payment", state: "complete" },
      { key: "preferences", label: "Preferences", state: "complete" },
      { key: "agent", label: "Agent", state: "complete" },
      { key: "number", label: "Number", state: "complete" },
      { key: "test", label: "Test", state: "planned" },
      { key: "activation", label: "Activation", state: "planned" },
    ],
    subscriptionId: "a033a000-0000-4000-8000-000000000031",
    subscriptionVersion: 4,
    customerId: "a033a000-0000-4000-8000-0000000000a1",
    onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
    onboardingVersion: 2,
    setupStartedAt: "2026-11-05T09:15:00.000Z",
    preferenceProgress: { confirmedCount: 1, locationCount: 1, locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street", confirmed: true, version: 1 }] },
    configurationProgress: { recordedCount: 1, reviewCount: 0, locationCount: 1, locations: [] },
    allocationProgress: { recordedCount: 1, reviewCount: 0, locationCount: 1, locations: [] },
    forwardingProgress: { sharedCount: 0, reviewCount: 0, draftCount: 1, locationCount: 1, locations: [] },
    questionnaireStatus: null,
    questionnaireUpdatedAt: null,
    questionnaireStep: null,
    questionnaireRecordVersion: null,
    assistanceStatus: null,
    assistanceUpdatedAt: null,
    assistanceRecordVersion: null,
    consultationStatus: null,
    consultationArrangedAt: null,
    consultationRecordVersion: null,
    preferenceReviewStatus: "confirmed",
    preferenceReviewVersion: 1,
    preferenceReviewRecordVersion: 1,
    configurationReadinessStatus: null,
    setupFilter: "preparing_receptionist",
    testProgress: {
      passedCount: 0,
      reviewCount: 0,
      failedCount: 0,
      pendingCount: 0,
      locationCount: 1,
      locations: [{
        locationId: "a033a000-0000-4000-8000-000000000021",
        locationName: "High Street",
        status: "needed",
        configurationVersion: 1,
        preferenceVersion: 1,
        provisionVersion: 3,
        allocationId: "a033a000-0000-4000-8000-000000000071",
        allocationVersion: 1,
        e164: "+441632960441",
        agentRef: "agent-0021",
        environment: "dev",
        instructionId: null,
        instructionVersion: 0,
        evidenceVersion: 0,
        latestOutcome: null,
        providerCallId: null,
      }],
    },
    ...overrides,
  }
}

describe("customer setup journey", () => {
  it("keeps standard customer forwarding instructions and verification controls", () => {
    render(<SetupJourneyView item={item({ connectionMethod: "existing_forwarding" })} requestedStage={null} flags={flags} />)
    expect(screen.getByRole("heading", { name: "Forwarding instructions" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Review and correct business preferences" })).toHaveAttribute(
      "href",
      "/telloya/setup/VC-26-F6HQ9S?stage=preferences",
    )
    expect(screen.queryByText(/Telloya assigns and routes this business number/)).toBeNull()
  })

  it("replaces forwarding with managed-number routing and still offers a controlled test", () => {
    render(<SetupJourneyView
      item={item({ connectionMethod: "managed_business_number", forwardingProgress: { sharedCount: 0, reviewCount: 0, draftCount: 0, locationCount: 1, locations: [] } })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.getByRole("heading", { name: "Managed number routing" })).toBeTruthy()
    expect(screen.getByText(/Telloya assigns and routes this business number/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Forwarding instructions" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Start controlled receptionist test" })).toBeTruthy()
    expect(screen.queryByText(/Share the forwarding instructions/)).toBeNull()
  })

  it("keeps preference correction available from a later setup stage", () => {
    render(<SetupJourneyView
      item={item({
        connectionMethod: "existing_forwarding",
        forwardingProgress: { sharedCount: 1, reviewCount: 0, draftCount: 0, locationCount: 1, locations: [] },
        nextAction: "Start controlled receptionist test",
      })}
      requestedStage="preferences"
      flags={flags}
    />)
    expect(screen.getByRole("heading", { name: "Customer business preferences" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Review and correct business preferences" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Review questionnaire" })).toBeTruthy()
  })

  it("offers Release test number on the number stage for a recorded DEV allocation", () => {
    render(<SetupJourneyView
      item={item({
        connectionMethod: "existing_forwarding",
        nextAction: "Record forwarding instructions",
        allocationProgress: {
          recordedCount: 1,
          reviewCount: 0,
          locationCount: 1,
          locations: [{
            locationId: "a033a000-0000-4000-8000-000000000021",
            locationName: "High Street",
            status: "recorded",
            allocationVersion: 1,
            configurationVersion: 1,
            preferenceVersion: 1,
            provisionVersion: 3,
            environment: "dev",
            agentRef: "agent-0021",
            e164: "+447380328705",
            allocationRef: "evidence-high-01",
            verificationBasis: "OPERATOR_ATTESTED",
            attestation: "The operator recorded the assigned number.",
            recordedAt: "2026-11-05T10:00:00.000Z",
          }],
        },
      })}
      requestedStage="number"
      flags={{ ...flags, recordNumberAllocationEnabled: true }}
    />)
    expect(screen.getByRole("button", { name: "Release test number" })).toBeTruthy()
    expect(screen.getByText(/Historical records stay/)).toBeTruthy()
  })
})
