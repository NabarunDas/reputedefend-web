import Link from "next/link"
import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic ProfileRelaunch" }

export default function SyntheticRecovery() {
  return <section className="page">
    <PageHeader title="ProfileRelaunch" description="Guided and Managed recovery." actions={<Link className="button-link" href="/workspace/preview/recovery/case">Open case</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <Link className="kpi-card" href="#action"><span className="kpi-label">Need ProfileRelaunch</span><strong className="kpi-value">4</strong><span className="kpi-hint">Cases requiring Admin action</span></Link>
      <Link className="kpi-card" href="#blocked"><span className="kpi-label">Blocked</span><strong className="kpi-value">1</strong><span className="kpi-hint">Opens the blocked list</span></Link>
      <Link className="kpi-card" href="#waiting"><span className="kpi-label">Waiting</span><strong className="kpi-value">2</strong><span className="kpi-hint">Customer or another party</span></Link>
      <Link className="kpi-card" href="#overdue"><span className="kpi-label">Overdue</span><strong className="kpi-value">1</strong><span className="kpi-hint">A recorded date has passed</span></Link>
    </div>
    <section className="panel" id="action">
      <h2>Cases requiring Admin action</h2>
      <p><Link href="/workspace/preview/recovery/case">PR-2044 · City Dental · Review the uploaded evidence</Link></p>
    </section>
    <section className="panel" id="blocked">
      <h2>Blocked cases</h2>
      <p><Link href="/workspace/preview/recovery/case">PR-2044 · City Dental · Evidence file blocked</Link></p>
    </section>
    <section className="panel" id="waiting">
      <h2>Waiting on a customer or another party</h2>
      <p><Link href="/workspace/preview/recovery/case">PR-2044 · City Dental · Waiting for the customer</Link></p>
    </section>
    <section className="panel" id="overdue">
      <h2>Overdue actions</h2>
      <p><Link href="/workspace/preview/recovery/case">PR-2044 · City Dental · Overdue since 1 May 2026</Link></p>
    </section>
  </section>
}
