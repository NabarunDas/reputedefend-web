import Link from "next/link"
import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic administration" }

const rows = [
  ["Telloya evidence lane", "Missing configuration", "No lane is set on this fixture."],
  ["Paid setup queue", "Intentionally disabled", "The switch is off. No subscription was read."],
  ["Outgoing customer email", "Missing prerequisites", "The send switch is on, and the worker gate is not."],
  ["Card payments", "Unknown health", "Credentials are not read."],
  ["Google Business Profile", "Intentionally disabled", "Connection stays unavailable."],
]

export default function SyntheticAdministration() {
  return <section className="page">
    <PageHeader title="Administration" description="Configuration and integration readiness. No secret is shown and no provider is enabled." />
    <div className="table-scroll" role="region" aria-label="Administration destinations" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Destination</th><th scope="col">What it covers</th></tr></thead>
        <tbody>
          <tr><td><Link href="/administration/catalogue">Business configuration and catalogue</Link></td><td>Future prices and the service catalogue</td></tr>
          <tr><td><Link href="/settings/templates">Communication templates</Link></td><td>Template approval before a message can be queued</td></tr>
          <tr><td><Link href="/security">Security and audit</Link></td><td>Sessions, access and the audit trail</td></tr>
        </tbody>
      </table>
    </div>
    <div className="table-scroll" role="region" aria-label="Synthetic integration readiness" tabIndex={0}>
      <table>
        <caption>Synthetic readiness</caption>
        <thead><tr><th scope="col">Integration</th><th scope="col">State</th><th scope="col">What that means</th></tr></thead>
        <tbody>{rows.map(([name, state, detail]) => <tr key={name}><td>{name}</td><td>{state}</td><td>{detail}</td></tr>)}</tbody>
      </table>
    </div>
  </section>
}
