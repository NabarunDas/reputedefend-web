import Link from "next/link"
import { telloyaActiveFigure, telloyaActiveKpiLabel, telloyaAttentionFigure, telloyaSalesFigure, telloyaSetupFigure, telloyaSuspendedFigure } from "@/lib/commercial/telloya-dashboard"
import { commercialProviderLane } from "@/lib/commercial/provider-lane"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { countManagedServices } from "@/lib/commercial/managed-service-counts"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { setupActionLabel } from "@/lib/commercial/setup-journey"
import { loadManagedTelloyaServices } from "@/lib/commercial/telloya-managed-services"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { listEnquiries } from "@/lib/enquiries/queries"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, PageHeader } from "../ui"

export const metadata = { title: "Telloya" }

export default async function TelloyaOverviewPage() {
  await requireStaff()
  const queueEnabled = commercialSetupQueueEnabled()
  const [enquiries, items, operations, managed] = await Promise.all([
    listEnquiries({ state: "active", q: "", time: null, before: null, filter: "all" }),
    queueEnabled ? loadSetupQueue() : Promise.resolve(undefined),
    loadTelloyaOperations(),
    loadManagedTelloyaServices(),
  ])
  const telloyaOnPage = enquiries.slice(0, 50).filter(row => row.source === "telloya").length
  const sales = telloyaSalesFigure({ telloyaOnPage, pageFull: enquiries.length > 50 })
  const setupItems = (items ?? []).filter(item => item.product === "Telloya")
  const setup = telloyaSetupFigure({
    enabled: queueEnabled,
    unavailable: items === null,
    count: setupItems.length,
  })
  const managedCounts = managed === null
    ? { unavailable: true, active: 0, suspended: 0 }
    : { unavailable: false, ...countManagedServices(managed) }
  const providerLane = commercialProviderLane()
  const activeServices = telloyaActiveFigure({
    unavailable: managedCounts.unavailable,
    count: managedCounts.active,
    lane: providerLane,
  })
  const suspendedServices = telloyaSuspendedFigure({
    unavailable: managedCounts.unavailable,
    count: managedCounts.suspended,
  })
  const attentionRows = operations?.filter(row => row.attention) ?? []
  const attention = telloyaAttentionFigure({ unavailable: operations === null, count: attentionRows.length })
  const services = [
    ...setupItems.map(item => ({
      key: item.subscriptionId ?? item.reference,
      business: item.businessName,
      location: item.locations.map(location => location.locationName).filter(Boolean).join(", ") || "No location recorded",
      status: setupServiceLabel(item),
      href: `/telloya/setup/${encodeURIComponent(item.reference)}`,
    })),
    ...(operations ?? []).map(row => ({
      key: `${row.subscriptionId}:${row.environment}:${row.e164}`,
      business: row.businessName,
      location: row.locationName,
      status: allocatedNumberLabel(row.agentBound),
      href: "/telloya/calls",
    })),
  ]

  return <section className="page">
    <PageHeader
      title="Telloya overview"
      description="Your AI receptionist business at a glance."
      actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>}
    />
    <div className="kpi-grid dashboard-kpis">
      <Kpi label="Sales opportunities" figure={sales} href="/telloya/pipeline" />
      <Kpi label="Customers in setup" figure={setup} href="/telloya/setup" />
      <Kpi label={telloyaActiveKpiLabel(providerLane)} figure={activeServices} href="/telloya/services" />
      <Kpi label="Suspended services" figure={suspendedServices} href="/telloya/services" />
      <Kpi label="Needs attention" figure={attention} href="/telloya/calls" />
    </div>
    <section className="panel">
      <h2>Needs your attention</h2>
      {setupItems.length === 0 && attentionRows.length === 0 ? <EmptyState>
        {setup.value === "Unavailable" || attention.value === "Unavailable"
          ? "A setup or operations read is unavailable, so this list is not treated as clear."
          : "Nothing in the setup queue or the allocated-number flags needs attention."}
      </EmptyState> : <ul className="attention-list">
        {setupItems.slice(0, 6).map(item => <li key={item.subscriptionId ?? item.reference}>
          <div>
            <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
            <p>{setupActionLabel(item)}</p>
          </div>
          <span className="muted">{item.locations.map(location => location.locationName).filter(Boolean).join(", ") || "Location not recorded"}</span>
        </li>)}
        {attentionRows.slice(0, 6).map(row => <li key={`${row.subscriptionId}:${row.e164}`}>
          <div>
            <Link href="/telloya/calls">{row.businessName}</Link>
            <p>{row.notificationsFailed > 0 ? "Notification delivery failed" : "Service exception on the allocated number"}</p>
          </div>
          <span className="muted">{row.locationName}</span>
        </li>)}
      </ul>}
    </section>
    <section className="panel">
      <h2>Customer services</h2>
      {services.length === 0 ? <EmptyState>
        {operations === null && !queueEnabled
          ? "The setup queue is not enabled, and allocated numbers could not be read."
          : operations === null
            ? "Allocated numbers could not be read."
            : "No Telloya subscription in setup and no allocated number is on record."}
      </EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Customer services" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Business</th><th scope="col">Location</th><th scope="col">Status</th></tr></thead>
            <tbody>{services.map(row => <tr key={row.key}>
              <td><Link href={row.href}>{row.business}</Link></td>
              <td>{row.location}</td>
              <td><Badge>{row.status}</Badge></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  </section>
}

function Kpi({ label, figure, href }: { label: string; figure: { value: string; hint: string }; href: string }) {
  return <Link className="kpi-card" href={href}>
    <span className="kpi-label">{label}</span>
    <strong className="kpi-value">{figure.value}</strong>
    <span className="kpi-hint">{figure.hint}</span>
  </Link>
}
