import Link from "next/link"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic Telloya overview" }

const awaiting = setupServiceLabel({
  operationalStatus: "setup_started",
  checklist: [
    { key: "payment", state: "complete" },
    { key: "preferences", state: "planned" },
  ],
})
const testing = setupServiceLabel({
  operationalStatus: "setup_started",
  checklist: [
    { key: "agent", state: "complete" },
    { key: "test", state: "planned" },
  ],
})

export default function SyntheticTelloyaOverview() {
  return <section className="page">
    <PageHeader
      title="Telloya overview"
      description="Your AI receptionist business at a glance."
      actions={<Link className="button-link" href="/workspace/preview/telloya/pipeline">New enquiry</Link>}
    />
    <div className="kpi-grid dashboard-kpis">
      <Link className="kpi-card" href="/workspace/preview/telloya/pipeline"><span className="kpi-label">Sales opportunities</span><strong className="kpi-value">2</strong><span className="kpi-hint">Synthetic Telloya enquiries in this fixture</span></Link>
      <Link className="kpi-card" href="/workspace/preview/telloya/setup"><span className="kpi-label">Customers in setup</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic paid subscription</span></Link>
      <Link className="kpi-card" href="/telloya/services"><span className="kpi-label">Live services</span><strong className="kpi-value">Unavailable</strong><span className="kpi-hint">This fixture has no activation record</span></Link>
      <Link className="kpi-card" href="/workspace/preview/telloya/setup"><span className="kpi-label">Needs attention</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic setup action</span></Link>
    </div>
    <div className="dashboard-split">
    <section className="panel">
      <h2>Needs your attention</h2>
      <ul className="attention-list">
        <li>
          <div>
            <Link href="/workspace/preview/telloya/setup">ABC Plumbing</Link>
            <p>Confirm business preferences</p>
          </div>
          <span className="muted">Gloucester, Cheltenham</span>
        </li>
        <li>
          <div>
            <Link href="/workspace/preview/telloya/pipeline">Oakwood Electrical</Link>
            <p>Mark the demonstration completed only after it has actually finished.</p>
          </div>
          <span className="muted">Pre-sale</span>
        </li>
      </ul>
    </section>
    <section className="panel">
      <h2>Customer services</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic customer services" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Business</th><th scope="col">Location</th><th scope="col">Status</th></tr></thead>
          <tbody>
            <tr>
              <td><Link href="/workspace/preview/telloya/setup">ABC Plumbing</Link></td>
              <td>Gloucester, Cheltenham</td>
              <td><Badge>{awaiting}</Badge></td>
            </tr>
            <tr>
              <td>City Dental</td>
              <td>Cheltenham</td>
              <td><Badge>{testing}</Badge></td>
            </tr>
            <tr>
              <td>Harbour Bakery</td>
              <td>Gloucester</td>
              <td><Badge>{allocatedNumberLabel(true)}</Badge></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    </div>
  </section>
}
