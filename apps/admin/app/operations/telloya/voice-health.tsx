import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { Notice } from "../../ui"

const ADMISSION_TOKEN = /^adm_[0-9a-f]{32}$/i

function visibleAdmissionId(value: string | null): string | null {
  if (!value || ADMISSION_TOKEN.test(value.trim())) return null
  return value
}

export function voiceHealthScopeLabel(scope: string | null): string | null {
  if (scope === "admin_web_qa") return "Internal QA"
  if (scope === "controlled_telephone_test") return "Controlled telephone test"
  if (scope === "customer_phone") return "Customer call"
  return scope
}

export function voiceHealthSummaryLabel(stored: boolean, lifecycle: string): string {
  if (stored) return "Stored"
  if (lifecycle === "Internal QA complete" || lifecycle === "Controlled test processed" || lifecycle === "Processed") {
    return "Recorded on the call"
  }
  return "Not recorded"
}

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
      <p className="muted">Last 7 days, at most 20 rows. A conflict means a receipt was already stored. It is not a second call and it is not necessarily a retry. Lifecycle receipts and admission diagnostics are counted separately. These figures are stored events, not a live-service or pass/fail health score. A diagnostic can record an admission as well as a rejection. Caller numbers, transcripts, and raw payloads are not shown. If a failure happened before this database write, use the runtime log filter <span className="token">telloya_voice_webhook</span>.</p>
      <div className="kpi-grid">
        <div className="kpi-card"><span className="kpi-label">Receipts</span><strong className="kpi-value">{counts.receipts}</strong><span className="kpi-hint">Lifecycle event receipts in this window. Not a live-service score.</span></div>
        <div className="kpi-card"><span className="kpi-label">Accepted</span><strong className="kpi-value">{counts.accepted}</strong><span className="kpi-hint">Accepted lifecycle receipts. Separate from admission diagnostics. Not a health pass.</span></div>
        <div className="kpi-card"><span className="kpi-label">Conflicts</span><strong className="kpi-value">{counts.conflicts}</strong><span className="kpi-hint">Receipt already stored</span></div>
        <div className="kpi-card"><span className="kpi-label">Diagnostics</span><strong className="kpi-value">{counts.diagnostics}</strong><span className="kpi-hint">Admission and other diagnostics, counted separately from lifecycle receipts</span></div>
        <div className="kpi-card"><span className="kpi-label">Awaiting lifecycle</span><strong className="kpi-value">{counts.admissionsWithoutRecordedLifecycle}</strong><span className="kpi-hint">No completed ended and analyzed receipt</span></div>
      </div>
      {health.calls.length === 0 ? <p>No voice receipt or diagnostic is recorded in this window.</p> : (
        <div className="table-scroll" role="region" aria-label="Voice integration health" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Call</th>
                <th scope="col">Business</th>
                <th scope="col">Observed</th>
                <th scope="col">Lifecycle</th>
                <th scope="col">Duration</th>
                <th scope="col">Summary</th>
                <th scope="col">Notice</th>
              </tr>
            </thead>
            <tbody>
              {health.calls.map(call => {
                const admissionId = visibleAdmissionId(call.admissionId)
                return (
                <tr key={`${call.environment}-${call.kind}-${call.callRef ?? admissionId ?? call.lastObservedAt}`}>
                  <td><span className="token">{call.kind === "admission" ? admissionId : call.callRef}</span><br /><span className="muted">{call.kind === "admission" ? "Observed admission" : call.environment}{voiceHealthScopeLabel(call.scope) ? ` · ${voiceHealthScopeLabel(call.scope)}` : ""}</span></td>
                  <td>{call.businessLabel ?? "Not recorded"}{call.locationLabel ? <><br /><span className="muted">{call.locationLabel}</span></> : null}</td>
                  <td>{when(call.lastObservedAt)}<br /><span className="muted">{call.receipts.map(receipt => `${receipt.event} ${receipt.status}`).join(", ") || "No receipt"}{call.diagnosticReasons.length ? ` · ${call.diagnosticReasons.join(", ")}` : ""}</span></td>
                  <td>{call.lifecycle}</td>
                  <td>{call.durationSeconds == null ? "Not recorded" : `${call.durationSeconds}s`}</td>
                  <td>{voiceHealthSummaryLabel(call.summaryStored, call.lifecycle)}</td>
                  <td>{call.noticeStatus ?? "Not queued"}</td>
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
