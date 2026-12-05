import Image from "next/image"
import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaListPage,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
} from "@/lib/portal/telloya/types"
import { telloyaCallbackHref } from "@/lib/portal/telloya/callback"
import { TelloyaLocationFilter } from "./telloya-location-filter"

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

function durationLabel(seconds: number | null) {
  if (seconds == null) return "Not recorded"
  const minutes = Math.floor(seconds / 60)
  const rem = seconds % 60
  if (minutes <= 0) return `${rem}s`
  if (rem === 0) return `${minutes} min`
  return `${minutes} min ${rem}s`
}

function locationQuery(selected: string | null) {
  if (!selected || !/^tl-[0-9a-f]{64}$/.test(selected)) return ""
  return `?location=${encodeURIComponent(selected)}`
}

function enquiryHref(selector: string, selected: string | null) {
  return `/portal/telloya/enquiries/${selector}${locationQuery(selected)}`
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

function moneyFromMinor(minor: number | null) {
  if (minor == null) return null
  return `£${(minor / 100).toFixed(2)}`
}

function KpiIcon({ kind }: { kind: "calls" | "enquiries" | "usage" }) {
  const common = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  }
  if (kind === "calls") {
    return (
      <svg {...common}>
        <path d="M7.5 4.5h3l1.2 3.2-1.9 1.2a12.5 12.5 0 0 0 5.3 5.3l1.2-1.9 3.2 1.2v3a1.5 1.5 0 0 1-1.6 1.5A15.5 15.5 0 0 1 4.5 6.1a1.5 1.5 0 0 1 1.5-1.6Z" />
      </svg>
    )
  }
  if (kind === "enquiries") {
    return (
      <svg {...common}>
        <path d="M4.5 13.5 6.2 5.8A1.5 1.5 0 0 1 7.7 4.5h8.6a1.5 1.5 0 0 1 1.5 1.3l1.7 7.7" />
        <path d="M4.5 13.5h4.2l1.1 2h4.4l1.1-2h4.2V19a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 19v-5.5Z" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M5 19V10" />
      <path d="M12 19V5" />
      <path d="M19 19v-7" />
    </svg>
  )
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
            ? `${percent}% of included minutes used`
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
            <a className="portal-button secondary" href={pageHref(basePath, selected, prevOffset, extra)}>Previous</a>
          ) : (
            <span className="telloya-pagination-disabled" aria-disabled="true">Previous</span>
          )}
          {page.hasMore ? (
            <a className="portal-button secondary" href={pageHref(basePath, selected, nextOffset, extra)}>Next</a>
          ) : (
            <span className="telloya-pagination-disabled" aria-disabled="true">Next</span>
          )}
        </div>
      ) : null}
    </nav>
  )
}

function statusTone(status: string) {
  if (status === "active" || status === "pilot") return "ready"
  if (status === "suspended" || status === "ended" || status === "unavailable") return "warn"
  return "neutral"
}

export function TelloyaUnavailable({ title = "We couldn’t load Telloya" }: { title?: string }) {
  return (
    <div className="telloya-page">
      <div className="telloya-state-panel portal-state-panel">
        <h1>{title}</h1>
        <p>Refresh the page and try again. If the problem continues, contact support.</p>
        <p className="case-back"><a className="portal-button secondary" href="/portal/products">Back to My Products</a></p>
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
        <p className="case-back"><a className="portal-button secondary" href="/portal/products">Back to My Products</a></p>
      </div>
    </div>
  )
}

