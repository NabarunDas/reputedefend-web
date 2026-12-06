import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, Notice, PageHeader } from "../../ui"

export const metadata = { title: "Services" }

export default async function TelloyaServicesPage() {
  await requireStaff()
  const queueEnabled = commercialSetupQueueEnabled()
  const [queue, numbers] = await Promise.all([
    queueEnabled ? loadSetupQueue() : Promise.resolve(undefined),
    loadTelloyaOperations(),
  ])
  const subscriptions = (queue ?? []).filter(item => item.product === "Telloya")
  return <section className="page">
    <Link className="back-link" href="/telloya">Back to Telloya</Link>
    <PageHeader title="Services" description="Telloya subscriptions still in setup, and allocated numbers. An allocated number is not an active receptionist. Live, suspended and ended are not on these reads, so they are not shown." />
    <section className="panel">
      <h2>Subscriptions in setup</h2>
      {queue === undefined ? <p>The setup queue is not enabled, so no subscription was read. That is disabled, not zero.</p> : queue === null ? <Notice tone="warning">The setup queue could not be read. That is unavailable, not zero.</Notice> : subscriptions.length === 0 ? <EmptyState>No paid Telloya subscription is waiting for setup.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Telloya subscriptions in setup" tabIndex={0}>
          <table>
            <caption>One row per subscription still on the paid setup queue. Active services leave this queue and are not labelled live here.</caption>
            <thead><tr><th scope="col">Business</th><th scope="col">Locations</th><th scope="col">Reference</th><th scope="col">State this record supports</th></tr></thead>
            <tbody>{subscriptions.map(item => <tr key={item.subscriptionId ?? item.reference}>
              <td>{item.businessName}</td>
              <td>{item.locations.length ? item.locations.map(location => location.locationName).join(", ") : "No location recorded"}</td>
              <td><Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.reference}</Link></td>
              <td><Badge>{setupServiceLabel(item)}</Badge></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
    <section className="panel">
      <h2>Allocated numbers</h2>
      <p className="muted">A recorded number and an agent reference are configuration evidence. They are not proof that the receptionist is live, that calls are being answered, or that forwarding is on.</p>
      {numbers === null ? <Notice tone="warning">Allocated numbers could not be read.</Notice> : numbers.length === 0 ? <EmptyState>No allocated Telloya number is on record.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Allocated Telloya numbers" tabIndex={0}>
          <table>
            <caption>One row per allocated number. Personal call content is not included.</caption>
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Location</th>
                <th scope="col">Number</th>
                <th scope="col">Configuration</th>
                <th scope="col">Calls received</th>
                <th scope="col">Notification failures</th>
                <th scope="col">Attention</th>
              </tr>
            </thead>
            <tbody>
              {numbers.map(item => <tr key={`${item.subscriptionId}:${item.environment}:${item.e164}`}>
                <td>{item.businessName}</td>
                <td>{item.locationName}</td>
                <td>{item.e164}<br /><span className="muted">{item.environment}</span></td>
                <td>{allocatedNumberLabel(item.agentBound)}</td>
                <td>{item.callsReceived}</td>
                <td>{item.notificationsFailed}</td>
                <td>{item.attention ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="neutral">No attention flag</Badge>}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
      <p><Link href="/telloya/calls">Open call operations</Link></p>
    </section>
  </section>
}
