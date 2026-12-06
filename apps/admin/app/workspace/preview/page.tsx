import Link from "next/link"
import { PageHeader } from "../../ui"

export const metadata = { title: "Synthetic business overview" }

export default function SyntheticOverview() {
  return <section className="page">
    <PageHeader title="Business overview" description="What needs attention across ProfileRelaunch, Relaunch Guard and Telloya." />
    <section className="workspace-overview" aria-labelledby="across-business">
      <h2 id="across-business">Across the business</h2>
      <div className="kpi-grid">
        <div className="kpi-card"><span className="kpi-label">Open cases</span><strong className="kpi-value">12</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
        <div className="kpi-card"><span className="kpi-label">Open enquiries</span><strong className="kpi-value">8</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
        <div className="kpi-card"><span className="kpi-label">Net collections today</span><strong className="kpi-value">£640.00</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
        <div className="kpi-card"><span className="kpi-label">Outstanding money</span><strong className="kpi-value">£1,180.00</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
      </div>
      <div className="lob-grid">
        <article className="lob-card"><h3>ProfileRelaunch</h3><p className="lob-stat">4 for ProfileRelaunch · 1 blocked · 2 waiting</p><Link href="/workspace/preview/recovery">Open ProfileRelaunch</Link></article>
        <article className="lob-card"><h3>Relaunch Guard</h3><p className="lob-stat">16 paid active · 2 included active</p><Link href="/workspace/preview/guard">Open Relaunch Guard</Link></article>
        <article className="lob-card"><h3>Telloya</h3><p className="lob-stat">1 customer in setup</p><Link href="/workspace/preview/telloya">Open Telloya</Link></article>
      </div>
      <div className="overview-attention">
        <h3>Needs your attention</h3>
        <ul className="attention-list">
          <li><div><Link href="/workspace/preview/telloya/setup">ABC Plumbing</Link><p>Confirm business preferences</p></div><span className="muted">Telloya</span></li>
          <li><div><Link href="/workspace/preview/guard">Westside Dental</Link><p>Review monitoring request</p></div><span className="muted">Relaunch Guard</span></li>
          <li><div><Link href="/workspace/preview/recovery/case">City Dental</Link><p>Review the uploaded evidence</p></div><span className="muted">ProfileRelaunch</span></li>
        </ul>
      </div>
    </section>
  </section>
}
