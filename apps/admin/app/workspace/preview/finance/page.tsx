import Link from "next/link"
import { Badge, EmptyState, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic finance" }

export default function SyntheticFinance() {
  return <section className="page">
    <PageHeader title="Finance" description="Synthetic obligations, subscriptions, quotes and orders. No Stripe call is made. Counts here are the rows in this fixture, not a ledger total." />
    <div className="kpi-grid">
      <div className="kpi-card"><span className="kpi-label">Due in this fixture</span><strong className="kpi-value">£490.00</strong><span className="kpi-hint">Guided Relaunch · City Dental</span></div>
      <div className="kpi-card"><span className="kpi-label">Paid in this fixture</span><strong className="kpi-value">£1,200.00</strong><span className="kpi-hint">Managed Relaunch · Harbour Bakery</span></div>
      <div className="kpi-card"><span className="kpi-label">Payment exceptions</span><strong className="kpi-value">None</strong><span className="kpi-hint">No failed row in this fixture</span></div>
      <div className="kpi-card"><span className="kpi-label">Guard billing</span><strong className="kpi-value">Pending</strong><span className="kpi-hint">Pending is not paid protection</span></div>
    </div>
    <div className="record-tabs">
      <div className="section-nav" role="tablist" aria-label="Finance records">
        <label><input type="radio" name="finance-view" value="obligations" defaultChecked />Obligations</label>
        <label><input type="radio" name="finance-view" value="exceptions" />Exceptions</label>
        <label><input type="radio" name="finance-view" value="subscriptions" />Subscriptions</label>
        <label><input type="radio" name="finance-view" value="quotes" />Quotes</label>
      </div>
      <section className="panel" id="obligations">
        <h2>Payment obligations</h2>
        <div className="table-scroll" role="region" aria-label="Synthetic obligations" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Order</th><th scope="col">Service</th><th scope="col" className="num">Amount</th><th scope="col">Obligation</th><th scope="col">Customer</th></tr></thead>
            <tbody>
              <tr>
                <td><Link href="/workspace/preview/recovery/case">SO-204</Link></td>
                <td>Guided Relaunch</td>
                <td className="num">£490.00 GBP</td>
                <td><Badge tone="warning">Due</Badge></td>
                <td><Link href="/workspace/preview/recovery/case">City Dental</Link></td>
              </tr>
              <tr>
                <td>SO-188</td>
                <td>Managed Relaunch</td>
                <td className="num">£1,200.00 GBP</td>
                <td><Badge tone="success">Paid</Badge></td>
                <td>Harbour Bakery</td>
              </tr>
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
            <thead><tr><th scope="col">Location</th><th scope="col">Billing</th><th scope="col" className="num">Amount</th></tr></thead>
            <tbody><tr><td>High Street<br /><span className="muted">Westside Dental</span></td><td><Badge tone="warning">Pending</Badge></td><td className="num">£49.00 GBP</td></tr></tbody>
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
        <p className="muted">The quote list on the real page is capped at 100 returned rows. Catalogue administration is in <Link href="/workspace/preview/administration">Administration</Link>.</p>
      </section>
    </div>
  </section>
}
