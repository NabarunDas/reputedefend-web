import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import { EmptyState, Notice } from "../../ui"

function processedAt(value: string | null): string {
  if (!value) return "None"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "None"
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  }).format(date)
}

function attentionItems(item: TelloyaOperationRow): string[] {
  const items: string[] = []
  if (item.activeCalls > 0) items.push(`Active calls: ${item.activeCalls}`)
  if (item.awaitingAnalysis > 0) items.push(`Awaiting analysis: ${item.awaitingAnalysis}`)
  if (item.missingAnalysis > 0) items.push(`Missing analysis: ${item.missingAnalysis}`)
  if (item.providerFailures > 0) items.push(`Provider failures: ${item.providerFailures}`)
  if (item.bindingErrors > 0) items.push(`Binding errors: ${item.bindingErrors}`)
  if (item.webhookFailures > 0) items.push(`Webhook failures: ${item.webhookFailures}`)
  if (item.usageIssues > 0) items.push(`Usage issues: ${item.usageIssues}`)
  items.push(
    `Notifications queued ${item.notificationsQueued}, accepted ${item.notificationsAccepted}, delivered ${item.notificationsDelivered}, failed ${item.notificationsFailed}, skipped ${item.notificationsSkipped}`,
  )
  return items
}

export function TelloyaOperationsView({ items }: { items: TelloyaOperationRow[] | null }) {
  return <section className="panel">
    <Notice tone="warning">
      Launch blockers remain in force. A completed-call webhook cannot enforce a pre-call spending cap. Do not register a Retell inbound webhook until admission is verified, because Retell can fail-open onto a default inbound agent.
    </Notice>
    {items === null ? (
      <Notice tone="warning">Telloya operations could not be read.</Notice>
    ) : items.length === 0 ? (
      <EmptyState>No allocated Telloya numbers. Record a provider binding on Paid setup after the owner configures Retell and Twilio manually.</EmptyState>
    ) : (
      <>
        <div className="kpi-grid">
          <div className="kpi-card"><span className="kpi-label">Calls received</span><strong className="kpi-value">{items.reduce((sum, item) => sum + item.callsReceived, 0)}</strong><span className="kpi-hint">Operational customer calls. Internal QA and controlled telephone tests are excluded.</span></div>
          <div className="kpi-card"><span className="kpi-label">Enquiries captured</span><strong className="kpi-value">{items.reduce((sum, item) => sum + item.enquiriesCaptured, 0)}</strong><span className="kpi-hint">Operational customer enquiries. Internal QA and controlled telephone tests are excluded.</span></div>
          <div className="kpi-card"><span className="kpi-label">Missing analysis</span><strong className="kpi-value">{items.reduce((sum, item) => sum + item.missingAnalysis, 0)}</strong><span className="kpi-hint">Operational customer-call analysis gaps. Not a test or live-service count.</span></div>
          <div className="kpi-card"><span className="kpi-label">Needs attention</span><strong className="kpi-value">{items.filter(item => item.attention).length}</strong><span className="kpi-hint">Operational flags. Internal QA and controlled tests are in Voice integration health.</span></div>
        </div>
        <div className="table-scroll" role="region" aria-label="Telloya operations" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Location</th>
                <th scope="col" className="num">Calls received</th>
                <th scope="col" className="num">Enquiries captured</th>
                <th scope="col" className="num">Missing analysis</th>
                <th scope="col">Notifications</th>
                <th scope="col">Exception</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => <tr key={`${item.subscriptionId}-${item.e164}-${item.environment}`}>
                <td>{item.businessName}<br /><span className="muted">{item.environment} · <span className="token">{item.e164}</span>{item.agentBound ? "" : " · agent unbound"}</span></td>
                <td>{item.locationName}<br /><span className="muted">Last processed {processedAt(item.lastProcessedAt)}</span></td>
                <td className="num">{item.callsReceived}</td>
                <td className="num">{item.enquiriesCaptured}</td>
                <td className="num">{item.missingAnalysis}</td>
                <td>Queued {item.notificationsQueued}, accepted {item.notificationsAccepted}, delivered {item.notificationsDelivered}, failed {item.notificationsFailed}, skipped {item.notificationsSkipped}</td>
                <td>{item.attention ? attentionItems(item).filter(note => !note.startsWith("Notifications")).join("; ") || "Needs attention" : "None on this row"}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </>
    )}
  </section>
}
