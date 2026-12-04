import { describe, expect, it } from "vitest"
import { parseAdminSetupConsultationCommand, parseAdminSetupConsultationView } from "./setup-consultation-parsers"

describe("admin setup consultation command payload", () => {
  const subscriptionId = "a033a000-0000-4000-8000-000000000031"

  it("accepts arrange and complete payloads", () => {
    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 0,
      operation: "arrange",
      payload: {
        arrangedAt: "2026-12-10T15:00:00.000Z",
        arrangedTimezone: "Europe/London",
        contactMethod: "video",
        meetingDetails: "Zoom link later",
        customerNotes: "Prefer afternoon",
      },
    })).toMatchObject({ operation: "arrange", expectedVersion: 0 })

    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 2,
      operation: "complete",
      payload: {
        reviewedQuestionnaireVersion: 3,
        outstandingInformation: null,
        agreedNextActions: "Confirm hours on call",
        internalNotes: "Staff only",
      },
    })).toMatchObject({
      operation: "complete",
      payload: { internalNotes: "Staff only", reviewedQuestionnaireVersion: 3 },
    })
  })

  it("rejects invalid contact method and cancel without reason", () => {
    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 1,
      operation: "arrange",
      payload: {
        arrangedAt: "2026-12-10T15:00:00.000Z",
        arrangedTimezone: "Europe/London",
        contactMethod: "carrier-pigeon",
        meetingDetails: null,
        customerNotes: null,
      },
    })).toBeNull()

    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 1,
      operation: "cancel",
      payload: { cancelReason: "   " },
    })).toBeNull()

    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 0,
      operation: "arrange",
      payload: {
        arrangedAt: "2026-12-10T15:00:00.000Z",
        arrangedTimezone: "Not/AZone",
        contactMethod: "telephone",
        meetingDetails: null,
        customerNotes: null,
      },
    })).toBeNull()
  })

  it("accepts mark_reschedule_required with an object payload", () => {
    expect(parseAdminSetupConsultationCommand({
      subscriptionId,
      expectedVersion: 1,
      operation: "mark_reschedule_required",
      payload: {},
    })).toEqual({
      subscriptionId,
      expectedVersion: 1,
      operation: "mark_reschedule_required",
      payload: {},
    })
  })

  it("parses Admin consultation details including internal notes and history", () => {
    expect(parseAdminSetupConsultationView({
      subscriptionId,
      customerId: "a033a000-0000-4000-8000-0000000000a1",
      businessId: "a033a000-0000-4000-8000-000000000011",
      onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
      status: "arranged",
      recordVersion: 2,
      arrangedAt: "2026-12-10T15:00:00.000Z",
      arrangedTimezone: "Europe/London",
      contactMethod: "telephone",
      meetingDetails: "Call the landline.",
      customerNotes: "Prefer afternoon.",
      internalNotes: "Staff only",
      outstandingInformation: null,
      agreedNextActions: null,
      reviewedQuestionnaireVersion: null,
      completedAt: null,
      cancelledAt: null,
      cancelReason: null,
      updatedAt: "2026-12-02T09:00:00.000Z",
      events: [{
        operation: "arrange",
        fromVersion: 1,
        toVersion: 2,
        beforeStatus: "to_arrange",
        afterStatus: "arranged",
        createdAt: "2026-12-02T09:00:00.000Z",
      }],
    })).toMatchObject({
      status: "arranged",
      recordVersion: 2,
      internalNotes: "Staff only",
      events: [{ operation: "arrange", toVersion: 2 }],
    })
  })
})
