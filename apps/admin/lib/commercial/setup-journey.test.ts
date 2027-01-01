import { describe, expect, it } from "vitest"
import {
  activationLocationDetail,
  currentSetupStage,
  historicallyActivated,
  primarySetupCommand,
  resolveSetupAction,
  setupActionActorLabel,
  setupActionLabel,
  setupJourney,
  setupSelectedStepEyebrow,
} from "./setup-journey"
import type { AllocationProgress, ForwardingProgress, SetupQueueItem } from "./setup-queue"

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

function laterChecklist(number: "complete" | "planned", test: "complete" | "planned" = "planned"): SetupQueueItem["checklist"] {
  return [
    { key: "payment", label: "Payment", state: "complete" },
    { key: "preferences", label: "Preferences", state: "complete" },
    { key: "agent", label: "Agent", state: "complete" },
    { key: "number", label: "Telephone number and forwarding", state: number },
    { key: "test", label: "Test", state: test },
    { key: "activation", label: "Activation", state: "planned" },
  ]
}

function allocation(recorded: number, locations: number): AllocationProgress {
  return { recordedCount: recorded, reviewCount: 0, locationCount: locations, locations: [] }
}

function forwarding(shared: number, locations: number): ForwardingProgress {
  return {
    sharedCount: shared,
    reviewCount: 0,
    draftCount: locations - shared,
    locationCount: locations,
    locations: [],
  }
}

