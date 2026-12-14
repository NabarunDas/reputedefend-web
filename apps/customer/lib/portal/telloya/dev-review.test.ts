import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEV_REVIEW_PREPARING,
  devWorkspaceReviewOverview,
  devWorkspaceReviewReference,
  sessionMayReviewWorkspace,
} from "./dev-review"

afterEach(() => vi.unstubAllEnvs())

const NAMED = "VC-26-W6WUPJ"

function enable(reference = NAMED) {
  vi.stubEnv("CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW", "true")
  vi.stubEnv("CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE", reference)
}

describe("DEV workspace review", () => {
  it("stays closed in production even when the flag and reference are set", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("VERCEL_ENV", "production")
    enable()
    expect(devWorkspaceReviewReference()).toBeNull()
    expect(sessionMayReviewWorkspace([NAMED])).toBe(false)
  })

  it("stays closed when the flag is off", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW", "false")
    vi.stubEnv("CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE", NAMED)
    expect(devWorkspaceReviewReference()).toBeNull()
  })

  it("stays closed for another tenant", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("VERCEL_ENV", "preview")
    enable()
    expect(devWorkspaceReviewReference()).toBe(NAMED)
    expect(sessionMayReviewWorkspace(["VC-26-AB2347"])).toBe(false)
    expect(sessionMayReviewWorkspace([NAMED])).toBe(true)
  })

  it("rejects a reference that is not a commercial selector", () => {
    vi.stubEnv("NODE_ENV", "development")
    enable("not-a-reference")
    expect(devWorkspaceReviewReference()).toBeNull()
  })

  it("builds a read-only overview with no live metrics", () => {
    const overview = devWorkspaceReviewOverview({
      businessName: "ABC Plumbing",
      planLabel: "Basic plan",
      asOf: "2026-12-14T09:00:00.000Z",
    })
    expect(overview.status).toBe("setup")
    expect(overview.statusLabel).toBe("DEV review · not active")
    expect(overview.nextAction).toBe(DEV_REVIEW_PREPARING)
    expect(overview.callsHandled).toEqual({
      state: "unavailable",
      value: null,
      label: "Genuine live activity is not available. This service is not active.",
    })
    expect(overview.enquiriesCaptured.state).toBe("unavailable")
    expect(overview.minutesRemaining.value).toBeNull()
    expect(overview.recentEnquiries).toEqual([])
    expect(overview.activity).toBeNull()
    expect(overview.locations).toEqual([])
  })
})
