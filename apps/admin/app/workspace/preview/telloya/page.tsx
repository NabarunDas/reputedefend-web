import Link from "next/link"

const stages = [
  ["Payment verification", "Complete"],
  ["Customer business preferences", "Current"],
  ["Manual receptionist configuration", "Not started"],
  ["Telephone number registration", "Not started"],
  ["Forwarding instructions", "Not recorded"],
  ["Controlled internal testing", "Not started"],
  ["Activation readiness", "Not started"],
]

export const metadata = { title: "Synthetic Telloya setup" }

export default function SyntheticTelloya() {
  return <section className="page">
    <Link className="back-link" href="/workspace/preview">Back to the synthetic overview</Link>
    <div className="entity-workspace">
      <header className="entity-header">
        <div>
          <h1>ABC Plumbing</h1>
          <p>VC-26-W6WUPJ · AI Receptionist · Telloya</p>
        </div>
        <span className="badge badge-info">In setup</span>
      </header>
      <dl className="entity-meta">
        <div><dt>Subscription</dt><dd>£79 a month</dd></div>
        <div><dt>Location</dt><dd>Gloucester</dd></div>
        <div><dt>Telephone</dt><dd>Not registered</dd></div>
        <div><dt>Agent</dt><dd>Not recorded</dd></div>
      </dl>
      <div className="setup-journey">
        <ol className="setup-stages" aria-label="Synthetic setup journey, 1 of 7 complete">
          {stages.map(([label, state], index) => <li key={label} className={`setup-stage${index === 1 ? " is-selected is-current" : ""}${index === 0 ? " is-complete" : ""}`}>
            <a href="#current" aria-current={index === 1 ? "page" : undefined}>
              <span className="setup-stage-index">{index + 1}</span>
              <span><strong>{label}</strong><span className="setup-stage-state">{state}</span></span>
            </a>
          </li>)}
        </ol>
        <section id="current" className="setup-current" aria-labelledby="setup-current-title">
          <p className="eyebrow">Current step</p>
          <h2 id="setup-current-title">Confirm business preferences</h2>
          <p>Review the customer’s submitted business information. This fixture does not submit a command.</p>
          <dl className="evidence-dl">
            <div><dt>Business name</dt><dd>ABC Plumbing</dd></div>
            <div><dt>Business type</dt><dd>Plumbing and heating</dd></div>
            <div><dt>Primary location</dt><dd>Gloucester, GL1 2AB</dd></div>
            <div><dt>Contact</dt><dd>James Carter</dd></div>
          </dl>
          <p><Link className="button-link" href="/workspace/preview/telloya">Review and confirm preferences</Link></p>
        </section>
      </div>
    </div>
  </section>
}
