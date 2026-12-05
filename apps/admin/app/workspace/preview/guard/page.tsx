import Link from "next/link"
import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic Relaunch Guard" }

export default function SyntheticGuard() {
  return <section className="page">
    <PageHeader title="Relaunch Guard" description="Synthetic onboarding, coverage and alerts. Live activation commands are not on this preview." />
    <nav className="section-nav" aria-label="Guard sections">
      <ul>
        <li><a href="#enquiries">Enquiries</a></li>
        <li><a href="#onboarding">Onboarding</a></li>
        <li><a href="#businesses">Protected businesses</a></li>
        <li><Link href="/workspace/preview/guard">Checks and alerts</Link></li>
      </ul>
    </nav>
    <section id="enquiries" className="panel"><h2>Enquiries</h2><p>Westside Dental asked for monitoring. This is not coverage.</p></section>
    <section id="onboarding" className="panel"><h2>Onboarding</h2><p>Permission, baseline and rota are still recorded on the coverage.</p></section>
    <section id="businesses" className="panel"><h2>Protected businesses</h2><p>Hartley Garage is active. One alert needs review.</p></section>
  </section>
}
