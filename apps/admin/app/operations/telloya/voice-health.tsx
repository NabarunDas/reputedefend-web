import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { formatAllowanceDuration } from "@/lib/commercial/usage-duration"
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

export function voiceHealthSummaryLabel(stored: boolean, onCall: boolean): string {
  if (stored) return "Stored"
  if (onCall) return "Recorded on the call"
  return "Not recorded"
}

export function voiceHealthNoticeLabel(status: string | null, scope: string | null): string {
  if (status == null) return "Not queued"
  if (status === "skipped_test") return scope === "admin_web_qa" ? "Skipped (internal QA)" : "Skipped (controlled test)"
  if (status === "skipped_not_actionable") return "Skipped (not actionable)"
  if (status === "skipped_unverified") return "Skipped (unverified recipient)"
  if (status === "skipped_draft_template") return "Skipped (draft template)"
  if (status.startsWith("skipped_")) return "Skipped"
  if (status === "failed") return "Failed"
  if (status === "pending") return "Pending"
  if (status === "queued" || status === "QUEUED") return "Queued"
  if (status === "accepted" || status === "PROVIDER_ACCEPTED") return "Accepted"
  if (status === "delivered" || status === "DELIVERED") return "Delivered"
  if (status === "sent") return "Sent"
  if (status === "NONE") return "Queued"
  return status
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
                  <td>{call.durationSeconds == null ? "Not recorded" : formatAllowanceDuration(call.durationSeconds)}</td>
                  <td>{voiceHealthSummaryLabel(call.summaryStored, call.summaryOnCall)}</td>
                  <td>{voiceHealthNoticeLabel(call.noticeStatus, call.scope)}</td>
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
