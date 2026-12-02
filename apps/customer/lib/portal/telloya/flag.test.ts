import { afterEach, describe, expect, it, vi } from "vitest"
import { telloyaWorkspaceEnabled } from "./flag"

afterEach(() => vi.unstubAllEnvs())

describe("telloyaWorkspaceEnabled", () => {
  it("requires exactly true", () => {
    expect(telloyaWorkspaceEnabled()).toBe(false)
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "TRUE")
    expect(telloyaWorkspaceEnabled()).toBe(false)
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "1")
    expect(telloyaWorkspaceEnabled()).toBe(false)
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    expect(telloyaWorkspaceEnabled()).toBe(true)
  })
})
