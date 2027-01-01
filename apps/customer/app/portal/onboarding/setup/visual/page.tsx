import { notFound } from "next/navigation"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import type { SetupAssistanceView, SetupConsultationView } from "@/lib/portal/onboarding/setup-assistance-model"
import type { SetupQuestionnaireInput, SetupReceptionistReviewInput } from "@/lib/portal/onboarding/setup-centre"
import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import { HandoverView } from "../handover-view"

/**
 * Local visual QA surface for the premium Setup Centre.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Setup Centre visual" }

type State =
  | "paid"
  | "single"
  | "empty"
  | "progress"
  | "pending"
  | "active"
  | "assistance"
  | "submitted"
  | "suspended"
  | "arranged"
  | "consulted"
  | "approval"
  | "connection"
  | "confirmed"
  | "unavailable"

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
      : state === "suspended"
        ? "suspended"
        : state === "progress"
          ? "setup_started"
          : "not_started",
    customerDisplay: state === "pending"
      ? "Payment pending"
      : state === "active"
        ? "Service active"
        : state === "suspended"
          ? "Service suspended"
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
    serviceForwarding: state === "active" || state === "pending"
      ? null
      : {
          state: "needed",
          sharedCount: 0,
          locationCount: 1,
          locations: [{
            locationId: "a033a000-0000-4000-8000-000000000024",
            locationName: multi ? "Main depot" : "ABC Plumbing",
            status: "needed",
            e164: null,
            forwardingMode: null,
            forwardingLabel: null,
            carrierKnown: true,
            carrierName: "EE",
            instruction: null,
            instructionVersion: null,
            notice: "Do not enable call forwarding yet.",
          }],
        },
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

function questionnaireFor(state: State): Readonly<Record<string, SetupQuestionnaireInput | null>> {
  if (state === "empty" || state === "pending" || state === "active" || state === "paid" || state === "single") {
    return state === "empty" ? {} : { "VC-26-W6WUPJ": { state: "none" } }
  }
  if (state === "assistance" || state === "progress") {
    return { "VC-26-W6WUPJ": { state: "draft", currentStep: "hours" } }
  }
  if (state === "unavailable") {
    return { "VC-26-W6WUPJ": { state: "unavailable" } }
  }
  return { "VC-26-W6WUPJ": { state: "submitted", currentStep: "review" } }
}

function assistanceEvidenceFor(state: State): Readonly<Record<string, {
  assistance: SetupAssistanceView | null
  consultation: SetupConsultationView | null
} | null>> {
  if (state === "assistance") {
    return {
      "VC-26-W6WUPJ": {
        assistance: {
          status: "open",
          recordVersion: 1,
          contactMethod: "telephone",
          preferredDays: ["mon", "tue", "wed"],
          preferredTimeWindow: "Morning",
          timezone: "Europe/London",
          notes: "Prefer a callback before 11:00.",
          updatedAt: "2026-12-03T10:00:00.000Z",
        },
        consultation: {
          status: "requested",
          arrangedAt: null,
          arrangedTimezone: null,
          contactMethod: null,
          meetingDetails: null,
          customerNotes: null,
          completedAt: null,
        },
      },
    }
  }
  if (state === "submitted") {
    return {
      "VC-26-W6WUPJ": {
        assistance: null,
        consultation: {
          status: "to_arrange",
          arrangedAt: null,
          arrangedTimezone: null,
          contactMethod: null,
          meetingDetails: null,
          customerNotes: null,
          completedAt: null,
        },
      },
    }
  }
  if (state === "arranged") {
    return {
      "VC-26-W6WUPJ": {
        assistance: null,
        consultation: {
          status: "arranged",
          arrangedAt: "2026-12-05T10:30:00.000Z",
          arrangedTimezone: "Europe/London",
          contactMethod: "video",
          meetingDetails: "We will send a video link by email beforehand.",
          customerNotes: "Please have your opening hours to hand.",
          completedAt: null,
        },
      },
    }
  }
  if (state === "consulted") {
    return {
      "VC-26-W6WUPJ": {
        assistance: null,
        consultation: {
          status: "completed",
          arrangedAt: "2026-12-05T10:30:00.000Z",
          arrangedTimezone: "Europe/London",
          contactMethod: "video",
          meetingDetails: null,
          customerNotes: null,
          completedAt: "2026-12-05T11:15:00.000Z",
        },
      },
    }
  }
  return {}
}

function confirmedReady(subscription: HandoverSubscription): HandoverSubscription {
  const place = subscription.locations[0]
  return {
    ...subscription,
    operationalStatus: "setup_started",
    customerDisplay: "Setup in progress",
    servicePreferences: {
      state: "complete",
      confirmedCount: 1,
      locationCount: 1,
      locations: [{
        locationId: place.locationId,
        locationName: place.locationName,
        status: "recorded",
        timezone: "Europe/London",
        hoursSummary: "Monday to Friday, 08:00–17:30",
        greeting: "Thank you for calling ABC Plumbing.",
        callbackInstructions: "Offer a callback the same morning.",
        spokenLanguage: "en-GB",
        additionalLanguages: [],
        voicePresentation: "No preference",
        accent: "British",
        customerConfirmedAt: "2026-11-04T15:00:00.000Z",
        recordedBy: "Your setup team",
        note: "Recorded by your setup team from your confirmation.",
      }],
    },
    serviceConfiguration: {
      state: "recorded",
      recordedCount: 1,
      locationCount: 1,
      locations: [{ locationId: place.locationId, locationName: place.locationName, status: "recorded", note: "Receptionist recorded." }],
    },
  }
}

function reviewReady(subscription: HandoverSubscription): HandoverSubscription {
  const place = subscription.locations[0]
  return {
    ...subscription,
    operationalStatus: "awaiting_verification",
    customerDisplay: "Setup in progress",
    checklist: subscription.checklist.map(step => ({
      ...step,
      state: step.key === "activation" ? "planned" : "complete",
    })),
    servicePreferences: {
      state: "complete",
      confirmedCount: 1,
      locationCount: 1,
      locations: [{
        locationId: place.locationId,
        locationName: place.locationName,
        status: "recorded",
        timezone: "Europe/London",
        hoursSummary: "Monday to Friday, 08:00–17:30",
        greeting: "Thank you for calling ABC Plumbing.",
        callbackInstructions: "Offer a callback the same morning.",
        spokenLanguage: "en-GB",
        additionalLanguages: [],
        voicePresentation: "No preference",
        accent: "British",
        customerConfirmedAt: "2026-11-04T15:00:00.000Z",
        recordedBy: "Your setup team",
        note: "Recorded by your setup team from your confirmation.",
      }],
    },
    serviceConfiguration: {
      state: "recorded",
      recordedCount: 1,
      locationCount: 1,
      locations: [{ locationId: place.locationId, locationName: place.locationName, status: "recorded", note: "Receptionist recorded." }],
    },
    serviceAllocation: {
      state: "recorded",
      recordedCount: 1,
      locationCount: 1,
      locations: [{ locationId: place.locationId, locationName: place.locationName, status: "recorded", note: "Number recorded." }],
    },
    serviceTest: {
      state: "passed",
      passedCount: 1,
      locationCount: 1,
      locations: [{ locationId: place.locationId, locationName: place.locationName, status: "passed", note: "Internal conversation passed." }],
    },
  }
}

export default async function SetupVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; released?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const raw = params.state
  const state: State =
    raw === "empty"
    || raw === "progress"
    || raw === "pending"
    || raw === "active"
    || raw === "single"
    || raw === "assistance"
    || raw === "submitted"
    || raw === "suspended"
    || raw === "arranged"
    || raw === "consulted"
    || raw === "approval"
    || raw === "connection"
    || raw === "confirmed"
    || raw === "unavailable"
      ? raw
      : "paid"
  const reviewState = state === "approval" || state === "connection"
  const confirmedState = state === "confirmed"
  const subscriptions = fixture(reviewState || confirmedState ? "single" : state === "assistance" || state === "submitted" || state === "suspended" || state === "arranged" || state === "consulted" ? "paid" : state)
    .map(subscription => {
      if (reviewState) return reviewReady(subscription)
      if (confirmedState) return confirmedReady(subscription)
      if (state === "suspended") {
        return { ...subscription, operationalStatus: "suspended" as const, customerDisplay: "Service suspended" }
      }
      return subscription
    })
  const receptionistReviews: Readonly<Record<string, SetupReceptionistReviewInput | null>> = state === "approval"
    ? { "VC-26-W6WUPJ": { state: "approval_requested" } }
    : state === "connection"
      ? { "VC-26-W6WUPJ": { state: "accepted" } }
      : {}
  const plans: Readonly<Record<string, { tier: "Basic" } | null>> = state === "empty"
    ? {}
    : { "VC-26-W6WUPJ": { tier: "Basic" } }
  return (
    <HandoverView
      subscriptions={subscriptions}
      confirmations={confirmationFor(reviewState || confirmedState || state === "assistance" || state === "submitted" || state === "suspended" || state === "arranged" || state === "consulted" ? "paid" : state)}
      plans={plans}
      questionnaires={questionnaireFor(reviewState || confirmedState ? "submitted" : state)}
      preferenceReviews={
        reviewState || confirmedState
          ? { "VC-26-W6WUPJ": { customerState: confirmedState ? "preparing_receptionist" : "confirmed", reviewVersion: 1 } }
          : {}
      }
      receptionistReviews={receptionistReviews}
      connectionReleased={state === "connection" && params.released === "1" ? { "VC-26-W6WUPJ": true } : {}}
      testSummaryReferences={state === "connection" ? ["VC-26-W6WUPJ"] : []}
      assistanceEvidence={reviewState || confirmedState ? {
        "VC-26-W6WUPJ": {
          assistance: null,
          consultation: {
            status: "completed",
            arrangedAt: "2026-12-05T10:30:00.000Z",
            arrangedTimezone: "Europe/London",
            contactMethod: "video",
            meetingDetails: null,
            customerNotes: null,
            completedAt: "2026-12-05T11:15:00.000Z",
          },
        },
      } : assistanceEvidenceFor(state)}
      contacts={{
        "VC-26-W6WUPJ": {
          contactName: "Alex Customer",
          contactEmail: "alex@example.com",
          contactPhone: "+447700900123",
          timezoneHint: "Europe/London",
        },
      }}
    />
  )
}
