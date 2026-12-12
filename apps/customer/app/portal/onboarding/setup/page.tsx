import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialOfferReadEnabled, commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { loadCommercialOffer } from "@/lib/portal/onboarding/offer-load"
import { loadQuestionnaireSummaries } from "@/lib/portal/onboarding/questionnaire-load"
import { loadPreferenceReviewSummaries } from "@/lib/portal/onboarding/preference-review-load"
import { loadConnection, loadOwnedTestSummaryLocations, type ConnectionView } from "@/lib/portal/onboarding/connection"
import { loadReceptionistReview, receptionistReviewState } from "@/lib/portal/onboarding/receptionist-review"
import type { ConnectionPosture, SetupReceptionistReviewInput } from "@/lib/portal/onboarding/setup-centre"
import { providerConnectionAssistance } from "@/lib/portal/telloya/call-forwarding-help"
import type { SetupCentrePlanInput, SetupQuestionnaireInput } from "@/lib/portal/onboarding/setup-centre"
import {
  loadCommercialPaymentConfirmation,
  type CommercialPaymentConfirmation,
} from "@/lib/portal/payments/commercial-confirmation"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { HandoverUnavailable, HandoverView } from "./handover-view"

export const metadata = { title: "Setup Centre" }

function connectionPostureFor(connection: ConnectionView): ConnectionPosture {
  if (connection.status !== "ready") return "waiting_telloya"
  if (connection.locations.some(location => providerConnectionAssistance(location.carrierName).unsupported)) return "assistance"
  if (connection.locations.some(location => location.stage === "ready" || location.stage === "failed")) return "configure"
  if (connection.locations.some(location => location.stage === "confirmed")) return "awaiting_verification"
  return "waiting_telloya"
}

async function planForSubscription(reference: string, handoverPlan: string | null): Promise<SetupCentrePlanInput | null> {
  if (handoverPlan) return { tier: handoverPlan }
  if (!commercialOfferReadEnabled()) return null
  const offer = await loadCommercialOffer(reference)
  // Authoritative subscribed plan comes from the accepted offer (or handover plan above).
  if (offer.status !== "accepted") return null
  return { tier: offer.conditions.tier }
}

export default async function SetupHandoverPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const loaded = await loadSetupHandover()
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <HandoverUnavailable />

  const confirmations: Record<string, CommercialPaymentConfirmation | null> = {}
  const plans: Record<string, SetupCentrePlanInput | null> = {}
  await Promise.all(loaded.subscriptions.map(async subscription => {
    plans[subscription.reference] = await planForSubscription(subscription.reference, subscription.plan)
    if (subscription.financialStatus !== "verified") {
      confirmations[subscription.reference] = null
      return
    }
    const result = await loadCommercialPaymentConfirmation(subscription.reference, null)
    confirmations[subscription.reference] = result.status === "ready" ? result.confirmation : null
  }))

  const summaries = await loadQuestionnaireSummaries(
    loaded.subscriptions
      .filter(subscription => subscription.financialStatus === "verified" && subscription.operationalStatus !== "active")
      .map(subscription => subscription.reference),
  )
  const receptionistReviews: Record<string, SetupReceptionistReviewInput | null> = {}
  const connectionReleased: Record<string, boolean> = {}
  const connectionPostures: Record<string, ConnectionPosture> = {}
  await Promise.all(loaded.subscriptions
    .filter(subscription => subscription.financialStatus === "verified" && subscription.operationalStatus !== "active")
    .map(async subscription => {
      const review = await loadReceptionistReview(subscription.reference)
      receptionistReviews[subscription.reference] = review.status === "ready"
        ? { state: receptionistReviewState(review.locations) }
        : { state: "none" }
      const connection = await loadConnection(subscription.reference)
      connectionReleased[subscription.reference] = connection.status === "ready"
        && connection.locations.some(location => location.releaseId != null && location.e164 != null)
      connectionPostures[subscription.reference] = connectionPostureFor(connection)
    }))
  const preferenceReviews = await loadPreferenceReviewSummaries(
    loaded.subscriptions
      .filter(subscription => subscription.financialStatus === "verified" && subscription.operationalStatus !== "active")
      .map(subscription => subscription.reference),
  )
  const questionnaires: Record<string, SetupQuestionnaireInput | null> = {}
  const assistanceEvidence: Record<string, {
    assistance: NonNullable<(typeof summaries)[string]>["assistance"]
    consultation: NonNullable<(typeof summaries)[string]>["consultation"]
  } | null> = {}
  const contacts: Record<string, {
    contactName: string | null
    contactEmail: string | null
    contactPhone: string | null
    timezoneHint: string | null
  }> = {}
  for (const subscription of loaded.subscriptions) {
    const summary = summaries[subscription.reference]
    questionnaires[subscription.reference] = summary
      ? { state: summary.state, currentStep: summary.currentStep }
      : { state: "none" }
    assistanceEvidence[subscription.reference] = summary
      ? { assistance: summary.assistance, consultation: summary.consultation }
      : null
    contacts[subscription.reference] = summary
      ? {
          contactName: summary.contactName,
          contactEmail: summary.contactEmail,
          contactPhone: summary.contactPhone,
          timezoneHint: summary.timezoneHint,
        }
      : {
          contactName: null,
          contactEmail: null,
          contactPhone: null,
          timezoneHint: null,
        }
  }

  return (
    <HandoverView
      subscriptions={loaded.subscriptions}
      confirmations={confirmations}
      plans={plans}
      questionnaires={questionnaires}
      assistanceEvidence={assistanceEvidence}
      preferenceReviews={preferenceReviews}
      receptionistReviews={receptionistReviews}
      connectionReleased={connectionReleased}
      connectionPostures={connectionPostures}
      contacts={contacts}
      testSummaryReferences={(await loadOwnedTestSummaryLocations() ?? []).flatMap(locationId =>
        loaded.subscriptions
          .filter(subscription => subscription.locations.some(location => location.locationId === locationId))
          .map(subscription => subscription.reference),
      )}
    />
  )
}
