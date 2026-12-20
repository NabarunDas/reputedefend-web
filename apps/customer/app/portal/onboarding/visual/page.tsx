import { notFound } from "next/navigation"
import type { OnboardingRequestView } from "@/lib/portal/onboarding/types"
import { OnboardingView } from "../onboarding-view"

/**
 * Local visual QA surface for Telloya journey progress.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Telloya journey visual" }

type State = "action" | "accepted" | "empty" | "waiting"

function fixture(state: State): readonly OnboardingRequestView[] {
  if (state === "empty") return []
  if (state === "accepted") {
    return [{
      product: "Telloya",
      businessName: "ABC Plumbing",
      locations: ["Workshop"],
      stage: "awaiting_customer",
      statusLabel: "Offer accepted",
      waitingFor: "us",
      nextStep: "Your acceptance is recorded. We will confirm the next step.",
      customerActionRequired: false,
      completed: [
        "Request received",
        "Under review",
        "Email checked",
        "Business authority checked",
        "Offer recorded",
        "Offer accepted",
      ],
      offerRef: "VC-26-W6WUPJ",
      offerState: "accepted",
      receivedAt: "2026-11-20T10:00:00.000Z",
      updatedAt: "2026-12-01T21:00:00.000Z",
    }]
  }
  return [{
    product: "Telloya",
    businessName: "ABC Plumbing",
    locations: ["Workshop"],
    stage: state === "action" ? "awaiting_customer" : "offer_preparation",
    statusLabel: state === "action" ? "Your offer is ready" : "Offer in preparation",
    waitingFor: state === "action" ? "you" : "us",
    nextStep: state === "action"
      ? "Review and accept your Telloya offer when you are ready."
      : "We are preparing your commercial offer.",
    customerActionRequired: state === "action",
    completed: state === "action"
      ? ["Request received", "Under review", "Email checked", "Business authority checked", "Offer recorded"]
      : ["Request received", "Under review", "Email checked", "Business authority checked"],
    offerRef: state === "action" ? "VC-26-W6WUPJ" : null,
    offerState: state === "action" ? "eligible" : null,
    receivedAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-12-01T09:30:00.000Z",
  }]
}

export default async function OnboardingVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const requested = params.state
  const state: State = requested === "empty" || requested === "waiting" || requested === "accepted"
    ? requested
    : "action"
  return <OnboardingView requests={fixture(state)} offerRead />
}
