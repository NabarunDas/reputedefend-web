import Link from "next/link"
import { Badge } from "../../../ui"

export const metadata = { title: "Synthetic customer 360" }

export default function SyntheticCustomers() {
  return <section className="page customer-profile">
    <header className="entity-header">
      <div>
        <p className="eyebrow">Customer</p>
        <h1>James Carter</h1>
        <p>ABC Plumbing · Gloucester and Cheltenham · Telloya</p>
      </div>
      <Badge tone="warning">In setup</Badge>
    </header>
    <p className="setup-outstanding">Outstanding: confirm business preferences for Cheltenham. Gloucester is already recorded.</p>
    <div className="profile-grid">
      <section className="panel">
        <h2>Identity</h2>
        <dl className="entity-meta">
          <div><dt>Customer</dt><dd>James Carter</dd></div>
          <div><dt>Business</dt><dd>ABC Plumbing</dd></div>
          <div><dt>Product</dt><dd>Telloya</dd></div>
          <div><dt>Reference</dt><dd>VC-26-W6WUPJ</dd></div>
        </dl>
      </section>
      <section className="panel">
        <h2>Services</h2>
        <ul className="attention-list">
          <li>
            <div>
              <Link href="/workspace/preview/telloya/setup">Telloya setup VC-26-W6WUPJ</Link>
              <p>Confirm business preferences for Cheltenham</p>
            </div>
            <Badge tone="warning">In setup</Badge>
          </li>
        </ul>
      </section>
      <section className="panel">
        <h2>Business relationship</h2>
        <p>James Carter is the customer recorded for ABC Plumbing. This fixture links Telloya only. No other business relationship is on the record.</p>
      </section>
      <section className="panel">
        <h2>Locations</h2>
        <div className="table-scroll" role="region" aria-label="Customer locations" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Location</th><th scope="col">Preference record</th></tr></thead>
            <tbody>
              <tr><td>Gloucester</td><td>Recorded</td></tr>
              <tr className="is-outstanding"><td>Cheltenham</td><td>Outstanding</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Messages</h2>
        <p>No customer-scoped message list is on this record. Case correspondence stays on the case.</p>
      </section>
      <section className="panel">
        <h2>Documents</h2>
        <p>No customer-scoped document list is on this record.</p>
      </section>
      <section className="panel">
        <h2>Payments</h2>
        <p>Payment for this subscription is verified. A ledger for this customer is not on this preview.</p>
      </section>
      <section className="panel">
        <h2>History</h2>
        <p>Setup started after the verified payment. No other product is linked to this customer in the fixture.</p>
      </section>
    </div>
  </section>
}
