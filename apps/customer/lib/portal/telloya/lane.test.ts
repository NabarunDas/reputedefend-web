import { afterEach, describe, expect, it, vi } from "vitest"
import { telloyaProviderLane } from "./lane"

afterEach(() => vi.unstubAllEnvs())

describe("telloyaProviderLane", () => {
  it("maps Vercel env onto trusted commercial/voice lanes and fails closed otherwise", () => {
    vi.stubEnv("VERCEL_ENV", "production")
    expect(telloyaProviderLane()).toBe("production")
    vi.stubEnv("VERCEL_ENV", "preview")
    expect(telloyaProviderLane()).toBe("dev")
    vi.stubEnv("VERCEL_ENV", "development")
    expect(telloyaProviderLane()).toBe("dev")
    vi.stubEnv("VERCEL_ENV", "")
    expect(telloyaProviderLane()).toBeNull()
  })
})
