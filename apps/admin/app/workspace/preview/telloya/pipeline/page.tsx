import Link from "next/link"
import { Badge, EmptyState, PageHeader } from "../../../../ui"

export const metadata = { title: "Synthetic sales pipeline" }

export default function SyntheticPipeline() {
  return <section className="page">
    <PageHeader title="Sales pipeline" description="Telloya-channel enquiries, then paid customer setup." actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>} />
    <nav className="section-nav" aria-label="Product">
      <ul>
        <li><Link href="/workspace/preview/telloya/pipeline" aria-current="page">Telloya</Link></li>
        <li><Link href="/workspace/preview/telloya/pipeline">Complete</Link></li>
        <li><Link href="/workspace/preview/telloya/pipeline">Unclassified</Link></li>
      </ul>
    </nav>
    <div className="table-scroll" role="region" aria-label="Synthetic opportunities" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Commercial stage</th><th scope="col">Next action</th></tr></thead>
        <tbody>
          <tr><td>Oakwood Electrical</td><td>TY-1042</td><td>Demonstration booked</td><td>Arrange demonstration</td></tr>
          <tr><td>Unnamed enquiry</td><td>TY-1048</td><td><Badge tone="warning">Product not recorded</Badge></td><td>Record the product on the enquiry</td></tr>
        </tbody>
      </table>
    </div>
    <section className="panel">
      <h2>Customer setup</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic paid setup" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Stage</th><th scope="col">Next action</th></tr></thead>
          <tbody>
            <tr>
              <td>ABC Plumbing</td>
              <td><Link href="/workspace/preview/telloya/setup">VC-26-W6WUPJ</Link></td>
              <td>Customer setup</td>
              <td>Confirm business preferences</td>
            </tr>
          </tbody>
        </table>
      </div>
      <EmptyState>No Complete enquiry is in this fixture.</EmptyState>
    </section>
  </section>
}
