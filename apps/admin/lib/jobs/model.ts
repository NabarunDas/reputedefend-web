export const JOB_TYPES = ["SYSTEM_HEALTH_PROBE", "SEND_EMAIL", "IMPORT_INBOUND_EMAIL", "IMPORT_INBOUND_ATTACHMENT", "COLLECT_PAYMENT", "PROCESS_STRIPE_EVENT", "RECONCILE_GUARD_BILLING", "MAINTAIN_GUARD_CHECKS", "MAINTAIN_GUARD_ALERTS"] as const
export type JobType = (typeof JOB_TYPES)[number]
export const JOB_STATUSES = ["PENDING", "RUNNING", "RETRY", "SUCCEEDED", "DEAD_LETTER"] as const
export type JobStatus = (typeof JOB_STATUSES)[number]
export const PROVIDER_MODES = ["disabled", "mock", "production"] as const
export type ProviderMode = (typeof PROVIDER_MODES)[number]
export const HEARTBEAT_STATUSES = ["HEALTHY", "LATE", "NEVER_RUN"] as const
export type HeartbeatStatus = (typeof HEARTBEAT_STATUSES)[number]

export type ClaimedJob = {
  jobId: string
  jobType: string
  idempotencyKey: string
  payload: Record<string, unknown>
  leaseToken: string
  attemptNumber: number
  attempts: number
  maxAttempts: number
}

export type JobHandlerResult =
  | { ok: true; providerAccepted?: { communicationId: string; provider: string; providerMessageId: string } }
  | { ok: false; retryable: boolean; error: string }

export type JobRpc = {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>
}

export type JobHandlerInput = {
  idempotencyKey: string
  payload: Record<string, unknown>
  rpc?: JobRpc
}

export type JobHandler = {
  jobType: JobType
  execute(input: JobHandlerInput): Promise<JobHandlerResult>
}

export type WorkerCounts = {
  promoted: number
  claimed: number
  succeeded: number
  retried: number
  deadLettered: number
}

export type JobHealth = {
  heartbeat: {
    status: HeartbeatStatus
    workerName: string | null
    environment: string | null
    lastStartedAt: string | null
    lastCompletedAt: string | null
    lastSuccessAt: string | null
    lastError: string | null
    deploymentId: string | null
    updatedAt: string | null
    expectedIntervalSeconds: number
    lateAfterSeconds: number
  }
  counts: {
    pending: number
    running: number
    retry: number
    succeeded: number
    deadLetter: number
  }
  jobs: Array<{
    id: string
    jobType: string
    status: JobStatus
    scheduledAt: string
    attempts: number
    maxAttempts: number
    lastError: string | null
    deadLetteredAt: string | null
    completedAt: string | null
    replayCount: number
    version: number
    summary: string
  }>
}

export const isJobType = (value: unknown): value is JobType =>
  typeof value === "string" && (JOB_TYPES as readonly string[]).includes(value)

export function jobStatusLabel(status: string): string {
  if (status === "PENDING") return "Pending"
  if (status === "RUNNING") return "Running"
  if (status === "RETRY") return "Retry scheduled"
  if (status === "SUCCEEDED") return "Succeeded"
  if (status === "DEAD_LETTER") return "Dead letter"
  return status
}

export function workerDisplayName(workerName: string | null | undefined): string {
  if (workerName === "dev-mail-dispatch") return "DEV mail dispatch"
  if (workerName === "dev-payment-events") return "DEV payment events"
  if (workerName === "payment-events") return "Payment events"
  if (workerName === "admin-jobs") return "Admin jobs"
  return workerName && workerName.trim() ? workerName : "Worker"
}

export type ReportedWorkerHealth = "Healthy" | "Late" | "Failed" | "Intentionally disabled" | "Not configured" | "Unknown"

/**
 * A production-only worker is not a failed DEV worker.
 * The general admin-jobs worker is enabled only in production.
 */
export function reportedWorkerHealth(input: {
  workerName: string
  environment: string
  status: HeartbeatStatus | null
  lastError?: string | null
  viewingEnvironment: string
}): ReportedWorkerHealth {
  const productionOnly = input.workerName === "admin-jobs" || input.workerName === "payment-events"
  const viewingProduction = input.viewingEnvironment === "production"
  if (productionOnly && !viewingProduction) return "Intentionally disabled"
  if (!input.status) return productionOnly ? "Not configured" : "Unknown"
  if (input.status !== "HEALTHY" && input.lastError) return "Failed"
  if (input.status === "HEALTHY") return "Healthy"
  if (input.status === "LATE") return "Late"
  if (input.status === "NEVER_RUN") return "Not configured"
  return "Unknown"
}

export function heartbeatLabel(status: HeartbeatStatus): string {
  if (status === "HEALTHY") return "Healthy"
  if (status === "LATE") return "Late"
  return "Never run"
}

export function workerCadenceLabel(seconds: number | null | undefined): string {
  if (!seconds || seconds === 86400) return "Daily"
  if (seconds === 300) return "Every 5 minutes"
  if (seconds % 86400 === 0) return `Every ${seconds / 86400} days`
  if (seconds % 3600 === 0) return `Every ${seconds / 3600} hours`
  if (seconds % 60 === 0) return `Every ${seconds / 60} minutes`
  return `Every ${seconds} seconds`
}

export function isDailyHobbyCadence(seconds: number | null | undefined): boolean {
  return !seconds || seconds >= 86400
}
