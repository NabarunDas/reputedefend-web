import { notFound } from "next/navigation"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import { HandoverView } from "../handover-view"

/**
 * Local visual QA surface for the premium Setup Centre.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Setup Centre visual" }

type State = "paid" | "single" | "empty" | "progress" | "pending" | "active"

function fixture(state: State): readonly HandoverSubscription[] {
  if (state === "empty") return []
  const multi = state !== "single"
  const paid: HandoverSubscription = {
    reference: "VC-26-W6WUPJ",
    businessName: "ABC Plumbing",
    product: "Telloya",
    plan: "Basic",
    locations: multi
      ? [
          { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
          { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Showroom" },
        ]
      : [
          // Matches business name — Setup Centre must not show a duplicate location card.
          { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "ABC Plumbing" },
        ],
    guard: {
      included: false,
      status: "not_subscribed",
      quantity: 0,
      monitoringActive: false,
      assignment: "not_applicable",
      locations: [],
    },
    financialStatus: state === "pending" ? "awaiting_payment" : "verified",
    paymentScope: state === "pending" ? null : "initial_settlement",
    periodStart: state === "pending" ? null : "2026-11-01T00:00:00.000Z",
    periodEnd: state === "pending" ? null : "2026-12-01T00:00:00.000Z",
    operationalStatus: state === "active"
      ? "active"
      : state === "progress"
        ? "setup_started"
        : "not_started",
    customerDisplay: state === "pending"
      ? "Payment pending"
      : state === "active"
        ? "Service active"
        : "Payment received — setup pending",
    message: state === "pending"
      ? null
      : "Your subscription payment has been confirmed. We're preparing your service and will guide you through the remaining setup steps.",
    paymentConfirmedAt: state === "pending" ? null : "2026-11-04T12:00:00.000Z",
    servicePreferences: state === "progress"
      ? {
          state: "partial",
          confirmedCount: 1,
          locationCount: 2,
          locations: [
            {
              locationId: "a033a000-0000-4000-8000-000000000024",
              locationName: "Main depot",
              status: "recorded",
              timezone: "Europe/London",
              hoursSummary: "Monday 09:00–17:30",
              greeting: "Thank you for calling ABC Plumbing.",
              callbackInstructions: "Offer a callback the same morning.",
              spokenLanguage: "en-GB",
              additionalLanguages: [],
              voicePresentation: "No preference",
              accent: "British",
              customerConfirmedAt: "2026-11-04T15:00:00.000Z",
              recordedBy: "Your setup team",
              note: "Recorded by your setup team from your confirmation.",
            },
            {
              locationId: "a033a000-0000-4000-8000-000000000025",
              locationName: "Showroom",
              status: "needed",
              timezone: null,
              hoursSummary: null,
              greeting: null,
              callbackInstructions: null,
              spokenLanguage: null,
              additionalLanguages: [],
              voicePresentation: null,
              accent: null,
              customerConfirmedAt: null,
              recordedBy: null,
              note: null,
            },
          ],
        }
      : null,
    serviceConfiguration: null,
    serviceAllocation: null,
    serviceTest: null,
    serviceForwarding: null,
    checklist: [
      { key: "payment", label: "Payment confirmed", state: state === "pending" ? "planned" : "complete" },
      { key: "preferences", label: "Business and service preferences", state: state === "active" ? "complete" : "planned" },
      { key: "agent", label: "AI receptionist configuration", state: state === "active" ? "complete" : "planned" },
      { key: "number", label: "Telephone number and forwarding", state: state === "active" ? "complete" : "planned" },
      { key: "test", label: "AI receptionist test call", state: state === "active" ? "complete" : "planned" },
      { key: "activation", label: "Service activation", state: state === "active" ? "complete" : "planned" },
    ],
  }
  return [paid]
}

function confirmationFor(state: State): Readonly<Record<string, CommercialPaymentConfirmation | null>> {
  if (state === "empty" || state === "pending") return {}
  return {
    "VC-26-W6WUPJ": {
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
      receiptSelector: `cm-${"c".repeat(64)}`,
      setupEligible: true,
      paymentScope: "initial_settlement",
      message: "Payment confirmed.",
    },
  }
}

export default async function SetupVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const raw = params.state
  const state: State = raw === "empty" || raw === "progress" || raw === "pending" || raw === "active" || raw === "single" ? raw : "paid"
  const subscriptions = fixture(state)
  const plans: Readonly<Record<string, { tier: "Basic" } | null>> = state === "empty"
    ? {}
    : { "VC-26-W6WUPJ": { tier: "Basic" } }
  return (
    <HandoverView
      subscriptions={subscriptions}
      confirmations={confirmationFor(state)}
      plans={plans}
    />
  )
}
