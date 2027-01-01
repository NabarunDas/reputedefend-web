// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"

const gate = vi.hoisted(() => vi.fn(() => true))
const hub = vi.hoisted(() => vi.fn(() => true))
const handoverFlag = vi.hoisted(() => vi.fn(() => true))
const offerFlag = vi.hoisted(() => vi.fn(() => false))
const session = vi.hoisted(() => vi.fn(async () => ({ customerId: "customer-1" })))
const handover = vi.hoisted(() => vi.fn())
const questionnaires = vi.hoisted(() => vi.fn())
const preferences = vi.hoisted(() => vi.fn(async () => ({})))
const confirmation = vi.hoisted(() => vi.fn())
const receptionist = vi.hoisted(() => vi.fn())
const connection = vi.hoisted(() => vi.fn())
const testSummaries = vi.hoisted(() => vi.fn(async () => []))
const offer = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`REDIRECT:${path}`) },
}))
vi.mock("@/lib/portal/config", () => ({ portalAvailable: gate }))
vi.mock("@/lib/portal/products-hub", () => ({ productsHubEnabled: hub }))
vi.mock("@/lib/portal/session", () => ({ getPortalSession: session }))
vi.mock("@/lib/portal/onboarding/flag", () => ({
  commercialSetupHandoverReadEnabled: handoverFlag,
  commercialOfferReadEnabled: offerFlag,
}))
vi.mock("@/lib/portal/onboarding/handover", () => ({ loadSetupHandover: handover }))
vi.mock("@/lib/portal/onboarding/offer-load", () => ({ loadCommercialOffer: offer }))
vi.mock("@/lib/portal/onboarding/questionnaire-load", () => ({ loadQuestionnaireSummaries: questionnaires }))
vi.mock("@/lib/portal/onboarding/preference-review-load", () => ({ loadPreferenceReviewSummaries: preferences }))
vi.mock("@/lib/portal/payments/commercial-confirmation", () => ({ loadCommercialPaymentConfirmation: confirmation }))
vi.mock("@/lib/portal/onboarding/receptionist-review", () => ({
  loadReceptionistReview: receptionist,
  receptionistReviewState: () => "none",
}))
vi.mock("@/lib/portal/onboarding/connection", () => ({
  loadConnection: connection,
  loadOwnedTestSummaryLocations: testSummaries,
}))

