import { CaseSummary } from "./case-summary"
import { PageHeading, welcomeHeading } from "@/components/portal-ui"
import {
  dashboardHistoryCounts,
  emptyAmountDueToday,
  featuredCaseReference,
  presentCase,
  presentDashboardHero,
  unknownAmountDueToday,
  type AmountDueToday,
  type DashboardHero,
  type PresentedCase,
} from "@/lib/portal/cases/model"
import type { CustomerDashboard } from "@/lib/portal/cases/parse"
import { brandSiteUrl } from "../../../../lib/brand"

function isPrevious(item: PresentedCase) {
  return item.state === "COMPLETE" || item.state === "CANCELLED"
}

function CaseList({ items }: { items: PresentedCase[] }) {
  return (
    <ul className="case-list">
      {items.map(item => (
        <li key={item.reference}>
          <CaseSummary item={item} titleLevel={3} />
        </li>
      ))}
    </ul>
  )
}

export function PortalUnavailable() {
  return (
    <div className="portal-dashboard state-panel">
      <h1>We couldn&apos;t load your customer space</h1>
      <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
    </div>
  )
}

function RecoveryBanner({ hero }: { hero: DashboardHero }) {
  const featured = featuredCaseReference(hero.href)
  const showAction = Boolean(hero.href && hero.actionLabel && (hero.kind === "action" || hero.kind === "pack"))
  return (
    <section className="recovery-home-banner" aria-labelledby="recovery-hero-heading">
      <p className="telloya-home-kicker">{hero.eyebrow}</p>
      {hero.businessName ? <h2 id="recovery-hero-heading">{hero.businessName}</h2> : <h2 id="recovery-hero-heading">{hero.title}</h2>}
      {hero.businessName ? <p className="telloya-home-status">{hero.title}</p> : null}
      <p>{hero.body}</p>
      {showAction ? (
        <p className="attention-action">
          <a className="ty-primary" href={hero.href!}>{hero.actionLabel}</a>
        </p>
      ) : null}
      {featured && !showAction ? (
        <p className="sr-only"><a href={hero.href ?? `/portal/cases/${featured}`}>Open case {featured}</a></p>
      ) : null}
    </section>
  )
}

function ActiveCaseCard({ item, hero }: { item: PresentedCase; hero: DashboardHero | null }) {
  const same = Boolean(hero && featuredCaseReference(hero.href) === item.reference)
  return (
    <article className="recovery-active-case">
      <div className="recovery-active-case-head">
        <h3>Your active case</h3>
        {same && hero?.badge ? <p className="ty-pill">{hero.badge}</p> : <p className="ty-pill">{item.statusLabel}</p>}
      </div>
      <p className="case-ref">{item.reference}{item.serviceLabel ? ` · ${item.serviceLabel}` : ""}</p>
      <p>{same && hero?.statusLine ? hero.statusLine : item.statusLabel}</p>
      <p><a href={`/portal/cases/${item.reference}`}>View case {item.reference}</a></p>
    </article>
  )
}

function countLabel(value: number | string) {
  return value
}

export function PortalHome({
  dashboard,
  accountName = null,
  context,
  publishedPackRefs = [],
  amountDue,
}: {
  dashboard: CustomerDashboard
  accountName?: string | null
  context?: string
  publishedPackRefs?: readonly string[]
  amountDue?: AmountDueToday | null
}) {
  const packRefs = new Set(publishedPackRefs)
  const attention = dashboard.attentionCases.map(presentCase)
  const attentionRefs = new Set(attention.map(item => item.reference))
  const recent = dashboard.recentCases.map(presentCase).filter(item => !attentionRefs.has(item.reference))
  const activeRecent = recent.filter(item => !isPrevious(item))
  const previousRecent = recent.filter(isPrevious)
  const { activeCases, attentionCases, previousCases } = dashboard.summary
  const hasCases = activeCases + previousCases > 0
  const history = dashboardHistoryCounts(
    [...dashboard.attentionCases, ...dashboard.recentCases],
    previousCases,
  )
  const hero = presentDashboardHero({
    attention: dashboard.attentionCases,
    recent: [...dashboard.attentionCases, ...dashboard.recentCases],
    publishedPackRefs: packRefs,
  })
  const listed = [...attention, ...activeRecent, ...previousRecent]
  const uniqueCases = listed.filter((item, index) => listed.findIndex(entry => entry.reference === item.reference) === index)
  const due = amountDue ?? (hasCases ? unknownAmountDueToday() : emptyAmountDueToday())
  const completedCount = previousCases === 0 ? "0" : history.complete ? String(history.completed) : "—"
  const cancelledCount = previousCases === 0 ? "0" : history.complete ? String(history.cancelled) : "—"
  const featuredRef = featuredCaseReference(hero?.href)
  const featured = (featuredRef ? uniqueCases.find(item => item.reference === featuredRef) : null)
    ?? uniqueCases.find(item => item.state !== "COMPLETE" && item.state !== "CANCELLED")
    ?? uniqueCases[0]
    ?? null
  return (
    <div className="portal-dashboard recovery-home telloya-home">
      <PageHeading
        context={context ?? "Recovery & Review Support"}
        title={welcomeHeading(accountName)}
        lede="Your ProfileRelaunch dashboard"
      />

      <div className="portal-main">
        {hero ? <RecoveryBanner hero={hero} /> : (
          <section className="calm-surface" aria-labelledby="no-active-heading">
            <h2 id="no-active-heading">No active cases</h2>
            <p>When you start a ProfileRelaunch case, it will appear here.</p>
            <p><a href={`${brandSiteUrl}/get-help`}>Tell us about your business</a></p>
          </section>
        )}

        <h2 className="telloya-glance">At a glance</h2>
        <dl className="telloya-metric-grid recovery-glance-grid" aria-label="Case summary">
          <div className="telloya-metric">
            <dt>Active cases</dt>
            <dd>{countLabel(activeCases)}</dd>
          </div>
          <div className="telloya-metric">
            <dt>Action required</dt>
            <dd>{countLabel(attentionCases)}</dd>
          </div>
          <div className="telloya-metric">
            <dt>Amount due today</dt>
            <dd className={due.due ? undefined : "recovery-amount-zero"}>{due.amount}</dd>
          </div>
          <div className="telloya-metric">
            <dt>Completed cases</dt>
            <dd>{completedCount}</dd>
          </div>
        </dl>

        {featured && featured.state !== "COMPLETE" && featured.state !== "CANCELLED" ? (
          <ActiveCaseCard item={featured} hero={hero} />
        ) : null}

        {uniqueCases.length > 0 ? (
          <section className="portal-cases-section" aria-labelledby="your-cases-heading">
            <h2 id="your-cases-heading">Your cases</h2>
            <CaseList items={uniqueCases} />
            {previousCases > 0 ? (
              <p className="case-history-note">
                Case history includes {completedCount === "—" ? "completed" : `${completedCount} completed`}
                {cancelledCount !== "0" ? ` and ${cancelledCount} cancelled` : ""} cases
                {history.complete ? "" : " among previous work"}.
              </p>
            ) : null}
            {hasCases ? (
              <p className="case-more">
                {attentionCases > attention.length ? <a href="/portal/cases?view=active">View all active cases</a> : null}
                {attentionCases > attention.length ? " · " : null}
                <a href="/portal/cases?view=all">View all cases</a>
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  )
}
