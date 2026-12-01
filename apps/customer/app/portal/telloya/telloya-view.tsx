import Image from "next/image"
import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
} from "@/lib/portal/telloya/types"
import { TelloyaNav } from "./telloya-nav"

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
  if (seconds == null) return "Duration unavailable"
  const minutes = Math.floor(seconds / 60)
  const rem = seconds % 60
  if (minutes <= 0) return `${rem}s`
  if (rem === 0) return `${minutes} min`
  return `${minutes} min ${rem}s`
}

function LocationSelect({
  locations,
  selected,
  basePath,
}: {
  locations: TelloyaOverview["locations"]
  selected: string | null
  basePath: string
}) {
  if (locations.length <= 1) return null
  return (
    <form className="telloya-location-form" method="get" action={basePath}>
      <label htmlFor="telloya-location">Location</label>
      <select id="telloya-location" name="location" defaultValue={selected ?? locations[0]?.selector}>
        {locations.map(location => (
          <option key={location.selector} value={location.selector}>
            {location.businessName} · {location.name}
          </option>
        ))}
      </select>
      <button type="submit" className="portal-button secondary">Show</button>
    </form>
  )
}

export function TelloyaUnavailable({ title = "We couldn’t load Telloya" }: { title?: string }) {
  return (
    <div className="telloya-page portal-state-panel">
      <TelloyaNav />
      <h1>{title}</h1>
      <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      <p className="case-back"><a className="portal-button secondary" href="/portal/products">Back to My Products</a></p>
    </div>
  )
}

export function TelloyaClosed() {
  return (
    <div className="telloya-page portal-state-panel">
      <h1>Telloya workspace is not available yet</h1>
      <p>Your products and setup progress remain available. This page does not invent a live command centre.</p>
      <p className="case-back"><a className="portal-button secondary" href="/portal/products">Back to My Products</a></p>
    </div>
  )
}

