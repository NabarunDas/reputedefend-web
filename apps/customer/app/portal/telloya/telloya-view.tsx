import type { ReactNode } from "react"
import type { TestSummary } from "@/lib/portal/onboarding/test-summary"
import { testSummaryRows } from "@/lib/portal/onboarding/test-summary"
import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaListPage,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
} from "@/lib/portal/telloya/types"
import { withProductContext } from "@/lib/portal/product-context"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
import { PortalLink } from "@/components/portal-link"
import { telloyaCallbackHref } from "@/lib/portal/telloya/callback"
import { usageAllowanceNote } from "@/lib/portal/telloya/usage-allowance"
import {
  allowancePercent,
  allowancePercentFromMinutes,
  formatAllowanceDuration,
  formatIncludedMinutes,
} from "@/lib/portal/telloya/usage-duration"
import { EnquiryReviewForm } from "./enquiry-review-form"
import { TelloyaLocationFilter } from "./telloya-location-filter"
import { telloyaDevTestingNotice } from "@/lib/portal/telloya/lane"

function when(value: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/London",
    }).format(new Date(value))
  } catch {
    return value
  }
}

function capturedText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function durationLabel(seconds: number | null) {
  if (seconds == null) return "Not recorded"
  const minutes = Math.floor(seconds / 60)
  const rem = seconds % 60
  if (minutes <= 0) return `${rem} sec`
  if (rem === 0) return `${minutes} min`
  return `${minutes} min ${rem} sec`
}

function locationQuery(selected: string | null) {
  if (!selected || !/^tl-[0-9a-f]{64}$/.test(selected)) return ""
  return `?location=${encodeURIComponent(selected)}`
}

function enquiryHref(selector: string, selected: string | null) {
  return `/portal/telloya/enquiries/${selector}${locationQuery(selected)}`
}

function awaitingFollowUp(item: { reviewStatus?: string | null }): boolean {
  return item.reviewStatus === "new" || item.reviewStatus === "reviewed"
}

function captureIncomplete(item: { incomplete?: boolean }): boolean {
  return item.incomplete === true
}

function followUpStatusLabel(status: string | null | undefined): string {
  if (status === "resolved") return "Resolved"
  if (status === "reviewed") return "Reviewed"
  if (status === "new") return "Not reviewed"
  return "Not recorded"
}

function followUpStatusTone(status: string | null | undefined): "ready" | "neutral" | "new" {
  if (status === "resolved") return "ready"
  if (status === "reviewed") return "neutral"
  return "new"
}

function EnquiryStatusPills({ item }: { item: { incomplete?: boolean; reviewStatus?: string | null } }) {
  return (
    <>
      {captureIncomplete(item) ? <span className="telloya-status-pill" data-tone="warn">Capture incomplete</span> : null}
      <span className="telloya-status-pill" data-tone={followUpStatusTone(item.reviewStatus)}>
        {followUpStatusLabel(item.reviewStatus)}
      </span>
    </>
  )
}

function pageHref(
  basePath: string,
  selected: string | null,
  offset: number,
  extra?: Record<string, string | undefined>,
) {
  const params = new URLSearchParams()
  if (selected && /^tl-[0-9a-f]{64}$/.test(selected)) params.set("location", selected)
  if (offset > 0) params.set("offset", String(offset))
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value) params.set(key, value)
    }
  }
  const query = params.toString()
  return query ? `${basePath}?${query}` : basePath
}

function metricDisplay(value: number | null, state: string) {
  if (state === "ready" || state === "zero") return value ?? 0
  return "—"
}

function minutesLabel(value: number | null | undefined) {
  return formatIncludedMinutes(value)
}

function MetricShell({
  review,
  href,
  state,
  children,
}: {
  review: boolean
  href: string
  state: string
  children: ReactNode
}) {
  if (review) return <div className="telloya-metric" data-state={state}>{children}</div>
  return <PortalLink className="telloya-metric" href={href} data-state={state}>{children}</PortalLink>
}

function moneyFromMinor(minor: number | null) {
  if (minor == null) return null
  return `£${(minor / 100).toFixed(2)}`
}

function UsageRing({
  percent,
  label,
  caption,
  state,
}: {
  percent: number | null
  label: string
  caption: string
  state: string
}) {
  const radius = 54
  const circumference = 2 * Math.PI * radius
  const filled = percent == null ? 0 : Math.min(100, Math.max(0, percent))
  const dash = (filled / 100) * circumference
  return (
    <div className="telloya-usage-ring" data-state={state}>
      <svg
        className="telloya-usage-ring-svg"
        viewBox="0 0 128 128"
        role="img"
        aria-label={
          percent != null
            ? `${percent}% of included allowance used`
            : state === "pending"
              ? "Usage will appear after activation"
              : "Usage unavailable"
        }
      >
        <circle className="telloya-usage-ring-track" cx="64" cy="64" r={radius} />
        <circle
          className="telloya-usage-ring-progress"
          cx="64"
          cy="64"
          r={radius}
          strokeDasharray={`${dash} ${circumference}`}
          transform="rotate(-90 64 64)"
        />
        <text className="telloya-usage-ring-value" x="64" y="60" textAnchor="middle">
          {percent != null ? `${percent}%` : "—"}
        </text>
        <text className="telloya-usage-ring-sub" x="64" y="78" textAnchor="middle">
          used
        </text>
      </svg>
      <div className="telloya-usage-ring-copy">
        <p className="telloya-usage-ring-label">{label}</p>
        <p className="telloya-usage-ring-caption">{caption}</p>
      </div>
    </div>
  )
}

