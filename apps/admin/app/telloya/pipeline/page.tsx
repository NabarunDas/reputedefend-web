import Link from "next/link"
import { loadOrders, loadQuotes } from "@/lib/commerce/queries"
import { quoteStatusLabel } from "@/lib/commerce/model"
import { requireStaff } from "@/lib/require-staff"
import { EmptyState, PageHeader } from "../../ui"

export const metadata = { title: "Sales pipeline" }

const stages = ["DRAFT", "OFFERED", "ACCEPTED", "DECLINED", "EXPIRED", "SUPERSEDED", "CANCELLED"] as const

export default async function TelloyaPipelinePage() {
  await requireStaff()
  const [quotes, orders] = await Promise.all([loadQuotes(null, null), loadOrders()])
  const counts = new Map(stages.map(status => [status, quotes.quotes.filter(quote => quote.status === status).length]))
  return <section className="page">
    <PageHeader title="Sales pipeline" description="Commercial stages already on the quote and order records. A demonstration is the setup consultation after payment, not a separate quote status. This page does not create a second customer." />
    <ol className="pipeline">
      <li><h2>Enquiry</h2><p>New contact is still the enquiry queue.</p><Link href="/enquiries">Open enquiries</Link></li>
      {stages.map(status => <li key={status}>
        <h2>{quoteStatusLabel(status)}</h2>
        <p>{counts.get(status) ?? 0} on the current quote list.</p>
        <Link href={`/commercial?tab=quotes&status=${status}`}>Open {quoteStatusLabel(status).toLowerCase()} quotes</Link>
      </li>)}
      <li>
        <h2>Service order</h2>
        <p>{orders.orders.length} service order{orders.orders.length === 1 ? "" : "s"} on the current list.</p>
        <Link href="/commercial?tab=orders">Open orders</Link>
      </li>
      <li>
        <h2>Payment</h2>
        <p>Obligations, receipts and exceptions stay in Finance. Catalogue editing stays in Administration.</p>
        <Link href="/finance">Open Finance</Link>
      </li>
    </ol>
    {quotes.quotes.length === 0 ? <EmptyState>No quotes are on the current list. That is the list result, not a new pipeline.</EmptyState> : null}
  </section>
}
