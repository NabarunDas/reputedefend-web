import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  explicitTelloyaLocationSelector,
  ownsPaidTelloyaPreactivation,
  telloyaUsageUnauthorizedDecision,
} from "./usage-authorization"

const FOREIGN = `tl-${"ab".repeat(32)}`

describe("Telloya usage unauthorized decision", () => {
  it("treats any non-empty browser selector as explicit and untrusted", () => {
    expect(explicitTelloyaLocationSelector(null)).toBe(false)
    expect(explicitTelloyaLocationSelector(undefined)).toBe(false)
    expect(explicitTelloyaLocationSelector("")).toBe(false)
    expect(explicitTelloyaLocationSelector("   ")).toBe(false)
    expect(explicitTelloyaLocationSelector(FOREIGN)).toBe(true)
    expect(explicitTelloyaLocationSelector("not-a-selector")).toBe(true)
  })

  it("requires a verified Telloya or Complete subscription still in pre-activation", () => {
    expect(ownsPaidTelloyaPreactivation([])).toBe(false)
    expect(ownsPaidTelloyaPreactivation([{
      product: "Telloya",
      financialStatus: "awaiting_payment",
      operationalStatus: "setup_started",
    }])).toBe(false)
    expect(ownsPaidTelloyaPreactivation([{
      product: "Telloya",
      financialStatus: "verified",
      operationalStatus: "active",
    }])).toBe(false)
    expect(ownsPaidTelloyaPreactivation([{
      product: "Telloya",
      financialStatus: "verified",
      operationalStatus: "suspended",
    }])).toBe(false)
    expect(ownsPaidTelloyaPreactivation([{
      product: "Telloya",
      financialStatus: "verified",
      operationalStatus: "awaiting_verification",
    }])).toBe(true)
    expect(ownsPaidTelloyaPreactivation([{
      product: "Complete",
      financialStatus: "verified",
      operationalStatus: "not_started",
    }])).toBe(true)
  })

  it("redirects Recovery-only and expired rows to My Products", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: { status: "ready", subscriptions: [] },
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: {
        status: "ready",
        subscriptions: [{
          product: "Telloya",
          financialStatus: "verified",
          operationalStatus: "suspended",
        }],
      },
    })).toBe("products")
  })

  it("redirects an explicit foreign or invalid selector even when the session owns another setup subscription", () => {
    const ownSetup = {
      status: "ready" as const,
      subscriptions: [{
        product: "Telloya" as const,
        financialStatus: "verified" as const,
        operationalStatus: "setup_started" as const,
      }],
    }
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: FOREIGN,
      proof: ownSetup,
    })).toBe("products")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: "garbage",
      proof: ownSetup,
    })).toBe("products")
  })

  it("fails closed when the paid pre-activation proof is unavailable", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: { status: "unavailable" },
    })).toBe("unavailable")
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: { status: "unauthenticated" },
    })).toBe("login")
  })

  it("keeps the setup fallback only for a session-scoped paid pre-activation proof", () => {
    expect(telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: {
        status: "ready",
        subscriptions: [{
          product: "Telloya",
          financialStatus: "verified",
          operationalStatus: "setup_started",
        }],
      },
    })).toBe("setup")
  })

  it("does not let the usage route call the payment-confirmation write", () => {
    const usagePage = readFileSync(resolve(process.cwd(), "app/portal/telloya/usage/page.tsx"), "utf8")
    expect(usagePage).toContain("readSetupHandover")
    expect(usagePage).not.toContain("loadSetupHandover")
    expect(usagePage).not.toContain("customer_portal_ensure_telloya_payment_confirmation_v1")
  })
})
