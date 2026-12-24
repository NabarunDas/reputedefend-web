import { describe, expect, it } from "vitest"
import { parseSetupQueue } from "./setup-queue"
import { filterSetupQueueItems, setupFilterLabel } from "./setup-queue-shared"

const baseItem = {
  reference: "VC-26-HND2AB",
  customerName: "Alex Baker",
  businessId: "a033a000-0000-4000-8000-000000000011",
  businessName: "Harbour Bakery",
  product: "Telloya",
  plan: "Growth",
  monthlyPriceMinor: 7900,
  currency: "GBP",
  locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" }],
  guardLocationCount: 0,
  guard: {
    included: false,
    status: "not_subscribed",
    quantity: 0,
    monitoringActive: false,
    assignment: "not_applicable",
    locations: [],
  },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
  operationalStatus: "setup_started",
  customerDisplay: "Setup in progress",
  message: null,
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  nextAction: "Arrange setup consultation",
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  subscriptionVersion: 4,
  customerId: "a033a000-0000-4000-8000-0000000000a1",
  onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
  onboardingVersion: 2,
  setupStartedAt: "2026-11-05T09:15:00.000Z",
  preferenceProgress: null,
  configurationProgress: null,
  allocationProgress: null,
  forwardingProgress: null,
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "Test call and verification", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

describe("parseSetupQueue SETUP-03 enrichment", () => {
  it("accepts older queue shapes without enrichment fields", () => {
    const items = parseSetupQueue({ items: [baseItem] })
    expect(items).toHaveLength(1)
    expect(items?.[0]).toMatchObject({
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
    })
  })

  it("parses enrichment fields when present", () => {
    const items = parseSetupQueue({
      items: [{
        ...baseItem,
        questionnaireStatus: "submitted",
        questionnaireUpdatedAt: "2026-12-01T10:00:00.000Z",
        questionnaireStep: "review",
        questionnaireRecordVersion: 3,
        assistanceStatus: "open",
        assistanceUpdatedAt: "2026-12-01T11:00:00.000Z",
        assistanceRecordVersion: 2,
        consultationStatus: "to_arrange",
        consultationArrangedAt: null,
        consultationRecordVersion: 0,
        preferenceReviewStatus: "change_requested",
        preferenceReviewVersion: 1,
        preferenceReviewRecordVersion: 2,
        configurationReadinessStatus: null,
        setupFilter: "preferences_change_requested",
        nextAction: "Review requested preference changes",
      }],
    })
    expect(items?.[0]).toMatchObject({
      questionnaireStatus: "submitted",
      questionnaireStep: "review",
      questionnaireRecordVersion: 3,
      assistanceStatus: "open",
      assistanceRecordVersion: 2,
      consultationStatus: "to_arrange",
      consultationRecordVersion: 0,
      preferenceReviewStatus: "change_requested",
      preferenceReviewVersion: 1,
      setupFilter: "preferences_change_requested",
      nextAction: "Review requested preference changes",
    })
  })

  it("parses connection method and managed-number routing progress", () => {
    const items = parseSetupQueue({
      items: [{
        ...baseItem,
        connectionMethod: "managed_business_number",
        managedNumberProgress: {
          destinationRecorded: true,
          assignedRecorded: false,
          configurationStatus: "pending",
          testResult: "pending",
        },
      }],
    })
    expect(items?.[0]).toMatchObject({
      connectionMethod: "managed_business_number",
      nextAction: "Arrange setup consultation",
      managedNumberProgress: {
        destinationRecorded: true,
        assignedRecorded: false,
        configurationStatus: "pending",
        testResult: "pending",
      },
    })
    expect(items?.[0].checklist.find(step => step.key === "number")).toMatchObject({
      label: "Managed Business Number",
      state: "planned",
    })
    expect(parseSetupQueue({
      items: [{
        ...baseItem,
        nextAction: "Record forwarding instructions",
        connectionMethod: "managed_business_number",
        managedNumberProgress: {
          destinationRecorded: true,
          assignedRecorded: true,
          configurationStatus: "pending",
          testResult: "pending",
        },
      }],
    })?.[0]).toMatchObject({
      nextAction: "Record forwarding instructions",
      checklist: expect.arrayContaining([
        expect.objectContaining({ key: "number", label: "Managed Business Number" }),
      ]),
    })
    expect(parseSetupQueue({
      items: [{
        ...baseItem,
        connectionMethod: "existing_forwarding",
        managedNumberProgress: null,
      }],
    })?.[0]).toMatchObject({
      connectionMethod: "existing_forwarding",
      managedNumberProgress: null,
      checklist: expect.arrayContaining([
        expect.objectContaining({ key: "number", label: "Telephone number and forwarding" }),
      ]),
    })
  })

  it("parses active and suspended managed-service rows", () => {
    expect(parseSetupQueue({
      items: [{ ...baseItem, operationalStatus: "active", nextAction: "Manage live service", customerDisplay: "Service active" }],
    })?.[0]).toMatchObject({
      operationalStatus: "active",
      nextAction: "Manage live service",
    })
    expect(parseSetupQueue({
      items: [{ ...baseItem, operationalStatus: "suspended", nextAction: "Manage suspended service", customerDisplay: "Service suspended" }],
    })?.[0]).toMatchObject({
      operationalStatus: "suspended",
      nextAction: "Manage suspended service",
    })
  })

  it("rejects invalid enrichment enums", () => {
    expect(parseSetupQueue({
      items: [{ ...baseItem, questionnaireStatus: "confirmed" }],
    })).toBeNull()
    expect(parseSetupQueue({
      items: [{ ...baseItem, setupFilter: "activate_now" }],
    })).toBeNull()
  })
})

describe("filterSetupQueueItems", () => {
  const items = [
    { reference: "a", setupFilter: "awaiting_questionnaire" as const },
    { reference: "b", setupFilter: "consultation_arranged" as const },
    { reference: "c", setupFilter: null },
  ]

  it("returns all items for the All filter", () => {
    expect(filterSetupQueueItems(items, "all")).toHaveLength(3)
  })

  it("filters by setupFilter and labels filters", () => {
    expect(filterSetupQueueItems(items, "consultation_arranged").map(item => item.reference)).toEqual(["b"])
    expect(filterSetupQueueItems(items, "awaiting_questionnaire")).toHaveLength(1)
    expect(setupFilterLabel("all")).toBe("All")
    expect(setupFilterLabel("submitted_for_review")).toBe("Submitted for review")
    expect(setupFilterLabel("preferences_ready_for_review")).toBe("Ready for customer review")
    expect(setupFilterLabel("preparing_receptionist")).toBe("Preparing receptionist")
  })
})