function Pagination({
  basePath,
  selected,
  page,
  extra,
}: {
  basePath: string
  selected: string | null
  page: { total: number; limit: number; offset: number; hasMore: boolean }
  extra?: Record<string, string | undefined>
}) {
  if (page.total <= 0) return null
  const prevOffset = Math.max(page.offset - page.limit, 0)
  const nextOffset = page.offset + page.limit
  const from = page.total === 0 ? 0 : page.offset + 1
  const to = Math.min(page.offset + page.limit, page.total)
  const canPaginate = page.total > page.limit || page.offset > 0 || page.hasMore
  return (
    <nav className="telloya-pagination" aria-label="Results pages">
      <p className="telloya-pagination-status">
        Showing {from}–{to} of {page.total}
      </p>
      {canPaginate ? (
        <div className="telloya-pagination-actions">
          {page.offset > 0 ? (
            <PortalLink className="portal-button secondary" href={pageHref(basePath, selected, prevOffset, extra)}>Previous</PortalLink>
          ) : (
            <span className="telloya-pagination-disabled" aria-disabled="true">Previous</span>
          )}
          {page.hasMore ? (
            <PortalLink className="portal-button secondary" href={pageHref(basePath, selected, nextOffset, extra)}>Next</PortalLink>
          ) : (
            <span className="telloya-pagination-disabled" aria-disabled="true">Next</span>
          )}
        </div>
      ) : null}
    </nav>
  )
}

export function TelloyaUnavailable({
  title = "We couldn’t load Telloya",
  reason,
}: {
  title?: string
  reason?: string
}) {
  const awaitingActivation = reason === "service_not_active"
  return (
    <div className="telloya-page">
      <div className="telloya-state-panel portal-state-panel">
        <h1>{title}</h1>
        {awaitingActivation ? (
          <>
            <p>Your Telloya telephone service is still being set up. Calls and enquiries appear here after the receptionist is activated.</p>
            <p className="case-back">
              <PortalLink className="portal-button" href="/portal/onboarding/setup">Continue in Setup Centre</PortalLink>
            </p>
            <p className="case-back">
              <PortalLink className="portal-button secondary" href="/portal/products">Back to My Products</PortalLink>
            </p>
          </>
        ) : (
          <>
            <p>Refresh the page and try again. If the problem continues, contact support.</p>
            <p className="case-back"><PortalLink className="portal-button secondary" href="/portal/products">Back to My Products</PortalLink></p>
          </>
        )}
      </div>
    </div>
  )
}

export function TelloyaClosed() {
  return (
    <div className="telloya-page">
      <div className="telloya-state-panel portal-state-panel">
        <h1>Telloya is not available yet</h1>
        <p>Your products and setup progress remain available from My Products.</p>
        <p className="case-back"><PortalLink className="portal-button secondary" href="/portal/products">Back to My Products</PortalLink></p>
      </div>
    </div>
  )
}

export function TelloyaUsageSetupPanel() {
  return (
    <div className="telloya-page">
      <div className="telloya-state-panel portal-state-panel">
        <h1>Usage &amp; billing</h1>
        <p>Your Telloya service is still being set up. Payment history and receipts are available now. Live usage appears after the receptionist is activated.</p>
        <p className="case-back">
          <PortalLink className="portal-button" href={withProductContext("/portal/payments", "telloya")}>View payments and receipts</PortalLink>
        </p>
        <p className="case-back">
          <PortalLink className="portal-button secondary" href="/portal/onboarding/setup">Continue setup</PortalLink>
        </p>
      </div>
    </div>
  )
}

function numberOrNull(value: number | null | undefined) {
  return typeof value === "number" ? value : null
}

