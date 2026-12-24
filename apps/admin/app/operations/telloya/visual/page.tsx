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
    reference: "VC-26-HND2AB",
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
  note: "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt. It does not mean the provider sent nothing.",
  counts: {
    receipts: 4,
    accepted: 3,
    conflicts: 1,
    diagnostics: 1,
    admissionsWithoutRecordedLifecycle: 1,
  },
  calls: [
    {
      kind: "call",
      callRef: "call_visual_recorded",
      admissionId: "11111111-1111-4111-8111-111111111111",
      environment: "dev",
      businessLabel: "Harbour Bakery",
      locationLabel: "High Street",
      receipts: [
        { event: "call_started", status: "accepted" },
        { event: "call_ended", status: "accepted" },
        { event: "call_analyzed", status: "accepted" },
      ],
      diagnosticReasons: [],
      lastObservedAt: "2026-12-10T09:14:00.000Z",
      durationSeconds: 94,
      summaryStored: true,
      summaryOnCall: true,
      scope: "controlled_telephone_test",
      noticeStatus: "draft",
      lifecycle: "Controlled test processed",
    },
    {
      kind: "call",
      callRef: "call_visual_internal_qa",
      admissionId: null,
      environment: "dev",
      businessLabel: "Willowbrook Plumbing",
      locationLabel: "Workshop",
      receipts: [
        { event: "call_ended", status: "accepted" },
        { event: "call_analyzed", status: "accepted" },
      ],
      diagnosticReasons: [],
      lastObservedAt: "2026-12-10T09:20:00.000Z",
      durationSeconds: 48,
      summaryStored: false,
      summaryOnCall: true,
      scope: "admin_web_qa",
      noticeStatus: "skipped_test",
      lifecycle: "Internal QA complete",
    },
    {
      kind: "call",
      callRef: "call_visual_ended",
      admissionId: null,
      environment: "dev",
      businessLabel: "Harbour Bakery",
      locationLabel: "High Street",
      receipts: [{ event: "call_ended", status: "accepted" }],
      diagnosticReasons: [],
      lastObservedAt: "2026-12-10T08:40:00.000Z",
      durationSeconds: 30,
      summaryStored: false,
      summaryOnCall: false,
      scope: "controlled_telephone_test",
      noticeStatus: null,
      lifecycle: "Awaiting analysis",
    },
    {
      kind: "admission",
      callRef: null,
      admissionId: "22222222-2222-4222-8222-222222222222",
      environment: "dev",
      businessLabel: "Harbour Bakery",
      locationLabel: "High Street",
      receipts: [],
      diagnosticReasons: ["admitted"],
      lastObservedAt: "2026-12-10T08:02:00.000Z",
      durationSeconds: null,
      summaryStored: false,
      summaryOnCall: false,
      scope: null,
      noticeStatus: null,
      lifecycle: "Observed admission",
    },
  ],
}

export default function TelloyaOperationsVisualPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return <section className="page">
    <Link className="back-link" href="/commercial/setup">Back to paid setup</Link>
    <PageHeader
      title="Telloya operations"
      description="Operational customer-phone status for allocated Telloya numbers. Controlled tests are counted separately in Voice integration health. Caller names, transcripts and recordings are not shown. Live admission and activation stay closed."
    />
    <TelloyaOperationsView items={fixture} />
    <VoiceIntegrationHealth health={health} />
  </section>
}
