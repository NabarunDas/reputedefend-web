import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { requireStaff } from "@/lib/require-staff"
import { PageHeader } from "../ui"

export const metadata = { title: "Telloya" }

export default async function TelloyaOverviewPage() {
  await requireStaff()
  const queueEnabled = commercialSetupQueueEnabled()
  const [items, operations] = await Promise.all([
    queueEnabled ? loadSetupQueue() : Promise.resolve(undefined),
    loadTelloyaOperations(),
  ])
  const setupCount = items === undefined ? null : items === null ? null : items.length
  const setupUnavailable = items === null
  const attention = operations?.filter(row => row.attention).length
  return <section className="page">
    <PageHeader title="Telloya" description="AI receptionist sales, customer setup and call operations. Retell and Twilio stay manual. This page does not create an agent, buy a number, or turn forwarding on." />
    <div className="lob-grid">
      <article className="lob-card">
        <h2>Sales pipeline</h2>
        <p>Telloya-channel enquiries only. The pre-sale demonstration is not the setup consultation.</p>
        <Link href="/telloya/pipeline">Open the pipeline</Link>
      </article>
      <article className="lob-card">
        <h2>Customer setup</h2>
        <p>{!queueEnabled ? "The setup queue is not enabled, so no subscription was read." : setupUnavailable ? "The setup queue could not be read. That is not a count of zero." : setupCount === 0 ? "No paid subscription is waiting for setup." : `${setupCount} paid subscription${setupCount === 1 ? "" : "s"} waiting for setup.`}</p>
        <Link href="/telloya/setup">Open customer setup</Link>
      </article>
      <article className="lob-card">
        <h2>Services</h2>
        <p>{operations === null ? "Allocated numbers could not be read." : operations.length === 0 ? "No allocated Telloya number is on record. An empty list is not a count of live receptionists." : `${operations.length} allocated number${operations.length === 1 ? "" : "s"}. A recorded number is not a live receptionist.`}</p>
        <Link href="/telloya/services">Open services</Link>
      </article>
      <article className="lob-card">
        <h2>Call operations</h2>
        <p>{operations === null ? "Diagnostics are unavailable." : attention === 0 ? "No allocated number is flagged for attention." : `${attention} number${attention === 1 ? "" : "s"} flagged for attention.`}</p>
        <Link href="/telloya/calls">Open call operations</Link>
      </article>
    </div>
  </section>
}
