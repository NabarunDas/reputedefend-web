import Link from "next/link"
import { loadGuard } from "@/lib/guard/queries"
import { PageHeader } from "../ui"
import { GuardHashRedirect } from "./hash-redirect"

export const metadata = { title: "Guard" }

export default async function GuardPage() {
  const guard = await loadGuard()
  const subscriptions = guard.subscriptions || []
  return <section className="page">
    <GuardHashRedirect />
    <PageHeader title="Guard" description="Monitoring intake, onboarding and protected locations. A monitoring request is intake history only. Live monitoring, Stripe, refunds, twice-daily checks and alerts remain on their existing commands. There is no Mark paid control." />
    <div className="kpi-grid">
      <Link className="kpi-card" href="/guard/enquiries"><span className="kpi-label">Monitoring requests</span><strong className="kpi-value">{guard.requests.length}</strong><span className="kpi-hint">Returned on the Guard read</span></Link>
      <Link className="kpi-card" href="/guard/businesses"><span className="kpi-label">Coverages</span><strong className="kpi-value">{guard.coverages.length}</strong><span className="kpi-hint">Returned on the Guard read</span></Link>
      <Link className="kpi-card" href="/guard/businesses"><span className="kpi-label">Subscriptions</span><strong className="kpi-value">{subscriptions.length}</strong><span className="kpi-hint">Active is not the same as paid</span></Link>
    </div>
    <nav className="section-nav" aria-label="Guard sections">
      <ul>
        <li><Link href="/guard/enquiries">Enquiries and onboarding requests</Link></li>
        <li><Link href="/guard/onboarding">Included onboarding offer</Link></li>
        <li><Link href="/guard/businesses">Protected businesses</Link></li>
        <li><Link href="/guard/checks">Checks</Link></li>
        <li><Link href="/guard/alerts">Alerts</Link></li>
      </ul>
    </nav>
  </section>
}
