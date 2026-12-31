import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  explicitTelloyaLocationSelector,
  ownsPaidTelloyaPreactivation,
  parseTelloyaUsageLocationQuery,
  telloyaUsageUnauthorizedDecision,
} from "./usage-authorization"

const FOREIGN = `tl-${"ab".repeat(32)}`
const OWNED = `tl-${"cd".repeat(32)}`
const NOW = new Date("2026-12-31T12:00:00.000Z")
const CURRENT = {
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2027-11-01T00:00:00.000Z",
}

function setupRow(
  overrides: Partial<{
    product: "Telloya" | "Complete"
    financialStatus: "awaiting_payment" | "verified" | "unverified"
    operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
    periodStart: string | null
    periodEnd: string | null
  }> = {},
) {
  return {
    product: "Telloya" as const,
    financialStatus: "verified" as const,
    operationalStatus: "setup_started" as const,
    ...CURRENT,
    ...overrides,
  }
}

describe("Telloya usage unauthorized decision", () => {
  it("treats only a missing location param as absent", () => {
    expect(parseTelloyaUsageLocationQuery(undefined)).toEqual({ kind: "absent" })
    expect(parseTelloyaUsageLocationQuery(null)).toEqual({ kind: "absent" })
    expect(explicitTelloyaLocationSelector(undefined)).toBe(false)
    expect(explicitTelloyaLocationSelector(null)).toBe(false)
  })

  it("treats empty, whitespace, arrays, and invalid selectors as supplied and malformed", () => {
    expect(parseTelloyaUsageLocationQuery("")).toEqual({ kind: "malformed" })
    expect(parseTelloyaUsageLocationQuery("   ")).toEqual({ kind: "malformed" })
    expect(parseTelloyaUsageLocationQuery([FOREIGN])).toEqual({ kind: "malformed" })
    expect(parseTelloyaUsageLocationQuery([FOREIGN, OWNED])).toEqual({ kind: "malformed" })
    expect(parseTelloyaUsageLocationQuery("not-a-selector")).toEqual({ kind: "malformed" })
    expect(explicitTelloyaLocationSelector("")).toBe(true)
    expect(explicitTelloyaLocationSelector("   ")).toBe(true)
    expect(explicitTelloyaLocationSelector([FOREIGN])).toBe(true)
  })

  it("accepts a well-formed explicit selector without treating it as absence", () => {
    expect(parseTelloyaUsageLocationQuery(FOREIGN)).toEqual({ kind: "selector", value: FOREIGN })
    expect(parseTelloyaUsageLocationQuery(OWNED)).toEqual({ kind: "selector", value: OWNED })
    expect(explicitTelloyaLocationSelector(FOREIGN)).toBe(true)
  })

  it("requires a verified Telloya or Complete subscription still in pre-activation", () => {
    expect(ownsPaidTelloyaPreactivation([], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({ financialStatus: "awaiting_payment" })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({ operationalStatus: "active" })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({ operationalStatus: "suspended" })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({ operationalStatus: "awaiting_verification" })], NOW)).toBe(true)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      product: "Complete",
      operationalStatus: "not_started",
    })], NOW)).toBe(true)
  })

  it("fails closed for an expired, missing, malformed, or future paid window", () => {
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: "2025-01-01T00:00:00.000Z",
      periodEnd: "2025-12-31T00:00:00.000Z",
    })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: null,
      periodEnd: "2027-11-01T00:00:00.000Z",
    })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: null,
    })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: "not-a-date",
      periodEnd: "2027-11-01T00:00:00.000Z",
    })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: "2027-01-01T00:00:00.000Z",
      periodEnd: "2028-01-01T00:00:00.000Z",
    })], NOW)).toBe(false)
    expect(ownsPaidTelloyaPreactivation([setupRow({
      periodStart: "2026-11-01T00:00:00.000Z",
      periodEnd: "2026-12-31T12:00:00.000Z",
    })], NOW)).toBe(false)
  })

  it("redirects Recovery-only and suspended rows to My Products", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: { status: "ready", subscriptions: [] },
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: { status: "ready", subscriptions: [setupRow({ operationalStatus: "suspended" })] },
    })).toBe("products")
  })

  it("redirects an expired paid window to My Products even when pre-activation is otherwise verified", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: {
        status: "ready",
        subscriptions: [setupRow({
          periodStart: "2025-01-01T00:00:00.000Z",
          periodEnd: "2025-12-31T00:00:00.000Z",
        })],
      },
    })).toBe("products")
  })

  it("redirects an explicit foreign, invalid, empty, whitespace, or repeated selector even when the session owns another setup subscription", () => {
    const ownSetup = {
      status: "ready" as const,
      subscriptions: [setupRow()],
    }
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: FOREIGN,
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: "garbage",
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: "",
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: "   ",
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: [FOREIGN, "garbage"],
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: [OWNED],
      now: NOW,
      proof: ownSetup,
    })).toBe("products")
  })

  it("fails closed when the paid pre-activation proof is unavailable", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: { status: "unavailable" },
    })).toBe("unavailable")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: { status: "unauthenticated" },
    })).toBe("login")
  })

  it("keeps the setup fallback only for a session-scoped paid pre-activation proof in the current window", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      now: NOW,
      proof: { status: "ready", subscriptions: [setupRow()] },
    })).toBe("setup")
  })

  it("does not let the usage route call the payment-confirmation write", () => {
    const usagePage = readFileSync(resolve(process.cwd(), "app/portal/telloya/usage/page.tsx"), "utf8")
    expect(usagePage).toContain("readSetupHandover")
    expect(usagePage).not.toContain("loadSetupHandover")
    expect(usagePage).not.toContain("customer_portal_ensure_telloya_payment_confirmation_v1")
  })
})
