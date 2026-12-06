import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic customer 360" }

export default function SyntheticCustomers() {
  return <section className="page">
    <PageHeader title="James Carter" description="Customer record. Products are the records already linked to this customer." />
    <dl className="entity-meta">
      <div><dt>Customer</dt><dd>James Carter</dd></div>
      <div><dt>Business</dt><dd>ABC Plumbing</dd></div>
      <div><dt>Locations</dt><dd>Gloucester, Cheltenham</dd></div>
      <div><dt>Products</dt><dd>Telloya</dd></div>
    </dl>
    <section className="panel" id="work">
      <h2>Existing work</h2>
      <ul className="attention-list">
        <li>
          <div>
            <span>Telloya setup VC-26-W6WUPJ</span>
            <p>Confirm business preferences</p>
          </div>
          <Badge tone="warning">In setup</Badge>
        </li>
      </ul>
    </section>
    <section className="panel">
      <h2>Communications and documents</h2>
      <p>This customer read has no message or document list of its own. Case correspondence stays on the case.</p>
    </section>
  </section>
}
