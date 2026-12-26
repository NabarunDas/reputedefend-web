import { caseTypeLabel, customerCaseState, serviceLabel, statusLabel } from "@/lib/portal/cases/model"
import { presentDetailRows, presentGuidedSeparation, presentNextStep, presentProgress, presentTimeline, progressContext, type CaseCommerce, type PresentedProgressStep, type PresentedTimelineEntry } from "@/lib/portal/cases/workspace"
import type { CustomerCaseDetail } from "@/lib/portal/cases/parse"
import { GuidedHandoverForm, type GuidedHandoverState } from "./documents/handover-form"
import { brandSiteUrl } from "../../../../../../lib/brand"

const STATE_CLASS = {
  ACTION_NEEDED: "status-action-needed",
  RECEIVED: "status-received",
  IN_PROGRESS: "status-in-progress",
  SUBMITTED: "status-submitted",
  WAITING_GOOGLE: "status-waiting-google",
  COMPLETE: "status-complete",
  CANCELLED: "status-cancelled",
} as const

const PREVIEW_UPDATES = 5

export function CaseUnavailable() {
  return (
    <div className="case-workspace state-panel">
      <h1>We couldn&apos;t load this case</h1>
      <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      <p className="case-back"><a href="/portal/cases">Back to cases</a></p>
    </div>
  )
}

