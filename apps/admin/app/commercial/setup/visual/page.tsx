import { notFound } from "next/navigation"
import type { SetupCommandFlags } from "@/lib/commercial/setup-command-flags"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import {
  defaultWeeklyHours,
  suggestedQuestionnaireAnswers,
} from "@/lib/commercial/setup-questionnaire-types"
import {
  SetupAssistancePanel,
  SetupConsultationPanel,
  SetupPreferenceReviewPanel,
  SetupQuestionnairePanel,
} from "../setup-enrichment-panels"
import { SetupJourneyView } from "../setup-journey-view"

export const metadata = { title: "Setup assistance visual" }

const item: SetupQueueItem = {
  reference: "VC-26-HND2AB",
  customerName: "Alex Baker",
  businessId: "a033a000-0000-4000-8000-000000000011",
  businessName: "Harbour Bakery",
  product: "Telloya",
  plan: "Growth",
  monthlyPriceMinor: 7900,
  currency: "GBP",
  locations: [
    { locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" },
    { locationId: "a033a000-0000-4000-8000-000000000022", locationName: "Dock" },
  ],
  guardLocationCount: 0,
  guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
  operationalStatus: "setup_started",
  customerDisplay: "Setup in progress",
  message: null,
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  nextAction: "Arrange setup consultation",
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  subscriptionVersion: 4,
  customerId: "a033a000-0000-4000-8000-0000000000a1",
  onboardingRequestId: "a033a000-0000-4000-8000-000000000041",
  onboardingVersion: 2,
  setupStartedAt: "2026-11-05T09:15:00.000Z",
  preferenceProgress: null,
  configurationProgress: null,
  allocationProgress: null,
  forwardingProgress: null,
  questionnaireStatus: "draft",
  questionnaireUpdatedAt: "2026-12-01T10:00:00.000Z",
  questionnaireStep: "hours",
  questionnaireRecordVersion: 3,
  assistanceStatus: "open",
  assistanceUpdatedAt: "2026-12-01T11:00:00.000Z",
  assistanceRecordVersion: 1,
  consultationStatus: "arranged",
  consultationArrangedAt: "2026-12-10T15:00:00.000Z",
  consultationRecordVersion: 2,
  preferenceReviewStatus: "draft",
  preferenceReviewVersion: 1,
  preferenceReviewRecordVersion: 2,
  configurationReadinessStatus: null,
  setupFilter: "preferences_preparing",
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "Test call and verification", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

const visualJourneyFlags: SetupCommandFlags = {
  beginSetupEnabled: false,
  confirmPreferencesEnabled: false,
  confirmAiConfigurationEnabled: false,
  recordNumberAllocationEnabled: false,
  releaseTestNumberEnabled: false,
  recordForwardingInstructionsEnabled: false,
  initiateAgentTestCallEnabled: false,
  verifyAgentTestCallEnabled: false,
  providerLane: "dev",
}

const hawthornJourneyItem: SetupQueueItem = {
  ...item,
  reference: "VC-27-J6X4VW",
  businessName: "Hawthorn Electrical",
  locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" }],
  operationalStatus: "not_started",
  nextAction: "Begin setup",
  customerDisplay: "Payment verified",
  questionnaireStatus: null,
  questionnaireUpdatedAt: null,
  questionnaireStep: null,
  questionnaireRecordVersion: null,
  assistanceStatus: null,
  assistanceUpdatedAt: null,
  assistanceRecordVersion: null,
  consultationStatus: null,
  consultationArrangedAt: null,
  consultationRecordVersion: null,
  preferenceProgress: {
    confirmedCount: 0,
    locationCount: 1,
    locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street", confirmed: false, version: 0 }],
  },
  preferenceReviewStatus: "draft",
  setupFilter: null,
  checklist: [
    { key: "payment", label: "Payment", state: "planned" },
    { key: "preferences", label: "Preferences", state: "planned" },
    { key: "agent", label: "Agent", state: "planned" },
    { key: "number", label: "Number", state: "planned" },
    { key: "test", label: "Test", state: "planned" },
    { key: "activation", label: "Activation", state: "planned" },
  ],
}

export default async function SetupAssistanceVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ surface?: string; stage?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  if (params.surface === "journey") {
    const requestedStage = params.stage === "payment" ? "payment" : "preferences"
    return (
      <main className="record-form">
        <p>Synthetic preview. This is not a customer record.</p>
        <SetupJourneyView item={hawthornJourneyItem} requestedStage={requestedStage} flags={visualJourneyFlags} />
      </main>
    )
  }
  const prepopulate = {
    tradingName: "Harbour Bakery",
    contactName: "Alex Baker",
    contactEmail: "alex@example.com",
    contactPhone: "020 7946 0958",
    locations: item.locations,
    timezoneHint: "Europe/London",
  }
  const baseline = suggestedQuestionnaireAnswers(prepopulate)
  const answers = {
    ...baseline,
    business: {
      ...baseline.business,
      description: "Neighbourhood bakery for bread, cakes, and coffee.",
      servicesProvided: "Fresh bread, celebration cakes, and coffee.",
      areasCovered: "Harbour and the surrounding streets.",
      faqs: [{ question: "Do you take cake orders?", answer: "Yes — we take celebration cake orders with two days’ notice." }],
    },
    hours: {
      ...baseline.hours,
      openingHours: defaultWeeklyHours(),
      timezone: "Europe/London",
      holidayNotes: "Closed on bank holidays.",
      exceptionalHours: "Open 10:00–14:00 on 24 December.",
    },
    receptionist: {
      ...baseline.receptionist,
      personality: "friendly" as const,
      accent: null,
    },
    calls: {
      ...baseline.calls,
      newEnquiries: "capture_details_and_message",
      specialInstructions: "Note any allergen requirements.",
    },
  }

  return (
    <main className="record-form">
      <h1>Admin setup assistance visual</h1>
      <p>Operational Admin questionnaire, assistance details, and consultation controls. Not customer-facing.</p>
      <SetupAssistancePanel
        item={item}
        persistMode="local"
        fixture={{
          subscriptionId: item.subscriptionId!,
          customerId: item.customerId!,
          businessId: item.businessId,
          onboardingRequestId: item.onboardingRequestId!,
          status: "open",
          recordVersion: 1,
          contactMethod: "telephone",
          preferredDays: ["tue", "wed", "thu"],
          preferredTimeWindow: "09:00-12:00",
          timezone: "Europe/London",
          notes: "Please call after the morning bake.",
          contactName: "Alex Baker",
          contactEmail: "alex@example.com",
          contactPhone: "020 7946 0958",
          questionnaireStep: "hours",
          createdAt: "2026-12-01T11:00:00.000Z",
          updatedAt: "2026-12-01T11:00:00.000Z",
        }}
      />
      <SetupConsultationPanel
        item={item}
        persistMode="local"
        fixture={{
          subscriptionId: item.subscriptionId!,
          customerId: item.customerId!,
          businessId: item.businessId,
          onboardingRequestId: item.onboardingRequestId!,
          status: "arranged",
          recordVersion: 2,
          arrangedAt: "2026-12-10T15:00:00.000Z",
          arrangedTimezone: "Europe/London",
          contactMethod: "telephone",
          meetingDetails: "Call the bakery landline.",
          customerNotes: "Prefer after 3pm.",
          internalNotes: "Customer wants to finish hours on the call.",
          outstandingInformation: null,
          agreedNextActions: null,
          reviewedQuestionnaireVersion: null,
          completedAt: null,
          cancelledAt: null,
          cancelReason: null,
          updatedAt: "2026-12-02T09:00:00.000Z",
          events: [
            {
              operation: "arrange",
              fromVersion: 1,
              toVersion: 2,
              beforeStatus: "to_arrange",
              afterStatus: "arranged",
              createdAt: "2026-12-02T09:00:00.000Z",
            },
          ],
        }}
      />
      <SetupPreferenceReviewPanel
        item={{ ...item, consultationStatus: "completed" }}
        persistMode="local"
        fixture={{
          status: "ready",
          subscriptionId: item.subscriptionId!,
          reference: item.reference,
          consultationStatus: "completed",
          consultationRecordVersion: 2,
          reviewedQuestionnaireVersion: 3,
          outstandingInformation: "Confirm bank-holiday cover for the dock.",
          agreedNextActions: "Publish for customer review after hours are confirmed.",
          questionnaireRecordVersion: 3,
          questionnaireStatus: "submitted",
          currentQuestionnaireAnswers: answers,
          currentQuestionnaireUncertainty: { "receptionist.accent": true },
          currentLocationOverrides: [],
          review: {
            id: "a033a000-0000-4000-8000-000000000099",
            reviewVersion: 1,
            recordVersion: 2,
            status: "draft",
            questionnaireRecordVersion: 3,
            consultationRecordVersion: 2,
            reviewedQuestionnaireVersion: 3,
            answers,
            uncertainty: { "receptionist.accent": true },
            locationOverrides: [],
            completeness: {
              blocking: [],
              incomplete: [{ path: "receptionist.accent", label: "Preferred accent", reason: "uncertain" }],
              optional: [{ path: "business.website", label: "Website", reason: "optional_empty" }],
              publishable: true,
            },
            outstandingInformation: "Confirm bank-holiday cover for the dock.",
            agreedNextActions: "Publish for customer review after hours are confirmed.",
            publishedAt: null,
            confirmedAt: null,
            updatedAt: "2026-12-04T10:00:00.000Z",
          },
          versions: [{
            reviewVersion: 1,
            recordVersion: 2,
            status: "draft",
            publishedAt: null,
            confirmedAt: null,
            supersededByReviewVersion: null,
          }],
          changeRequests: [{
            id: "a033a000-0000-4000-8000-00000000009a",
            reviewVersion: 1,
            notes: "Please use a calmer greeting on the dock line.",
            status: "open",
            createdAt: "2026-12-04T11:00:00.000Z",
            addressedAt: null,
            addressedByReviewVersion: null,
          }],
          configurationReadiness: null,
        }}
      />
      <SetupQuestionnairePanel
        item={item}
        persistMode="local"
        fixture={{
          subscriptionId: item.subscriptionId!,
          reference: item.reference,
          customerId: item.customerId!,
          businessId: item.businessId,
          onboardingRequestId: item.onboardingRequestId,
          selectedLocations: item.locations,
          draft: {
            status: "draft",
            schemaVersion: 1,
            recordVersion: 3,
            currentStep: "hours",
            answers,
            uncertainty: { "receptionist.accent": true },
            locationOverrides: [],
            submittedAt: null,
            updatedAt: "2026-12-01T10:00:00.000Z",
            actorKind: "customer",
          },
          events: [
            {
              operation: "save",
              fromVersion: 2,
              toVersion: 3,
              beforeStatus: "draft",
              afterStatus: "draft",
              currentStep: "hours",
              createdAt: "2026-12-01T10:00:00.000Z",
              actorKind: "customer",
            },
          ],
        }}
      />
    </main>
  )
}
