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

function RecoveryBanner({ hero, featured }: { hero: DashboardHero; featured: PresentedCase | null }) {
  const showAction = Boolean(hero.href && hero.actionLabel && (hero.kind === "action" || hero.kind === "pack"))
  const viewHref = featured ? `/portal/cases/${featured.reference}` : null
  const viewLabel = featured ? `View case ${featured.reference}` : null
  const kicker = featured?.serviceLabel ?? hero.eyebrow
  return (
    <section className="recovery-home-banner" aria-labelledby="recovery-hero-heading">
      <p className="telloya-home-kicker">{kicker}</p>
      {hero.businessName ? <h2 id="recovery-hero-heading">{hero.businessName}</h2> : <h2 id="recovery-hero-heading">{hero.title}</h2>}
      {hero.businessName ? <p className="telloya-home-status">{hero.title}</p> : null}
      {featured ? <p className="case-ref">{featured.reference}</p> : null}
      {(hero.kind === "setup" || hero.kind === "action") && hero.badge ? <p className="status-badge">{hero.badge}</p> : null}
      {featured?.attention[0]?.timing ? <p className="attention-timing">{featured.attention[0].timing}</p> : null}
      <p>{hero.body}</p>
      {showAction ? (
        <p className="attention-action">
          <a className="ty-primary" href={hero.href!}>{hero.actionLabel}</a>
        </p>
      ) : null}
      {viewHref && viewLabel ? (
        <p className={showAction ? "recovery-view-case" : "attention-action"}>
          <a className={showAction ? "portal-button" : "ty-primary"} href={viewHref}>{viewLabel}</a>
        </p>
      ) : null}
    </section>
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
  const activeUnique = uniqueCases.filter(item => !isPrevious(item))
  const hideFeaturedFromList = activeUnique.length === 1 && featured && !isPrevious(featured)
  const listItems = hideFeaturedFromList
    ? uniqueCases.filter(item => item.reference !== featured.reference)
    : uniqueCases
  return (
    <div className="portal-dashboard recovery-home telloya-home">
      <PageHeading
        context={context ?? "Recovery & Review Support"}
        title={welcomeHeading(accountName)}
        lede="Your ProfileRelaunch dashboard"
      />

      <div className="portal-main">
        {hero ? <RecoveryBanner hero={hero} featured={featured} /> : (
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

        {listItems.length > 0 ? (
          <section className="portal-cases-section" aria-labelledby="your-cases-heading">
            <h2 id="your-cases-heading">Your cases</h2>
            <CaseList items={listItems} />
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
