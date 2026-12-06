import Link from "next/link"
import { SetupJourneyView } from "../../../commercial/setup/setup-journey-view"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Badge, EmptyState, Notice } from "../../../ui"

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

const awaiting = setupServiceLabel({ operationalStatus: "not_started", checklist: item.checklist })
const configured = setupServiceLabel({
  operationalStatus: "setup_started",
  checklist: [
    { key: "agent", state: "complete" },
    { key: "test", state: "complete" },
  ],
})

export default function SyntheticTelloya() {
  return <section className="page">
    <Link className="back-link" href="/workspace/preview">Back to the synthetic overview</Link>
    <p>The setup screen used after payment. Gloucester is confirmed and Cheltenham is not. This fixture does not submit a command, place a call, or activate a receptionist.</p>
    <Notice tone="blocked">Confirming preferences is not enabled in this preview. The current step is still the recorded command, Confirm business preferences.</Notice>
    <SetupJourneyView item={item} requestedStage={null} flags={flags} />
    <section className="panel">
      <h2>Sales pipeline</h2>
      <p className="muted">Synthetic Telloya-channel rows. These are not a sales total, and the business name is not what makes them Telloya.</p>
      <div className="table-scroll" role="region" aria-label="Synthetic opportunities" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Commercial stage</th><th scope="col">Next action</th><th scope="col">Outstanding</th></tr></thead>
          <tbody>
            <tr><td>ABC Plumbing</td><td>TY-1042</td><td>Demo</td><td>Mark the demonstration completed only after it has actually finished.</td><td>Pre-sale demonstration</td></tr>
            <tr><td>Unnamed enquiry</td><td>TY-1048</td><td><Badge tone="warning">Product not recorded</Badge></td><td>No explicit product was stored.</td><td>Product field</td></tr>
          </tbody>
        </table>
      </div>
      <EmptyState>No Complete enquiry is in this fixture.</EmptyState>
    </section>
    <section className="panel">
      <h2>Services</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic service states" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Business</th><th scope="col">State this record supports</th><th scope="col">Number</th></tr></thead>
          <tbody>
            <tr><td>ABC Plumbing</td><td><Badge>{awaiting}</Badge></td><td>No number recorded</td></tr>
            <tr><td>Harbour Bakery</td><td><Badge>{configured}</Badge></td><td>{allocatedNumberLabel(true)}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="muted">Live, suspended and ended are not on this fixture. A recorded number is not a live receptionist.</p>
    </section>
  </section>
}
