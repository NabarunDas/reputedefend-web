import Link from "next/link"
import { Badge } from "../../../../ui"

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
    <header className="entity-header">
      <div>
        <p className="eyebrow">ProfileRelaunch · Guided</p>
        <h1>City Dental</h1>
        <p>Helen Ward · PR-2044 · Cheltenham</p>
      </div>
      <Badge tone="info">Evidence</Badge>
    </header>
    <p className="setup-outstanding">Current action: review the uploaded evidence for Cheltenham. This stays on the case.</p>
    <div className="setup-journey">
      <section className="setup-current" id="case-evidence">
        <p className="eyebrow">Current step</p>
        <h2>Review the uploaded evidence</h2>
        <p>One photograph is on the case. The listing URL is recorded for Cheltenham.</p>
        <p><a className="button-link" href="#case-evidence">Open this evidence</a></p>
      </section>
      <details className="setup-stages-panel">
        <summary>Case journey, 1 of 7 complete</summary>
        <ol className="setup-stages" aria-label="Case journey, 1 of 7 complete">
          {steps.map(([label, state], index) => <li key={label} className={`setup-stage is-${state === "Complete" ? "complete" : state === "Current" ? "current" : "planned"}${state === "Current" ? " is-selected" : ""}`}>
            <Link href={state === "Current" ? "#case-evidence" : "/workspace/preview/recovery/case"}>
              <span className="setup-stage-index">{index + 1}</span>
              <span><strong>{label}</strong><span className="setup-stage-state">{state}</span></span>
            </Link>
          </li>)}
        </ol>
      </details>
    </div>
    <details className="setup-record">
      <summary>Case record</summary>
      <dl className="entity-meta">
        <div><dt>Customer</dt><dd>Helen Ward</dd></div>
        <div><dt>Location</dt><dd>Cheltenham</dd></div>
        <div><dt>Track</dt><dd>Guided</dd></div>
        <div><dt>Next action</dt><dd>Review the uploaded evidence</dd></div>
      </dl>
    </details>
  </section>
}
