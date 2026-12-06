import Link from "next/link"
import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic Relaunch Guard" }

export default function SyntheticGuard() {
  return <section className="page">
    <PageHeader title="Guard" description="Synthetic intake, onboarding and coverage. These are separate views. Activation is not mounted in this fixture." />
    <nav className="section-nav" aria-label="Guard sections">
      <ul>
        <li><a href="#enquiries">Enquiries</a></li>
        <li><a href="#onboarding">Onboarding</a></li>
        <li><a href="#businesses">Protected businesses</a></li>
        <li><Link href="/guard/checks">Checks</Link></li>
        <li><Link href="/guard/alerts">Alerts</Link></li>
      </ul>
    </nav>
    <section className="panel" id="enquiries">
      <h2>Enquiries</h2>
      <p>Westside Dental · REQUESTED · <Badge tone="warning">10 requested / 1 identified / 9 still required</Badge></p>
      <p className="muted">A requested count is not coverage.</p>
    </section>
    <section className="panel" id="onboarding">
      <h2>Onboarding</h2>
      <p>The included 30-day offer still requires a restored Managed Relaunch, an accepted Managed order, approved success evidence, and the customer’s choice.</p>
    </section>
    <section className="panel" id="businesses">
      <h2>Protected businesses</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic coverages" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Location</th><th scope="col">Coverage</th><th scope="col">Billing</th><th scope="col">Readiness</th></tr></thead>
          <tbody>
            <tr>
              <td>High Street<br /><span className="muted">Westside Dental</span></td>
              <td><Badge>Awaiting payment</Badge></td>
              <td><Badge tone="warning">Pending</Badge></td>
              <td><Badge tone="warning">Blocked</Badge></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted">Activate Guard stays on the coverage command. This fixture does not include Mark paid.</p>
    </section>
  </section>
}
