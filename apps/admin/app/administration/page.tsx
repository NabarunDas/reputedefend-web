import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadIntegrationReadiness, readinessLabels, type ReadinessState } from "@/lib/workspace/readiness"
import { Badge, PageHeader } from "../ui"

export const metadata = { title: "Administration" }

const groups = [
  {
    title: "Business",
    items: [
      ["Business configuration and catalogue", "Future prices and the service catalogue. Quotes a customer can accept stay in Finance.", "/administration/catalogue"],
      ["Pricing and service terms", "Approving a future price version does not rewrite a quote already sent.", "/commercial?tab=catalogue"],
      ["Guard settings", "Monitoring hours, rota pattern and escalation. Coverage commands stay on the Guard record.", "/settings#guard"],
    ],
  },
  {
    title: "Communications",
    items: [
      ["Communication templates", "Template approval before a message can be queued.", "/settings/templates"],
    ],
  },
  {
    title: "Operations",
    items: [
      ["System health and jobs", "Background jobs. This does not start a provider.", "/operations/jobs"],
      ["Complaints and incidents", "Complaint handling and operational incidents.", "/complaints"],
      ["Activity", "The operational activity record.", "/activity"],
    ],
  },
  {
    title: "Security and privacy",
    items: [
      ["Privacy and retention", "Retention and privacy requests.", "/privacy"],
      ["Security and audit", "Sessions, access and the audit trail.", "/security"],
    ],
  },
] as const

function readinessTone(state: ReadinessState): "success" | "danger" | "warning" | "neutral" {
  if (state === "enabled") return "success"
  if (state === "operational_failure") return "danger"
  if (state === "missing_configuration" || state === "missing_prerequisites") return "warning"
  return "neutral"
}

export default async function AdministrationPage() {
  await requireStaff()
  const readiness = await loadIntegrationReadiness()
  return <section className="page">
    <PageHeader title="Administration" description="Configuration, templates, Guard settings, health, privacy and security." />
    <div className="profile-grid">
      {groups.map(group => {
        const headingId = group.title.toLowerCase().replaceAll(" ", "-")
        return <section key={group.title} className="panel" aria-labelledby={headingId}>
        <h2 id={headingId}>{group.title}</h2>
        {group.items.map(([title, detail, href]) => <p key={href}><Link href={href}>{title}</Link><span className="muted"> {detail}</span></p>)}
      </section>
      })}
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
              <td><Badge tone={readinessTone(row.state)}>{readinessLabels[row.state]}</Badge></td>
              <td>{row.detail}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  </section>
}
