import Link from "next/link"
import { PageHeader } from "../../ui"

export const metadata = { title: "Synthetic business overview" }

export default function SyntheticOverview() {
  return <section className="page">
    <PageHeader title="Business overview" description="Good morning. Saturday 5 December 2026. What needs attention across ProfileRelaunch, Relaunch Guard and Telloya." actions={<Link className="button-link" href="/workspace/preview/telloya">New enquiry</Link>} />
    <section className="workspace-overview" aria-labelledby="across-business">
      <h2 id="across-business">Across the business</h2>
      <div className="kpi-grid">
        <div className="kpi-card"><span className="kpi-label">Open cases</span><strong className="kpi-value">12</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
        <div className="kpi-card"><span className="kpi-label">Open enquiries</span><strong className="kpi-value">8</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
        <div className="kpi-card"><span className="kpi-label">Net collections today</span><strong className="kpi-value">£640.00</strong><span className="kpi-hint">Not a monthly revenue total</span></div>
        <div className="kpi-card"><span className="kpi-label">Outstanding money</span><strong className="kpi-value">£1,180.00</strong><span className="kpi-hint">Synthetic dashboard figure</span></div>
      </div>
      <div className="lob-grid">
        <article className="lob-card"><h3>ProfileRelaunch</h3><p>Recovery services, Guided and Managed.</p><p className="lob-stat">4 for ProfileRelaunch · 1 blocked · 2 waiting externally</p><Link href="/workspace/preview/recovery">Open ProfileRelaunch</Link></article>
        <article className="lob-card"><h3>Relaunch Guard</h3><p>Business protection and monitoring.</p><p className="lob-stat">Paid active 16 · Included active 2 · 1 check due</p><Link href="/workspace/preview/guard">Open Relaunch Guard</Link></article>
        <article className="lob-card"><h3>Telloya</h3><p>AI receptionist service.</p><p className="lob-stat">Open customer setup for ABC Plumbing.</p><Link href="/workspace/preview/telloya">Open Telloya</Link></article>
      </div>
      <div className="overview-attention">
        <h3>Needs your attention</h3>
        <ul className="attention-list">
          <li><div><span>ABC Plumbing</span><p>Complete Telloya receptionist setup</p></div><span className="muted">Telloya</span></li>
          <li><div><span>Westside Dental</span><p>Review monitoring alert</p></div><span className="muted">Relaunch Guard</span></li>
          <li><div><span>City Dental</span><p>Review evidence and progress the Guided case</p></div><span className="muted">ProfileRelaunch</span></li>
        </ul>
      </div>
    </section>
    <nav className="section-nav" aria-label="Synthetic workspaces">
      <ul>
        <li><Link href="/workspace/preview/recovery">ProfileRelaunch</Link></li>
        <li><Link href="/workspace/preview/guard">Relaunch Guard</Link></li>
        <li><Link href="/workspace/preview/telloya">Telloya</Link></li>
        <li><Link href="/workspace/preview/customers">Customers</Link></li>
        <li><Link href="/workspace/preview/finance">Finance</Link></li>
        <li><Link href="/workspace/preview/inbox">Inbox</Link></li>
        <li><Link href="/workspace/preview/administration">Administration</Link></li>
      </ul>
    </nav>
  </section>
}
