import Link from "next/link"
import { SetupJourneyView } from "../../../../commercial/setup/setup-journey-view"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Notice } from "../../../../ui"

export const metadata = { title: "Synthetic Telloya setup" }

const flags = {
  beginSetupEnabled: false,
  confirmPreferencesEnabled: false,
  confirmAiConfigurationEnabled: false,
  recordNumberAllocationEnabled: false,
  recordForwardingInstructionsEnabled: false,
  initiateAgentTestCallEnabled: false,
  verifyAgentTestCallEnabled: false,
  providerLane: null,
}

const item: SetupQueueItem = {
  reference: "VC-26-W6WUPJ",
  customerName: "James Carter",
  businessId: "a033a000-0000-4000-8000-000000000011",
  businessName: "ABC Plumbing",
  product: "Telloya",
  plan: "Growth",
  monthlyPriceMinor: 7900,
  currency: "GBP",
  locations: [
    { locationId: "a033a000-0000-4000-8000-000000000021", locationName: "Gloucester" },
    { locationId: "a033a000-0000-4000-8000-000000000022", locationName: "Cheltenham" },
  ],
  guardLocationCount: 0,
  guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  operationalStatus: "setup_started",
  customerDisplay: "Setup in progress",
  message: null,
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  nextAction: "Confirm business preferences",
  checklist: [
    { key: "payment", label: "Payment", state: "complete" },
    { key: "preferences", label: "Preferences", state: "planned" },
    { key: "agent", label: "Agent", state: "planned" },
    { key: "number", label: "Number", state: "planned" },
    { key: "test", label: "Test", state: "planned" },
    { key: "activation", label: "Activation", state: "planned" },
  ],
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  subscriptionVersion: 1,
  customerId: "a033a000-0000-4000-8000-000000000041",
  onboardingRequestId: null,
  onboardingVersion: null,
  setupStartedAt: "2026-11-04T12:10:00.000Z",
  preferenceProgress: {
    confirmedCount: 1,
    locationCount: 2,
    locations: [
      { locationId: "a033a000-0000-4000-8000-000000000021", locationName: "Gloucester", confirmed: true, version: 1 },
      { locationId: "a033a000-0000-4000-8000-000000000022", locationName: "Cheltenham", confirmed: false, version: 1 },
    ],
  },
  configurationProgress: null,
  allocationProgress: null,
  forwardingProgress: null,
  questionnaireStatus: "submitted",
  questionnaireUpdatedAt: "2026-11-05T09:00:00.000Z",
  questionnaireStep: "complete",
  questionnaireRecordVersion: 1,
  assistanceStatus: null,
  assistanceUpdatedAt: null,
  assistanceRecordVersion: null,
  consultationStatus: "arranged",
  consultationArrangedAt: "2026-11-06T10:00:00.000Z",
  consultationRecordVersion: 1,
  preferenceReviewStatus: "confirmed",
  preferenceReviewVersion: 2,
  preferenceReviewRecordVersion: 2,
  configurationReadinessStatus: null,
  setupFilter: null,
}

export default function SyntheticTelloyaSetup() {
  return <section className="page">
    <Link className="back-link" href="/workspace/preview/telloya">Back to Telloya overview</Link>
    <p>Gloucester is confirmed and Cheltenham is not. This fixture does not submit a command.</p>
    <Notice tone="blocked">Confirming preferences is not enabled in this preview. The current step remains Confirm business preferences.</Notice>
    <SetupJourneyView item={item} requestedStage={null} flags={flags} />
  </section>
}