const paid: HandoverSubscription = {
  reference: "VC-26-W6WUPJ",
  businessName: "ABC Plumbing",
  product: "Telloya",
  plan: "Basic",
  locations: [
    { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
  ],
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
  message: "Your subscription payment has been confirmed.",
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

const receipt: CommercialPaymentConfirmation = {
  status: "verified",
  offerRef: "VC-26-W6WUPJ",
  product: "Telloya",
  businessName: "ABC Plumbing",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  subscriptionState: "ACTIVE",
  checkoutMatched: true,
  paidAt: "2026-11-04T12:00:00.000Z",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  transactionRef: "CM-26-ABCDEF",
  providerTransactionRef: "in_1ABC",
  receiptSelector: `cm-${"a".repeat(64)}`,
  setupEligible: true,
  paymentScope: "initial_settlement",
  message: "Payment confirmed.",
}

function summary(state: "none" | "draft" | "submitted" | "unavailable") {
  return {
    reference: paid.reference,
    state,
    currentStep: state === "none" || state === "unavailable" ? null : "review",
    recordVersion: state === "none" || state === "unavailable" ? null : 1,
    assistance: null,
    consultation: null,
    helpRequested: false,
    contactName: "Ada",
    contactEmail: "ada@example.com",
    contactPhone: null,
    timezoneHint: "Europe/London",
  }
}

async function renderPage() {
  const { default: Page } = await import("./page")
  const ui = await Page()
  return render(ui)
}

describe("Setup Centre page loader", () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    gate.mockReset().mockReturnValue(true)
    hub.mockReset().mockReturnValue(true)
    handoverFlag.mockReset().mockReturnValue(true)
    offerFlag.mockReset().mockReturnValue(false)
    session.mockReset().mockResolvedValue({ customerId: "customer-1" })
    handover.mockReset()
    questionnaires.mockReset()
    preferences.mockReset().mockResolvedValue({})
    confirmation.mockReset().mockResolvedValue({ status: "ready", confirmation: receipt })
    receptionist.mockReset()
    connection.mockReset()
    testSummaries.mockReset().mockResolvedValue([])
    offer.mockReset()
  })

  it("loads submitted questionnaire history for a financially verified suspended subscription", async () => {
    handover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        ...paid,
        operationalStatus: "suspended",
        customerDisplay: "Service suspended",
      }],
    })
    questionnaires.mockResolvedValue({ [paid.reference]: summary("submitted") })

    await renderPage()

    expect(questionnaires).toHaveBeenCalledWith([paid.reference])
    expect(receptionist).not.toHaveBeenCalled()
    expect(connection).not.toHaveBeenCalled()
    expect(screen.getByRole("heading", { name: "Your setup and connection history" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View your submitted answers" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
    )
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
  })

  it("does not invent a submitted-history CTA when the questionnaire is missing, denied, or still a draft", async () => {
    handover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        ...paid,
        operationalStatus: "suspended",
        customerDisplay: "Service suspended",
      }],
    })

    questionnaires.mockResolvedValue({ [paid.reference]: summary("none") })
    const none = await renderPage()
    expect(questionnaires).toHaveBeenCalledWith([paid.reference])
    expect(screen.queryByRole("link", { name: "View your submitted answers" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Need a hand?" })).toBeTruthy()
    none.unmount()

    questionnaires.mockResolvedValue({ [paid.reference]: summary("unavailable") })
    const denied = await renderPage()
    expect(screen.queryByRole("link", { name: "View your submitted answers" })).toBeNull()
    expect(screen.getByText(/Setup history is not available here right now/i)).toBeTruthy()
    denied.unmount()

    questionnaires.mockResolvedValue({ [paid.reference]: summary("draft") })
    await renderPage()
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toBeTruthy()
  })

  it("does not treat a pending unavailable questionnaire read as a draft start", async () => {
    handover.mockResolvedValue({ status: "ready", subscriptions: [paid] })
    receptionist.mockResolvedValue({ status: "empty" })
    connection.mockResolvedValue({ status: "empty" })

    questionnaires.mockResolvedValue({ [paid.reference]: summary("unavailable") })
    const unavailable = await renderPage()
    expect(questionnaires).toHaveBeenCalledWith([paid.reference])
    expect(screen.getByRole("heading", { name: "We couldn't load your setup details" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.getAllByRole("link", { name: "Contact Telloya support" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
    unavailable.unmount()

    questionnaires.mockResolvedValue({ [paid.reference]: summary("none") })
    const none = await renderPage()
    expect(screen.getByRole("link", { name: "Start personalising" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Help me set up" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "We couldn't load your setup details" })).toBeNull()
    none.unmount()

    questionnaires.mockResolvedValue({ [paid.reference]: summary("draft") })
    await renderPage()
    expect(screen.getByRole("link", { name: "Continue your setup" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Try again" })).toBeNull()
  })

  it("does not reopen questionnaire setup for an active service", async () => {
    handover.mockResolvedValue({
      status: "ready",
      subscriptions: [{
        ...paid,
        operationalStatus: "active",
        customerDisplay: "Service active",
        checklist: paid.checklist.map(step => ({ ...step, state: "complete" as const })),
      }],
    })
    questionnaires.mockResolvedValue({})

    await renderPage()

    expect(questionnaires).toHaveBeenCalledWith([])
    expect(screen.getByRole("link", { name: "Open your Telloya workspace" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
  })
})