export function CaseWorkspace({
  detail,
  commerce = null,
  packHref = null,
  packPublished,
  handover = null,
}: {
  detail: CustomerCaseDetail
  commerce?: CaseCommerce | null
  packHref?: string | null
  packPublished?: boolean
  handover?: GuidedHandoverState | null
}) {
  const item = detail.case
  const state = customerCaseState(item.status, item.workStage, item.attentionItems.length)
  const next = presentNextStep({ ...item, packHref, timeline: detail.timeline })
  const progress = presentProgress(item.status, item.workStage, {
    serviceTrack: item.serviceTrack,
    outcomeCode: item.outcomeCode,
    timeline: detail.timeline,
    packPublished,
    customerMustAct: item.attentionItems.length > 0,
  })
  const timeline = presentTimeline(detail)
  const details = presentDetailRows(detail, commerce)
  const recent = timeline.slice(0, PREVIEW_UPDATES)
  const older = timeline.slice(PREVIEW_UPDATES)
  const current = progress?.find(step => step.position === "current") ?? null
  const preparationComplete = progress != null && progress.length > 0 && progress.every(step => step.position === "earlier")
  const service = serviceLabel(item.serviceTrack, item.caseType)
  const context = progressContext(item.serviceTrack)
  const separation = presentGuidedSeparation({
    status: item.status,
    serviceTrack: item.serviceTrack,
    caseType: item.caseType,
    outcomeCode: item.outcomeCode,
    timeline: detail.timeline,
    packPublished,
    customerSubmitted: handover?.submitted,
    outcomeReported: handover?.outcomeReported,
    outcomeReviewed: handover?.outcomeReviewed,
  })
  const outstandingAction = item.attentionItems.length > 0
  const packPrimary = Boolean(packHref && !outstandingAction && (next.href === packHref || state === "COMPLETE"))
  return (
    <div className="case-workspace recovery-case">
      <nav className="case-breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/portal/cases">Cases</a></li>
          <li aria-current="page">{item.reference}</li>
        </ol>
      </nav>

      <header className="case-workspace-header">
        <div className="case-summary-band">
          <div className="case-summary-identity">
            <p className="case-ref">{item.reference}</p>
            <h1>{caseTypeLabel(item.caseType)}</h1>
            <p className="case-identity-business">{item.businessName}</p>
            {item.locationName ? <p className="case-location">{item.locationName}</p> : null}
            {service ? <p className="case-service">{service}</p> : null}
          </div>
          <div className="case-summary-status">
            <p className={`status-badge ${STATE_CLASS[state]}`}>{statusLabel(state)}</p>
            {current ? <p className="case-stage">Stage: {current.label}</p> : preparationComplete ? <p className="case-stage">Preparation complete</p> : null}
          </div>
        </div>
      </header>

      <section className={`attention-surface case-next${packPrimary ? " recovery-pack-hero" : ""}`} aria-labelledby="next-heading">
        <h2 id="next-heading">{packPrimary ? "Your pack is ready" : "What happens next"}</h2>
        <h3>{next.title}</h3>
        {next.timing ? <p className="attention-timing">{next.timing}</p> : null}
        {next.body ? <p>{next.body}</p> : null}
        {next.support ? <p className="attention-support">{next.support}</p> : null}
        {packPrimary && packHref && handover ? (
          <>
            <p>ProfileRelaunch prepared this pack. You submit it to Google yourself.</p>
            <p className="attention-action"><a className="portal-button" href={packHref}>Download your completed pack</a></p>
            <GuidedHandoverForm reference={item.reference} {...handover} />
          </>
        ) : next.href && next.actionLabel ? (
          <p className="attention-action"><a className="portal-button" href={next.href}>{next.actionLabel}</a></p>
        ) : packHref && handover && !outstandingAction ? (
          <>
            <p>ProfileRelaunch prepared this pack. You submit it to Google yourself.</p>
            <p className="attention-action"><a className="portal-button" href={packHref}>Download your completed pack</a></p>
            <GuidedHandoverForm reference={item.reference} {...handover} />
          </>
        ) : null}
        {next.alsoWaiting ? <p>{next.alsoWaiting}</p> : null}
        {next.remaining.length > 0 ? (
          <ul className="attention-list">
            {next.remaining.map((label, index) => <li key={`${label}-${index}`}>{label}</li>)}
          </ul>
        ) : null}
      </section>

      {progress ? (
        <section className="case-progress-section" aria-labelledby="progress-heading">
          <h2 id="progress-heading">Progress</h2>
          {context ? <p className="case-progress-note">{context}</p> : null}
          {separation ? (
            <dl className="case-details">
              <div>
                <dt>ProfileRelaunch service</dt>
                <dd>{separation.service}</dd>
              </div>
              <div>
                <dt>Google submission</dt>
                <dd>{separation.submission}</dd>
              </div>
              <div>
                <dt>Google outcome</dt>
                <dd>{separation.outcome}</dd>
              </div>
            </dl>
          ) : null}
          <ol className="case-progress">
            {progress.map((step, index) => (
              <ProgressStep
                key={step.code}
                step={step}
                showState={step.position === "current" || (preparationComplete && index === progress.length - 1)}
              />
            ))}
          </ol>
        </section>
      ) : null}

      {(commerce?.payment || packHref) ? (
        <div className="recovery-case-shortcuts">
          {commerce?.payment ? (
            <a className="recovery-shortcut-card" href={`/portal/cases/${item.reference}/payments`} aria-label="Open payments for this case">
              <p className="recovery-shortcut-label">Payment</p>
              <p>{commerce.payment}</p>
              {commerce.payment.startsWith("Paid") ? <p className="recovery-shortcut-note">Receipt available</p> : null}
            </a>
          ) : null}
          {packHref ? (
            <a className="recovery-shortcut-card" href={packHref} aria-label="Open documents for this case">
              <p className="recovery-shortcut-label">Documents</p>
              <p>{packPrimary ? "Ready to download" : "Open case documents"}</p>
            </a>
          ) : null}
        </div>
      ) : null}

      <nav className="case-actions" aria-label="Case sections">
        <a className="portal-button secondary" href={`/portal/cases/${item.reference}/documents`}>Documents and evidence</a>
        <a className="portal-button secondary" href={`/portal/cases/${item.reference}/service`}>Service and permissions</a>
        <a className="portal-button secondary" href={`/portal/cases/${item.reference}/payments`}>Payments for this case</a>
        <a className="portal-button secondary" href={`/portal/messages#case-${item.reference}`}>Case messages</a>
      </nav>

      <section className="case-details-section recovery-supporting" aria-labelledby="details-heading">
        <h2 id="details-heading">Case details</h2>
        <dl className="case-details">
          {details.map(row => (
            <div key={row.term}>
              <dt>{row.term}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="case-updates" aria-labelledby="updates-heading">
        <h2 id="updates-heading">Case updates</h2>
        <Timeline events={recent} />
        {older.length > 0 ? (
          <details className="timeline-more">
            <summary>Show earlier activity ({older.length})</summary>
            <Timeline events={older} />
          </details>
        ) : null}
        {detail.timelineTruncated ? <p>Showing the latest 20 case updates.</p> : null}
      </section>

      <p className="recovery-support">Need a correction or further help? <a href={`${brandSiteUrl}/get-help`}>Contact support</a></p>
      <p className="case-back"><a href="/portal/cases">Back to cases</a></p>
    </div>
  )
}

function ProgressStep({ step, showState }: { step: PresentedProgressStep; showState: boolean }) {
  const owner = step.ownerLabel === "Your step" ? "you" : step.ownerLabel === "Recorded" ? "recorded" : "team"
  return (
    <li className={`case-progress-${step.position}`} {...(step.position === "current" ? { "aria-current": "step" as const } : {})}>
      <span className="case-progress-mark" aria-hidden="true">{step.position === "earlier" ? "✓" : step.position === "current" ? "●" : "○"}</span>
      <span className="case-progress-label">{step.label}</span>
      <span className={showState ? "case-progress-now" : "sr-only"}>{step.text.replace(`${step.label}. `, "")}</span>
      <span className={`case-progress-owner case-progress-owner-${owner}`}>{step.ownerLabel}</span>
    </li>
  )
}

function Timeline({ events }: { events: PresentedTimelineEntry[] }) {
  return (
    <ol className="case-timeline">
      {events.map((event, index) => (
        <li key={`${event.code}-${event.occurredAt}-${index}`}>
          <time dateTime={event.occurredAt}>{event.dateLabel}</time>
          <p>{event.message}</p>
        </li>
      ))}
    </ol>
  )
}
