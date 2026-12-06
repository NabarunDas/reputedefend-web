import Link from "next/link"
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
  const result = q.length >= 2 ? await loadSearch(q.slice(0, 100), cursor || null) as {
    status?: string; reason?: string; results?: Array<{ id: string; label: string; category: string; href: string }>; hasMore?: boolean; nextCursor?: string
  } : null
  return <section className="page">
    <PageHeader title="Search" description="Customers, businesses, locations, cases, verified email and invoice references. Results open the workspace that already owns the record. Enquiry and Telloya subscription search is not in this index." />
    <form method="get" className="filters" role="search">
      <label>Query<input name="q" minLength={2} maxLength={100} defaultValue={q} autoComplete="off" /></label>
      <button>Search</button>
    </form>
    {q && q.length < 2 && <p role="status">Enter at least two characters.</p>}
    {result?.status === "invalid" && <p role="status">{result.reason === "invalid_cursor" ? "That page link is invalid." : "The search query is not valid."}</p>}
    {result?.status === "success" && !result.results?.length && <EmptyState>No matching records in the allowed fields.</EmptyState>}
    {!!result?.results?.length && <section className="panel">
      <h2>Results</h2>
      <ul className="search-results">{result.results.map(item => <li key={`${item.category}-${item.id}`}>
        <Link href={item.href}>{item.label}</Link>
        <span className="muted">{item.category}</span>
        <span className="search-workspace">{workspaceHint(item.href)}</span>
      </li>)}</ul>
      {result.hasMore && result.nextCursor && <p className="pagination"><Link href={`/search?q=${encodeURIComponent(q)}&cursor=${encodeURIComponent(result.nextCursor)}`}>View more</Link></p>}
    </section>}
  </section>
}
