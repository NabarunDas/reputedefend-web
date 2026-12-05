import Link from "next/link"
import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import { EmptyState, Notice, PageHeader } from "../../ui"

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
  if (item.missingAnalysis > 0) items.push(`Missing analysis: ${item.missingAnalysis}`)
  if (item.bindingErrors > 0) items.push(`Binding errors: ${item.bindingErrors}`)
  if (item.webhookFailures > 0) items.push(`Webhook failures: ${item.webhookFailures}`)
  if (item.usageIssues > 0) items.push(`Usage issues: ${item.usageIssues}`)
  items.push(`Notifications queued ${item.notificationsQueued}, accepted ${item.notificationsAccepted}, failed ${item.notificationsFailed}`)
  return items
}

export function TelloyaOperationsView({ items }: { items: TelloyaOperationRow[] | null }) {
  return <section className="page">
    <Link className="back-link" href="/commercial/setup">Back to paid setup</Link>
    <PageHeader
      title="Telloya operations"
      description="Service status for allocated Telloya numbers. Caller names, transcripts and recordings are not shown. Live admission and activation stay closed."
    />
    <section className="panel">
      <Notice tone="warning">
        Launch blockers remain in force. A completed-call webhook cannot enforce a pre-call spending cap. Do not register a Retell inbound webhook until admission is verified, because Retell can fail-open onto a default inbound agent.
      </Notice>
      {items === null ? (
        <Notice tone="warning">Telloya operations could not be read.</Notice>
      ) : items.length === 0 ? (
        <EmptyState>No allocated Telloya numbers. Record a provider binding on Paid setup after the owner configures Retell and Twilio manually.</EmptyState>
      ) : (
        <ul className="case-queue">
          {items.map(item => {
            const notes = attentionItems(item)
            return (
              <li key={`${item.subscriptionId}-${item.e164}-${item.environment}`} className="queue-case">
                <div>
                  <p className="queue-case-reference">{item.businessName}</p>
                  <p className="queue-case-parties">{item.locationName}</p>
                  <p className="muted">{item.environment} · {item.e164}{item.agentBound ? "" : " (agent unbound)"}</p>
                </div>
                <div>
                  <p>Calls received: {item.callsReceived}</p>
                  <p>Enquiries captured: {item.enquiriesCaptured}</p>
                  <p>Last processed: {processedAt(item.lastProcessedAt)}</p>
                </div>
                <div className={item.attention ? "queue-case-action queue-case-action-action-required" : "queue-case-action queue-case-action-ready"}>
                  <p className="queue-action-label">{item.attention ? "Needs attention" : "Clear"}</p>
                  <ul className="muted">
                    {notes.map(note => <li key={note}>{note}</li>)}
                  </ul>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  </section>
}
