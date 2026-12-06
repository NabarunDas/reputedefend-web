import { describe, expect, it } from "vitest"
import { currentSetupStage, primarySetupCommand, setupJourney } from "./setup-journey"
import type { SetupQueueItem } from "./setup-queue"

function item(overrides: Partial<SetupQueueItem> = {}): SetupQueueItem {
  return {
    reference: "VC-26-TEST01",
    customerName: "Alex Baker",
    businessId: "a033a000-0000-4000-8000-000000000011",
    businessName: "Harbour Bakery",
    product: "Telloya",
    plan: "Growth",
    monthlyPriceMinor: 7900,
    currency: "GBP",
    locations: [],
    guardLocationCount: 0,
    guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
    financialStatus: "verified",
    paymentScope: "initial_settlement",
    periodStart: "2026-11-01T00:00:00.000Z",
    periodEnd: "2026-12-01T00:00:00.000Z",
    operationalStatus: "setup_started",
    customerDisplay: "Setup in progress",
    message: null,
    paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
    nextAction: "Confirm business preferences",
    checklist: [
      { key: "payment", label: "Payment", state: "complete" },
      { key: "preferences", label: "Preferences", state: "planned" },
      { key: "agent", label: "Agent", state: "planned" },
      { key: "number", label: "Number", state: "planned" },
      { key: "test", label: "Test", state: "planned" },
      { key: "activation", label: "Activation", state: "planned" },
    ],
    subscriptionId: null,
    subscriptionVersion: null,
    customerId: null,
    onboardingRequestId: null,
    onboardingVersion: null,
    setupStartedAt: null,
    preferenceProgress: null,
    configurationProgress: null,
    allocationProgress: null,
    forwardingProgress: null,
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
    preferenceReviewStatus: null,
    preferenceReviewVersion: null,
    preferenceReviewRecordVersion: null,
    configurationReadinessStatus: null,
    setupFilter: null,
    ...overrides,
  }
}

describe("Telloya setup journey", () => {
  it("keeps payment current while begin setup is the recorded action", () => {
    const journey = setupJourney(item({ nextAction: "Begin setup", operationalStatus: "not_started" }))
    expect(journey.current).toBe("payment")
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("current")
    expect(primarySetupCommand("Begin setup")).toBe("begin")
  })

  it("puts consultation with preferences, ahead of receptionist configuration", () => {
    expect(currentSetupStage("Arrange setup consultation")).toBe("preferences")
    expect(primarySetupCommand("Arrange setup consultation")).toBe("consultation")
    const journey = setupJourney(item({ nextAction: "Confirm AI configuration" }))
    expect(journey.stages.find(stage => stage.id === "preferences")?.state).toBe("pending")
    expect(journey.stages.find(stage => stage.id === "configuration")?.state).toBe("current")
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("complete")
  })

  it("does not treat a verified test as activation", () => {
    const journey = setupJourney(item({ nextAction: "Verify AI receptionist test call" }))
    expect(journey.current).toBe("testing")
    expect(primarySetupCommand("Verify AI receptionist test call")).toBe("verify")
    expect(journey.stages.find(stage => stage.id === "activation")?.note).toMatch(/does not activate/i)
  })

  it("uses the checklist when the next-action phrase is not a known command", () => {
    const journey = setupJourney(item({ nextAction: "Wait for the customer to post a letter" }))
    expect(journey.current).toBe("preferences")
    expect(primarySetupCommand("Wait for the customer to post a letter")).toBeNull()
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("complete")
    expect(currentSetupStage("Record a number of follow-ups")).toBeNull()
  })
})
