import Link from "next/link"
import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic Relaunch Guard" }

export default function SyntheticGuard() {
  return <section className="page">
    <PageHeader title="Guard" description="Monitoring at a glance." actions={<Link className="button-link" href="/guard/checks">Checks</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <Link className="kpi-card" href="#checks"><span className="kpi-label">Monitoring checks due</span><strong className="kpi-value">Queue</strong><span className="kpi-hint">Opens the checks list. Due counts are listed there. This overview does not invent a total.</span></Link>
      <Link className="kpi-card" href="#alerts"><span className="kpi-label">Open alerts</span><strong className="kpi-value">Queue</strong><span className="kpi-hint">Opens the alert list. Counts are listed there. This overview does not invent a total.</span></Link>
      <Link className="kpi-card" href="#onboarding"><span className="kpi-label">Onboarding requiring attention</span><strong className="kpi-value">1</strong><span className="kpi-hint">Opens the monitoring request</span></Link>
      <Link className="kpi-card" href="#coverage"><span className="kpi-label">Coverage exceptions</span><strong className="kpi-value">1</strong><span className="kpi-hint">Pending billing is not active protection</span></Link>
    </div>
    <section className="panel" id="checks">
      <h2>Monitoring checks due</h2>
      <p><Link href="#checks">Morning check · Westside Dental · High Street</Link></p>
    </section>
    <section className="panel" id="alerts">
      <h2>Open alerts</h2>
      <p><Link href="#alerts">Listing changed · Westside Dental · High Street</Link></p>
    </section>
    <section className="panel" id="onboarding">
      <h2>Onboarding requiring attention</h2>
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
    <section className="panel" id="coverage">
      <h2>Coverage exceptions</h2>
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
