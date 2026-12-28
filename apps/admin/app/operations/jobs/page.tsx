import { ukDate } from "@/lib/admin/activity"
import { viewingEnvironment } from "@/lib/jobs/config"
import { devStripeOneShotBlock } from "@/lib/jobs/dev-stripe-one-shot"
import { heartbeatLabel, isDailyHobbyCadence, jobStatusLabel, reportedWorkerHealth, workerCadenceLabel, workerDisplayName } from "@/lib/jobs/model"
import { loadJobHealth, loadPaymentEventQueue, loadWorkerHeartbeats } from "@/lib/jobs/queries"
import { Badge, EmptyState, PageHeader } from "../../ui"
import { DevStripeOneShotForm, EnqueueProbeForm, ReplayJobForm } from "./forms"

export const metadata = { title: "Jobs" }

function heartbeatTone(status: string): "success" | "warning" | "neutral" {
  if (status === "HEALTHY") return "success"
  if (status === "LATE") return "warning"
  return "neutral"
}

function statusTone(status: string): "success" | "warning" | "danger" | "neutral" {
  if (status === "SUCCEEDED") return "success"
  if (status === "RETRY" || status === "RUNNING") return "warning"
  if (status === "DEAD_LETTER") return "danger"
  return "neutral"
}

export default async function JobsPage() {
  const health = await loadJobHealth()
  const paymentEvents = await loadPaymentEventQueue()
  const workers = await loadWorkerHeartbeats()
  const heartbeat = health.heartbeat
  const oneShotOpen = devStripeOneShotBlock() === null
  const paymentWaiting = paymentEvents !== null && paymentEvents.unprocessed > 0
  const description = oneShotOpen
    ? "Durable job queue, worker heartbeat and dead-letter replay. This page does not send customer email or call Google. The control below processes one selected test-mode Stripe event."
    : "Durable job queue, worker heartbeat and dead-letter replay. This page does not send customer email, call Google or process a Stripe event."
  return <section className="page">
    <PageHeader title="Operational health" description={description} />
    <section className="panel">
      <h2>Worker</h2>
      <p>
        <Badge tone={heartbeatTone(heartbeat.status)}>{heartbeatLabel(heartbeat.status)}</Badge>
        {heartbeat.environment ? ` · ${heartbeat.environment}` : ""}
        {heartbeat.workerName ? ` · ${workerDisplayName(heartbeat.workerName)}` : ""}
      </p>
      {workers && workers.length > 0 && <ul>
        {workers.map(worker => <li key={`${worker.workerName}:${worker.environment}`}>
          <strong>{workerDisplayName(worker.workerName)}.</strong> {worker.environment}. {reportedWorkerHealth({
            workerName: worker.workerName,
            environment: worker.environment,
            status: worker.status,
            lastError: worker.lastError,
            viewingEnvironment: viewingEnvironment(),
          })}.
          Last success {worker.lastSuccessAt ? ukDate(worker.lastSuccessAt) : "never"}.
        </li>)}
      </ul>}
      <p className="muted">The general job worker is intentionally disabled outside production. A missing or late admin-jobs heartbeat on a development database is not a failed development worker. Payment-event processing and mail dispatch are separate workers, and this page does not start either of them. The DEV payment-events idle wake is GitHub Actions on the default branch (`*/5`), not pg_cron. A late payment-events heartbeat with healthy mail is a missed or delayed GitHub run, a closed worker gate, or a stale develop preview origin — not a customer charge. Do not widen the late threshold to hide that signal.</p>
      <p>Expected worker cadence: {workerCadenceLabel(heartbeat.expectedIntervalSeconds)}</p>
      {isDailyHobbyCadence(heartbeat.expectedIntervalSeconds) && <p className="muted">The current scheduler is configured for daily Hobby-compatible execution. Time-sensitive background work requires a more frequent production scheduler before customer communications, payments or monitoring are enabled.</p>}
      <p className="muted">
        Last started {heartbeat.lastStartedAt ? ukDate(heartbeat.lastStartedAt) : "never"}.
        Last completed {heartbeat.lastCompletedAt ? ukDate(heartbeat.lastCompletedAt) : "never"}.
        Last success {heartbeat.lastSuccessAt ? ukDate(heartbeat.lastSuccessAt) : "never"}.
      </p>
      {heartbeat.lastError && <p>Last worker error: {heartbeat.lastError}</p>}
      <p>Pending {health.counts.pending} · Running {health.counts.running} · Retry {health.counts.retry} · Dead letter {health.counts.deadLetter}</p>
      {paymentEvents ? <section>
        <h3>Payment events</h3>
        {paymentWaiting ? <>
          <p>Unprocessed test-mode payment events: {paymentEvents.unprocessed}. Oldest queued {paymentEvents.oldestAvailableAt ? ukDate(paymentEvents.oldestAvailableAt) : "unknown"}.</p>
          <p>These rows are awaiting the DEV payment worker. An unpromoted settlement event is not applied, and this page does not replay it. A succeeded job is already excluded from that queue.</p>
          <p>Signed provider delivery is not complete while these events are unprocessed. A receipt is created only after the worker applies the signed event.</p>
          {(heartbeat.status === "LATE" || heartbeat.status === "NEVER_RUN") && <p>The latest worker heartbeat is {heartbeatLabel(heartbeat.status).toLowerCase()}. A late heartbeat does not freeze a real receipt. The next successful worker run can still apply a signed event.</p>}
        </> : <p>No unprocessed test-mode payment events.</p>}
      </section> : null}
      <EnqueueProbeForm />
      {oneShotOpen ? <DevStripeOneShotForm /> : null}
    </section>
    <section className="panel">
      <h2>Recent jobs</h2>
      {!health.jobs.length ? <EmptyState>No jobs have been queued yet.</EmptyState> : <div className="table-scroll" role="region" aria-label="Recent jobs" tabIndex={0}>
        <table>
          <thead><tr><th>Type</th><th>Status</th><th>Scheduled</th><th>Attempts</th><th>Last error</th></tr></thead>
          <tbody>{health.jobs.map(job => <tr key={job.id}>
            <td>{job.summary}<br /><span className="muted">{job.jobType}</span></td>
            <td>
              <Badge tone={statusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
              {job.deadLetteredAt && <><br /><span className="muted">Dead lettered {ukDate(job.deadLetteredAt)}</span></>}
            </td>
            <td>{ukDate(job.scheduledAt)}</td>
            <td>{job.attempts}/{job.maxAttempts}{job.replayCount ? ` · replayed ${job.replayCount}` : ""}</td>
            <td>
              {job.lastError || "—"}
              {job.status === "DEAD_LETTER" && <ReplayJobForm jobId={job.id} version={job.version} />}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  </section>
}
