import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadTodayWork } from "@/lib/today/load"
import { PageHeader } from "../ui"

export const metadata = { title: "ProfileRelaunch" }

export default async function RecoveryOverviewPage() {
  await requireStaff()
  const model = await loadTodayWork()
  return <section className="page">
    <PageHeader title="ProfileRelaunch" description="Guided and Managed recovery. The next action on a case is the one the case flow already chose. Stage changes stay inside the case, behind the planning controls." />
    <div className="kpi-grid">
      <div className="kpi-card">
        <span className="kpi-label">Need ProfileRelaunch</span>
        <strong className="kpi-value">{model.caseWork.complete ? String(model.summary.needYou) : "Unavailable"}</strong>
        <span className="kpi-hint">{model.caseWork.complete ? "Open cases whose next action is ours" : "The open-case scan did not finish"}</span>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">Blocked</span>
        <strong className="kpi-value">{model.caseWork.complete ? String(model.summary.blocked) : "Unavailable"}</strong>
        <span className="kpi-hint">From the same case ranking</span>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">Waiting</span>
        <strong className="kpi-value">{model.caseWork.complete ? String(model.summary.waiting) : "Unavailable"}</strong>
        <span className="kpi-hint">Customer, Google, payment provider or another system</span>
      </div>
    </div>
    <ul className="section-links">
      <li><Link href="/enquiries">Enquiries</Link></li>
      <li><Link href="/cases">Active cases</Link></li>
      <li><Link href="/cases?filter=GUIDED">Guided</Link></li>
      <li><Link href="/cases?filter=MANAGED">Managed</Link></li>
      <li><Link href="/recovery/completed">Completed cases</Link></li>
    </ul>
    {!model.caseWork.complete ? <p className="notice">Case work cannot be prioritised from this scan. The full queue is still available.</p> : null}
  </section>
}
