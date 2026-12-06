import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import { loadOrders, loadQuotes } from "@/lib/commerce/queries"
import { formatGbp, orderStateLabel, quoteStatusLabel, serviceLabel } from "@/lib/commerce/model"
import { loadGuard } from "@/lib/guard/queries"
import { billingStateLabel } from "@/lib/guard/model"
import { loadMoney } from "@/lib/payments/queries"
import { obligationLabel } from "@/lib/payments/model"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, Notice, PageHeader } from "../ui"

export const metadata = { title: "Finance" }

const views = ["summary", "obligations", "subscriptions", "quotes", "orders", "exceptions"] as const
type FinanceView = (typeof views)[number]

function selected(value: string | string[] | undefined): FinanceView {
  const raw = Array.isArray(value) ? value[0] : value
  return views.includes(raw as FinanceView) ? raw as FinanceView : "summary"
}

const exceptionStates = new Set(["FAILED", "AUTHENTICATION_REQUIRED"])

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  await requireStaff()
  const view = selected((await searchParams).view)
  const [money, quotes, orders, guard] = await Promise.all([
    loadMoney(),
    loadQuotes(null, null),
    loadOrders(),
    loadGuard(),
  ])
  const exceptions = money.orders.filter(order => exceptionStates.has(order.obligationState ?? ""))
  const subscriptions = guard.subscriptions || []
  return <section className="page">
    <PageHeader title="Finance" description="Payment obligations, Guard subscriptions, quotes and service orders already on record. Catalogue administration is in Administration. These lists are the rows each read returned, not a complete ledger." />
    <nav className="section-nav" aria-label="Finance records">
      <ul>
        {views.map(item => <li key={item}>
          <Link href={item === "summary" ? "/finance" : `/finance?view=${item}`} aria-current={item === view ? "page" : undefined}>
            {item === "summary" ? "Summary" : item[0].toUpperCase() + item.slice(1)}
          </Link>
        </li>)}
      </ul>
    </nav>
    <Notice tone="info">Quotes are capped at 100 returned rows. A count on this page is the size of the returned list.</Notice>
    {view === "summary" && <div className="kpi-grid">
      <Link className="kpi-card" href="/finance?view=obligations"><span className="kpi-label">Obligations returned</span><strong className="kpi-value">{money.orders.length}</strong><span className="kpi-hint">Payment list</span></Link>
      <Link className="kpi-card" href="/finance?view=exceptions"><span className="kpi-label">Failed or authentication required</span><strong className="kpi-value">{exceptions.length}</strong><span className="kpi-hint">On the payment list, not the period report</span></Link>
      <Link className="kpi-card" href="/finance?view=subscriptions"><span className="kpi-label">Guard subscriptions returned</span><strong className="kpi-value">{subscriptions.length}</strong><span className="kpi-hint">Active is not the same as paid</span></Link>
      <Link className="kpi-card" href="/finance?view=quotes"><span className="kpi-label">Quotes returned</span><strong className="kpi-value">{quotes.quotes.length}</strong><span className="kpi-hint">Capped list</span></Link>
    </div>}
    {(view === "summary" || view === "obligations") && <section className="panel">
      <h2>Payment obligations</h2>
      {money.orders.length === 0 ? <EmptyState>No payment obligations were returned.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Payment obligations" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Order</th><th scope="col">Service</th><th scope="col">Amount</th><th scope="col">Obligation</th><th scope="col">Customer</th></tr></thead>
            <tbody>{money.orders.map(order => <tr key={order.orderId}>
              <td><Link href="/money#service-orders">{order.orderRef}</Link></td>
              <td>{serviceLabel(order.serviceCode)}</td>
              <td>{formatGbp(order.amountMinor)} {order.currency}</td>
              <td>{obligationLabel(order.obligationState)}</td>
              <td><Link href={`/records/client/${order.customerId}`}>Customer record</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
      <p><Link href="/money#service-orders">Open the existing money commands</Link></p>
    </section>}
    {(view === "summary" || view === "exceptions") && <section className="panel">
      <h2>Payment exceptions</h2>
      <p className="muted">Failed and authentication-required obligations on the payment list. The period report remains the exception record. This page does not mark anything paid.</p>
      {exceptions.length === 0 ? <EmptyState>No failed or authentication-required obligation was on the payment list.</EmptyState> : (
        <ul>{exceptions.map(order => <li key={order.orderId}>{order.orderRef} · {obligationLabel(order.obligationState)} · <Link href={`/records/client/${order.customerId}`}>Customer</Link></li>)}</ul>
      )}
      <p><Link href="/reports/payment_exceptions">Open the payment exceptions report</Link></p>
    </section>}
    {(view === "summary" || view === "subscriptions") && <section className="panel">
      <h2>Guard subscriptions</h2>
      {subscriptions.length === 0 ? <EmptyState>No Guard subscription was returned.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Guard subscriptions" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Location</th><th scope="col">Billing</th><th scope="col">Amount</th><th scope="col">Customer</th></tr></thead>
            <tbody>{subscriptions.map(row => <tr key={row.id}>
              <td>{row.locationName || "Location not named"}<br /><span className="muted">{row.businessName}</span></td>
              <td><Badge>{billingStateLabel(row.billingState || "PENDING")}</Badge></td>
              <td>{formatGbp(row.amountMinor)} {row.currency}</td>
              <td><Link href={`/records/client/${row.customerId}`}>Customer record</Link> · <Link href="/guard/businesses">Coverage</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>}
    {(view === "quotes" || view === "orders") && view === "quotes" && <section className="panel">
      <h2>Quotes</h2>
      {quotes.quotes.length === 0 ? <EmptyState>No quotes were returned. The list is capped at 100, so this is not a statement that none exist beyond it.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Quotes" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Reference</th><th scope="col">Business</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Customer</th></tr></thead>
            <tbody>{quotes.quotes.map(quote => <tr key={quote.id}>
              <td><Link href="/commercial?tab=quotes">{quote.publicRef}</Link></td>
              <td>{quote.businessName}</td>
              <td>{quote.currentVersion?.serviceName || serviceLabel(quote.currentVersion?.serviceCode || "")}</td>
              <td>{quoteStatusLabel(quote.status)}</td>
              <td><Link href={`/records/client/${quote.customerId}`}>Customer record</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>}
    {view === "orders" && <section className="panel">
      <h2>Service orders</h2>
      {orders.orders.length === 0 ? <EmptyState>No service orders were returned.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Service orders" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Order</th><th scope="col">Business</th><th scope="col">Service</th><th scope="col">State</th><th scope="col">Accepted</th><th scope="col">Context</th></tr></thead>
            <tbody>{orders.orders.map(order => <tr key={order.id}>
              <td><Link href="/commercial?tab=orders">{order.publicRef}</Link></td>
              <td>{order.businessName}</td>
              <td>{serviceLabel(order.serviceCode)}</td>
              <td>{orderStateLabel(order.state)}</td>
              <td>{ukDate(order.acceptedAt)}</td>
              <td>{order.caseId ? <Link href={`/cases/${order.caseId}`}>{order.caseReference || "Case"}</Link> : "No case"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>}
    <p className="muted">Legal approval stays on solicitor approval. Stripe commands stay on the money record. Catalogue versions are in <Link href="/administration/catalogue">Business configuration</Link>.</p>
  </section>
}
