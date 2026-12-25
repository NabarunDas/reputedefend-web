import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { commercialProviderLane } from "@/lib/commercial/provider-lane"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { loadManagedTelloyaServices } from "@/lib/commercial/telloya-managed-services"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, Notice, PageHeader } from "../../ui"

export const metadata = { title: "Services" }

export default async function TelloyaServicesPage() {
  await requireStaff()
  const queueEnabled = commercialSetupQueueEnabled()
  const [queue, numbers, managed] = await Promise.all([
    queueEnabled ? loadSetupQueue() : Promise.resolve(undefined),
    loadTelloyaOperations(),
    loadManagedTelloyaServices(),
  ])
  const subscriptions = (queue ?? []).filter(item => item.product === "Telloya")
  return <section className="page">
    <Link className="back-link" href="/telloya">Back to Telloya</Link>
    <PageHeader title="Services" description="Subscriptions still in setup, allocated numbers, and active or suspended services that can be managed without repeating onboarding." />
    <section className="panel">
      <h2>Subscriptions in setup</h2>
      {queue === undefined ? <p>The setup queue is not enabled.</p> : queue === null ? <Notice tone="warning">The setup queue could not be read.</Notice> : subscriptions.length === 0 ? <EmptyState>No paid Telloya subscription is waiting for setup.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Telloya subscriptions in setup" tabIndex={0}>
          <table>
            <caption>Subscriptions still on the paid setup queue.</caption>
            <thead><tr><th scope="col">Business</th><th scope="col">Customer</th><th scope="col">Locations</th><th scope="col">Reference</th><th scope="col">State this record supports</th></tr></thead>
            <tbody>{subscriptions.map(item => <tr key={item.subscriptionId ?? item.reference}>
              <td>{item.businessName}</td>
              <td>{item.customerName || "Customer not recorded"}</td>
              <td>{item.locations.length ? item.locations.map(location => location.locationName).join(", ") : "No location recorded"}</td>
              <td><Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.reference}</Link></td>
              <td><Badge>{setupServiceLabel(item)}</Badge></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
    <section className="panel">
      <h2>Active and suspended services</h2>
      <p className="muted">{commercialProviderLane() === "dev"
        ? "These counts come from entitlement and service provision state. A recorded telephone number is not an active service. Active means authorised DEV testing, not production live answering."
        : "These counts come from entitlement and service provision state. A recorded telephone number is not an active service."}</p>
      {managed === null ? <Notice tone="warning">Managed services could not be read.</Notice> : managed.length === 0 ? <EmptyState>No active or suspended Telloya service is on record.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Active and suspended Telloya services" tabIndex={0}>
          <table>
            <caption>One row per subscription. Multi-location customers appear once.</caption>
            <thead><tr><th scope="col">Business</th><th scope="col">Customer</th><th scope="col">Locations</th><th scope="col">Reference</th><th scope="col">State</th></tr></thead>
            <tbody>{managed.map(item => <tr key={item.subscriptionId}>
              <td>{item.businessName}</td>
              <td>{item.customerName || "Customer not recorded"}</td>
              <td>{item.locations.length ? item.locations.map(location => location.locationName).join(", ") : `${item.locationCount} location${item.locationCount === 1 ? "" : "s"}`}</td>
              <td><Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.reference}</Link></td>
              <td><Badge tone={item.operationalStatus === "active" ? "success" : "warning"}>{setupServiceLabel({
                operationalStatus: item.operationalStatus,
                checklist: [],
              })}</Badge></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
    <section className="panel">
      <h2>Allocated numbers</h2>
      <p className="muted">A recorded number is configuration. Activation is recorded separately.</p>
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
                <td>
                  {item.reference
                    ? <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.e164}</Link>
                    : <Link href="/telloya/calls">{item.e164}</Link>}
                  <br /><span className="muted">{item.environment}</span>
                </td>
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
