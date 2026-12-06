import Link from "next/link"
import { Badge, PageHeader } from "../../../../ui"

export const metadata = { title: "Synthetic case workspace" }

const steps = [
  ["Intake", "Complete"],
  ["Evidence", "Current"],
  ["Assessment", "Planned"],
  ["Quote", "Planned"],
  ["Activation", "Planned"],
  ["Preparation", "Planned"],
  ["Outcome", "Planned"],
]

export default function SyntheticCase() {
  return <section className="page case-workspace">
    <PageHeader title="City Dental" description="PR-2044 · Guided · Cheltenham" actions={<Badge tone="info">Evidence</Badge>} />
    <dl className="entity-meta">
      <div><dt>Customer</dt><dd>Helen Ward</dd></div>
      <div><dt>Location</dt><dd>Cheltenham</dd></div>
      <div><dt>Track</dt><dd>Guided</dd></div>
      <div><dt>Next action</dt><dd>Review the uploaded evidence</dd></div>
    </dl>
    <div className="setup-journey">
      <ol className="setup-stages" aria-label="Case journey, 1 of 7 complete">
        {steps.map(([label, state], index) => <li key={label} className={`setup-stage is-${state === "Complete" ? "complete" : state === "Current" ? "current" : "planned"}${state === "Current" ? " is-selected" : ""}`}>
          <Link href="/workspace/preview/recovery/case">
            <span className="setup-stage-index">{index + 1}</span>
            <span><strong>{label}</strong><span className="setup-stage-state">{state}</span></span>
          </Link>
        </li>)}
      </ol>
      <section className="setup-current">
        <h2>Review the uploaded evidence</h2>
        <p>One photograph is on the case. The listing URL is recorded for Cheltenham.</p>
        <p><Link className="button-link" href="/workspace/preview/recovery">Open the case queue</Link></p>
      </section>
    </div>
  </section>
}
