import Link from "next/link"
import { Badge, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic administration" }

const rows: Array<[string, string, "warning" | "neutral" | "info", string]> = [
  ["Telloya evidence lane", "Missing configuration", "warning", "No lane is set on this fixture."],
  ["Paid setup queue", "Intentionally disabled", "neutral", "The switch is off. No subscription was read."],
  ["Outgoing customer email", "Missing prerequisites", "warning", "The send switch is on, and the worker gate is not."],
  ["Card payments", "Unknown health", "neutral", "Credentials are not read. Unknown is not healthy."],
  ["Google Business Profile", "Intentionally disabled", "neutral", "Connection stays unavailable."],
]

export default function SyntheticAdministration() {
  return <section className="page">
    <PageHeader title="Administration" description="Configuration and integration readiness. No secret is shown and no provider is enabled." />
    <div className="profile-grid">
      <section className="panel">
        <h2>Business</h2>
        <p><Link href="/administration/catalogue">Business configuration and catalogue</Link></p>
        <p className="muted">Future prices and the service catalogue.</p>
      </section>
      <section className="panel">
        <h2>Communications</h2>
        <p><Link href="/settings/templates">Communication templates</Link></p>
        <p className="muted">Template approval before a message can be queued.</p>
      </section>
      <section className="panel">
        <h2>Security</h2>
        <p><Link href="/security">Security and audit</Link></p>
        <p className="muted">Sessions, access and the audit trail.</p>
      </section>
    </div>
    <div className="table-scroll" role="region" aria-label="Synthetic integration readiness" tabIndex={0}>
      <table>
        <caption>Synthetic readiness</caption>
        <thead><tr><th scope="col">Integration</th><th scope="col">State</th><th scope="col">What that means</th></tr></thead>
        <tbody>{rows.map(([name, state, tone, detail]) => <tr key={name}><td>{name}</td><td><Badge tone={tone}>{state}</Badge></td><td>{detail}</td></tr>)}</tbody>
      </table>
    </div>
  </section>
}
