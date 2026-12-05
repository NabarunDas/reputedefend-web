import Link from "next/link"
import { notFound } from "next/navigation"
import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import { PageHeader } from "../../../ui"
import { TelloyaOperationsView } from "../telloya-operations-view"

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

export default function TelloyaOperationsVisualPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return <section className="page">
    <Link className="back-link" href="/commercial/setup">Back to paid setup</Link>
    <PageHeader
      title="Telloya operations"
      description="Service status for allocated Telloya numbers. Caller names, transcripts and recordings are not shown. Live admission and activation stay closed."
    />
    <TelloyaOperationsView items={fixture} />
  </section>
}
