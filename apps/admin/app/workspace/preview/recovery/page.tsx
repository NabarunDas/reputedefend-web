import Link from "next/link"
import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic ProfileRelaunch" }

export default function SyntheticRecovery() {
  return <section className="page">
    <PageHeader title="ProfileRelaunch" description="Guided and Managed recovery." actions={<Link className="button-link" href="/workspace/preview/recovery/case">Open case</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <div className="kpi-card"><span className="kpi-label">Need ProfileRelaunch</span><strong className="kpi-value">4</strong><span className="kpi-hint">Synthetic ranking</span></div>
      <div className="kpi-card"><span className="kpi-label">Blocked</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic ranking</span></div>
      <div className="kpi-card"><span className="kpi-label">Waiting</span><strong className="kpi-value">2</strong><span className="kpi-hint">Synthetic ranking</span></div>
      <div className="kpi-card"><span className="kpi-label">Coming up</span><strong className="kpi-value">1</strong><span className="kpi-hint">Synthetic follow-up</span></div>
    </div>
    <section className="panel">
      <h2>Needs your attention</h2>
      <ul className="attention-list">
        <li>
          <div>
            <Link href="/workspace/preview/recovery/case">City Dental</Link>
            <p>Review the uploaded evidence</p>
          </div>
          <span className="muted">PR-2044 · Cheltenham</span>
        </li>
      </ul>
    </section>
  </section>
}
