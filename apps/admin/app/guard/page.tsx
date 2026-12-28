import Link from "next/link"
import { loadGuard } from "@/lib/guard/queries"
import { billingStateLabel } from "@/lib/guard/model"
import { Badge, EmptyState, PageHeader } from "../ui"
import { GuardHashRedirect } from "./hash-redirect"

export const metadata = { title: "Guard" }

export default async function GuardPage() {
  const guard = await loadGuard()
  const subscriptions = guard.subscriptions || []
  const requests = guard.requests.slice(0, 8)
  const coverages = guard.coverages.slice(0, 8)
  return <section className="page">
    <GuardHashRedirect />
    <PageHeader title="Guard" description="Monitoring at a glance." actions={<Link className="button-link" href="/guard/enquiries">Review requests</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <Link className="kpi-card" href="/guard/checks"><span className="kpi-label">Monitoring checks due</span><strong className="kpi-value">Queue</strong><span className="kpi-hint">Opens the checks queue. Due counts are listed there. This overview does not invent a total.</span></Link>
      <Link className="kpi-card" href="/guard/alerts"><span className="kpi-label">Open alerts</span><strong className="kpi-value">Queue</strong><span className="kpi-hint">Opens the alert queue. Counts are listed there. This overview does not invent a total.</span></Link>
      <Link className="kpi-card" href="/guard/enquiries"><span className="kpi-label">Onboarding requiring attention</span><strong className="kpi-value">{guard.requests.length}</strong><span className="kpi-hint">Opens the monitoring requests</span></Link>
      <Link className="kpi-card" href="/guard/businesses"><span className="kpi-label">Coverage exceptions</span><strong className="kpi-value">{guard.coverages.length}</strong><span className="kpi-hint">{subscriptions.length} subscription{subscriptions.length === 1 ? "" : "s"} · pending billing is not active protection</span></Link>
    </div>
    <section className="panel">
      <h2>Recent requests</h2>
      {requests.length === 0 ? <EmptyState>No monitoring request was on this read.</EmptyState> : (
        <ul className="attention-list">
          {requests.map(request => <li key={request.id}>
            <div>
              <Link href="/guard/enquiries">{request.businessName || "Business not recorded"}</Link>
              <p>{request.status} · {request.identifiedCount} identified · {request.stillRequired} still required</p>
            </div>
            <span className="muted">{request.locationName || "Location not recorded"}</span>
          </li>)}
        </ul>
      )}
    </section>
    <section className="panel">
      <h2>Protected locations</h2>
      {coverages.length === 0 ? <EmptyState>No coverage was on this read.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Protected locations" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Business</th><th scope="col">Location</th><th scope="col">Coverage</th><th scope="col">Billing</th></tr></thead>
            <tbody>{coverages.map(coverage => <tr key={coverage.id}>
              <td><Link href="/guard/businesses">{coverage.businessName || "Business not recorded"}</Link></td>
              <td>{coverage.locationName || "Location not recorded"}</td>
              <td><Badge>{coverage.state}</Badge></td>
              <td>{billingStateLabel(coverage.billingState)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  </section>
}
