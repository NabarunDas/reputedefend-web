import { CaseSummary } from "./case-summary"
import { PageHeading, welcomeHeading } from "@/components/portal-ui"
import { presentCase, presentDashboardHero, type PresentedCase } from "@/lib/portal/cases/model"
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

export function PortalHome({ dashboard, accountName = null, context }: { dashboard: CustomerDashboard; accountName?: string | null; context?: string }) {
  const attention = dashboard.attentionCases.map(presentCase)
  const attentionRefs = new Set(attention.map(item => item.reference))
  const recent = dashboard.recentCases.map(presentCase).filter(item => !attentionRefs.has(item.reference))
  const activeRecent = recent.filter(item => !isPrevious(item))
  const previousRecent = recent.filter(isPrevious)
  const { activeCases, attentionCases, previousCases } = dashboard.summary
  const hasCases = activeCases + previousCases > 0
  const hero = presentDashboardHero({
    attention: dashboard.attentionCases,
    recent: [...dashboard.attentionCases, ...dashboard.recentCases],
  })
  const listed = [...attention, ...activeRecent, ...previousRecent]
  const uniqueListed = listed.filter((item, index) => listed.findIndex(entry => entry.reference === item.reference) === index)
  return (
    <div className="portal-dashboard recovery-home">
      <PageHeading
        context={context ?? "Recovery & Review Support"}
        title={welcomeHeading(accountName)}
        lede="Your ProfileRelaunch dashboard"
      />

      <div className="portal-main">
        <section className="recovery-glance" aria-label="Case summary">
          <dl className="portal-summary recovery-glance-grid">
            <div>
              <dt>Active cases</dt>
              <dd>{activeCases}</dd>
            </div>
            <div>
              <dt>Action needed</dt>
              <dd>{attentionCases}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>{previousCases}</dd>
            </div>
          </dl>
        </section>

        {hero ? (
          <section className="recovery-hero" aria-labelledby="recovery-hero-heading">
            <p className="recovery-hero-eyebrow">{hero.eyebrow}</p>
            <h2 id="recovery-hero-heading">{hero.title}</h2>
            {hero.businessName ? <p className="recovery-hero-business">{hero.businessName}</p> : null}
            <p>{hero.body}</p>
            {hero.href && hero.actionLabel ? (
              <p className="attention-action">
                <a className="portal-button" href={hero.href}>{hero.actionLabel}</a>
              </p>
            ) : null}
          </section>
        ) : (
          <section className="calm-surface" aria-labelledby="no-active-heading">
            <h2 id="no-active-heading">No active cases</h2>
            <p>When you start a ProfileRelaunch case, it will appear here.</p>
            <p><a href={`${brandSiteUrl}/get-help`}>Tell us about your business</a></p>
          </section>
        )}

        {uniqueListed.length > 0 ? (
          <section className="portal-cases-section" aria-labelledby="your-cases-heading">
            <h2 id="your-cases-heading">Your cases</h2>
            <CaseList items={uniqueListed} />
            {hasCases ? <p className="case-more"><a href={activeCases > 0 ? "/portal/cases?view=active" : "/portal/cases?view=all"}>{activeCases > 0 && attentionCases > attention.length ? "View all active cases" : "View all cases"}</a></p> : null}
          </section>
        ) : null}

        {hasCases ? (
          <nav className="recovery-shortcuts" aria-label="Case areas">
            <ul>
              <li><a href="/portal/documents">Documents</a></li>
              <li><a href="/portal/messages">Messages</a></li>
              <li><a href="/portal/payments">Payments</a></li>
              <li><a href={`${brandSiteUrl}/get-help`}>Support</a></li>
            </ul>
          </nav>
        ) : null}
      </div>
    </div>
  )
}
