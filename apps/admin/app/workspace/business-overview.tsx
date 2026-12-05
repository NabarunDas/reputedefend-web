import Link from "next/link"
import type { TodayWorkModel } from "@/lib/today/model"

/**
 * Cross-business summary built only from the existing Today model.
 *
 * A reported zero is the dashboard's count. The snapshot does not say
 * whether a metric was absent, so this view does not relabel zero as
 * "unknown" and does not invent a comparison with last month.
 */
export function BusinessOverview({ model }: { model: TodayWorkModel }) {
  const openCases = figure(model, "open_cases")
  const enquiries = figure(model, "open_enquiries")
  const collected = figure(model, "collected_net")
  const outstanding = figure(model, "outstanding_money")
  const guardPaid = figure(model, "guard_locations_paid_active")
  const guardIncluded = figure(model, "guard_locations_included_active")
  const attention = model.caseWork.doNext.slice(0, 4)

  return <section className="workspace-overview" aria-labelledby="across-business">
    <h2 id="across-business">Across the business</h2>
    {!model.caseWork.complete && <p className="notice" role="status">Case priority is unavailable until the open-case scan finishes. Counts below are the dashboard snapshot, not a partial ranking.</p>}
    <div className="kpi-grid">
      <Kpi label="Open cases" value={openCases?.value ?? "Unavailable"} hint="Reported by today's dashboard" href={openCases?.href ?? "/reports/open_cases"} />
      <Kpi label="Open enquiries" value={enquiries?.value ?? "Unavailable"} hint="Reported by today's dashboard" href={enquiries?.href ?? "/enquiries"} />
      <Kpi label="Net collections today" value={collected?.value ?? "Unavailable"} hint="Not a monthly revenue total" href={collected?.href ?? "/reports/collected_net"} />
      <Kpi label="Outstanding money" value={outstanding?.value ?? "Unavailable"} hint="Reported by today's dashboard" href={outstanding?.href ?? "/finance"} />
    </div>
    <div className="lob-grid">
      <article className="lob-card">
        <h3>ProfileRelaunch</h3>
        <p>Recovery services, Guided and Managed.</p>
        <p className="lob-stat">{model.caseWork.complete ? `${model.summary.needYou} for ProfileRelaunch · ${model.summary.blocked} blocked · ${model.summary.waiting} waiting externally` : "Case ranking unavailable"}</p>
        <Link href="/recovery">Open ProfileRelaunch</Link>
      </article>
      <article className="lob-card">
        <h3>Relaunch Guard</h3>
        <p>Business protection and monitoring.</p>
        <p className="lob-stat">Paid active {guardPaid?.value ?? "Unavailable"} · Included active {guardIncluded?.value ?? "Unavailable"} · {model.summary.guardChecksDue} check{model.summary.guardChecksDue === 1 ? "" : "s"} due</p>
        <Link href="/guard">Open Relaunch Guard</Link>
      </article>
      <article className="lob-card">
        <h3>Telloya</h3>
        <p>AI receptionist service. Setup and call operations stay in that workspace. This overview does not invent a Telloya revenue figure.</p>
        <p className="lob-stat">Open the Telloya workspace for the sales pipeline, customer setup and call operations.</p>
        <Link href="/telloya">Open Telloya</Link>
      </article>
    </div>
    {attention.length > 0 && <div className="overview-attention">
      <h3>Needs your attention</h3>
      <ul className="attention-list">
        {attention.map(item => <li key={item.row.id}>
          <div>
            <Link href={`/cases/${item.row.id}`}>{item.row.business}</Link>
            <p>{item.action.label}</p>
          </div>
          <span className="muted">ProfileRelaunch</span>
        </li>)}
      </ul>
      <p><Link href="/work">Open the work queue</Link></p>
    </div>}
    <p className="muted workspace-note">A zero above is the figure the dashboard reported. It is not labelled as a comparison with last month, and it is not proof that an unreported metric was measured.</p>
  </section>
}

function figure(model: TodayWorkModel, key: string) {
  return model.management.find(entry => entry.key === key)
}

function Kpi({ label, value, hint, href }: { label: string; value: string; hint: string; href: string }) {
  return <Link className="kpi-card" href={href}>
    <span className="kpi-label">{label}</span>
    <strong className="kpi-value">{value}</strong>
    <span className="kpi-hint">{hint}</span>
  </Link>
}
