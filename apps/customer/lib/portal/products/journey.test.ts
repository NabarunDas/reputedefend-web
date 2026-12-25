import { afterEach, describe, expect, it, vi } from "vitest"
import type { OnboardingRequestView } from "@/lib/portal/onboarding/types"
import { presentProducts, telloyaLegacyDestination, type ProductSources, type TelloyaServiceRecord } from "./present"

afterEach(() => vi.unstubAllEnvs())

function request(overrides: Partial<OnboardingRequestView> = {}): OnboardingRequestView {
  return {
    product: "Telloya",
    stage: "awaiting_customer",
    statusLabel: "Offer accepted",
    waitingFor: "you",
    customerActionRequired: true,
    businessName: "ABC Plumbing",
    locations: ["High Street"],
    completed: ["Offer accepted"],
    nextStep: "Payment follows.",
    receivedAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    offerRef: "VC-26-AB2347",
    offerState: "accepted",
    ...overrides,
  }
}

function service(overrides: Partial<TelloyaServiceRecord> = {}): TelloyaServiceRecord {
  return {
    reference: "VC-26-AB2347",
    businessName: "ABC Plumbing",
    plan: "Growth",
    financialStatus: "verified",
    operationalStatus: "setup_started",
    ...overrides,
  }
}

function sources(extra: Partial<ProductSources> = {}): ProductSources {
  return {
    recovery: {
      status: "ready",
      dashboard: { summary: { activeCases: 0, attentionCases: 0, previousCases: 0 }, attentionCases: [], recentCases: [] },
    },
    guard: { status: "ready", locations: [] },
    commercial: {
      reads: { telloya: "ok", guard: "ok" },
      businesses: [{
        businessName: "ABC Plumbing",
        telloya: {
          status: "pending",
          locations: [{ locationName: "High Street", status: "pending", nextStep: "Telloya is not active yet." }],
        },
        guard: { status: "not_subscribed", locations: [] },
      }],
    },
    onboarding: { status: "ready", requests: [request()] },
    ...extra,
  }
}

