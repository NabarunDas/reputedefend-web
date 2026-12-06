import Link from "next/link"
import { EmptyState, PageHeader } from "../../../../ui"

export const metadata = { title: "Synthetic sales pipeline" }

export default function SyntheticPipeline() {
  return <section className="page">
    <PageHeader title="Sales pipeline" description="Telloya-channel enquiries, then paid customer setup." actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>} />
    <div className="record-tabs">
      <div className="section-nav" role="tablist" aria-label="Product">
        <label><input type="radio" name="pipeline-product" value="telloya" defaultChecked />Telloya</label>
        <label><input type="radio" name="pipeline-product" value="complete" />Complete</label>
        <label><input type="radio" name="pipeline-product" value="unclassified" />Unclassified</label>
      </div>
      <div id="pipeline-telloya">
        <div className="table-scroll" role="region" aria-label="Synthetic Telloya opportunities" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Commercial stage</th><th scope="col">Next action</th></tr></thead>
            <tbody>
              <tr><td>Oakwood Electrical</td><td>TY-1042</td><td>Demo</td><td>Mark the demonstration completed only after it has actually finished.</td></tr>
            </tbody>
          </table>
        </div>
        <section className="panel">
          <h2>Customer setup</h2>
          <p className="muted">Paid subscriptions that are not yet active. An allocated number is not live service.</p>
          <div className="table-scroll" role="region" aria-label="Synthetic paid setup" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Stage</th><th scope="col">Next action</th></tr></thead>
              <tbody>
                <tr>
                  <td>ABC Plumbing</td>
                  <td><Link href="/workspace/preview/telloya/setup">VC-26-W6WUPJ</Link></td>
                  <td>Customer setup</td>
                  <td><Link href="/workspace/preview/telloya/setup">Confirm business preferences</Link></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <section className="panel" id="pipeline-complete">
        <h2>Complete</h2>
        <EmptyState>No Complete enquiry is in this fixture.</EmptyState>
      </section>
      <section className="panel" id="pipeline-unclassified">
        <h2>Unclassified</h2>
        <EmptyState>No enquiry in this fixture is missing a product. An enquiry with no recorded product stays on this filter and is not listed under Telloya.</EmptyState>
      </section>
    </div>
  </section>
}