export function TelloyaOverviewView({ data }: { data: TelloyaOverview }) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="telloya-hero">
        <div className="telloya-hero-copy">
          <p className="telloya-kicker">Telloya</p>
          <h1>{data.businessName}</h1>
          <p className="lead">{data.nextAction ?? "Your AI receptionist workspace for permitted call and enquiry activity."}</p>
          <p className="telloya-status" data-status={data.status}>{data.statusLabel}</p>
          {data.planLabel ? <p className="telloya-plan">{data.planLabel}</p> : null}
          {data.periodLabel ? <p className="telloya-period">Period: {data.periodLabel}</p> : null}
          <p className="telloya-asof">As of {when(data.asOf)}</p>
        </div>
        <div className="telloya-hero-media" aria-hidden="true">
          <Image
            src="/brand/telloya-cinematic-console.webp"
            alt=""
            width={960}
            height={540}
            sizes="(max-width: 768px) 100vw, 420px"
            priority
          />
        </div>
      </header>
      <LocationSelect locations={data.locations} selected={data.selectedLocationSelector} basePath="/portal/telloya" />
      <section className="telloya-metrics" aria-label="Service metrics">
        {[data.callsHandled, data.enquiriesCaptured, data.minutesRemaining].map(metric => (
          <div key={metric.label} className="telloya-metric" data-state={metric.state}>
            <p className="telloya-metric-value">
              {metric.state === "ready" || metric.state === "zero" ? metric.value ?? 0 : "—"}
            </p>
            <p className="telloya-metric-label">{metric.label}</p>
          </div>
        ))}
      </section>
      <section className="telloya-panel" aria-labelledby="telloya-recent-heading">
        <h2 id="telloya-recent-heading">Recent enquiries</h2>
        {data.recentEnquiries.length === 0 ? (
          <p>No permitted enquiries to show for this period.</p>
        ) : (
          <ul className="telloya-list">
            {data.recentEnquiries.map(item => (
              <li key={item.selector}>
                <a href={`/portal/telloya/enquiries/${item.selector}`}>
                  <span>{item.callerName ?? "Caller name not captured"}</span>
                  <span>{item.serviceRequested ?? "Service not captured"}</span>
                  <span>{when(item.createdAt)} · {item.locationName}</span>
                  {item.incomplete ? <span className="telloya-flag">Incomplete</span> : null}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="telloya-shared-links">
        <a href="/portal/payments">Billing</a>
        <a href="/portal/messages">Messages</a>
        <a href="/portal/documents">Documents</a>
        <a href="/portal/account">Account</a>
      </p>
    </div>
  )
}

export function TelloyaCallsView({
  calls,
  locations,
  selected,
}: {
  calls: TelloyaCallSummary[]
  locations: TelloyaOverview["locations"]
  selected: string | null
}) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <p className="portal-page-context">Telloya / Calls</p>
          <h1>Call history</h1>
          <p className="lead">Permitted customer calls only. Recordings and transcripts are not available here.</p>
        </div>
      </header>
      <LocationSelect locations={locations} selected={selected} basePath="/portal/telloya/calls" />
      {calls.length === 0 ? (
        <p className="telloya-empty">No permitted calls to show.</p>
      ) : (
        <>
          <ul className="telloya-call-cards">
            {calls.map(call => (
              <li key={`card-${call.selector}`}>
                <p className="telloya-call-when">{when(call.occurredAt)}</p>
                <p><span className="telloya-call-label">Location</span> {call.locationName}</p>
                <p><span className="telloya-call-label">Duration</span> {durationLabel(call.durationSeconds)}</p>
                <p><span className="telloya-call-label">Status</span> {call.statusLabel}</p>
              </li>
            ))}
          </ul>
          <div className="telloya-table-wrap">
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
                    <td>{call.statusLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

export function TelloyaEnquiriesView({
  enquiries,
  locations,
  selected,
}: {
  enquiries: TelloyaEnquirySummary[]
  locations: TelloyaOverview["locations"]
  selected: string | null
}) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <p className="portal-page-context">Telloya / Enquiries</p>
          <h1>Captured enquiries</h1>
          <p className="lead">Structured fields from permitted calls. Follow-up tracking is not invented here.</p>
        </div>
      </header>
      <LocationSelect locations={locations} selected={selected} basePath="/portal/telloya/enquiries" />
      {enquiries.length === 0 ? (
        <p className="telloya-empty">No permitted enquiries to show.</p>
      ) : (
        <ul className="telloya-list">
          {enquiries.map(item => (
            <li key={item.selector}>
              <a href={`/portal/telloya/enquiries/${item.selector}`}>
                <span>{item.callerName ?? "Caller name not captured"}</span>
                <span>{item.serviceRequested ?? "Service not captured"}</span>
                <span>{item.summaryPreview ?? "No summary available"}</span>
                <span>{when(item.createdAt)} · {item.locationName}</span>
                {item.incomplete ? <span className="telloya-flag">Incomplete</span> : null}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function TelloyaEnquiryDetailView({ enquiry }: { enquiry: TelloyaEnquiryDetail }) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <p className="portal-page-context">Telloya / Enquiries</p>
          <h1>{enquiry.callerName ?? "Enquiry detail"}</h1>
          <p className="lead">{when(enquiry.createdAt)} · {enquiry.locationName}</p>
        </div>
      </header>
      <dl className="telloya-facts">
        <div><dt>Caller</dt><dd>{enquiry.callerName ?? "Not captured"}</dd></div>
        <div><dt>Callback number</dt><dd>{enquiry.callbackNumber ?? "Not captured"}</dd></div>
        <div><dt>Service requested</dt><dd>{enquiry.serviceRequested ?? "Not captured"}</dd></div>
        <div><dt>Job location</dt><dd>{enquiry.jobLocation ?? "Not captured"}</dd></div>
        <div><dt>Callback window</dt><dd>{enquiry.callbackWindow ?? "Not captured"}</dd></div>
        <div><dt>Capture</dt><dd>{enquiry.incomplete ? "Incomplete" : "Complete"}</dd></div>
      </dl>
      <section className="telloya-panel" aria-labelledby="telloya-summary-heading">
        <h2 id="telloya-summary-heading">Summary</h2>
        <p>{enquiry.summary ?? enquiry.summaryPreview ?? "No summary available."}</p>
      </section>
      {enquiry.callbackNumber ? (
        <p className="portal-actions">
          <a className="portal-button" href={`tel:${enquiry.callbackNumber.replace(/\s+/g, "")}`}>Call back</a>
        </p>
      ) : null}
      <p className="case-back"><a href="/portal/telloya/enquiries">All enquiries</a></p>
    </div>
  )
}

export function TelloyaUsageViewPanel({ data }: { data: TelloyaUsageView }) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <p className="portal-page-context">Telloya / Usage</p>
          <h1>Usage and allowances</h1>
          <p className="lead">Figures follow the recorded offer and eligible customer calls for the current period.</p>
        </div>
      </header>
      <dl className="telloya-facts" data-state={data.metricState}>
        <div><dt>Period</dt><dd>{data.periodLabel}</dd></div>
        <div><dt>Included minutes</dt><dd>{data.includedMinutes ?? "Unavailable"}</dd></div>
        <div><dt>Used minutes</dt><dd>{data.usedMinutes ?? "Unavailable"}</dd></div>
        <div><dt>Remaining</dt><dd>{data.remainingMinutes ?? "Unavailable"}</dd></div>
        <div>
          <dt>Additional minutes</dt>
          <dd>
            {data.overageOptIn == null
              ? "Unavailable"
              : data.overageOptIn
                ? `Authorised${data.overageRateMinor != null ? ` at ${data.overageRateMinor}p per minute` : ""}${data.overageCapMinor != null ? ` up to £${(data.overageCapMinor / 100).toFixed(2)}` : ""}`
                : "Not authorised on this offer"}
          </dd>
        </div>
      </dl>
      <p className="telloya-asof">As of {when(data.asOf)}</p>
      {data.notes.length > 0 ? (
        <ul className="telloya-notes">
          {data.notes.map(note => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <p className="telloya-shared-links">
        <a href="/portal/payments">Open billing</a>
      </p>
    </div>
  )
}

export function TelloyaSettingsViewPanel({ data }: { data: TelloyaSettingsView }) {
  return (
    <div className="telloya-page">
      <TelloyaNav />
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <p className="portal-page-context">Telloya / Settings</p>
          <h1>Service settings</h1>
          <p className="lead">Read-only service configuration from your recorded arrangement.</p>
        </div>
      </header>
      <dl className="telloya-facts">
        <div><dt>Status</dt><dd>{data.statusLabel}</dd></div>
        <div><dt>Plan</dt><dd>{data.planLabel ?? "Unavailable"}</dd></div>
        <div><dt>Business</dt><dd>{data.businessName}</dd></div>
        <div><dt>Forwarding</dt><dd>{data.forwardingStatus ?? "Unavailable"}</dd></div>
      </dl>
      <section className="telloya-panel" aria-labelledby="telloya-locations-heading">
        <h2 id="telloya-locations-heading">Locations</h2>
        <ul>
          {data.locations.map(location => (
            <li key={location.selector}>{location.businessName} · {location.name}</li>
          ))}
        </ul>
      </section>
      <section className="telloya-panel" aria-labelledby="telloya-capabilities-heading">
        <h2 id="telloya-capabilities-heading">Receptionist capabilities</h2>
        <ul>
          {data.receptionistCapabilities.map(item => <li key={item}>{item}</li>)}
        </ul>
      </section>
      {data.notes.length > 0 ? (
        <ul className="telloya-notes">
          {data.notes.map(note => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <p className="telloya-shared-links">
        <a href={data.billingHref}>Billing and receipts</a>
        <a href={data.supportHref}>Contact support</a>
        <a href="/portal/account">Account</a>
      </p>
      <p className="telloya-asof">As of {when(data.asOf)}</p>
    </div>
  )
}
