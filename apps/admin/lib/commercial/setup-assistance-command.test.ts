import { describe, expect, it } from "vitest"
import { parseAdminSetupAssistanceCommand, parseAdminSetupAssistanceView } from "./setup-assistance-parsers"

describe("admin setup assistance command payload", () => {
  const subscriptionId = "a033a000-0000-4000-8000-000000000031"

  it("accepts resolve and cancel", () => {
    expect(parseAdminSetupAssistanceCommand({
      subscriptionId,
      expectedVersion: 1,
      operation: "resolve",
      payload: {},
    })).toEqual({
      subscriptionId,
      expectedVersion: 1,
      operation: "resolve",
      payload: {},
    })
    expect(parseAdminSetupAssistanceCommand({
      subscriptionId,
      expectedVersion: 2,
      operation: "cancel",
    })).toMatchObject({ operation: "cancel", expectedVersion: 2 })
  })

  it("rejects expectedVersion below 1 and unknown operations", () => {
    expect(parseAdminSetupAssistanceCommand({
      subscriptionId,
      expectedVersion: 0,
      operation: "resolve",
      payload: {},
    })).toBeNull()
    expect(parseAdminSetupAssistanceCommand({
      subscriptionId,
      expectedVersion: 1,
      operation: "reopen",
      payload: {},
    })).toBeNull()
  })

  it("parses Admin assistance details including version, contact, and notes", () => {
    expect(parseAdminSetupAssistanceView({
      subscriptionId,
      customerId: "a033a000-0000-4000-8000-0000000000a1",
      businessId: "a033a000-0000-4000-8000-000000000011",
      onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
      status: "open",
      recordVersion: 2,
      contactMethod: "telephone",
      preferredDays: ["tue", "thu"],
      preferredTimeWindow: "09:00-12:00",
      timezone: "Europe/London",
      notes: "After the morning bake.",
      contactName: "Alex Baker",
      contactEmail: "alex@example.com",
      contactPhone: "020 7946 0958",
      questionnaireStep: "hours",
      createdAt: "2026-12-01T11:00:00.000Z",
      updatedAt: "2026-12-01T11:30:00.000Z",
    })).toMatchObject({
      status: "open",
      recordVersion: 2,
      contactMethod: "telephone",
      preferredDays: ["tue", "thu"],
      notes: "After the morning bake.",
    })
    expect(parseAdminSetupAssistanceView({
      subscriptionId,
      customerId: "a033a000-0000-4000-8000-0000000000a1",
      businessId: "a033a000-0000-4000-8000-000000000011",
      onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
      status: null,
      recordVersion: null,
      contactMethod: null,
      preferredDays: null,
      preferredTimeWindow: null,
      timezone: null,
      notes: null,
      contactName: null,
      contactEmail: null,
      contactPhone: null,
      questionnaireStep: null,
      createdAt: null,
      updatedAt: null,
    })).toMatchObject({ status: "none", recordVersion: 0 })
  })
})
