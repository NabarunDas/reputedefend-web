import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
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
  const [result, enquiries, setup, guard] = await Promise.all([
    ready ? loadSearch(q.slice(0, 100), cursor || null) as Promise<{
      status?: string; reason?: string; results?: Array<{ id: string; label: string; category: string; href: string }>; hasMore?: boolean; nextCursor?: string
    }> : Promise.resolve(null),
    ready ? listEnquiries({ state: "all", q: q.slice(0, 100), time: null, before: null, filter: "all" }) : Promise.resolve(null),
    ready && commercialSetupQueueEnabled() ? loadSetupQueue() : Promise.resolve(undefined),
    ready ? loadGuard() : Promise.resolve(null),
  ])
  const enquiryRows = (enquiries ?? []).slice(0, 20)
  const setupRows = (setup ?? []).filter(item => [item.businessName, item.customerName, item.reference].join(" ").toLowerCase().includes(needle)).slice(0, 20)
  const guardSubscriptions = (guard?.subscriptions ?? []).filter(item => [item.businessName, item.customerName, item.locationName].filter(Boolean).join(" ").toLowerCase().includes(needle)).slice(0, 20)
  return <section className="page">
    <PageHeader title="Search" description="Customers, businesses, locations, cases, enquiries, and subscriptions already on record." />
    <form method="get" className="filters" role="search">
      <label>Query<input name="q" minLength={2} maxLength={100} defaultValue={q} autoComplete="off" /></label>
      <button>Search</button>
    </form>
    {q && q.length < 2 && <p role="status">Enter at least two characters.</p>}
    {result?.status === "invalid" && <p role="status">{result.reason === "invalid_cursor" ? "That page link is invalid." : "The search query is not valid."}</p>}
    {result?.status === "success" && !result.results?.length && enquiryRows.length === 0 && setupRows.length === 0 && guardSubscriptions.length === 0 && <EmptyState>No matching records in the allowed fields.</EmptyState>}
    {!!result?.results?.length && <section className="panel">
      <h2>Results</h2>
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
        <span className="muted">{row.source === "telloya" ? "Telloya enquiry" : "Enquiry"}</span>
        <span className="search-workspace">{row.source === "telloya" ? "Opens in Telloya" : "Opens in ProfileRelaunch"}</span>
      </li>)}</ul>
      {(enquiries?.length ?? 0) > 20 && <p className="pagination"><Link href={`/enquiries?q=${encodeURIComponent(q)}&state=all`}>Older enquiry matches</Link></p>}
    </section>}
    {ready && <section className="panel">
      <h2>Subscriptions</h2>
      {setup === undefined ? <p>The setup queue is not enabled, so Telloya subscriptions in setup were not searched.</p> : setup === null ? <p>The setup queue could not be read.</p> : setupRows.length === 0 ? <p>No paid subscription in setup matches this query.</p> : (
        <ul className="search-results">{setupRows.map(item => <li key={item.subscriptionId ?? item.reference}>
          <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
          <span className="muted">{item.product} setup</span>
          <span className="search-workspace">Opens in Telloya</span>
        </li>)}</ul>
      )}
      {guardSubscriptions.length > 0 && <ul className="search-results">{guardSubscriptions.map(item => <li key={item.id}>
        <Link href="/guard/businesses">{item.businessName || item.locationName || "Guard subscription"}</Link>
        <span className="muted">Guard subscription · {item.lifecycleState}</span>
        <span className="search-workspace">Opens in Relaunch Guard</span>
      </li>)}</ul>}
    </section>}
  </section>
}
