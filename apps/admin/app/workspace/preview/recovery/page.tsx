import Link from "next/link"
import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic ProfileRelaunch" }

export default function SyntheticRecovery() {
  return <section className="page">
    <PageHeader title="ProfileRelaunch" description="Synthetic Guided and Managed cases. The live case cockpit is unchanged." />
    <ul className="section-links">
      <li><Link href="/workspace/preview">Overview</Link></li>
      <li><Link href="/workspace/preview/recovery">Enquiries</Link></li>
      <li><Link href="/workspace/preview/recovery">Active cases</Link></li>
      <li><Link href="/workspace/preview/recovery">Completed cases</Link></li>
    </ul>
    <article className="lob-card">
      <h2>City Dental · Guided</h2>
      <p>Next action: review evidence and continue the case.</p>
      <p className="muted">Synthetic reference PR-2044</p>
    </article>
  </section>
}
