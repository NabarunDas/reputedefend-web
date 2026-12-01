import { notFound } from "next/navigation"
import type { OnboardingRequestView } from "@/lib/portal/onboarding/types"
import { OnboardingView } from "../onboarding-view"

/**
 * Local visual QA surface for Telloya setup progress.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Setup progress visual" }

type State = "action" | "empty" | "waiting"

function fixture(state: State): readonly OnboardingRequestView[] {
  if (state === "empty") return []
  return [{
    product: "Telloya",
    businessName: "ABC Plumbing",
    locations: ["Workshop"],
    stage: state === "action" ? "awaiting_customer" : "offer_preparation",
    statusLabel: state === "action" ? "Offer ready for you" : "Offer in preparation",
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
  const state: State = requested === "empty" || requested === "waiting" ? requested : "action"
  return <OnboardingView requests={fixture(state)} />
}
