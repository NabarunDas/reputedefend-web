import Link from "next/link"
import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic Relaunch Guard" }

export default function SyntheticGuard() {
  return <section className="page">
    <PageHeader title="Guard" description="Monitoring at a glance." actions={<Link className="button-link" href="/guard/checks">Checks</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <div className="kpi-card"><span className="kpi-label">Monitoring requests</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic fixture</span></div>
      <div className="kpi-card"><span className="kpi-label">Coverages</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic fixture</span></div>
      <div className="kpi-card"><span className="kpi-label">Subscriptions</span><strong className="kpi-value">1</strong><span className="kpi-hint">Pending is not active protection</span></div>
      <div className="kpi-card"><span className="kpi-label">Checks and alerts</span><strong className="kpi-value">Open</strong><span className="kpi-hint">Counts stay on the live pages</span></div>
    </div>
    <section className="panel">
      <h2>Recent requests</h2>
      <ul className="attention-list">
        <li>
          <div>
            <Link href="/guard/enquiries">Westside Dental</Link>
            <p>REQUESTED · 1 identified · 9 still required</p>
          </div>
          <span className="muted">High Street</span>
        </li>
      </ul>
    </section>
    <section className="panel">
      <h2>Protected locations</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic coverages" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Business</th><th scope="col">Location</th><th scope="col">Coverage</th><th scope="col">Billing</th></tr></thead>
          <tbody>
            <tr>
              <td>Westside Dental</td>
              <td>High Street</td>
              <td><Badge tone="warning">Awaiting payment</Badge></td>
              <td><Badge tone="warning">Pending, not active</Badge></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
}
