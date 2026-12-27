import { afterEach, describe, expect, it, vi } from "vitest"
import { presentProducts } from "./present"
import { currentProductKey, productDashboardHref, productSwitchChoices } from "./switch"

afterEach(() => vi.unstubAllEnvs())

const submittedAt = "2026-10-08T12:00:00.000Z"

function dashboard(activeCases: number) {
  return {
    summary: { activeCases, attentionCases: 0, previousCases: 0 },
    attentionCases: [],
    recentCases: activeCases > 0 ? [{
      reference: "PR-26-ABCDEF",
      caseType: "PROFILE_RECOVERY" as const,
      serviceTrack: "GUIDED" as const,
      businessName: "Harbour Bakery",
      locationName: "High Street",
      status: "UNDER_REVIEW" as const,
      workStage: "EVIDENCE_COLLECTION" as const,
      submittedAt,
      closedAt: null,
      attentionItems: [],
    }] : [],
  }
}

describe("product switch choices", () => {
  it("opens only the workspaces the launcher would open", () => {
    const choices = productSwitchChoices(presentProducts({
      recovery: { status: "ready", dashboard: dashboard(1) },
      guard: { status: "ready", locations: [{ businessName: "Harbour Bakery", monitoringActive: true }] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "Harbour Bakery",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "active", locations: [{ locationName: "High Street", status: "active", monitoringRecorded: true, allocation: null, nextStep: null }] },
        }],
      },
    }))
    expect(choices.map(choice => choice.key)).toEqual(["recovery", "guard", "telloya"])
    expect(choices[0]).toMatchObject({ kind: "open", href: "/portal/recovery" })
    expect(choices[1]).toMatchObject({ kind: "open", href: "/portal/guard" })
    expect(choices[2].href).toBeUndefined()
    expect(choices[2].kind).toBe("pending")
    expect(choices[2].note).toBeNull()
    expect(choices[2].action).toBeUndefined()
    expect(JSON.stringify(choices)).not.toContain("/portal/telloya")

    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    const open = productSwitchChoices(presentProducts({
      recovery: { status: "ready", dashboard: dashboard(1) },
      guard: { status: "ready", locations: [{ businessName: "Harbour Bakery", monitoringActive: true }] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "Harbour Bakery",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "active", locations: [{ locationName: "High Street", status: "active", monitoringRecorded: true, allocation: null, nextStep: null }] },
        }],
      },
    }))
    expect(open[2]).toMatchObject({ kind: "open", href: "/portal/telloya" })
    expect(currentProductKey("/portal/telloya/calls")).toBe("telloya")
  })

  it("keeps an unread Telloya on the contact action and does not invent a dashboard", () => {
    const choices = productSwitchChoices(presentProducts({
      recovery: { status: "ready", dashboard: dashboard(0) },
      guard: { status: "ready", locations: [] },
    }))
    expect(choices[0]).toMatchObject({ kind: "contact", action: { label: "Start an assessment", href: "https://profilerelaunch.com/get-help" } })
    expect(choices[0].href).toBeUndefined()
    expect(choices[1]).toMatchObject({ kind: "pending", name: "Relaunch Guard" })
    expect(choices[1].href).toBeUndefined()
    expect(choices[1].action).toBeUndefined()
    expect(choices[2]).toMatchObject({
      kind: "contact",
      action: { label: "Email us about Telloya", href: "mailto:contact@profilerelaunch.com" },
    })
    expect(choices[2].href).toBeUndefined()
    expect(JSON.stringify(choices)).not.toMatch(/Not subscribed|\/portal\/telloya/)
  })

  it("does not treat an unconfirmed read as inactive or active", () => {
    const choices = productSwitchChoices(presentProducts({
      recovery: { status: "unavailable" },
      guard: { status: "unavailable" },
      commercial: { reads: { telloya: "unavailable", guard: "unavailable" }, businesses: [] },
    }))
    expect(choices.map(choice => choice.kind)).toEqual(["unconfirmed", "unconfirmed", "unconfirmed"])
    expect(choices.every(choice => choice.href === undefined && choice.action === undefined)).toBe(true)
    expect(choices.every(choice => choice.note === "Status temporarily unavailable")).toBe(true)
    expect(JSON.stringify(choices)).not.toMatch(/Not subscribed|Active/)
  })

  it("names the current workspace without treating Account as a product", () => {
    expect(productDashboardHref("recovery")).toBe("/portal/recovery")
    expect(productDashboardHref("telloya")).toBe("/portal/telloya")
    expect(productDashboardHref("guard")).toBe("/portal/guard")
    expect(productDashboardHref(null)).toBe("/portal")
    expect(currentProductKey("/portal/recovery")).toBe("recovery")
    expect(currentProductKey("/portal/cases/PR-26-ABCDEF/documents")).toBe("recovery")
    expect(currentProductKey("/portal/payments")).toBeNull()
    expect(currentProductKey("/portal/payments", "recovery")).toBe("recovery")
    expect(currentProductKey("/portal/account", "telloya")).toBe("telloya")
    expect(currentProductKey("/portal/messages", "nope")).toBeNull()
    expect(currentProductKey("/portal/guard")).toBe("guard")
    expect(currentProductKey("/portal/guard/document")).toBe("guard")
    expect(currentProductKey("/portal/account")).toBeNull()
    expect(currentProductKey("/portal/products")).toBeNull()
    expect(currentProductKey("/portal/onboarding")).toBeNull()
    expect(currentProductKey("/portal/onboarding", "telloya")).toBe("telloya")
    expect(currentProductKey("/portal/onboarding/offer/VC-26-W6WUPJ")).toBeNull()
    expect(currentProductKey("/portal/onboarding/offer/VC-26-W6WUPJ", "telloya")).toBe("telloya")
    expect(currentProductKey("/portal/onboarding/setup")).toBe("telloya")
  })

  it("keeps setup progress off the operational workspace list", () => {
    const choices = productSwitchChoices(presentProducts({
      recovery: { status: "ready", dashboard: dashboard(1) },
      guard: { status: "ready", locations: [] },
      onboarding: {
        status: "ready",
        requests: [{
          product: "Telloya",
          stage: "verification",
          statusLabel: "Awaiting verification",
          waitingFor: "us",
          customerActionRequired: false,
          businessName: null,
          locations: null,
          completed: ["Request received"],
          nextStep: "We are checking that you can act for this business.",
          receivedAt: "2026-11-01T09:00:00.000Z",
          updatedAt: "2026-11-01T09:30:00.000Z",
          offerRef: null,
          offerState: null,
        }],
      },
    }))
    expect(choices[0]).toMatchObject({ kind: "open", href: "/portal/recovery" })
    expect(choices[2].kind).not.toBe("open")
    expect(choices[2].href).toBeUndefined()
    expect(choices[2].action).toEqual({ label: "View progress", href: "/portal/onboarding?product=telloya" })
    expect(JSON.stringify(choices)).not.toContain("/portal/telloya")

    const previous = productSwitchChoices(presentProducts({
      recovery: { status: "ready", dashboard: dashboard(0) },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "Harbour Bakery",
          telloya: { status: "not_subscribed", locations: [] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      onboarding: {
        status: "ready",
        requests: [{
          product: "Telloya",
          stage: "declined",
          statusLabel: "Request closed",
          waitingFor: "us",
          customerActionRequired: false,
          businessName: "Harbour Bakery",
          locations: ["High Street"],
          completed: ["Request received"],
          nextStep: "This request is closed.",
          receivedAt: "2026-11-01T09:00:00.000Z",
          updatedAt: "2026-11-01T09:30:00.000Z",
          offerRef: null,
          offerState: null,
        }],
      },
    }))
    expect(previous[2].kind).toBe("pending")
    expect(previous[2].href).toBeUndefined()
    expect(previous[2].action).toEqual({ label: "View previous request", href: "/portal/onboarding?product=telloya" })
  })

  it("keeps closed historical Recovery as Previous cases, not Cases open", () => {
    const choices = productSwitchChoices(presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 1 },
          attentionCases: [],
          recentCases: [{
            reference: "PR-26-ABCDEF",
            caseType: "PROFILE_RECOVERY",
            serviceTrack: "GUIDED",
            businessName: "Harbour Bakery",
            locationName: "High Street",
            status: "CLOSED",
            workStage: "FINISHED",
            submittedAt,
            closedAt: submittedAt,
            attentionItems: [],
          }],
        },
      },
      guard: { status: "ready", locations: [] },
    }))
    expect(choices[0]).toMatchObject({
      key: "recovery",
      kind: "open",
      href: "/portal/recovery",
      statusLabel: "Previous cases",
    })
    expect(choices[0].statusLabel).not.toBe("Cases open")
  })
})
