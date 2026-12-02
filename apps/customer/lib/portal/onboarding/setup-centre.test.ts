import { describe, expect, it } from "vitest"
import type { HandoverSubscription } from "./handover"
import { presentSetupCentre } from "./setup-centre"

const base: HandoverSubscription = {
  reference: "VC-26-W6WUPJ",
  businessName: "ABC Plumbing",
  product: "Telloya",
  locations: [{ locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" }],
  guard: {
    included: false,
    status: "not_subscribed",
    quantity: 0,
    monitoringActive: false,
    assignment: "not_applicable",
    locations: [],
  },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  operationalStatus: "not_started",
  customerDisplay: "Payment received — setup pending",
  message: null,
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  servicePreferences: null,
  serviceConfiguration: null,
  serviceAllocation: null,
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "AI receptionist test call", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

describe("presentSetupCentre", () => {
  it("marks payment complete and business questions current after verified payment", () => {
    const model = presentSetupCentre(base, {
      status: "verified",
      offerRef: base.reference,
      product: "Telloya",
      businessName: "ABC Plumbing",
      amountMinor: 4900,
      currency: "GBP",
      cadence: "MONTH",
      subscriptionState: "ACTIVE",
      checkoutMatched: true,
      paidAt: "2026-11-04T12:00:00.000Z",
      periodStart: base.periodStart,
      periodEnd: base.periodEnd,
      transactionRef: "CM-26-ABCDEF",
      providerTransactionRef: null,
      receiptSelector: `cm-${"b".repeat(64)}`,
      setupEligible: true,
      paymentScope: "initial_settlement",
      message: "ok",
    })
    expect(model.heroMode).toBe("welcome")
    expect(model.payment.amountLabel).toBe("£49.00")
    expect(model.payment.planLabel).toBe("Telloya Basic")
    expect(model.milestones.find(step => step.key === "payment")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("current")
    expect(model.milestones.filter(step => step.state === "current")).toHaveLength(1)
    expect(model.primaryAction.kind).toBe("deferred")
    expect(model.primaryAction.href).toBeNull()
    expect(model.showGuard).toBe(false)
  })

  it("keeps unpaid journeys from unlocking personalisation", () => {
    const model = presentSetupCentre({
      ...base,
      financialStatus: "awaiting_payment",
      paymentConfirmedAt: null,
      paymentScope: null,
      periodStart: null,
      periodEnd: null,
      checklist: base.checklist.map(step => step.key === "payment" ? { ...step, state: "planned" } : step),
    }, null)
    expect(model.heroMode).toBe("pending_payment")
    expect(model.milestones.find(step => step.key === "payment")?.state).toBe("current")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("upcoming")
  })

  it("does not invent questionnaire completion from missing preference evidence", () => {
    const model = presentSetupCentre(base, null)
    expect(model.milestones.find(step => step.key === "preferences")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "personalise")?.state).toBe("upcoming")
  })
})
