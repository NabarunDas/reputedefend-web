import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { setupActionLabel } from "@/lib/commercial/setup-journey"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { loadQuotes } from "@/lib/commerce/queries"
import { quoteStatusLabel } from "@/lib/commerce/model"
import { loadGuard } from "@/lib/guard/queries"
import { coverageStateLabel } from "@/lib/guard/model"
import { loadMoney } from "@/lib/payments/queries"
import { obligationLabel } from "@/lib/payments/model"
import { EmptyState, Notice } from "../ui"

function isRedirect(error: unknown): boolean {
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest?: unknown }).digest) : ""
  return digest.includes("NEXT_REDIRECT")
}

async function read<T>(task: Promise<T>): Promise<T | "unavailable"> {
  try {
    return await task
  } catch (error) {
    if (isRedirect(error)) throw error
    return "unavailable"
  }
}

/**
 * Records that already carry this customer's id.
 * A matching business name is not a relationship, so it is not used here.
 */
export async function ClientContext({ customerId, businessIds }: { customerId: string; businessIds: string[] }) {
  const setupEnabled = commercialSetupQueueEnabled()
  const [guard, money, quotes, setup] = await Promise.all([
    read(loadGuard()),
    read(loadMoney()),
    read(loadQuotes(null, null)),
    setupEnabled ? read(loadSetupQueue()) : Promise.resolve("disabled" as const),
  ])
  const owned = new Set(businessIds)
  const locations = guard === "unavailable" ? "unavailable" : guard.locations.filter(location => owned.has(location.businessId))
  const requests = guard === "unavailable" ? "unavailable" : guard.requests.filter(request => request.customerId === customerId)
  const coverages = guard === "unavailable" ? "unavailable" : guard.coverages.filter(coverage => coverage.customerId === customerId)
  const subscriptions = guard === "unavailable" ? "unavailable" : (guard.subscriptions || []).filter(row => row.customerId === customerId)
  const payments = money === "unavailable" ? "unavailable" : money.orders.filter(order => order.customerId === customerId)
  const customerQuotes = quotes === "unavailable" ? "unavailable" : quotes.quotes.filter(quote => quote.customerId === customerId)
  const telloya = setup === "disabled" || setup === "unavailable" || setup === null
    ? setup
    : setup.filter(item => item.customerId === customerId)

  return <>
    <section className="panel" id="locations">
      <h2>Locations</h2>
      <p className="muted">Locations of businesses this customer has a recorded relationship with. A submitted business name is not included.</p>
      {locations === "unavailable" ? <Notice tone="warning">Locations could not be read.</Notice> : locations.length === 0 ? <EmptyState>No location is recorded on a related business.</EmptyState> : (
        <ul>{locations.map(location => <li key={location.id}><Link href={`/records/location/${location.id}`}>{location.name || location.id}</Link></li>)}</ul>
      )}
    </section>
    <section className="panel">
      <h2>Relaunch Guard</h2>
      {requests === "unavailable" || coverages === "unavailable" || subscriptions === "unavailable" ? <Notice tone="warning">Guard records could not be read.</Notice> : <>
        {!requests.length && !coverages.length && !subscriptions.length ? <EmptyState>No Guard request, coverage or subscription is recorded for this customer.</EmptyState> : null}
        {!!requests.length && <ul>{requests.map(request => <li key={request.id}>{request.businessName} · {request.status} · <Link href="/guard/enquiries">Open enquiries</Link></li>)}</ul>}
        {!!coverages.length && <ul>{coverages.map(coverage => <li key={coverage.id}>{coverage.locationName} · {coverageStateLabel(coverage.state)} · <Link href="/guard/businesses">Open coverage</Link></li>)}</ul>}
        {!!subscriptions.length && <p>{subscriptions.length} Guard subscription{subscriptions.length === 1 ? "" : "s"} on record. <Link href="/finance?view=subscriptions">Open subscriptions</Link></p>}
      </>}
    </section>
    <section className="panel">
      <h2>Telloya</h2>
      {telloya === "disabled" ? <p>The setup queue is not enabled, so this customer’s Telloya subscriptions were not read. That is disabled, not zero.</p> : telloya === "unavailable" || telloya === null ? <Notice tone="warning">The setup queue could not be read.</Notice> : telloya.length === 0 ? <EmptyState>No paid subscription on the setup queue has this customer id. A subscription with no customer id is not matched by name.</EmptyState> : (
        <ul>{telloya.map(item => <li key={item.subscriptionId ?? item.reference}>{item.product} · {item.businessName} · {item.locations.map(location => location.locationName).join(", ") || "No location"} · <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.reference}</Link> · {setupActionLabel(item)}</li>)}</ul>
      )}
    </section>
    <section className="panel">
      <h2>Payments and quotes</h2>
      {payments === "unavailable" ? <Notice tone="warning">Payments could not be read.</Notice> : payments.length === 0 ? <EmptyState>No payment obligation on the returned list has this customer id.</EmptyState> : (
        <ul>{payments.map(order => <li key={order.orderId}>{order.orderRef} · {obligationLabel(order.obligationState)} · <Link href="/money#service-orders">Money record</Link></li>)}</ul>
      )}
      {customerQuotes === "unavailable" ? <Notice tone="warning">Quotes could not be read.</Notice> : customerQuotes.length === 0 ? <p className="muted">No quote on the returned list, which is capped at 100, has this customer id.</p> : (
        <ul>{customerQuotes.map(quote => <li key={quote.id}>{quote.publicRef} · {quoteStatusLabel(quote.status)} · <Link href="/commercial?tab=quotes">Quotes</Link></li>)}</ul>
      )}
    </section>
    <section className="panel">
      <h2>Communications and documents</h2>
      <p>Case correspondence is opened from the case. This customer read has no message or document list of its own.</p>
      <p>Documents stay on the document register. There is no customer-scoped document projection on this page.</p>
      <p><Link href="/documents">Open the document register</Link></p>
    </section>
  </>
}
