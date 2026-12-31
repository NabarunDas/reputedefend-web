import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { allocatedNumberLabel, setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { enquiryStates } from "@/lib/enquiries/model"
import { listEnquiries } from "@/lib/enquiries/queries"
import { loadGuard } from "@/lib/guard/queries"
import { requireStaff } from "@/lib/require-staff"
import { loadSearch } from "@/lib/reports/queries"
import { EmptyState, PageHeader } from "../ui"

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
  const needle = q.toLowerCase()
  const [result, enquiries, setup, guard, operations] = await Promise.all([
    ready ? loadSearch(q.slice(0, 100), cursor || null) as Promise<{
      status?: string; reason?: string; results?: Array<{ id: string; label: string; category: string; href: string }>; hasMore?: boolean; nextCursor?: string
    }> : Promise.resolve(null),
    ready ? listEnquiries({ state: "all", q: q.slice(0, 100), time: null, before: null, filter: "all" }) : Promise.resolve(null),
    ready && commercialSetupQueueEnabled() ? loadSetupQueue() : Promise.resolve(undefined),
    ready ? loadGuard() : Promise.resolve(null),
    ready ? loadTelloyaOperations() : Promise.resolve(null),
  ])
  const enquiryRows = (enquiries ?? []).slice(0, 20)
  const setupRows = (setup ?? []).filter(item => [item.businessName, item.customerName, item.reference, item.product, ...item.locations.map(location => location.locationName)].join(" ").toLowerCase().includes(needle)).slice(0, 20)
  const guardSubscriptions = (guard?.subscriptions ?? []).filter(item => [item.businessName, item.customerName, item.locationName].filter(Boolean).join(" ").toLowerCase().includes(needle)).slice(0, 20)
  const operationRows = (operations ?? []).filter(item => [item.businessName, item.locationName, item.e164].join(" ").toLowerCase().includes(needle)).slice(0, 20)
  return <section className="page">
    <PageHeader title="Search" description="Customers, businesses, locations, cases, enquiries, and subscriptions already on record." />
    <form method="get" className="filters" role="search">
      <label>Query<input name="q" minLength={2} maxLength={100} defaultValue={q} autoComplete="off" /></label>
      <button>Search</button>
    </form>
    {q && q.length < 2 && <p role="status">Enter at least two characters. Try a business or customer name, or a case, enquiry or subscription reference.</p>}
    {result?.status === "invalid" && <p role="status">{result.reason === "invalid_cursor" ? "That page link is invalid." : "The search query is not valid."}</p>}
    {ready && ((result != null && result.status !== "success" && result.status !== "invalid") || setup === null || guard === null || operations === null) && (
      <p role="status">Some search sources could not be read. Matches below are only from sources that responded.</p>
    )}
    {result?.status === "success" && !result.results?.length && enquiryRows.length === 0 && setupRows.length === 0 && guardSubscriptions.length === 0 && operationRows.length === 0 && setup !== null && guard !== null && operations !== null && (
      <EmptyState>
        No matching records for “{q}” in the allowed fields. Try a business or customer name, or a case, enquiry or subscription reference.{" "}
        <Link href="/search">Clear search</Link>
      </EmptyState>
    )}
    {!!result?.results?.length && <section className="panel">
      <h2>Results</h2>
      <p className="muted">The shared index returns the record label, type and link. Customer, location and status are shown on the enquiry, setup and subscription matches below, where those relationships are on the record.</p>
      <ul className="search-results">{result.results.map(item => <li key={`${item.category}-${item.id}`}>
        <Link href={item.href}>{item.label}</Link>
        <span className="muted">{item.category}</span>
        <span className="search-workspace">{workspaceHint(item.href)}</span>
      </li>)}</ul>
      {result.hasMore && result.nextCursor && <p className="pagination"><Link href={`/search?q=${encodeURIComponent(q)}&cursor=${encodeURIComponent(result.nextCursor)}`}>View more</Link></p>}
    </section>}
    {ready && enquiryRows.length > 0 && <section className="panel">
      <h2>Enquiries</h2>
      <ul className="search-results">{enquiryRows.map(row => <li key={row.id}>
        <Link href={`/enquiries/${row.id}`}>{row.business || row.name || row.enquiryRef || "Enquiry"}</Link>
        <span className="muted">{[row.name, row.enquiryRef, enquiryStates[row.status] ?? row.status].filter(Boolean).join(" · ")}</span>
        <span className="muted">{row.source === "telloya" ? "Telloya enquiry" : "Enquiry"}</span>
        <span className="search-workspace">{row.source === "telloya" ? "Opens the Telloya enquiry" : "Opens in ProfileRelaunch"}</span>
      </li>)}</ul>
      {(enquiries?.length ?? 0) > 20 && <p className="pagination"><Link href={`/enquiries?q=${encodeURIComponent(q)}&state=all`}>Older enquiry matches</Link></p>}
    </section>}
    {ready && <section className="panel">
      <h2>Subscriptions</h2>
      {setup === undefined ? <p>The setup queue is not enabled, so Telloya subscriptions in setup were not searched.</p> : setup === null ? <p>The setup queue could not be read.</p> : setupRows.length === 0 ? <p>No paid subscription in setup matches this query.</p> : (
        <ul className="search-results">{setupRows.map(item => <li key={item.subscriptionId ?? item.reference}>
          <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
          <span className="muted">{[item.customerName, item.locations.map(location => location.locationName).filter(Boolean).join(", ") || "No location", item.product, item.reference, setupServiceLabel(item)].filter(Boolean).join(" · ")}</span>
          <span className="search-workspace">Opens in Telloya setup</span>
        </li>)}</ul>
      )}
      {operationRows.length > 0 && <>
        <h3>Allocated numbers</h3>
        <p className="muted">These are configuration records. A number or an agent reference is not a live service.</p>
        <ul className="search-results">{operationRows.map(item => <li key={`${item.subscriptionId}:${item.environment}:${item.e164}`}>
          <Link href="/telloya/calls">{item.businessName}</Link>
          <span className="muted">{[item.locationName, "Telloya", item.e164, allocatedNumberLabel(item.agentBound)].join(" · ")}</span>
          <span className="search-workspace">Opens call operations</span>
        </li>)}</ul>
      </>}
      {guardSubscriptions.length > 0 && <ul className="search-results">{guardSubscriptions.map(item => <li key={item.id}>
        <Link href="/guard/businesses">{item.businessName || item.locationName || "Guard subscription"}</Link>
        <span className="muted">{[item.customerName, item.locationName, "Relaunch Guard", item.lifecycleState].filter(Boolean).join(" · ")}</span>
        <span className="search-workspace">Opens in Relaunch Guard</span>
      </li>)}</ul>}
    </section>}
  </section>
}
