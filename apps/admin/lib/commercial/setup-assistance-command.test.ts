import { describe, expect, it } from "vitest"
import { parseAdminSetupAssistanceCommand } from "./setup-assistance-parsers"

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
})