describe("Telloya setup journey", () => {
  it("manages an active service without opening begin setup", () => {
    const action = resolveSetupAction(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
    }), "dev")
    expect(action).toMatchObject({
      id: "activation_readiness",
      command: "activation",
      stage: "activation",
      title: "Manage live service",
    })
    expect(action.explanation).toMatch(/authorised DEV testing, not production live answering/)
    expect(action.explanation).toMatch(/Do not begin setup again/)
    const journey = setupJourney(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
    }), "dev")
    expect(journey.current).toBe("activation")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "demonstration")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "connection")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "demonstration")?.note).not.toMatch(/Customer approval is recorded/)
    expect(journey.stages.find(stage => stage.id === "connection")?.note).not.toMatch(/Telephone forwarding is verified/)
    expect(journey.stages.find(stage => stage.id === "activation")?.note).toMatch(/authorised DEV testing/)
    expect(journey.stages.find(stage => stage.id === "activation")?.note).not.toMatch(/outstanding/i)
  })

  it("does not invent missing approval or verification evidence after activation", () => {
    const twilio = setupJourney(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      connectionMethod: "existing_forwarding",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
    }), "dev")
    expect(twilio.stages.find(stage => stage.id === "activation")?.state).toBe("complete")
    expect(twilio.stages.find(stage => stage.id === "demonstration")?.state).not.toBe("complete")
    expect(twilio.stages.find(stage => stage.id === "demonstration")?.note).not.toMatch(/Customer approval is recorded/)
    expect(twilio.stages.find(stage => stage.id === "connection")?.state).not.toBe("complete")
    expect(twilio.stages.find(stage => stage.id === "connection")?.note).not.toMatch(/Telephone forwarding is verified/)
    expect(twilio.stages.find(stage => stage.id === "connection")?.note).toMatch(/not verified production forwarding/)
    const managed = setupJourney(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      connectionMethod: "managed_business_number",
      checklist: laterChecklist("complete", "complete"),
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: true,
        configurationStatus: "configured",
        testResult: "passed",
      },
    }), "dev")
    expect(managed.stages.find(stage => stage.id === "activation")?.state).toBe("complete")
    expect(managed.stages.find(stage => stage.id === "demonstration")?.state).not.toBe("complete")
    expect(managed.stages.find(stage => stage.id === "forwarding")?.label).toBe("Managed number routing")
    expect(managed.stages.find(stage => stage.id === "connection")?.state).not.toBe("complete")
    expect(managed.stages.find(stage => stage.id === "connection")?.note).not.toMatch(/Managed routing is verified/)
    expect(managed.stages.find(stage => stage.id === "connection")?.note).toMatch(/not verified production forwarding/)
  })

  it("manages a suspended service without opening begin setup", () => {
    const action = resolveSetupAction(item({
      operationalStatus: "suspended",
      nextAction: "Manage suspended service",
      customerDisplay: "Service suspended",
    }), "dev")
    expect(action).toMatchObject({
      id: "activation_readiness",
      command: "activation",
      stage: "activation",
      title: "Manage suspended service",
    })
    expect(action.explanation).toMatch(/suspended after activation/)
    expect(action.explanation).toMatch(/Do not begin setup again/)
    const journey = setupJourney(item({
      operationalStatus: "suspended",
      nextAction: "Manage suspended service",
      customerDisplay: "Service suspended",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
    }), "dev")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "demonstration")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "connection")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "activation")?.note).toMatch(/suspended after activation/)
  })

  it("does not treat Service suspended display text as previous activation", () => {
    const displayOnly = item({
      operationalStatus: "suspended",
      nextAction: "Confirm business preferences",
      customerDisplay: "Service suspended",
      financialStatus: "verified",
      checklist: [
        { key: "payment", label: "Payment", state: "complete" },
        { key: "preferences", label: "Preferences", state: "planned" },
        { key: "agent", label: "Agent", state: "planned" },
        { key: "number", label: "Number", state: "planned" },
        { key: "test", label: "Test", state: "planned" },
        { key: "activation", label: "Activation", state: "planned" },
      ],
    })
    expect(historicallyActivated(displayOnly)).toBe(false)
    const action = resolveSetupAction(displayOnly, "dev")
    expect(action.title).not.toBe("Manage suspended service")
    expect(action.explanation).not.toMatch(/Do not begin setup again/)
    const journey = setupJourney(displayOnly, "dev")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "demonstration")?.note).not.toMatch(/Customer approval is recorded/)
    expect(journey.stages.find(stage => stage.id === "connection")?.note).not.toMatch(/Telephone forwarding is verified/)
    expect(journey.stages.filter(stage => stage.state === "complete").length).toBeLessThan(9)
  })

  it("keeps begin setup for ABC Plumbing when the enriched phrase is questionnaire progress", () => {
    const customer = item({
      reference: "VC-26-W6WUPJ",
      customerName: "ABC Plumbing",
      businessName: "ABC Plumbing",
      operationalStatus: "not_started",
      financialStatus: "verified",
      paymentScope: "initial_settlement",
      questionnaireStatus: "draft",
      setupFilter: "questionnaire_in_progress",
      nextAction: "Review questionnaire progress",
    })
    expect(resolveSetupAction(customer)).toMatchObject({
      id: "begin_setup",
      command: "begin",
      stage: "payment",
      title: "Begin setup",
    })
    expect(setupActionLabel(customer)).toBe("Begin setup")
  })

  it("keeps payment current while begin setup is the recorded action", () => {
    const journey = setupJourney(item({ nextAction: "Begin setup", operationalStatus: "not_started" }))
    expect(journey.current).toBe("payment")
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("current")
    expect(primarySetupCommand("Begin setup")).toBe("begin")
  })

  it("labels selected stages as earlier, current or upcoming without changing the workflow", () => {
    expect(setupSelectedStepEyebrow({ onboardingFinished: false, selectedIndex: 0, currentIndex: 0 })).toBe("Current step")
    expect(setupSelectedStepEyebrow({ onboardingFinished: false, selectedIndex: 0, currentIndex: 2 })).toBe("Earlier step")
    expect(setupSelectedStepEyebrow({ onboardingFinished: false, selectedIndex: 1, currentIndex: 0 })).toBe("Upcoming step")
    expect(setupSelectedStepEyebrow({ onboardingFinished: true, selectedIndex: 1, currentIndex: 0 })).toBe("Service management")
  })

  it("puts consultation with preferences, ahead of receptionist configuration", () => {
    expect(currentSetupStage("Arrange setup consultation")).toBe("preferences")
    expect(primarySetupCommand("Arrange setup consultation")).toBe("consultation")
    const journey = setupJourney(item({
      nextAction: "Preferences confirmed — prepare receptionist input",
      checklist: [
        { key: "payment", label: "Payment", state: "complete" },
        { key: "preferences", label: "Preferences", state: "complete" },
        { key: "agent", label: "Agent", state: "planned" },
        { key: "number", label: "Number", state: "planned" },
        { key: "test", label: "Test", state: "planned" },
        { key: "activation", label: "Activation", state: "planned" },
      ],
    }))
    expect(journey.stages.find(stage => stage.id === "preferences")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "configuration")?.state).toBe("current")
    expect(resolveSetupAction(item({
      nextAction: "Preferences confirmed — prepare receptionist input",
      checklist: [
        { key: "payment", label: "Payment", state: "complete" },
        { key: "preferences", label: "Preferences", state: "complete" },
        { key: "agent", label: "Agent", state: "planned" },
        { key: "number", label: "Number", state: "planned" },
        { key: "test", label: "Test", state: "planned" },
        { key: "activation", label: "Activation", state: "planned" },
      ],
    })).command).toBe("configuration")
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("complete")
  })

  it("does not treat a verified test as activation", () => {
    const journey = setupJourney(item({
      nextAction: "Verify AI receptionist test call",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 0,
        pendingCount: 1,
        locationCount: 1,
        locations: [],
      },
    }))
    expect(journey.current).toBe("testing")
    expect(resolveSetupAction(item({
      nextAction: "A reworded verification step",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 0,
        pendingCount: 1,
        locationCount: 1,
        locations: [],
      },
    })).id).toBe("verify_controlled_test")
    expect(primarySetupCommand("Verify AI receptionist test call")).toBe("verify")
    const awaiting = resolveSetupAction(item({
      nextAction: "Start controlled receptionist test",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 0,
        pendingCount: 0,
        awaitingCount: 1,
        locationCount: 1,
        locations: [],
      },
    }))
    expect(awaiting.id).toBe("verify_controlled_test")
    expect(awaiting.command).toBe("verify")
    expect(awaiting.title).toBe("Review and verify conversation")
    expect(awaiting.explanation).toMatch(/first assessment/)
    const exhausted = resolveSetupAction(item({
      nextAction: "Start controlled receptionist test",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 0,
        pendingCount: 0,
        locationCount: 1,
        locations: [{ allowanceExhausted: true, verificationStatus: "unconnected", revisionRequired: false, status: "needed" } as never],
      },
    }))
    expect(exhausted.command).toBe("test")
    expect(exhausted.explanation).toMatch(/allowance/)
    const revised = resolveSetupAction(item({
      nextAction: "Start controlled receptionist test",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 0,
        pendingCount: 0,
        locationCount: 1,
        locations: [{ revisionRequired: true, allowanceExhausted: false, status: "needed" } as never],
      },
    }))
    expect(revised.command).toBe("test")
    expect(revised.explanation).toMatch(/own controlled test/)
    const failed = resolveSetupAction(item({
      nextAction: "Verify AI receptionist test call",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 1,
        pendingCount: 0,
        locationCount: 1,
        locations: [{ status: "failed", allowanceExhausted: false } as never],
      },
    }))
    expect(failed.command).toBe("test")
    expect(failed.explanation).toMatch(/did not pass/)
    expect(failed.explanation).toMatch(/new controlled test/)
    const failedAllowance = resolveSetupAction(item({
      nextAction: "Verify AI receptionist test call",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      testProgress: {
        passedCount: 0,
        reviewCount: 0,
        failedCount: 1,
        pendingCount: 0,
        locationCount: 1,
        locations: [{ status: "failed", allowanceExhausted: true } as never],
      },
    }))
    expect(failedAllowance.command).toBe("test")
    expect(failedAllowance.explanation).toMatch(/did not pass/)
    expect(failedAllowance.explanation).toMatch(/allowance/)
    expect(failedAllowance.explanation).not.toMatch(/new controlled test/)
    expect(journey.stages.find(stage => stage.id === "activation")?.note).toMatch(/does not activate/i)
  })

  it("does not open a later command while location preferences are still open", () => {
    const action = resolveSetupAction(item({ nextAction: "Confirm AI configuration" }))
    expect(action.id).toBe("unsupported")
    expect(action.command).toBeNull()
    expect(action.recoveryHref).toBe("/telloya/setup")
  })

  it("opens the assistance review from the recorded setup step", () => {
    const action = resolveSetupAction(item({ nextAction: "A reworded assistance step", setupFilter: "assistance_requested" }))
    expect(action.id).toBe("review_assistance")
    expect(action.command).toBe("assistance")
  })

  it("opens customer demonstration after a verified internal test", () => {
    const demonstration = {
      acceptedCount: 0,
      changesCount: 0,
      awaitingCount: 1,
      locationCount: 1,
      readyForTelephoneVerification: false,
      locations: [{
        locationId: "a033a000-0000-4000-8000-000000000021",
        locationName: "High Street",
        configurationVersion: 1,
        agentRef: "agent-0021",
        internalQa: "passed" as const,
        demonstrationStatus: "not_arranged" as const,
        arrangedFor: null,
        completedAt: null,
        staffNote: null,
        demonstrationVersion: 0,
        acceptanceStatus: "awaiting" as const,
        acceptanceComment: null,
        provisionVersion: 4,
      }],
    }
    const opened = resolveSetupAction(item({
      nextAction: "Arrange customer demonstration",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: demonstration,
    }))
    expect(opened.command).toBe("demonstrate")
    expect(opened.stage).toBe("demonstration")
    const changes = resolveSetupAction(item({
      nextAction: "Review customer change request",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: { ...demonstration, changesCount: 1, locations: [{ ...demonstration.locations[0], acceptanceStatus: "changes_requested" }] },
    }))
    expect(changes.command).toBe("revise")
    const ready = resolveSetupAction(item({
      nextAction: "Telephone connection verification",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: { ...demonstration, acceptedCount: 1, awaitingCount: 0, readyForTelephoneVerification: true, locations: [{ ...demonstration.locations[0], acceptanceStatus: "accepted" }] },
    }))
    expect(ready.command).toBe("connection")
    expect(ready.id).toBe("telephone_connection")
    expect(ready.stage).toBe("connection")
    const journey = setupJourney(item({
      nextAction: "Telephone connection verification",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: { ...demonstration, acceptedCount: 1, awaitingCount: 0, readyForTelephoneVerification: true, locations: [{ ...demonstration.locations[0], acceptanceStatus: "accepted" }] },
    }))
    expect(journey.stages.find(stage => stage.id === "demonstration")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "connection")?.state).toBe("current")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("pending")
    const verified = item({
      nextAction: "Telephone connection verification",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: { ...demonstration, acceptedCount: 1, awaitingCount: 0, readyForTelephoneVerification: true, locations: [{ ...demonstration.locations[0], acceptanceStatus: "accepted" }] },
      connectionProgress: {
        verifiedCount: 1,
        locationCount: 1,
        forwardingEvidence: "unavailable",
        dependency: "Telephone connection is recorded.",
        locations: [],
      },
    })
    expect(resolveSetupAction(verified)).toMatchObject({
      id: "activation_readiness",
      command: "activation",
      stage: "activation",
    })
    const verifiedJourney = setupJourney(verified)
    expect(verifiedJourney.current).toBe("activation")
    expect(verifiedJourney.stages.find(stage => stage.id === "connection")?.state).toBe("complete")
    expect(verifiedJourney.stages.find(stage => stage.id === "activation")?.state).toBe("current")
  })

  it("keeps setup incomplete when demonstration progress is unavailable", () => {
    const action = resolveSetupAction(item({
      nextAction: "Approve activation",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: null,
    }))
    expect(action.id).toBe("demonstration_unavailable")
    expect(action.command).toBeNull()
    expect(action.explanation).toMatch(/not complete/i)
    const journey = setupJourney(item({
      nextAction: "Approve activation",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(1, 1),
      demonstrationProgress: null,
    }))
    expect(journey.current).toBe("demonstration")
    expect(journey.stages.find(stage => stage.id === "demonstration")?.state).toBe("current")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("pending")
    expect(journey.stages.find(stage => stage.id === "connection")?.state).toBe("pending")
  })

  it("keeps forwarding outstanding when a number is allocated and forwarding progress is missing", () => {
    const action = resolveSetupAction(item({
      nextAction: "Verify AI receptionist test call",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: null,
    }))
    expect(action.id).toBe("record_forwarding")
    expect(action.command).toBe("forwarding")
    expect(action.stage).toBe("forwarding")
  })

  it("keeps forwarding outstanding until every location has shared instructions", () => {
    const action = resolveSetupAction(item({
      nextAction: "Record forwarding instructions",
      checklist: laterChecklist("planned"),
      allocationProgress: allocation(2, 2),
      forwardingProgress: forwarding(1, 2),
    }))
    expect(action.id).toBe("record_forwarding")
    expect(action.explanation).toMatch(/1 of 2/)
  })

  it("moves on once forwarding is shared for every location", () => {
    const action = resolveSetupAction(item({
      nextAction: "Record forwarding instructions",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(2, 2),
      forwardingProgress: forwarding(2, 2),
    }))
    expect(action.id).toBe("start_controlled_test")
    expect(action.command).toBe("test")
  })

  it("keeps standard forwarding instructions outstanding until they are shared", () => {
    const journey = setupJourney(item({
      nextAction: "Record forwarding instructions",
      connectionMethod: "existing_forwarding",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
    }))
    expect(journey.current).toBe("forwarding")
    expect(journey.stages.find(stage => stage.id === "forwarding")).toMatchObject({
      label: "Forwarding instructions",
      state: "current",
    })
    expect(resolveSetupAction(item({
      connectionMethod: "existing_forwarding",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
    })).command).toBe("forwarding")
  })

  it("does not require a Retell conversation-test number for managed business numbers", () => {
    const unallocated = item({
      nextAction: "Record provider and number allocation",
      connectionMethod: "managed_business_number",
      checklist: laterChecklist("planned"),
      allocationProgress: allocation(0, 1),
      forwardingProgress: forwarding(0, 1),
    })
    const action = resolveSetupAction(unallocated)
    expect(action.id).toBe("prepare_managed_routing")
    expect(action.command).toBe("routing")
    expect(action.explanation).toMatch(/does not require a separate Retell/i)
    expect(action.explanation).toMatch(/not customer call forwarding/i)
  })

  it("still requires number allocation for existing-forwarding Twilio journeys", () => {
    const action = resolveSetupAction(item({
      nextAction: "Record provider and number allocation",
      connectionMethod: "existing_forwarding",
      checklist: laterChecklist("planned"),
      allocationProgress: allocation(0, 1),
    }))
    expect(action.id).toBe("register_number")
    expect(action.command).toBe("number")
  })

  it("replaces customer forwarding with managed-number routing after allocation", () => {
    const allocated = item({
      nextAction: "Record forwarding instructions",
      connectionMethod: "managed_business_number",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
    })
    const action = resolveSetupAction(allocated)
    expect(action.id).toBe("prepare_managed_routing")
    expect(action.command).toBe("routing")
    expect(action.stage).toBe("forwarding")
    expect(action.explanation).toMatch(/not customer call forwarding/i)
    expect(action.explanation).toMatch(/does not mark the location ready/)
    const journey = setupJourney(allocated)
    expect(journey.current).toBe("forwarding")
    expect(journey.stages.find(stage => stage.id === "forwarding")).toMatchObject({
      label: "Managed number routing",
      state: "current",
    })
    expect(journey.stages.find(stage => stage.id === "testing")?.state).toBe("pending")
  })

  it("opens VoIPline verification instead of a Retell conversation test", () => {
    const prepared = item({
      nextAction: "Start controlled receptionist test",
      connectionMethod: "managed_business_number",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: true,
        configurationStatus: "configured",
        testResult: "pending",
      },
    })
    const action = resolveSetupAction(prepared)
    expect(action.id).toBe("verify_managed_routing")
    expect(action.command).toBe("routing")
    expect(action.explanation).toMatch(/VoIPline\/Asterisk/i)
    expect(action.explanation).toMatch(/Do not allocate a separate Retell/i)
    const journey = setupJourney(prepared)
    expect(journey.current).toBe("testing")
    expect(journey.stages.find(stage => stage.id === "number")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "forwarding")).toMatchObject({
      label: "Managed number routing",
      state: "complete",
    })
    expect(journey.stages.find(stage => stage.id === "forwarding")?.note).toMatch(/not telephone verification/i)
  })

  it("opens activation readiness after a verified managed connection and customer approval", () => {
    const demonstration = {
      acceptedCount: 1,
      changesCount: 0,
      awaitingCount: 0,
      locationCount: 1,
      readyForTelephoneVerification: true,
      locations: [{
        locationId: "a033a000-0000-4000-8000-000000000021",
        locationName: "High Street",
        configurationVersion: 1,
        agentRef: "agent-0021",
        internalQa: "passed" as const,
        demonstrationStatus: "completed" as const,
        arrangedFor: "2026-12-24T10:00:00.000Z",
        completedAt: "2026-12-24T10:30:00.000Z",
        staffNote: null,
        demonstrationVersion: 2,
        acceptanceStatus: "accepted" as const,
        acceptanceComment: "Looks right.",
        provisionVersion: 4,
      }],
    }
    const verified = item({
      nextAction: "Telephone connection verification",
      connectionMethod: "managed_business_number",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: true,
        configurationStatus: "configured",
        testResult: "passed",
      },
      demonstrationProgress: demonstration,
      connectionProgress: {
        verifiedCount: 1,
        locationCount: 1,
        forwardingEvidence: "unavailable",
        dependency: "Managed routing is verified from the current dedicated business number and controlled routing evidence.",
        locations: [],
      },
    })
    expect(resolveSetupAction(verified)).toMatchObject({
      id: "activation_readiness",
      command: "activation",
      stage: "activation",
    })
    const journey = setupJourney(verified)
    expect(journey.current).toBe("activation")
    expect(journey.stages.find(stage => stage.id === "connection")?.state).toBe("complete")
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("current")
    const unverified = item({
      nextAction: "Telephone connection verification",
      connectionMethod: "managed_business_number",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
      allocationProgress: allocation(1, 1),
      forwardingProgress: forwarding(0, 1),
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: true,
        configurationStatus: "configured",
        testResult: "passed",
      },
      demonstrationProgress: demonstration,
      connectionProgress: {
        verifiedCount: 0,
        locationCount: 1,
        forwardingEvidence: "unavailable",
        dependency: "Managed routing is not verified.",
        locations: [],
      },
    })
    expect(resolveSetupAction(unverified)).toMatchObject({
      id: "telephone_connection",
      command: "connection",
      stage: "connection",
    })
  })

  it("does not treat recorded managed routing as location-ready evidence", () => {
    const journey = setupJourney(item({
      nextAction: "Start controlled receptionist test",
      connectionMethod: "managed_business_number",
      checklist: laterChecklist("complete"),
      allocationProgress: allocation(1, 1),
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: true,
        configurationStatus: "configured",
        testResult: "pending",
      },
    }))
    expect(journey.stages.find(stage => stage.id === "activation")?.state).toBe("pending")
    expect(journey.stages.find(stage => stage.id === "forwarding")?.note).toMatch(/routing tests are still required/i)
    expect(journey.stages.find(stage => stage.id === "forwarding")?.note).not.toMatch(/location is ready/i)
  })

  it("uses the checklist when the next-action phrase is not a known command", () => {
    const journey = setupJourney(item({ nextAction: "Wait for the customer to post a letter" }))
    expect(journey.current).toBe("preferences")
    expect(primarySetupCommand("Wait for the customer to post a letter")).toBeNull()
    expect(journey.stages.find(stage => stage.id === "payment")?.state).toBe("complete")
    expect(currentSetupStage("Record a number of follow-ups")).toBeNull()
  })

  it("does not label a production-lane active service as DEV testing", () => {
    const action = resolveSetupAction(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
    }), "production")
    expect(action.explanation).toMatch(/This service is active/)
    expect(action.explanation).not.toMatch(/DEV testing/)
    const journey = setupJourney(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
    }), "production")
    expect(journey.stages.find(stage => stage.id === "activation")?.note).toMatch(/This service is active/)
    expect(journey.stages.find(stage => stage.id === "activation")?.note).not.toMatch(/DEV testing/)
  })

  it("does not complete onboarding solely because a service is suspended during setup", () => {
    const midSetup = item({
      operationalStatus: "suspended",
      nextAction: "Confirm business preferences",
      customerDisplay: "Setup in progress",
      financialStatus: "verified",
      checklist: [
        { key: "payment", label: "Payment", state: "complete" },
        { key: "preferences", label: "Preferences", state: "planned" },
        { key: "agent", label: "Agent", state: "planned" },
        { key: "number", label: "Number", state: "planned" },
        { key: "test", label: "Test", state: "planned" },
        { key: "activation", label: "Activation", state: "planned" },
      ],
    })
    expect(historicallyActivated(midSetup)).toBe(false)
    const action = resolveSetupAction(midSetup, "dev")
    expect(action.title).not.toBe("Manage suspended service")
    expect(action.explanation).not.toMatch(/Do not begin setup again/)
    const journey = setupJourney(midSetup, "dev")
    expect(journey.stages.filter(stage => stage.state === "complete").length).toBeLessThan(9)
    expect(journey.stages.find(stage => stage.id === "activation")?.state).not.toBe("complete")
    expect(journey.stages.find(stage => stage.id === "connection")?.note).not.toMatch(/Telephone forwarding is verified/)
  })

  it("treats recorded production forwarding as verified and DEV direct-dial as not verified", () => {
    const verified = setupJourney(item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      connectionMethod: "existing_forwarding",
      checklist: laterChecklist("complete", "complete"),
      connectionProgress: {
        verifiedCount: 1,
        locationCount: 1,
        forwardingEvidence: "unavailable",
        dependency: "Telephone connection is recorded.",
        locations: [],
      },
    }), "production")
    expect(verified.stages.find(stage => stage.id === "connection")?.note).toBe("Telephone forwarding is verified for every location.")
    expect(activationLocationDetail({
      operationalStatus: "active",
      historicallyActivated: true,
      outstanding: 1,
      providerLane: "dev",
    })).toBe("1 operational requirements outstanding.")
    expect(activationLocationDetail({
      operationalStatus: "active",
      historicallyActivated: true,
      outstanding: 1,
      providerLane: "production",
    })).not.toMatch(/Activation stays closed/)
    expect(activationLocationDetail({
      operationalStatus: "setup_started",
      historicallyActivated: false,
      outstanding: 2,
      providerLane: "dev",
    })).toBe("2 requirements outstanding. Activation stays closed.")
  })

  it("labels who acts and does not present historical pending steps as not started", () => {
    const active = item({
      operationalStatus: "active",
      nextAction: "Manage live service",
      customerDisplay: "Service active",
      financialStatus: "verified",
      checklist: laterChecklist("complete", "complete"),
    })
    const action = resolveSetupAction(active, "dev")
    expect(setupActionActorLabel(action, true)).toBe("Telloya team — service management")
    const journey = setupJourney(active, "dev")
    const pending = journey.stages.filter(stage => stage.state === "pending")
    expect(pending.every(stage => stage.note !== "Not started.")).toBe(true)
    expect(setupActionActorLabel(resolveSetupAction(item({
      nextAction: "Confirm business preferences",
    })), false)).toBe("Telloya team")
    expect(setupActionActorLabel({
      id: "telephone_connection",
      stage: "connection",
      command: "connection",
      title: "Telephone connection verification",
      explanation: "The customer configures forwarding with their own telephone provider.",
      recoveryHref: "/telloya/setup",
    }, false)).toBe("Customer configures forwarding; Telloya verifies")
    expect(setupActionActorLabel({
      id: "telephone_connection",
      stage: "connection",
      command: "connection",
      title: "Managed routing verification",
      explanation: "Verify that the assigned business number rings the destination mobile.",
      recoveryHref: "/telloya/setup",
    }, false)).toBe("Telloya team")
  })
})
