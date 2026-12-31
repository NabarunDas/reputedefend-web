import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { enquiryStates } from "@/lib/enquiries/model"
import { listEnquiries } from "@/lib/enquiries/queries"
import { loadGuardSearch } from "@/lib/guard/queries"
import { requireStaff } from "@/lib/require-staff"
import { loadSearch } from "@/lib/reports/queries"
import { EmptyState, PageHeader } from "../ui"
import { collectSearchSources, presentSearch, retrySearchHref } from "./search-workspace"

export const metadata = { title: "Search" }

function workspaceHint(href: string): string {
  if (href.startsWith("/cases") || href.startsWith("/enquiries")) return "Opens in ProfileRelaunch"
  if (href.startsWith("/guard")) return "Opens in Relaunch Guard"
  if (href.startsWith("/telloya") || href.startsWith("/commercial/setup") || href.startsWith("/operations/telloya")) return "Opens in Telloya"
  if (href.startsWith("/records")) return "Opens in Customers"
  if (href.startsWith("/administration") || href.includes("tab=catalogue")) return "Opens in Administration"
  if (href.startsWith("/money") || href.startsWith("/commercial")) return "Opens in Finance"
  return "Opens in Admin"
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff()
  const query = await searchParams
  const q = String(Array.isArray(query.q) ? query.q[0] : query.q || "").trim()
  const cursor = String(Array.isArray(query.cursor) ? query.cursor[0] : query.cursor || "")
  const ready = q.length >= 2
  const view = presentSearch(q, await collectSearchSources(ready, commercialSetupQueueEnabled(), {
    search: () => loadSearch(q.slice(0, 100), cursor || null),
    enquiries: () => listEnquiries({ state: "all", q: q.slice(0, 100), time: null, before: null, filter: "all" }),
    setup: () => loadSetupQueue(),
    guard: () => loadGuardSearch(),
    operations: () => loadTelloyaOperations(),
  }))
  const retry = retrySearchHref(q, cursor, view.indexInvalid?.reason !== "invalid_cursor")
  return <section className="page">
    <PageHeader title="Search" description="Customers, businesses, locations, cases, enquiries, and subscriptions already on record." />
    <form method="get" className="filters" role="search">
      <label>Query<input name="q" minLength={2} maxLength={100} defaultValue={q} autoComplete="off" /></label>
      <button>Search</button>
    </form>
    {q && q.length < 2 && <p role="status">Enter at least two characters. Try a business or customer name, or a case, enquiry or subscription reference.</p>}
    {view.indexInvalid && <p role="status">{view.indexInvalid.reason === "invalid_cursor" ? "That page link is invalid." : "The search query is not valid."}</p>}
    {ready && view.allSourcesUnavailable && (
      <p role="status">None of the search sources could be read. This is not a complete search result. <Link href={retry}>Try search again</Link></p>
    )}
    {ready && view.sourcesUnavailable && !view.allSourcesUnavailable && (
      <p role="status">Some search sources could not be read. Matches below are only from sources that responded. <Link href={retry}>Try search again</Link></p>
    )}
    {ready && view.searchedOnlyEmpty && (
      <EmptyState>
        No matching records for “{q}” in the sources that were searched. The setup queue is not enabled, so Telloya subscriptions in setup were not searched.{" "}
        <Link href="/search">Clear search</Link>
      </EmptyState>
    )}
    {view.completeMiss && (
      <EmptyState>
        No matching records for “{q}” in the allowed fields. Try a business or customer name, or a case, enquiry or subscription reference.{" "}
        <Link href="/search">Clear search</Link>
      </EmptyState>
    )}
    {!!view.index?.results.length && <section className="panel">
      <h2>Results</h2>
      <p className="muted">The shared index returns the record label, type and link. Customer, location and status are shown on the enquiry, setup and subscription matches below, where those relationships are on the record.</p>
      <ul className="search-results">{view.index.results.map(item => <li key={`${item.category}-${item.id}`}>
        <Link href={item.href}>{item.label}</Link>
        <span className="muted">{item.category}</span>
        <span className="search-workspace">{workspaceHint(item.href)}</span>
      </li>)}</ul>
      {view.index.hasMore && view.index.nextCursor && <p className="pagination"><Link href={`/search?q=${encodeURIComponent(q)}&cursor=${encodeURIComponent(view.index.nextCursor)}`}>View more</Link></p>}
    </section>}
    {ready && view.enquiryRows.length > 0 && <section className="panel">
      <h2>Enquiries</h2>
      <ul className="search-results">{view.enquiryRows.map(row => <li key={row.id}>
        <Link href={`/enquiries/${row.id}`}>{row.business || row.name || row.enquiryRef || "Enquiry"}</Link>
        <span className="muted">{[row.name, row.enquiryRef, enquiryStates[row.status as keyof typeof enquiryStates] ?? row.status].filter(Boolean).join(" · ")}</span>
        <span className="muted">{row.source === "telloya" ? "Telloya enquiry" : "Enquiry"}</span>
        <span className="search-workspace">{row.source === "telloya" ? "Opens the Telloya enquiry" : "Opens in ProfileRelaunch"}</span>
      </li>)}</ul>
      {view.enquiryTotal > 20 && <p className="pagination"><Link href={`/enquiries?q=${encodeURIComponent(q)}&state=all`}>Older enquiry matches</Link></p>}
    </section>}
    {ready && <section className="panel">
      <h2>Subscriptions</h2>
      {view.setupNotSearched ? <p>The setup queue is not enabled, so Telloya subscriptions in setup were not searched.</p> : view.setupUnavailable || view.allSourcesUnavailable ? <p>The setup queue could not be read.</p> : view.setupRows.length === 0 ? <p>No paid subscription in setup matches this query.</p> : (
        <ul className="search-results">{view.setupRows.map(item => <li key={item.subscriptionId ?? item.reference}>
          <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
          <span className="muted">{[item.customerName, item.locations.map(location => location.locationName).filter(Boolean).join(", ") || "No location", item.product, item.reference, setupServiceLabel(item)].filter(Boolean).join(" · ")}</span>
          <span className="search-workspace">Opens in Telloya setup</span>
        </li>)}</ul>
      )}
      {view.operationRows.length > 0 && <>
        <h3>Allocated numbers</h3>
        <p className="muted">These are configuration records. A number or an agent reference is not a live service.</p>
        <ul className="search-results">{view.operationRows.map(item => <li key={`${item.subscriptionId}:${item.environment}:${item.e164}`}>
          <Link href="/telloya/calls">{item.businessName}</Link>
          <span className="muted">{[item.locationName, "Telloya", item.e164, allocatedNumberLabel(item.agentBound)].join(" · ")}</span>
          <span className="search-workspace">Opens call operations</span>
        </li>)}</ul>
      </>}
      {view.guardSubscriptions.length > 0 && <ul className="search-results">{view.guardSubscriptions.map(item => <li key={item.id}>
        <Link href="/guard/businesses">{item.businessName || item.locationName || "Guard subscription"}</Link>
        <span className="muted">{[item.customerName, item.locationName, "Relaunch Guard", item.lifecycleState].filter(Boolean).join(" · ")}</span>
        <span className="search-workspace">Opens in Relaunch Guard</span>
      </li>)}</ul>}
    </section>}
  </section>
}
