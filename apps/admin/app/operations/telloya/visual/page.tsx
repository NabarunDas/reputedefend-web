import Link from "next/link"
import { notFound } from "next/navigation"
import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import { PageHeader } from "../../../ui"
import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { TelloyaOperationsView } from "../telloya-operations-view"
import { VoiceIntegrationHealth } from "../voice-health"

export const metadata = { title: "Telloya operations visual" }

const fixture: TelloyaOperationRow[] = [
  {
    subscriptionId: "a033a000-0000-4000-8000-000000000031",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    environment: "dev",
    e164: "+441632960010",
    agentBound: true,
    callsReceived: 2,
    enquiriesCaptured: 1,
    lastProcessedAt: "2026-12-05T12:01:30.000Z",
    activeCalls: 0,
    awaitingAnalysis: 0,
    missingAnalysis: 1,
    providerFailures: 0,
    callsFinalised: 1,
    bindingErrors: 0,
    webhookFailures: 0,
    notificationsQueued: 0,
    notificationsAccepted: 0,
    notificationsDelivered: 0,
    notificationsFailed: 0,
    notificationsSkipped: 1,
    usageIssues: 0,
    attention: true,
  },
]

const health: VoiceHealth = {
  note: "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt. It does not mean Retell did not send the event.",
  counts: {
    receipts: 4,
    accepted: 3,
    conflicts: 1,
    diagnostics: 1,
    admissionsWithoutRecordedLifecycle: 1,
  },
  calls: [
    {
      callRef: "call_visual_recorded",
      environment: "dev",
      receipts: ["call_ended", "call_analyzed"],
      diagnosticReasons: [],
      lastObservedAt: "2026-12-10T09:14:00.000Z",
      durationSeconds: 94,
      summaryStored: true,
      scope: "controlled_test",
      noticeStatus: "draft",
      lifecycle: "processed",
    },
    {
      callRef: "call_visual_unrecorded",
      environment: "dev",
      receipts: [],
      diagnosticReasons: ["signature_rejected"],
      lastObservedAt: "2026-12-10T08:02:00.000Z",
      durationSeconds: null,
      summaryStored: false,
      scope: null,
      noticeStatus: null,
      lifecycle: "Not recorded / awaiting reconciliation",
    },
  ],
}

export default function TelloyaOperationsVisualPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return <section className="page">
    <Link className="back-link" href="/commercial/setup">Back to paid setup</Link>
    <PageHeader
      title="Telloya operations"
      description="Service status for allocated Telloya numbers. Caller names, transcripts and recordings are not shown. Live admission and activation stay closed."
    />
    <TelloyaOperationsView items={fixture} />
    <VoiceIntegrationHealth health={health} />
  </section>
}
