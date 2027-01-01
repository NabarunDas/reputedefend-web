// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import type { SetupCommandFlags } from "@/lib/commercial/setup-command-flags"
import { SetupJourneyView } from "./setup-journey-view"

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ status: "ready" }) })))

afterEach(() => {
  cleanup()
  refresh.mockClear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ status: "ready" }) })))
})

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
    periodEnd: "2028-01-01T00:00:00.000Z",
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

  it("labels an operationally active service as DEV testing, not production live answering", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "active",
        nextAction: "Manage live service",
        customerDisplay: "Service active",
        preferenceProgress: {
          confirmedCount: 0,
          locationCount: 1,
          locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street", confirmed: false, version: 1 }],
        },
        preferenceReviewStatus: "changes_requested",
      })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.getByText("Active for DEV testing")).toBeTruthy()
    expect(screen.getByText("Onboarding complete")).toBeTruthy()
    expect(screen.getByText("Service management")).toBeTruthy()
    expect(screen.queryByLabelText("Setup progress, 9 of 9 complete")).toBeNull()
    expect(screen.getByLabelText(/Setup progress, \d+ of 9 complete/)).toBeTruthy()
    expect(screen.queryByText(/Customer approval is recorded/)).toBeNull()
    expect(screen.getAllByText(/authorised DEV testing/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/not production live answering/).length).toBeGreaterThan(0)
    expect(screen.queryByText("This service is already live.")).toBeNull()
    expect(screen.queryByText(/Still to record/)).toBeNull()
    expect(screen.getAllByRole("heading", { name: "Activation readiness" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: "Check readiness for High Street" })).toBeTruthy()
    expect(screen.queryByText("Return to customer setup")).toBeNull()
    expect(screen.queryByText("No command opened")).toBeNull()
    expect(screen.getByText("Who acts")).toBeTruthy()
    expect(screen.getByText("Telloya team — service management")).toBeTruthy()
    expect(screen.getByText("Manage live service")).toBeTruthy()
    expect(screen.queryByText("Not started")).toBeNull()
  })

  it("does not label a production-lane active service as DEV testing", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "active",
        nextAction: "Manage live service",
        customerDisplay: "Service active",
      })}
      requestedStage={null}
      flags={{ ...flags, providerLane: "production" }}
    />)
    expect(screen.getByText("Active")).toBeTruthy()
    expect(screen.queryByText("Active for DEV testing")).toBeNull()
    expect(screen.queryByText(/authorised DEV testing, not production/)).toBeNull()
    expect(screen.getAllByText(/This service is active/).length).toBeGreaterThan(0)
  })

  it("does not say activation stays closed for an already activated service", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "active",
        nextAction: "Manage live service",
        customerDisplay: "Service active",
        activationReadiness: {
          activationPermitted: false,
          blocker: "live_activation_closed",
          requirements: [{
            id: "dev_grant",
            label: "DEV operational grant",
            status: "outstanding",
            explanation: "A named DEV grant is required before this location can admit calls.",
          }],
        },
      })}
      requestedStage="activation"
      flags={flags}
    />)
    expect(screen.getByText("1 operational requirements outstanding.")).toBeTruthy()
    expect(screen.queryByText("1 requirements outstanding. Activation stays closed.")).toBeNull()
    expect(screen.queryByText("Requirements outstanding. Activation stays closed.")).toBeNull()
  })

  it("does not mark onboarding complete for a suspension before activation", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "suspended",
        nextAction: "Confirm business preferences",
        customerDisplay: "Setup in progress",
        checklist: [
          { key: "payment", label: "Payment", state: "complete" },
          { key: "preferences", label: "Preferences", state: "planned" },
          { key: "agent", label: "Agent", state: "planned" },
          { key: "number", label: "Number", state: "planned" },
          { key: "test", label: "Test", state: "planned" },
          { key: "activation", label: "Activation", state: "planned" },
        ],
      })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.queryByText("Onboarding complete")).toBeNull()
    expect(screen.getByText(/Onboarding is not complete/)).toBeTruthy()
    expect(screen.queryByText(/Do not begin onboarding again/)).toBeNull()
  })

  it("does not complete onboarding from Service suspended display text alone", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "suspended",
        nextAction: "Confirm business preferences",
        customerDisplay: "Service suspended",
        checklist: [
          { key: "payment", label: "Payment", state: "complete" },
          { key: "preferences", label: "Preferences", state: "planned" },
          { key: "agent", label: "Agent", state: "planned" },
          { key: "number", label: "Number", state: "planned" },
          { key: "test", label: "Test", state: "planned" },
          { key: "activation", label: "Activation", state: "planned" },
        ],
      })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.queryByText("Onboarding complete")).toBeNull()
    expect(screen.getByText(/Onboarding is not complete/)).toBeTruthy()
    expect(screen.queryByText(/Customer approval is recorded/)).toBeNull()
    expect(screen.queryByLabelText("Setup progress, 9 of 9 complete")).toBeNull()
  })

  it("keeps activation and recovery controls when activation is the current stage", () => {
    const locationId = "a033a000-0000-4000-8000-000000000021"
    render(<SetupJourneyView
      item={item({
        nextAction: "Telephone connection verification",
        checklist: [
          { key: "payment", label: "Payment", state: "complete" },
          { key: "preferences", label: "Preferences", state: "complete" },
          { key: "agent", label: "Agent", state: "complete" },
          { key: "number", label: "Number", state: "complete" },
          { key: "test", label: "Test", state: "complete" },
          { key: "activation", label: "Activation", state: "planned" },
        ],
        allocationProgress: { recordedCount: 1, reviewCount: 0, locationCount: 1, locations: [] },
        forwardingProgress: { sharedCount: 1, reviewCount: 0, draftCount: 0, locationCount: 1, locations: [] },
        demonstrationProgress: {
          acceptedCount: 1,
          changesCount: 0,
          awaitingCount: 0,
          locationCount: 1,
          readyForTelephoneVerification: true,
          locations: [{
            locationId,
            locationName: "High Street",
            configurationVersion: 1,
            agentRef: "agent-0021",
            internalQa: "passed",
            demonstrationStatus: "completed",
            arrangedFor: null,
            completedAt: "2026-12-08T15:20:00.000Z",
            staffNote: null,
            demonstrationVersion: 3,
            acceptanceStatus: "accepted",
            acceptanceComment: null,
            provisionVersion: 3,
          }],
        },
        connectionProgress: {
          verifiedCount: 1,
          locationCount: 1,
          forwardingEvidence: "unavailable",
          dependency: "Telephone connection is recorded.",
          locations: [],
        },
        activationReadiness: {
          activationPermitted: false,
          blocker: "live_activation_closed",
          requirements: [{
            id: "dev_grant",
            label: "DEV operational grant",
            status: "outstanding",
            explanation: "A named DEV grant is required before this location can admit calls.",
          }],
        },
      })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.getByText("Current step")).toBeTruthy()
    expect(screen.getAllByRole("heading", { name: "Activation readiness" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: "Check readiness for High Street" })).toBeTruthy()
    expect(screen.queryByText("Return to customer setup")).toBeNull()
    expect(screen.queryByText("No command opened")).toBeNull()
    expect(screen.queryByText("This step has no form on this page.")).toBeNull()
  })

  it("keeps grant renewal and recovery controls for a suspended service", () => {
    render(<SetupJourneyView
      item={item({
        operationalStatus: "suspended",
        nextAction: "Manage suspended service",
        customerDisplay: "Service suspended",
      })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.getByText("Suspended")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Check readiness for High Street" })).toBeTruthy()
    expect(screen.queryByText("Return to customer setup")).toBeNull()
    expect(screen.queryByText("No command opened")).toBeNull()
  })

  it("replaces forwarding with managed-number routing and still offers a controlled test", () => {
    render(<SetupJourneyView
      item={item({ connectionMethod: "managed_business_number", forwardingProgress: { sharedCount: 0, reviewCount: 0, draftCount: 0, locationCount: 1, locations: [] } })}
      requestedStage={null}
      flags={flags}
    />)
    expect(screen.getByRole("heading", { name: "Managed number routing" })).toBeTruthy()
    expect(screen.getByText(/Telloya assigns and routes this dedicated Managed Business Number/)).toBeTruthy()
    expect(screen.getAllByText(/Retell conversation-test number/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Share the forwarding instructions/)).toBeNull()
    expect(screen.queryByRole("heading", { name: "Forwarding instructions" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Start controlled receptionist test" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Controlled routing test" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Open a 30-minute managed routing test" })).toBeTruthy()
    expect(screen.queryByText(/Share the forwarding instructions/)).toBeNull()
  })

  it("labels a later preferences stage as upcoming while payment verification is current", () => {
    render(<SetupJourneyView
      item={item({
        businessName: "Hawthorn Electrical",
        operationalStatus: "not_started",
        nextAction: "Begin setup",
        checklist: [
          { key: "payment", label: "Payment", state: "planned" },
          { key: "preferences", label: "Preferences", state: "planned" },
          { key: "agent", label: "Agent", state: "planned" },
          { key: "number", label: "Number", state: "planned" },
          { key: "test", label: "Test", state: "planned" },
          { key: "activation", label: "Activation", state: "planned" },
        ],
        preferenceProgress: { confirmedCount: 0, locationCount: 1, locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street", confirmed: false, version: 0 }] },
        preferenceReviewStatus: "draft",
      })}
      requestedStage="preferences"
      flags={flags}
    />)
    expect(screen.getByText("Upcoming step")).toBeTruthy()
    expect(screen.queryByText("Earlier step")).toBeNull()
    expect(screen.getByRole("heading", { name: "Customer business preferences" })).toBeTruthy()
    expect(screen.getByText("Current action")).toBeTruthy()
    expect(screen.getByText("Begin setup")).toBeTruthy()
  })

  it("keeps Current step when the selected stage is the recorded current action", () => {
    render(<SetupJourneyView
      item={item({ operationalStatus: "not_started", nextAction: "Begin setup" })}
      requestedStage="payment"
      flags={flags}
    />)
    expect(screen.getByText("Current step")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment verification" })).toBeTruthy()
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

  it("offers Release test number for ABC Plumbing on the recorded number while connection verification is current", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "The DEV test number is released. Historical records stay. Register it against another DEV customer with the existing allocation command. The number was not deleted at the provider." }),
    })
    vi.stubGlobal("fetch", fetchMock)
    const plumbing = abcPlumbingAtConnection()
    render(<SetupJourneyView item={plumbing} requestedStage={null} flags={flags} />)
    expect(screen.getByRole("heading", { name: "Telephone connection verification" })).toBeTruthy()
    expect(screen.getByText("Customer configures forwarding; Telloya verifies")).toBeTruthy()
    expect(screen.queryByText("Telloya team", { exact: true })).toBeNull()
    expect(screen.queryByRole("button", { name: "Confirm AI answered" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Managed Business Number setup" })).toBeNull()
    fireEvent.click(screen.getByText(/Full setup journey/))
    expect(screen.getByRole("link", { name: /Telephone number registration/ })).toHaveTextContent("Complete")
    expect(screen.getByRole("link", { name: /Controlled internal testing/ })).toHaveTextContent("Complete")
    expect(screen.getByRole("link", { name: /Customer demonstration and approval/ })).toHaveTextContent("Complete")
    cleanup()
    render(<SetupJourneyView item={plumbing} requestedStage="number" flags={flags} />)
    expect(screen.getByText("Earlier step")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Telephone number registration" })).toBeTruthy()
    expect(screen.getByText(/\+447380328705/)).toBeTruthy()
    expect(screen.queryByText("A DEV test number can be released only after it is recorded for this location.")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Release test number" }))
    fireEvent.change(screen.getByLabelText("Audit reason"), {
      target: { value: "Release this DEV test number so another test customer can receive it." },
    })
    fireEvent.click(screen.getByRole("checkbox", { name: /DEV test number should be released/ }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm release" }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls.some(call => call[0] === "/api/commercial/release-test-number")).toBe(true)
    expect(screen.getByRole("status")).toHaveTextContent(/Historical records stay/)
    cleanup()
    render(<SetupJourneyView item={abcPlumbingAfterRelease()} requestedStage={null} flags={{ ...flags, recordNumberAllocationEnabled: true }} />)
    expect(screen.getByText("Current step")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Telephone number registration" })).toBeTruthy()
    expect(screen.getByText("A DEV test number can be released only after it is recorded for this location.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Release test number" })).toBeNull()
  })

  it("does not offer Release test number when the feature flag is off", () => {
    render(<SetupJourneyView
      item={abcPlumbingAtConnection()}
      requestedStage="number"
      flags={{ ...flags, releaseTestNumberEnabled: false }}
    />)
    expect(screen.queryByRole("button", { name: "Release test number" })).toBeNull()
    expect(screen.queryByText("A DEV test number can be released only after it is recorded for this location.")).toBeNull()
  })

  it("does not offer Release test number on the production lane", () => {
    render(<SetupJourneyView
      item={abcPlumbingAtConnection()}
      requestedStage="number"
      flags={{ ...flags, providerLane: "production" }}
    />)
    expect(screen.queryByRole("button", { name: "Release test number" })).toBeNull()
  })
})

function abcPlumbingAtConnection(): SetupQueueItem {
  const locationId = "a033a000-0000-4000-8000-000000000021"
  return item({
    reference: "VC-26-W6WUPJ",
    customerName: "ABC Plumbing",
    businessName: "ABC Plumbing",
    locations: [{ locationId, locationName: "Gloucester" }],
    operationalStatus: "awaiting_verification",
    customerDisplay: "Awaiting verification",
    nextAction: "Telephone connection verification",
    connectionMethod: "existing_forwarding",
    checklist: [
      { key: "payment", label: "Payment", state: "complete" },
      { key: "preferences", label: "Preferences", state: "complete" },
      { key: "agent", label: "Agent", state: "complete" },
      { key: "number", label: "Number", state: "complete" },
      { key: "test", label: "Test", state: "complete" },
      { key: "activation", label: "Activation", state: "planned" },
    ],
    preferenceProgress: {
      confirmedCount: 1,
      locationCount: 1,
      locations: [{ locationId, locationName: "Gloucester", confirmed: true, version: 1 }],
    },
    allocationProgress: {
      recordedCount: 1,
      reviewCount: 0,
      locationCount: 1,
      locations: [{
        locationId,
        locationName: "Gloucester",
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
    forwardingProgress: {
      sharedCount: 1,
      reviewCount: 0,
      draftCount: 0,
      locationCount: 1,
      locations: [],
    },
    testProgress: {
      passedCount: 1,
      reviewCount: 0,
      failedCount: 0,
      pendingCount: 0,
      locationCount: 1,
      locations: [{
        locationId,
        locationName: "Gloucester",
        status: "passed",
        configurationVersion: 1,
        preferenceVersion: 1,
        provisionVersion: 3,
        allocationId: "a033a000-0000-4000-8000-000000000071",
        allocationVersion: 1,
        e164: "+447380328705",
        agentRef: "agent-0021",
        environment: "dev",
        instructionId: null,
        instructionVersion: 0,
        evidenceVersion: 1,
        latestOutcome: "VERIFIED_PASSED",
        providerCallId: "call-abc-01",
      }],
    },
    demonstrationProgress: {
      acceptedCount: 1,
      changesCount: 0,
      awaitingCount: 0,
      locationCount: 1,
      readyForTelephoneVerification: true,
      locations: [{
        locationId,
        locationName: "Gloucester",
        configurationVersion: 1,
        agentRef: "agent-0021",
        internalQa: "passed",
        demonstrationStatus: "approval_requested",
        arrangedFor: "2026-12-08T15:00:00.000Z",
        completedAt: "2026-12-08T15:20:00.000Z",
        staffNote: null,
        demonstrationVersion: 3,
        acceptanceStatus: "accepted",
        acceptanceComment: null,
        provisionVersion: 3,
      }],
    },
    connectionProgress: {
      verifiedCount: 0,
      locationCount: 1,
      forwardingEvidence: "unavailable",
      dependency: "Telephone connection verification is the current step.",
      locations: [{
        locationId,
        locationName: "Gloucester",
        configurationVersion: 1,
        receptionistName: "Alex",
        agentRef: "agent-0021",
        businessNumber: "+441242555010",
        allocatedNumber: "+447380328705",
        providerBinding: null,
        acceptanceStatus: "accepted",
        forwardingStatus: "shared",
        forwardingMode: "UNANSWERED",
        instructionText: "Do not enable call forwarding yet.",
        verificationStatus: "pending",
        verificationVersion: 0,
        failureReason: null,
        routingVerified: false,
        callProcessing: "not_recorded",
        releaseId: null,
        releaseReady: false,
        releaseBlockers: ["provider_admission"],
      }],
    },
    activationReadiness: {
      activationPermitted: false,
      blocker: "live_activation_closed",
      requirements: [],
    },
  })
}

function abcPlumbingAfterRelease(): SetupQueueItem {
  const locationId = "a033a000-0000-4000-8000-000000000021"
  return item({
    reference: "VC-26-W6WUPJ",
    customerName: "ABC Plumbing",
    businessName: "ABC Plumbing",
    locations: [{ locationId, locationName: "Gloucester" }],
    operationalStatus: "setup_started",
    customerDisplay: "Setup in progress",
    nextAction: "Record provider and number allocation",
    connectionMethod: "existing_forwarding",
    checklist: [
      { key: "payment", label: "Payment", state: "complete" },
      { key: "preferences", label: "Preferences", state: "complete" },
      { key: "agent", label: "Agent", state: "complete" },
      { key: "number", label: "Number", state: "planned" },
      { key: "test", label: "Test", state: "planned" },
      { key: "activation", label: "Activation", state: "planned" },
    ],
    preferenceProgress: {
      confirmedCount: 1,
      locationCount: 1,
      locations: [{ locationId, locationName: "Gloucester", confirmed: true, version: 1 }],
    },
    allocationProgress: {
      recordedCount: 0,
      reviewCount: 0,
      locationCount: 1,
      locations: [{
        locationId,
        locationName: "Gloucester",
        status: "needed",
        allocationVersion: 1,
        configurationVersion: 1,
        preferenceVersion: 1,
        provisionVersion: 4,
        environment: "dev",
        agentRef: "agent-0021",
        e164: null,
        allocationRef: null,
        verificationBasis: null,
        attestation: null,
        recordedAt: null,
      }],
    },
    forwardingProgress: {
      sharedCount: 0,
      reviewCount: 0,
      draftCount: 0,
      locationCount: 1,
      locations: [],
    },
  })
}
