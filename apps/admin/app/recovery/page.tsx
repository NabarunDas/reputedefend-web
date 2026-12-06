import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadTodayWork } from "@/lib/today/load"
import { EmptyState, PageHeader } from "../ui"

export const metadata = { title: "ProfileRelaunch" }

export default async function RecoveryOverviewPage() {
  await requireStaff()
  const model = await loadTodayWork()
  const ranking = model.caseWork.complete
  return <section className="page">
    <PageHeader title="ProfileRelaunch" description="Guided and Managed recovery." actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>} />
    <div className="kpi-grid dashboard-kpis">
      <Kpi label="Need ProfileRelaunch" value={ranking ? String(model.summary.needYou) : "Unavailable"} hint={ranking ? "Open cases whose next action is ours" : "The open-case scan did not finish"} href="/work?view=action" />
      <Kpi label="Blocked" value={ranking ? String(model.summary.blocked) : "Unavailable"} hint="From the same case ranking" href="/work?view=blocked" />
      <Kpi label="Waiting" value={ranking ? String(model.summary.waiting) : "Unavailable"} hint="Customer, Google, payment provider or another system" href="/work?view=waiting" />
      <Kpi label="Coming up" value={String(model.upcoming.length)} hint="Dated follow-ups already on the work list" href="/work?view=action" />
    </div>
    {!ranking ? <p className="notice">Case work cannot be prioritised from this scan. The full queue is still available.</p> : null}
    <section className="panel">
      <h2>Needs your attention</h2>
      {model.caseWork.doNext.length === 0 ? <EmptyState>{ranking ? "No open case is waiting on ProfileRelaunch." : "The ranking is unavailable, so this list is not treated as clear."}</EmptyState> : (
        <ul className="attention-list">
          {model.caseWork.doNext.slice(0, 8).map(item => <li key={item.row.id}>
            <div>
              <Link href={`/cases/${item.row.id}`}>{item.row.business || item.row.reference}</Link>
              <p>{item.action.label}</p>
            </div>
            <span className="muted">{item.row.reference}</span>
          </li>)}
        </ul>
      )}
      <p className="panel-links">
        <Link href="/enquiries">Enquiries</Link>
        {" · "}
        <Link href="/cases">Active cases</Link>
        {" · "}
        <Link href="/recovery/completed">Completed cases</Link>
      </p>
    </section>
  </section>
}

function Kpi({ label, value, hint, href }: { label: string; value: string; hint: string; href: string }) {
  return <Link className="kpi-card" href={href}>
    <span className="kpi-label">{label}</span>
    <strong className="kpi-value">{value}</strong>
    <span className="kpi-hint">{hint}</span>
  </Link>
}