export function TelloyaOverviewView({
  data,
  recentCalls = null,
  usage = null,
  review = null,
}: {
  data: TelloyaOverview
  /** Scoped call rows for this location. Null means that list was not returned. */
  recentCalls?: TelloyaCallSummary[] | null
  /** Structured allowance. Null means used and included minutes were not returned. */
  usage?: TelloyaUsageView | null
  /**
   * DEV review of an existing test subscription. Live metrics and enquiry
   * actions stay closed. Controlled-test summaries are shown separately.
   */
  review?: { summaries: readonly TestSummary[] } | null
}) {
  const location = data.selectedLocationSelector
  const active = data.status === "active" || data.status === "pilot"
  const includedMinutes = numberOrNull(usage?.includedMinutes)
  const usedMinutes = numberOrNull(usage?.usedMinutes)
  const remainingMinutes = numberOrNull(usage?.remainingMinutes)
    ?? (data.minutesRemaining.state === "ready" || data.minutesRemaining.state === "zero"
      ? data.minutesRemaining.value
      : null)
  const includedSeconds = numberOrNull(usage?.includedSeconds)
    ?? (includedMinutes != null ? includedMinutes * 60 : null)
  const usedSeconds = numberOrNull(usage?.usedSeconds)
  const remainingSeconds = numberOrNull(usage?.remainingSeconds)
  const usedDisplay = usedSeconds != null
    ? formatAllowanceDuration(usedSeconds)
    : usedMinutes != null
      ? formatIncludedMinutes(usedMinutes)
      : null
  const remainingDisplay = remainingSeconds != null
    ? formatAllowanceDuration(remainingSeconds)
    : remainingMinutes != null
      ? formatIncludedMinutes(remainingMinutes)
      : null
  const includedDisplay = formatIncludedMinutes(includedMinutes)
  const usagePercent = usedSeconds != null && includedSeconds != null
    ? allowancePercent(usedSeconds, includedSeconds)
    : includedMinutes != null && usedMinutes != null
      ? allowancePercentFromMinutes(usedMinutes, includedMinutes)
      : null
  const recentEnquiries = [...data.recentEnquiries].sort((left, right) => {
    if (left.createdAt === right.createdAt) return left.selector < right.selector ? 1 : -1
    return left.createdAt < right.createdAt ? 1 : -1
  })
  const followUpCount = recentEnquiries.filter(awaitingFollowUp).length
  const attentionKnown = data.enquiriesCaptured.state === "ready" || data.enquiriesCaptured.state === "zero"
  const maxActivity = data.activity && data.activity.length > 0
    ? Math.max(...data.activity.map(point => point.calls), 1)
    : 1
  const callsKnown = data.callsHandled.state === "ready" || data.callsHandled.state === "zero"
  const callsCount = callsKnown ? data.callsHandled.value ?? 0 : null
  const setupAction = Boolean(review) || data.status === "pending" || data.status === "setup"
  const bannerAction = active
    ? { href: `/portal/telloya/settings${locationQuery(location)}`, label: "View receptionist" }
    : setupAction
      ? { href: "/portal/onboarding/setup", label: "View setup" }
      : null
  const meta = [data.planLabel, data.periodLabel].filter(Boolean).join(" · ")
  const activeNotice = !review && (data.status === "active" || data.status === "pilot")
    ? (data.status === "pilot" && data.nextAction ? data.nextAction : telloyaDevTestingNotice())
    : null

  return (
    <div className="telloya-page telloya-home">
      <header className="telloya-home-banner" aria-labelledby="telloya-overview-heading">
        <div className="telloya-home-banner-copy">
          {review ? <p className="telloya-dev-label">DEV review</p> : null}
          <p className="telloya-home-kicker">{meta || "Telloya"}</p>
          <h1 id="telloya-overview-heading">{data.businessName}</h1>
          <p className="telloya-home-status">{data.statusLabel}</p>
          {active && data.receptionistName ? <p>Receptionist · {data.receptionistName}</p> : null}
          {review ? <p>Live activity and usage are unavailable until this service is activated.</p> : null}
          {activeNotice ? <p>{activeNotice}</p> : null}
          {!review && !active && data.nextAction ? <p>{data.nextAction}</p> : null}
          {!review && data.status === "suspended" && !data.nextAction ? <p>This Telloya service is suspended. New calls are paused. Historical calls, enquiries and usage remain available.</p> : null}
          {bannerAction ? <PortalLink className="ty-primary" href={bannerAction.href}>{bannerAction.label}</PortalLink> : null}
        </div>
      </header>
      {review ? <TestEvidence summaries={review.summaries} /> : (
      <>
      <TelloyaLocationFilter
        locations={data.locations}
        selected={location}
        basePath="/portal/telloya"
        hint="Calls and enquiries follow this location. Usage is subscription-wide."
      />

      <h2 className="telloya-glance">At a glance</h2>
      <section className="telloya-metric-grid" aria-label="Service metrics">
        <MetricShell review={Boolean(review)} href={`/portal/telloya/calls${locationQuery(location)}`} state={data.callsHandled.state}>
          <span>AI calls answered</span>
          <strong>{metricDisplay(data.callsHandled.value, data.callsHandled.state)}</strong>
          <small>{data.callsHandled.label}</small>
        </MetricShell>
        <MetricShell review={Boolean(review)} href={`/portal/telloya/enquiries${locationQuery(location)}`} state={data.enquiriesCaptured.state}>
          <span>Enquiries</span>
          <strong>{metricDisplay(data.enquiriesCaptured.value, data.enquiriesCaptured.state)}</strong>
          <small>{data.enquiriesCaptured.label}</small>
        </MetricShell>
        <MetricShell review={Boolean(review)} href={`/portal/telloya/enquiries${locationQuery(location)}`} state={attentionKnown ? "ready" : data.enquiriesCaptured.state}>
          <span>Awaiting follow-up</span>
          <strong>{attentionKnown ? followUpCount : "—"}</strong>
          <small>{attentionKnown ? "From recent enquiries, not the full list" : "Unavailable"}</small>
        </MetricShell>
        <MetricShell review={Boolean(review)} href={`/portal/telloya/usage${locationQuery(location)}`} state={usage?.metricState ?? data.minutesRemaining.state}>
          <span>{usedDisplay != null ? "Time used" : "Time remaining"}</span>
          <strong>{usedDisplay ?? remainingDisplay ?? "—"}</strong>
          <small>
            {includedMinutes != null && usedDisplay != null
              ? `${includedDisplay} included`
              : remainingDisplay != null
                ? `${remainingDisplay} remaining`
                : data.minutesRemaining.label}
          </small>
        </MetricShell>
      </section>

      {data.activity && data.activity.length > 0 ? (
        <section className="telloya-activity" aria-labelledby="telloya-activity-heading">
          <h2 id="telloya-activity-heading">Call activity</h2>
          <p>Daily counts for this location and period.</p>
          <div className="telloya-activity-chart" role="img" aria-label={data.activity.map(point => `${point.label} ${point.calls}`).join(", ")}>
            {data.activity.map(point => (
              <div key={point.label} className="telloya-activity-col">
                <span className="telloya-activity-bar" style={{ height: `${Math.max(12, Math.round((point.calls / maxActivity) * 92))}px` }} />
                <span>{point.label}</span>
              </div>
            ))}
          </div>
          <table className="telloya-activity-table">
            <caption>Call activity by day</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">Calls</th></tr></thead>
            <tbody>
              {data.activity.map(point => (
                <tr key={point.label}><th scope="row">{point.label}</th><td>{point.calls}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {(callsKnown || attentionKnown || data.recentEnquiries.length > 0 || (recentCalls != null && recentCalls.length > 0) || usedMinutes != null || includedMinutes != null || remainingMinutes != null) ? (
      <div className="telloya-home-split">
      <div className="telloya-home-main">
      <section className="telloya-panel-card" aria-labelledby="telloya-recent-heading">
        <div className="telloya-section-head">
          <h2 id="telloya-recent-heading">Recent enquiries</h2>
          <PortalLink href={`/portal/telloya/enquiries${locationQuery(location)}`}>View enquiries</PortalLink>
        </div>
        {recentEnquiries.length === 0 ? (
          <p>{data.enquiriesCaptured.state === "unavailable" || data.enquiriesCaptured.state === "pending"
            ? "Enquiries are unavailable until the service is answering calls."
            : "No enquiries to show for this period."}</p>
        ) : (
          <ul className="telloya-list">
            {recentEnquiries.map(item => (
              <li key={item.selector}>
                <PortalLink href={enquiryHref(item.selector, location)}>
                  <span>{item.serviceRequested ?? item.callerName ?? "Enquiry"}</span>
                  <span>{item.callerName ?? "Name not captured"} · {when(item.createdAt)}</span>
                  <EnquiryStatusPills item={item} />
                </PortalLink>
              </li>
            ))}
          </ul>
        )}
      </section>

      </div>
      <aside className="telloya-home-side">
        {usage?.connectionMethod === "managed_business_number" ? (
          <section className="telloya-panel-card" aria-labelledby="telloya-phone-service">
            <h2 id="telloya-phone-service">Your telephone service</h2>
            <p>
              Managed Business Number
              {usage.managedNumberDisplay ? ` · ${usage.managedNumberDisplay}` : ""}
            </p>
            <p>{usage.managedNumberStatus === "connected" ? "Connected" : usage.managedNumberStatus === "configured" ? "Configured" : "Awaiting Telloya allocation"}</p>
            <p>Calls ring your registered mobile before going to Telloya.</p>
            {usage.routingIncludedMinutes != null && (usage.routingUsedSeconds != null || usage.routingUsedMinutes != null) ? (
              <dl className="telloya-usage-lines">
                <div>
                  <dt>Mobile routing</dt>
                  <dd>
                    {usage.routingUsedSeconds != null
                      ? `${formatAllowanceDuration(usage.routingUsedSeconds)} / ${formatIncludedMinutes(usage.routingIncludedMinutes)}`
                      : `${formatIncludedMinutes(usage.routingUsedMinutes)} / ${formatIncludedMinutes(usage.routingIncludedMinutes)}`}
                  </dd>
                </div>
              </dl>
            ) : null}
            {(usage.routingUsedSeconds != null && usage.routingIncludedSeconds != null
              ? usage.routingUsedSeconds >= usage.routingIncludedSeconds
              : usage.routingIncludedMinutes != null && usage.routingUsedMinutes != null && usage.routingUsedMinutes >= usage.routingIncludedMinutes) ? (
              <p role="status">Your included mobile routing minutes have been used. Calls to your business number are now going directly to your Telloya AI receptionist, subject to your remaining AI allowance.</p>
            ) : (
              <p>When your mobile routing allowance is used, calls will go directly to your AI receptionist.</p>
            )}
            {usage.routingPeriodEnd ? <p>Routing minutes reset on {usage.routingPeriodEnd}.</p> : null}
          </section>
        ) : null}
        <section className="telloya-panel-card" aria-labelledby="telloya-usage-side">
          <h2 id="telloya-usage-side">Plan usage</h2>
          {usagePercent != null ? (
            <UsageRing
              percent={usagePercent}
              label={`${usedDisplay} of ${includedDisplay}`}
              caption={`${remainingDisplay ?? "—"} remaining this period`}
              state={usage?.metricState ?? data.minutesRemaining.state}
            />
          ) : null}
          {usedDisplay != null || includedMinutes != null || remainingDisplay != null ? (
            <dl className="telloya-usage-lines">
              <div><dt>Used</dt><dd>{usedDisplay ?? "—"}</dd></div>
              <div><dt>Allowance</dt><dd>{includedDisplay}</dd></div>
              <div><dt>Remaining</dt><dd>{remainingDisplay ?? "—"}</dd></div>
            </dl>
          ) : (
            <p>{data.minutesRemaining.label}</p>
          )}
          <p><PortalLink href={`/portal/telloya/usage${locationQuery(location)}`}>View usage</PortalLink></p>
        </section>
        <section className="telloya-panel-card" aria-labelledby="telloya-calls-side">
          <h2 id="telloya-calls-side">Recent calls</h2>
          {recentCalls && recentCalls.length > 0 ? (
            <ul className="telloya-list">
              {recentCalls.map(call => (
                <li key={call.selector}>
                  <PortalLink href={`/portal/telloya/calls${locationQuery(location)}`}>
                    <span>{when(call.occurredAt)}</span>
                    <span>{call.locationName} · {call.statusLabel}</span>
                  </PortalLink>
                </li>
              ))}
            </ul>
          ) : recentCalls && callsCount === 0 ? (
            <p>No calls to show for this period.</p>
          ) : callsCount != null ? (
            <p>{callsCount} {callsCount === 1 ? "call" : "calls"} answered this period.</p>
          ) : (
            <p>Call history is not available for this view.</p>
          )}
          <p><PortalLink href={`/portal/telloya/calls${locationQuery(location)}`}>View calls</PortalLink></p>
        </section>
      </aside>
      </div>
      ) : null}
      <p className="telloya-asof">Updated {when(data.asOf)}. Subscription-wide usage is separate from this location.</p>
      </>
      )}
    </div>
  )
}

function TestEvidence({ summaries }: { summaries: readonly TestSummary[] }) {
  if (summaries.length === 0) {
    return (
      <section className="telloya-test-card" aria-labelledby="telloya-test-heading">
        <p className="telloya-test-kicker">Controlled test</p>
        <h2 id="telloya-test-heading">No summary yet</h2>
        <p>No controlled test summary is available for this subscription.</p>
      </section>
    )
  }
  return (
    <div className="telloya-test-list">
      {summaries.map((summary, index) => {
        const rows = testSummaryRows(summary)
        const value = (label: string) => rows.find(row => row.label === label)?.value ?? null
        const request = value("Request")
        const recorded = value("Summary")
        const recordedAt = summary.createdAt ? when(summary.createdAt) : null
        const facts = [
          ["Caller", value("Caller")],
          ["Location", value("Job location")],
          ["Callback preference", value("Callback preference")],
          ["Callback number", value("Confirmed callback number") ?? value("Callback number")],
        ].filter((entry): entry is [string, string] => typeof entry[1] === "string")
        const heading = request ?? "Recorded test"
        const headingId = `telloya-test-${summary.summaryId ?? `${summary.locationId}-${index}`}`
        return (
          <article className="telloya-test-card" key={`${summary.locationId}-${summary.summaryId ?? summary.createdAt ?? summary.summary}`} aria-labelledby={headingId}>
            <p className="telloya-test-kicker">Controlled test</p>
            <h2 id={headingId}>{heading}</h2>
            {recordedAt ? <p className="telloya-test-when">{recordedAt}</p> : null}
            {facts.length > 0 ? (
              <dl className="telloya-test-facts">
                {facts.map(([label, fact]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{fact}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {recorded ? <p className="telloya-test-summary">{recorded}</p> : null}
          </article>
        )
      })}
    </div>
  )
}

export function TelloyaCallsView({
  page,
  locations,
  selected,
  paused = false,
}: {
  page: TelloyaListPage<TelloyaCallSummary>
  locations: TelloyaOverview["locations"]
  selected: string | null
  paused?: boolean
}) {
  const calls = page.items
  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Call history</h1>
          <p className="lead">Answered customer calls for this location. Recordings are not included.</p>
          {paused ? <p role="status">This Telloya service is suspended. New calls are paused. Historical calls remain available.</p> : null}
        </div>
      </header>
      <TelloyaLocationFilter
        locations={locations}
        selected={selected}
        basePath="/portal/telloya/calls"
        hint="Showing calls for the selected location."
      />
      {calls.length === 0 ? (
        <p className="telloya-empty">No calls to show for this location.</p>
      ) : (
        <>
          <ul className="telloya-call-cards">
            {calls.map(call => (
              <li key={`card-${call.selector}`}>
                <p className="telloya-call-when">{when(call.occurredAt)}</p>
                <p><span className="telloya-call-label">Location</span> {call.locationName}</p>
                <p><span className="telloya-call-label">Duration</span> {durationLabel(call.durationSeconds)}</p>
                <p>
                  <span className="telloya-call-label">Status</span>{" "}
                  <span className="telloya-status-pill" data-tone={call.status === "completed" ? "ready" : "warn"}>
                    {call.statusLabel}
                  </span>
                </p>
              </li>
            ))}
          </ul>
          <div className="telloya-table-wrap telloya-panel-card">
            <table className="telloya-table">
              <caption className="sr-only">Telloya call history</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Location</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {calls.map(call => (
                  <tr key={call.selector}>
                    <td>{when(call.occurredAt)}</td>
                    <td>{call.locationName}</td>
                    <td>{durationLabel(call.durationSeconds)}</td>
                    <td>
                      <span className="telloya-status-pill" data-tone={call.status === "completed" ? "ready" : "warn"}>
                        {call.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination basePath="/portal/telloya/calls" selected={selected} page={page} />
        </>
      )}
      <p className="telloya-discreet-note">Call recordings are not included in this workspace.</p>
    </div>
  )
}

export function TelloyaEnquiriesView({
  page,
  locations,
  selected,
  paused = false,
}: {
  page: TelloyaListPage<TelloyaEnquirySummary>
  locations: TelloyaOverview["locations"]
  selected: string | null
  paused?: boolean
}) {
  const enquiries = [...page.items].sort((left, right) => {
    if (left.createdAt === right.createdAt) return left.selector < right.selector ? 1 : -1
    return left.createdAt < right.createdAt ? 1 : -1
  })
  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Enquiries</h1>
          <p className="lead">Caller details captured from permitted Telloya calls. Only information the receptionist recorded is shown.</p>
          {paused ? <p role="status">This Telloya service is suspended. New calls are paused. Historical enquiries remain available.</p> : null}
        </div>
      </header>
      <TelloyaLocationFilter
        locations={locations}
        selected={selected}
        basePath="/portal/telloya/enquiries"
        hint="Showing enquiries for the selected location."
      />
      {enquiries.length === 0 ? (
        <p className="telloya-empty">No enquiries to show for this location.</p>
      ) : (
        <>
          <ul className="telloya-list telloya-enquiry-list">
            {enquiries.map(item => (
              <li key={item.selector}>
                <PortalLink href={enquiryHref(item.selector, selected)}>
                  <span className="telloya-enquiry-primary">
                    <span>{item.serviceRequested ?? item.callerName ?? "Caller"}</span>
                    <EnquiryStatusPills item={item} />
                  </span>
                  {item.callerName && item.serviceRequested ? <span>{item.callerName}</span> : null}
                  {item.summaryPreview ? <span>{item.summaryPreview}</span> : null}
                  <span>{when(item.createdAt)} · {item.locationName}</span>
                </PortalLink>
              </li>
            ))}
          </ul>
          <div className="telloya-table-wrap telloya-panel-card telloya-enquiry-table">
            <table className="telloya-table">
              <caption className="sr-only">Captured enquiries</caption>
              <thead>
                <tr>
                  <th scope="col">Caller</th>
                  <th scope="col">Service</th>
                  <th scope="col">When</th>
                  <th scope="col">Location</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {enquiries.map(item => (
                  <tr key={`row-${item.selector}`}>
                    <td>
                      <PortalLink href={enquiryHref(item.selector, selected)}>
                        {item.callerName ?? "Caller"}
                      </PortalLink>
                    </td>
                    <td>{item.serviceRequested ?? "—"}</td>
                    <td>{when(item.createdAt)}</td>
                    <td>{item.locationName}</td>
                    <td>
                      <EnquiryStatusPills item={item} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination basePath="/portal/telloya/enquiries" selected={selected} page={page} />
        </>
      )}
    </div>
  )
}

export function TelloyaEnquiryDetailView({
  enquiry,
  locationSelected = null,
}: {
  enquiry: TelloyaEnquiryDetail
  locationSelected?: string | null
}) {
  const callbackHref = telloyaCallbackHref(enquiry.callbackNumber)
  return (
    <div className="telloya-page">
      <p className="telloya-breadcrumb">
        <PortalLink href={`/portal/telloya/enquiries${locationQuery(locationSelected ?? null)}`}>All enquiries</PortalLink>
        <span aria-hidden="true"> / </span>
        <span>{enquiry.callerName ?? "Enquiry"}</span>
      </p>
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>{enquiry.serviceRequested ?? enquiry.callerName ?? "Enquiry"}</h1>
          <p className="lead">
            {enquiry.callerName ?? "Caller"} · {when(enquiry.createdAt)} · {enquiry.locationName}
            {" · "}
            <EnquiryStatusPills item={enquiry} />
          </p>
        </div>
      </header>

      <div className="telloya-detail-split">
        <section className="telloya-panel-card telloya-request-card" aria-labelledby="telloya-request-heading">
          <h2 id="telloya-request-heading">Caller request</h2>
          <dl className="telloya-facts">
            {capturedText(enquiry.serviceRequested) ? <div><dt>Service requested</dt><dd>{enquiry.serviceRequested}</dd></div> : null}
            {capturedText(enquiry.jobLocation) ? <div><dt>Job location</dt><dd>{enquiry.jobLocation}</dd></div> : null}
            {enquiry.followUpRequested === true
              ? <div><dt>Caller asked for follow-up</dt><dd>Requested</dd></div>
              : enquiry.followUpRequested === false
                ? <div><dt>Caller asked for follow-up</dt><dd>Follow-up not requested</dd></div>
                : null}
            <div>
              <dt>AI capture</dt>
              <dd>
                {enquiry.analysisPending
                  ? "Awaiting analysis"
                  : enquiry.captureComplete === false || enquiry.incomplete
                    ? "Incomplete"
                    : enquiry.enquiryKind === "information"
                      ? "Information call"
                      : enquiry.enquiryKind === "failed"
                        ? "Failed call"
                        : "Captured"}
              </dd>
            </div>
            <div>
              <dt>Your follow-up</dt>
              <dd>{followUpStatusLabel(enquiry.reviewStatus)}</dd>
            </div>
          </dl>
        </section>

        <section className="telloya-panel-card telloya-contact-card" aria-labelledby="telloya-contact-heading">
          <h2 id="telloya-contact-heading">Callback details</h2>
          <dl className="telloya-facts">
            {capturedText(enquiry.callerName) ? <div><dt>Caller</dt><dd>{enquiry.callerName}</dd></div> : null}
            {capturedText(enquiry.callbackNumber) ? <div><dt>Callback number</dt><dd>{enquiry.callbackNumber}</dd></div> : null}
            {capturedText(enquiry.callbackWindow) ? <div><dt>Preferred callback time</dt><dd>{enquiry.callbackWindow}</dd></div> : null}
            {!capturedText(enquiry.callerName) && !capturedText(enquiry.callbackNumber) && !capturedText(enquiry.callbackWindow)
              ? <div><dt>Contact</dt><dd>No caller contact details were recorded.</dd></div>
              : null}
          </dl>
          {callbackHref ? (
            <p className="portal-actions">
              <PortalLink className="portal-button" href={callbackHref}>Call back</PortalLink>
            </p>
          ) : null}
        </section>
      </div>

      <section className="telloya-panel-card telloya-summary-card" aria-labelledby="telloya-summary-heading">
        <h2 id="telloya-summary-heading">Summary</h2>
        <p className="telloya-summary-text">{enquiry.summary ?? enquiry.summaryPreview ?? "No summary available."}</p>
      </section>
      {enquiry.capturedAnswers.length > 0 ? (
        <section className="telloya-panel-card" aria-labelledby="telloya-answers-heading">
          <h2 id="telloya-answers-heading">Additional captured answers</h2>
          <dl className="telloya-facts">
            {enquiry.capturedAnswers.map(answer => (
              <div key={answer.key}><dt>{answer.label}</dt><dd>{answer.value}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}
      {enquiry.reviewStatus ? (
        <EnquiryReviewForm selector={enquiry.selector} status={enquiry.reviewStatus} note={enquiry.reviewNote} />
      ) : (
        <section className="telloya-panel-card" aria-labelledby="telloya-review-heading">
          <h2 id="telloya-review-heading">Your follow-up</h2>
          <p>Follow-up status is not available for this enquiry yet.</p>
        </section>
      )}
    </div>
  )
}

export function TelloyaUsageViewPanel({ data }: { data: TelloyaUsageView }) {
  const included = data.includedMinutes
  const used = data.usedMinutes
  const includedSeconds = data.includedSeconds ?? (included != null ? included * 60 : null)
  const usedSeconds = data.usedSeconds
  const remainingSeconds = data.remainingSeconds
  const percent = usedSeconds != null && includedSeconds != null
    ? allowancePercent(usedSeconds, includedSeconds)
    : included != null && used != null
      ? allowancePercentFromMinutes(used, included)
      : null
  const cap = moneyFromMinor(data.overageCapMinor)
  const overrunSeconds = includedSeconds != null && usedSeconds != null && usedSeconds > includedSeconds
    ? usedSeconds - includedSeconds
    : null
  const overrun = overrunSeconds == null && included != null && used != null && used > included ? used - included : null
  const allowanceNote = usageAllowanceNote(data)
  const usedLabel = usedSeconds != null ? formatAllowanceDuration(usedSeconds) : minutesLabel(used)
  const remainingLabel = remainingSeconds != null
    ? formatAllowanceDuration(remainingSeconds)
    : minutesLabel(data.remainingMinutes)
  const includedLabel = formatIncludedMinutes(included)

  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Usage and billing</h1>
          <p className="lead">Allowance and additional minutes for the current billing period. Invoices stay in billing.</p>
        </div>
      </header>

      <section className="telloya-panel-card telloya-usage-hero" aria-labelledby="telloya-allowance-heading">
        <div className="telloya-usage-hero-copy">
          <h2 id="telloya-allowance-heading">Monthly allowance</h2>
          <p className="telloya-allowance-period">{data.periodLabel}</p>
          <p className="telloya-scope">Counted across your subscription.</p>
        </div>
        <UsageRing
          percent={percent}
          label={
            remainingSeconds != null
              ? `${formatAllowanceDuration(remainingSeconds)} remaining`
              : data.remainingMinutes != null
                ? `${data.remainingMinutes} ${data.remainingMinutes === 1 ? "minute" : "minutes"} remaining`
                : data.metricState === "pending"
                  ? "Minutes appear after activation"
                  : "Remaining minutes unavailable"
          }
          caption={
            percent != null
              ? overrunSeconds != null && overrunSeconds > 0
                ? `${usedLabel} recorded, ${formatAllowanceDuration(overrunSeconds)} above the included allowance.`
                : overrun != null && overrun > 0
                  ? `${usedLabel} recorded, ${overrun} minutes above the included allowance.`
                  : usedSeconds != null && includedSeconds != null && usedSeconds === includedSeconds
                    ? `${usedLabel} recorded. The included allowance is used.`
                    : used != null && included != null && used === included && usedSeconds == null
                      ? `${usedLabel} recorded. The included allowance is shown as used.`
                      : `${usedLabel} of ${includedLabel} used`
              : data.metricState === "pending"
                ? "Progress appears once the service is live"
                : "Progress unavailable for this period"
          }
          state={data.metricState}
        />
        <dl className="telloya-facts telloya-usage-facts" data-state={data.metricState}>
          <div><dt>AI receptionist allowance</dt><dd>{includedLabel}</dd></div>
          <div><dt>AI receptionist used</dt><dd>{data.metricState === "pending" || (usedSeconds == null && used == null) ? "Not recorded yet" : usedLabel}</dd></div>
          <div><dt>AI receptionist remaining</dt><dd>{data.metricState === "pending" || (remainingSeconds == null && data.remainingMinutes == null) ? "Not recorded yet" : remainingLabel}</dd></div>
        </dl>
      </section>
      {data.connectionMethod === "managed_business_number" ? (
        <section className="telloya-panel-card" aria-labelledby="telloya-routing-heading">
          <h2 id="telloya-routing-heading">Managed Business Number routing</h2>
          <p>Mobile routing minutes included with your dedicated business number are separate from AI receptionist minutes.</p>
          <dl className="telloya-facts telloya-usage-facts" data-state={data.metricState}>
            <div><dt>Mobile routing allowance</dt><dd>{formatIncludedMinutes(data.routingIncludedMinutes)}</dd></div>
            <div><dt>Mobile routing used</dt><dd>{data.metricState === "pending" || (data.routingUsedSeconds == null && data.routingUsedMinutes == null) ? "Not recorded yet" : data.routingUsedSeconds != null ? formatAllowanceDuration(data.routingUsedSeconds) : minutesLabel(data.routingUsedMinutes)}</dd></div>
            <div><dt>Mobile routing remaining</dt><dd>{data.metricState === "pending" || (data.routingRemainingSeconds == null && data.routingRemainingMinutes == null) ? "Not recorded yet" : data.routingRemainingSeconds != null ? formatAllowanceDuration(data.routingRemainingSeconds) : minutesLabel(data.routingRemainingMinutes)}</dd></div>
          </dl>
          {data.routingPeriodEnd ? <p>Routing minutes reset on {data.routingPeriodEnd}.</p> : null}
        </section>
      ) : null}

      <section className="telloya-panel-card telloya-overage-card" aria-labelledby="telloya-overage-heading">
        <h2 id="telloya-overage-heading">Additional usage</h2>
        {data.overageOptIn == null ? (
          <p>Additional usage settings are unavailable right now.</p>
        ) : data.overageOptIn ? (
          <>
            <dl className="telloya-facts telloya-overage-facts">
              <div>
                <dt>Rate</dt>
                <dd>{data.overageRateMinor != null ? `${data.overageRateMinor}p per minute` : "—"}</dd>
              </div>
              <div>
                <dt>Monthly spending limit</dt>
                <dd>{cap ?? "No limit recorded"}</dd>
              </div>
            </dl>
            <p className="telloya-overage-note">
              Additional minutes are recorded only when this rate and limit were accepted. Any amount above the included allowance stays a review of recorded minutes. No payment is taken on this page.
            </p>
          </>
        ) : (
          <p>Additional minutes are not accepted on this plan. Minutes recorded above the allowance are not charged.</p>
        )}
        {allowanceNote ? <p>{allowanceNote}</p> : null}
        <p className="telloya-shared-links">
          <PortalLink href={withProductContext("/portal/payments", "telloya")}>Open billing</PortalLink>
        </p>
      </section>

      <p className="telloya-asof">Updated {when(data.asOf)}</p>
      {data.notes.length > 0 ? (
        <section className="telloya-panel-card telloya-notes-panel" aria-labelledby="telloya-usage-notes-heading">
          <h2 id="telloya-usage-notes-heading">Good to know</h2>
          <ul className="telloya-notes">
            {data.notes.map(note => <li key={note}>{note}</li>)}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export function TelloyaSettingsViewPanel({ data }: { data: TelloyaSettingsView }) {
  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>My receptionist</h1>
          <p className="lead">
            {data.receptionistName
              ? `${data.receptionistName} is the receptionist recorded for ${data.businessName}. Changes go through support.`
              : "The receptionist Telloya is using for this business. Changes go through support."}
          </p>
        </div>
      </header>

      {data.published ? (
        <section className="telloya-panel-card" aria-labelledby="telloya-published-heading">
          <h2 id="telloya-published-heading">Approved setup</h2>
          <p>{data.published.greeting}</p>
          <dl className="telloya-facts">
            <div><dt>Voice</dt><dd>{data.published.voice}</dd></div>
            <div><dt>Language</dt><dd>{data.published.language}</dd></div>
            <div><dt>Accent</dt><dd>{data.published.accent}</dd></div>
            <div><dt>Hours</dt><dd>{data.published.hoursNote}</dd></div>
          </dl>
          <p className="hint">This is the setup you approved. It does not turn the receptionist on, and it is not edited here.</p>
        </section>
      ) : (
        <section className="telloya-panel-card" aria-labelledby="telloya-published-heading">
          <h2 id="telloya-published-heading">Approved setup</h2>
          <p>The approved receptionist setup appears here after you accept it. Nothing on this page edits the receptionist directly.</p>
        </section>
      )}

      <div className="telloya-settings-grid">
        <section className="telloya-panel-card" aria-labelledby="telloya-subscription-heading">
          <h2 id="telloya-subscription-heading">Subscription</h2>
          <dl className="telloya-facts">
            <div><dt>Status</dt><dd>{data.statusLabel}</dd></div>
            <div><dt>Plan</dt><dd>{data.planLabel ?? "—"}</dd></div>
            <div><dt>Business</dt><dd>{data.businessName}</dd></div>
          </dl>
        </section>

        <section className="telloya-panel-card" aria-labelledby="telloya-locations-heading">
          <h2 id="telloya-locations-heading">Business locations</h2>
          <ul className="telloya-plain-list">
            {data.locations.map(location => (
              <li key={location.selector}>{location.businessName} · {location.name}</li>
            ))}
          </ul>
        </section>

        <section className="telloya-panel-card" aria-labelledby="telloya-telephone-heading">
          <h2 id="telloya-telephone-heading">Telephone setup</h2>
          <p>{data.forwardingStatus ?? "Telephone setup details are unavailable right now."}</p>
          <ul className="telloya-plain-list">
            <li>A completed direct test of the Telloya number is not forwarding verification.</li>
            <li>A delivered test notice is not forwarding verification.</li>
            <li>Forwarding from your own number stays outstanding until that forwarded call is verified. It is not marked verified here.</li>
          </ul>
        </section>

        <section className="telloya-panel-card" aria-labelledby="telloya-receptionist-heading">
          <h2 id="telloya-receptionist-heading">AI receptionist</h2>
          <ul className="telloya-plain-list">
            {data.receptionistCapabilities.map(item => <li key={item}>{item}</li>)}
          </ul>
        </section>
      </div>

      {data.notes.length > 0 ? (
        <section className="telloya-panel-card telloya-notes-panel" aria-labelledby="telloya-notes-heading">
          <h2 id="telloya-notes-heading">Good to know</h2>
          <ul className="telloya-notes">
            {data.notes.map(note => <li key={note}>{note}</li>)}
          </ul>
        </section>
      ) : null}

        <p className="telloya-shared-links">
          <PortalLink href="/portal/onboarding/setup">Setup and connection history</PortalLink>
          {telloyaContactHref
            ? <a href={telloyaContactHref}>Email us about changes</a>
            : <PortalLink href={withProductContext("/portal/messages", "telloya")}>View messages</PortalLink>}
          <PortalLink href={withProductContext(data.billingHref, "telloya")}>Billing and receipts</PortalLink>
          <PortalLink href={withProductContext(data.supportHref, "telloya")}>Contact support</PortalLink>
          <PortalLink href={withProductContext("/portal/account", "telloya")}>Account</PortalLink>
        </p>
      <p className="telloya-asof">Updated {when(data.asOf)}</p>
    </div>
  )
}
