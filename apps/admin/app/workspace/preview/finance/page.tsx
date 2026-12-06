import Link from "next/link"
import { Badge, EmptyState, Notice, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic finance" }

export default function SyntheticFinance() {
  return <section className="page">
    <PageHeader title="Finance" description="Synthetic obligations, subscriptions, quotes and orders. No Stripe call is made. Counts here are the rows in this fixture, not a ledger total." />
    <nav className="section-nav" aria-label="Finance records">
      <ul>
        <li><a href="#obligations" aria-current="page">Obligations</a></li>
        <li><a href="#exceptions">Exceptions</a></li>
        <li><a href="#subscriptions">Subscriptions</a></li>
        <li><a href="#quotes">Quotes</a></li>
      </ul>
    </nav>
    <Notice tone="info">The quote list on the real page is capped at 100 returned rows.</Notice>
    <section className="panel" id="obligations">
      <h2>Payment obligations</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic obligations" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Order</th><th scope="col">Service</th><th scope="col">Amount</th><th scope="col">Obligation</th><th scope="col">Customer</th></tr></thead>
          <tbody>
            <tr><td>SO-204</td><td>Guided Relaunch</td><td>£490.00 GBP</td><td>Due</td><td>City Dental</td></tr>
            <tr><td>SO-188</td><td>Managed Relaunch</td><td>£1,200.00 GBP</td><td>Paid</td><td>Harbour Bakery</td></tr>
          </tbody>
        </table>
      </div>
    </section>
    <section className="panel" id="exceptions">
      <h2>Payment exceptions</h2>
      <EmptyState>No failed or authentication-required obligation is in this fixture.</EmptyState>
      <p><Link href="/reports/payment_exceptions">Open the payment exceptions report</Link></p>
    </section>
    <section className="panel" id="subscriptions">
      <h2>Guard subscriptions</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic subscriptions" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Location</th><th scope="col">Billing</th><th scope="col">Amount</th></tr></thead>
          <tbody><tr><td>High Street<br /><span className="muted">Westside Dental</span></td><td><Badge tone="warning">Pending</Badge></td><td>£49.00 GBP</td></tr></tbody>
        </table>
      </div>
    </section>
    <section className="panel" id="quotes">
      <h2>Quotes</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic quotes" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Reference</th><th scope="col">Business</th><th scope="col">Service</th><th scope="col">Status</th></tr></thead>
          <tbody><tr><td>Q-318</td><td>City Dental</td><td>Guided Relaunch</td><td>Offered</td></tr></tbody>
        </table>
      </div>
      <p className="muted">Catalogue administration is in <Link href="/workspace/preview/administration">Administration</Link>, not in this list.</p>
    </section>
  </section>
}
