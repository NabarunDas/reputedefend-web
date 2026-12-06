import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadIntegrationReadiness, readinessLabels } from "@/lib/workspace/readiness"
import { PageHeader } from "../ui"

export const metadata = { title: "Administration" }

const sections = [
  ["Business configuration and catalogue", "Future prices and the service catalogue. Quotes a customer can accept stay in Finance.", "/administration/catalogue"],
  ["Pricing and service terms", "Approving a future price version does not rewrite a quote already sent.", "/commercial?tab=catalogue"],
  ["Communication templates", "Template approval before a message can be queued.", "/settings/templates"],
  ["Guard settings", "Monitoring hours, rota pattern and escalation. Coverage commands stay on the Guard record.", "/settings#guard"],
  ["System health and jobs", "Background jobs. This does not start a provider.", "/operations/jobs"],
  ["Privacy and retention", "Retention and privacy requests.", "/privacy"],
  ["Complaints and incidents", "Complaint handling and operational incidents.", "/complaints"],
  ["Security and audit", "Sessions, access and the audit trail.", "/security"],
  ["Activity", "The operational activity record.", "/activity"],
] as const

export default async function AdministrationPage() {
  await requireStaff()
  const readiness = await loadIntegrationReadiness()
  return <section className="page">
    <PageHeader title="Administration" description="Configuration, templates, Guard settings, health, privacy and security." />
    <div className="table-scroll" role="region" aria-label="Administration" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Destination</th><th scope="col">What it covers</th></tr></thead>
        <tbody>{sections.map(([title, detail, href]) => <tr key={title}>
          <td><Link href={href}>{title}</Link></td>
          <td>{detail}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <section id="readiness" className="panel" aria-labelledby="readiness-heading">
      <h2 id="readiness-heading">Integration readiness</h2>
      <p className="muted">Read only. Secret values are not shown. A disabled switch is not a failure, and an unknown result is not treated as healthy.</p>
      <div className="table-scroll" role="region" aria-label="Integration readiness" tabIndex={0}>
        <table>
          <thead>
            <tr><th scope="col">Integration</th><th scope="col">State</th><th scope="col">What that means</th></tr>
          </thead>
          <tbody>
            {readiness.map(row => <tr key={row.id}>
              <td>{row.label}</td>
              <td>{readinessLabels[row.state]}</td>
              <td>{row.detail}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  </section>
}