export function TelloyaOverviewView({ data }: { data: TelloyaOverview }) {
  const location = data.selectedLocationSelector
  const active = data.status === "active" || data.status === "pilot"
  const usageParts = data.minutesRemaining.label.match(/(\d+)\s+of\s+(\d+)/i)
  const usedEstimate = usageParts
    ? Math.max(0, Number(usageParts[2]) - Number(usageParts[1]))
    : null
  const includedEstimate = usageParts ? Number(usageParts[2]) : null
  const usagePercent =
    includedEstimate && includedEstimate > 0 && usedEstimate != null
      ? Math.min(100, Math.max(0, Math.round((usedEstimate / includedEstimate) * 100)))
      : data.minutesRemaining.state === "zero"
        ? 0
        : null

  const kpis = [
    {
      key: "calls",
      kind: "calls" as const,
      title: "Calls",
      href: `/portal/telloya/calls${locationQuery(location)}`,
      metric: data.callsHandled,
    },
    {
      key: "enquiries",
      kind: "enquiries" as const,
      title: "Enquiries",
      href: `/portal/telloya/enquiries${locationQuery(location)}`,
      metric: data.enquiriesCaptured,
    },
  ]

  return (
    <div className="telloya-page">
      <section className="telloya-cinematic" aria-labelledby="telloya-overview-heading">
        <div className="telloya-cinematic-media" aria-hidden="true">
          <Image
            src="/brand/telloya-cinematic-console.webp"
            alt=""
            width={960}
            height={540}
            sizes="(max-width: 900px) 100vw, 52vw"
            priority
            className="telloya-cinematic-desktop"
          />
          <Image
            src="/brand/telloya-cinematic-console-mobile.webp"
            alt=""
            width={720}
            height={900}
            sizes="100vw"
            priority
            className="telloya-cinematic-mobile"
          />
        </div>
        <div className="telloya-cinematic-copy">
          <div className="telloya-cinematic-heading">
            <h1 id="telloya-overview-heading">{data.businessName}</h1>
            <p className="telloya-status-pill" data-tone={statusTone(data.status)}>{data.statusLabel}</p>
          </div>
          <p className="telloya-cinematic-meta">
            {[data.planLabel, data.periodLabel ? `Billing period ${data.periodLabel}` : null]
              .filter(Boolean)
              .join(" · ") || "Telloya workspace"}
          </p>
          {data.locations.length === 1 ? (
            <p className="telloya-cinematic-location">{data.locations[0]?.name}</p>
          ) : null}
          {active ? (
            <p className="telloya-cinematic-actions">
              <a className="portal-button" href={`/portal/telloya/enquiries${locationQuery(location)}`}>
                View enquiries
              </a>
            </p>
          ) : null}
        </div>
      </section>

      <TelloyaLocationFilter
        locations={data.locations}
        selected={location}
        basePath="/portal/telloya"
        hint="Calls and enquiries follow this location. Usage is subscription-wide."
      />

      <section className="telloya-kpi-grid telloya-kpi-grid-overview" aria-label="Service metrics">
        {kpis.map(item => (
          <a key={item.key} className="telloya-kpi" href={item.href} data-state={item.metric.state}>
            <span className="telloya-kpi-icon"><KpiIcon kind={item.kind} /></span>
            <span className="telloya-kpi-label">{item.title}</span>
            <span className="telloya-kpi-value">{metricDisplay(item.metric.value, item.metric.state)}</span>
          </a>
        ))}
        <a
          className="telloya-kpi telloya-kpi-usage"
          href={`/portal/telloya/usage${locationQuery(location)}`}
          data-state={data.minutesRemaining.state}
        >
          <span className="telloya-kpi-label">Monthly usage</span>
          <UsageRing
            percent={usagePercent}
            label={`${metricDisplay(data.minutesRemaining.value, data.minutesRemaining.state)} min left`}
            caption="Subscription-wide"
            state={data.minutesRemaining.state}
          />
        </a>
      </section>

      <div className="telloya-overview-split">
        <section className="telloya-panel-card" aria-labelledby="telloya-recent-heading">
          <h2 id="telloya-recent-heading">Recent enquiries</h2>
          {data.recentEnquiries.length === 0 ? (
            <p>No enquiries to show for this period.</p>
          ) : (
            <ul className="telloya-list">
              {data.recentEnquiries.map(item => (
                <li key={item.selector}>
                  <a href={enquiryHref(item.selector, location)}>
                    <span>{item.callerName ?? "Name not captured"}</span>
                    <span>{item.serviceRequested ?? "Service not captured"}</span>
                    <span>{when(item.createdAt)} · {item.locationName}</span>
                    {item.incomplete ? <span className="telloya-status-pill" data-tone="warn">Needs attention</span> : null}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="telloya-panel-card telloya-next-panel" aria-labelledby="telloya-next-heading">
          <h2 id="telloya-next-heading">Next step</h2>
          <p>{data.nextAction ?? "Review recent calls and enquiries when you are ready."}</p>
          <p className="telloya-next-links">
            <a href={`/portal/telloya/usage${locationQuery(location)}`}>Open usage</a>
            <a href={`/portal/telloya/enquiries${locationQuery(location)}`}>View all enquiries</a>
          </p>
        </section>
      </div>

      <p className="telloya-asof">Updated {when(data.asOf)}</p>
    </div>
  )
}

export function TelloyaCallsView({
  page,
  locations,
  selected,
}: {
  page: TelloyaListPage<TelloyaCallSummary>
  locations: TelloyaOverview["locations"]
  selected: string | null
}) {
  const calls = page.items
  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Call history</h1>
          <p className="lead">Recent customer calls for your Telloya service.</p>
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
}: {
  page: TelloyaListPage<TelloyaEnquirySummary>
  locations: TelloyaOverview["locations"]
  selected: string | null
}) {
  const enquiries = page.items
  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Enquiries</h1>
          <p className="lead">Caller details captured from permitted Telloya calls.</p>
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
                <a href={enquiryHref(item.selector, selected)}>
                  <span className="telloya-enquiry-primary">
                    <span>{item.callerName ?? "Name not captured"}</span>
                    {item.incomplete ? <span className="telloya-status-pill" data-tone="warn">Needs attention</span> : null}
                  </span>
                  <span>{item.serviceRequested ?? "Service not captured"}</span>
                  <span>{item.summaryPreview ?? "No summary yet"}</span>
                  <span>{when(item.createdAt)} · {item.locationName}</span>
                </a>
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
                      <a href={enquiryHref(item.selector, selected)}>
                        {item.callerName ?? "Name not captured"}
                      </a>
                    </td>
                    <td>{item.serviceRequested ?? "Service not captured"}</td>
                    <td>{when(item.createdAt)}</td>
                    <td>{item.locationName}</td>
                    <td>
                      {item.incomplete
                        ? <span className="telloya-status-pill" data-tone="warn">Needs attention</span>
                        : <span className="telloya-status-pill" data-tone="ready">Details captured</span>}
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
        <a href={`/portal/telloya/enquiries${locationQuery(locationSelected ?? null)}`}>All enquiries</a>
        <span aria-hidden="true"> / </span>
        <span>{enquiry.callerName ?? "Enquiry"}</span>
      </p>
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>{enquiry.callerName ?? "Enquiry"}</h1>
          <p className="lead">
            {when(enquiry.createdAt)} · {enquiry.locationName}
            {" · "}
            {enquiry.incomplete
              ? <span className="telloya-status-pill" data-tone="warn">Needs attention</span>
              : <span className="telloya-status-pill" data-tone="ready">Details captured</span>}
          </p>
        </div>
      </header>

      <div className="telloya-detail-split">
        <section className="telloya-panel-card telloya-contact-card" aria-labelledby="telloya-contact-heading">
          <h2 id="telloya-contact-heading">Contact details</h2>
          <dl className="telloya-facts">
            <div><dt>Caller</dt><dd>{enquiry.callerName ?? "Not captured"}</dd></div>
            <div><dt>Callback number</dt><dd>{enquiry.callbackNumber ?? "Not captured"}</dd></div>
            <div><dt>Callback window</dt><dd>{enquiry.callbackWindow ?? "Not captured"}</dd></div>
          </dl>
          {callbackHref ? (
            <p className="portal-actions">
              <a className="portal-button" href={callbackHref}>Call back</a>
            </p>
          ) : null}
        </section>

        <section className="telloya-panel-card telloya-request-card" aria-labelledby="telloya-request-heading">
          <h2 id="telloya-request-heading">Service request</h2>
          <dl className="telloya-facts">
            <div><dt>Service requested</dt><dd>{enquiry.serviceRequested ?? "Not captured"}</dd></div>
            <div><dt>Job location</dt><dd>{enquiry.jobLocation ?? "Not captured"}</dd></div>
            <div>
              <dt>Follow-up</dt>
              <dd>
                {enquiry.followUpRequested === true
                  ? "Requested"
                  : enquiry.followUpRequested === false
                    ? "Not requested"
                    : "Not stated"}
              </dd>
            </div>
            <div>
              <dt>Capture</dt>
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
          </dl>
        </section>
      </div>

      <section className="telloya-panel-card telloya-summary-card" aria-labelledby="telloya-summary-heading">
        <h2 id="telloya-summary-heading">Summary</h2>
        <p>{enquiry.summary ?? enquiry.summaryPreview ?? "No summary available."}</p>
      </section>
      {enquiry.capturedAnswers.length > 0 ? (
        <section className="telloya-panel-card" aria-labelledby="telloya-answers-heading">
          <h2 id="telloya-answers-heading">Additional captured answers</h2>
          <dl className="telloya-facts">
            {enquiry.capturedAnswers.map(answer => (
              <div key={answer.key}><dt>{answer.key.replaceAll("_", " ")}</dt><dd>{answer.value}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  )
}

export function TelloyaUsageViewPanel({ data }: { data: TelloyaUsageView }) {
  const included = data.includedMinutes
  const used = data.usedMinutes
  const hasProgress = included != null && included > 0 && used != null
  const percent = hasProgress ? Math.min(100, Math.max(0, Math.round((used / included) * 100))) : null
  const cap = moneyFromMinor(data.overageCapMinor)

  return (
    <div className="telloya-page">
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>Usage</h1>
          <p className="lead">Allowance and additional minutes for the current billing period.</p>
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
            data.remainingMinutes != null
              ? `${data.remainingMinutes} minutes remaining`
              : data.metricState === "pending"
                ? "Minutes appear after activation"
                : "Remaining minutes unavailable"
          }
          caption={
            percent != null
              ? `${used} of ${included} included minutes used`
              : data.metricState === "pending"
                ? "Progress appears once the service is live"
                : "Progress unavailable for this period"
          }
          state={data.metricState}
        />
        <dl className="telloya-facts telloya-usage-facts" data-state={data.metricState}>
          <div><dt>Included minutes</dt><dd>{data.includedMinutes ?? "—"}</dd></div>
          <div><dt>Used minutes</dt><dd>{data.usedMinutes ?? "—"}</dd></div>
          <div><dt>Remaining minutes</dt><dd>{data.remainingMinutes ?? "—"}</dd></div>
        </dl>
      </section>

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
              You are charged only for additional minutes actually used, up to this monthly limit.
            </p>
          </>
        ) : (
          <p>Additional minutes are not included on this plan.</p>
        )}
        <p className="telloya-shared-links">
          <a href="/portal/payments">Open billing</a>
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
          <h1>Settings</h1>
          <p className="lead">Your Telloya subscription and service details.</p>
        </div>
      </header>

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
        <a href={data.billingHref}>Billing and receipts</a>
        <a href={data.supportHref}>Contact support</a>
        <a href="/portal/account">Account</a>
      </p>
      <p className="telloya-asof">Updated {when(data.asOf)}</p>
    </div>
  )
}
