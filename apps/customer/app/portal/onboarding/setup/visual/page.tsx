import { notFound } from "next/navigation"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import { HandoverView } from "../handover-view"

/**
 * Local visual QA surface for post-payment Telloya setup.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Service setup visual" }

type State = "paid" | "empty"

function fixture(state: State): readonly HandoverSubscription[] {
  if (state === "empty") return []
  return [{
    reference: "VC-26-HND2AB",
    businessName: "Harbour Bakery",
    product: "Complete",
    locations: [
      { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Oven" },
      { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Counter" },
    ],
    guard: {
      included: true,
      status: "pending_setup",
      quantity: 1,
      monitoringActive: false,
      assignment: "pending_confirmation",
      locations: [],
    },
    financialStatus: "verified",
    paymentScope: "initial_settlement",
    periodStart: "2026-11-01T00:00:00.000Z",
    periodEnd: "2027-01-01T00:00:00.000Z",
    operationalStatus: "not_started",
    customerDisplay: "Payment received — setup pending",
    message: "Your subscription payment has been confirmed. We're preparing your service and will guide you through the remaining setup steps.",
    paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
    servicePreferences: null,
    serviceConfiguration: null,
    serviceAllocation: null,
    serviceTest: null,
    serviceForwarding: null,
    checklist: [
      { key: "payment", label: "Payment confirmed", state: "complete" },
      { key: "preferences", label: "Business and service preferences", state: "planned" },
      { key: "agent", label: "AI receptionist configuration", state: "planned" },
      { key: "number", label: "Telephone number and forwarding", state: "planned" },
      { key: "test", label: "AI receptionist test call", state: "planned" },
      { key: "activation", label: "Service activation", state: "planned" },
    ],
  }]
}

export default async function SetupVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const state: State = params.state === "empty" ? "empty" : "paid"
  return <HandoverView subscriptions={fixture(state)} />
}
