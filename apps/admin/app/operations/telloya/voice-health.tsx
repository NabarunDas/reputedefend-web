import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { Notice } from "../../ui"

function when(value: string | null): string {
  if (!value) return "Not recorded"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Not recorded"
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  }).format(date)
}

export function VoiceIntegrationHealth({ health }: { health: VoiceHealth | null }) {
  if (!health) {
    return <Notice tone="warning">Voice integration health could not be read. This is not a healthy status.</Notice>
  }
  const { counts } = health
  return (
    <section className="panel" aria-labelledby="voice-health-heading">
      <h2 id="voice-health-heading">Voice integration health</h2>
      <p>{health.note}</p>
      <p className="muted">Last 7 days, at most 20 calls. A conflict is a repeated receipt, not a second call. Caller numbers, transcripts, and raw payloads are not shown. If a failure happened before this database write, use the runtime log filter <span className="token">telloya_voice_webhook</span>.</p>
      <div className="kpi-grid">
        <div className="kpi-card"><span className="kpi-label">Receipts</span><strong className="kpi-value">{counts.receipts}</strong><span className="kpi-hint">Stored in this window</span></div>
        <div className="kpi-card"><span className="kpi-label">Accepted</span><strong className="kpi-value">{counts.accepted}</strong><span className="kpi-hint">Accepted receipts</span></div>
        <div className="kpi-card"><span className="kpi-label">Conflicts</span><strong className="kpi-value">{counts.conflicts}</strong><span className="kpi-hint">Retries already stored</span></div>
        <div className="kpi-card"><span className="kpi-label">Diagnostics</span><strong className="kpi-value">{counts.diagnostics}</strong><span className="kpi-hint">Recorded rejection reasons</span></div>
        <div className="kpi-card"><span className="kpi-label">Awaiting lifecycle</span><strong className="kpi-value">{counts.admissionsWithoutRecordedLifecycle}</strong><span className="kpi-hint">Not recorded / awaiting reconciliation</span></div>
      </div>
      {health.calls.length === 0 ? <p>No voice receipt or diagnostic is recorded in this window.</p> : (
        <div className="table-scroll" role="region" aria-label="Voice integration health" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Call</th>
                <th scope="col">Observed</th>
                <th scope="col">Lifecycle</th>
                <th scope="col">Duration</th>
                <th scope="col">Summary</th>
                <th scope="col">Notice</th>
              </tr>
            </thead>
            <tbody>
              {health.calls.map(call => (
                <tr key={`${call.environment}-${call.callRef}`}>
                  <td><span className="token">{call.callRef}</span><br /><span className="muted">{call.environment}{call.scope ? ` · ${call.scope}` : ""}</span></td>
                  <td>{when(call.lastObservedAt)}<br /><span className="muted">{call.receipts.join(", ") || "No receipt"}{call.diagnosticReasons.length ? ` · ${call.diagnosticReasons.join(", ")}` : ""}</span></td>
                  <td>{call.lifecycle}</td>
                  <td>{call.durationSeconds == null ? "Not recorded" : `${call.durationSeconds}s`}</td>
                  <td>{call.summaryStored ? "Stored" : "Not recorded"}</td>
                  <td>{call.noticeStatus ?? "Not queued"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