describe("Telloya product journey", () => {
  it("sends a verified setup subscription to Setup Centre and keeps the accepted offer secondary", () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
    const card = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service()] },
    }))[2]
    expect(card.statusLabel).toBe("Setup in progress")
    expect(card.context).toBe("ABC Plumbing · Growth plan")
    expect(card.context).not.toContain("ABC Plumbing: Pending")
    expect(card.actions.map(action => action.label)).toEqual(["Continue setup", "View accepted offer"])
    const owned = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service({ setupOwner: "telloya" })] },
    }))[2]
    expect(owned.actions[0].label).toBe("View setup progress")
    const review = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service({ setupOwner: "telloya", devReview: true })] },
    }))[2]
    expect(review.actions.map(action => action.label)).toEqual(["Dashboard preview", "View setup progress", "View accepted offer"])
    expect(review.actions[0].href).toBe("/portal/telloya")
    expect(card.actions[0].href).toBe("/portal/onboarding/setup")
    expect(card.attention).toBeNull()
  })

  it("does not treat the old payment sentence as paid when the handover is unavailable", () => {
    const card = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: {
            status: "pending",
            locations: [{
              locationName: "High Street",
              status: "pending",
              nextStep: "Payment received. Your AI receptionist setup has not started.",
            }],
          },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "unavailable" },
    }))[2]
    expect(card.actions[0]).toMatchObject({ label: "Try Setup Centre again", kind: "view_setup", href: "/portal/onboarding/setup" })
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    const alreadyActive = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "unavailable" },
    }))[2]
    expect(alreadyActive.statusLabel).toBe("Active")
    expect(alreadyActive.actions[0]).toMatchObject({ kind: "open_workspace", href: "/portal/telloya" })
    expect(alreadyActive.actions.some(action => action.label === "Try Setup Centre again")).toBe(false)
    expect(alreadyActive.unavailableReason).toBeNull()
    expect(card.actions.map(action => action.label)).toContain("Contact support")
    const offer = card.actions.findIndex(action => action.kind === "view_accepted_offer")
    if (offer >= 0) expect(offer).toBeGreaterThan(0)
    expect(card.actions.some(action => action.kind === "complete_payment")).toBe(false)
    expect(card.statusLabel).not.toBe("Setup in progress")
    expect(card.unavailableReason).toMatch(/Do not start another payment/)
  })

  it("opens an active service and does not make the accepted offer the primary action", () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    const card = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "ready", services: [service({ operationalStatus: "active" })] },
    }))[2]
    expect(card.actions[0]).toMatchObject({ kind: "open_workspace", href: "/portal/telloya" })
    expect(card.actions.some(action => action.kind === "view_setup")).toBe(false)
    expect(card.actions.map(action => action.label)).not.toContain("View progress")
    expect(card.statusLabel).toBe("Active")
    expect(card.context).not.toMatch(/Service setup/i)
    vi.stubEnv("VERCEL_ENV", "preview")
    const dev = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "ready", services: [service({ operationalStatus: "active" })] },
    }))[2]
    expect(dev.context).toMatch(/Authorised DEV operational testing/)
    vi.stubEnv("VERCEL_ENV", "production")
    const production = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "ready", services: [service({ operationalStatus: "active" })] },
    }))[2]
    expect(production.context).not.toMatch(/Authorised DEV operational testing/)
    vi.stubEnv("VERCEL_ENV", "")
  })

  it("starts setup for a paid subscription that has not begun onboarding", () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
    const card = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service({ operationalStatus: "not_started" })] },
    }))[2]
    expect(card.actions[0]).toEqual({ label: "Start setup", href: "/portal/onboarding/setup", kind: "view_setup" })
  })

  it("opens the dashboard for a suspended service and does not send the customer back into setup", () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    const twilio = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "suspended", locations: [{ locationName: "High Street", status: "suspended", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      onboarding: { status: "ready", requests: [request({ stage: "ready", statusLabel: "Service setup", nextStep: "Continue setup." })] },
      telloyaServices: { status: "ready", services: [service({ operationalStatus: "suspended" })] },
    }))[2]
    expect(twilio.statusLabel).toBe("Suspended")
    expect(twilio.actions[0]).toMatchObject({ label: "Open dashboard", href: "/portal/telloya", kind: "open_workspace" })
    expect(twilio.actions.map(action => action.label)).toContain("Contact support")
    expect(twilio.actions.some(action => action.kind === "view_setup")).toBe(false)
    expect(twilio.context).toMatch(/suspended/i)
    expect(twilio.context).not.toMatch(/Service setup/i)
    expect(telloyaLegacyDestination({
      requests: [request()],
      services: [service({ operationalStatus: "suspended" })],
      workspaceEnabled: true,
    })).toBe("/portal/telloya")

    const managed = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "High Street Dental",
          telloya: { status: "suspended", locations: [{ locationName: "High Street Dental", status: "suspended", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: { status: "ready", services: [service({ businessName: "High Street Dental", operationalStatus: "suspended" })] },
    }))[2]
    expect(managed.actions[0].kind).toBe("open_workspace")
    expect(managed.context).toMatch(/^High Street Dental · Growth plan\. This service is suspended/)
    expect(managed.context).not.toMatch(/High Street Dental, High Street Dental/)
  })

  it("sends a cancelled subscription to the account and not back into onboarding", () => {
    const card = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: { status: "cancelled", locations: [{ locationName: "High Street", status: "cancelled", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      onboarding: { status: "ready", requests: [request({ stage: "closed", statusLabel: "Request closed" })] },
    }))[2]
    expect(card.statusLabel).toBe("Cancelled")
    expect(card.actions[0]).toEqual({ label: "View account", href: "/portal/account", kind: "view_account" })
    expect(card.actions.some(action => action.kind === "view_setup")).toBe(false)
    expect(card.context).not.toMatch(/Service setup/i)
  })

  it("keeps an accepted unpaid offer on the existing payment page and a checking payment off that page", () => {
    vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
    const unpaid = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service({ financialStatus: "awaiting_payment", operationalStatus: "not_started", plan: null })] },
    }))[2]
    expect(unpaid.actions[0]).toEqual({
      label: "Complete payment",
      href: "/portal/onboarding/offer/VC-26-AB2347?product=telloya",
      kind: "complete_payment",
    })
    const checking = presentProducts(sources({
      telloyaServices: { status: "ready", services: [service({ financialStatus: "unverified", operationalStatus: "not_started" })] },
    }))[2]
    expect(checking.statusLabel).toBe("Payment checking")
    expect(checking.actions).toEqual([])
  })

  it("keeps a pre-offer request on progress and does not redirect a mixed unpaid subscription", () => {
    const beforeOffer = presentProducts(sources({
      onboarding: { status: "ready", requests: [request({ offerRef: null, offerState: null, stage: "under_review", statusLabel: "Under review" })] },
    }))[2]
    expect(beforeOffer.actions).toEqual([{ label: "View progress", href: "/portal/onboarding?product=telloya", kind: "track_progress" }])
    expect(telloyaLegacyDestination({
      requests: [request(), request({ offerRef: "VC-26-CD5678", offerState: "eligible", businessName: "North Yard" })],
      services: [service()],
      workspaceEnabled: true,
    })).toBeNull()
    expect(telloyaLegacyDestination({
      requests: [request()],
      services: [service()],
      workspaceEnabled: false,
    })).toBe("/portal/onboarding/setup")
    expect(telloyaLegacyDestination({
      requests: [request()],
      services: [service({ operationalStatus: "active" })],
      workspaceEnabled: true,
    })).toBe("/portal/telloya")
  })

  it("labels mixed active and setup locations as partially active and never labels non-active mixes that way", () => {
    vi.stubEnv("CUSTOMER_TELLOYA_WORKSPACE_ENABLED", "true")
    vi.stubEnv("CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED", "true")
    const mixedActive = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: {
            status: "setup",
            locations: [
              { locationName: "High Street", status: "active", nextStep: null },
              { locationName: "Depot", status: "setup", nextStep: "Continue setup." },
            ],
          },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: {
        status: "ready",
        services: [
          service({ operationalStatus: "active" }),
          service({ reference: "VC-26-CD5678", businessName: "ABC Plumbing", operationalStatus: "setup_started" }),
        ],
      },
    }))[2]
    expect(mixedActive.statusLabel).toBe("Partially active")
    expect(mixedActive.actions.some(action => action.kind === "open_workspace")).toBe(true)
    expect(mixedActive.actions.some(action => action.kind === "view_setup")).toBe(true)

    const mixedSuspended = presentProducts(sources({
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: {
            status: "setup",
            locations: [
              { locationName: "High Street", status: "suspended", nextStep: null },
              { locationName: "Depot", status: "setup", nextStep: "Continue setup." },
            ],
          },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      telloyaServices: {
        status: "ready",
        services: [
          service({ operationalStatus: "suspended" }),
          service({ reference: "VC-26-CD5678", businessName: "ABC Plumbing", operationalStatus: "setup_started" }),
        ],
      },
    }))[2]
    expect(mixedSuspended.statusLabel).not.toBe("Partially active")
    expect(mixedSuspended.statusLabel).toBe("Status varies by location")
  })
})
