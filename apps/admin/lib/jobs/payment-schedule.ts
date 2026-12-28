/**
 * Payment reconciliation scheduler policy for DEV and Production.
 *
 * The two lanes share cadence parsing, cron mapping, and heartbeat lateness.
 * They do not share credentials, enable flags, or activation. Immediate Stripe
 * webhook processing is outside this module and stays on the signed settlement
 * path. Idle wake is pg_cron plus the http extension in schema extensions.
 * DEV mail stays on pg_net.
 */

export type PaymentSchedulerLane = "dev" | "production"

export type PaymentSchedulerProfile = {
  lane: PaymentSchedulerLane
  workerName: string
  cadenceEnv: string
  scheduleInstalledEnv: string
  defaultCadenceSeconds: number
  minCadenceSeconds: number
  maxCadenceSeconds: number
  idleScheduler: "pg_cron" | "uninstalled"
  idleCron: string
  cronJobName: string
  recoveryFunction: string
  vaultUrlName: string
  vaultBearerName: string
  vaultBypassName: string
  routePath: string
  scheduleInstalled: boolean
  webhookWake: "settlement_events_only"
}

export const PAYMENT_SCHEDULER: Record<PaymentSchedulerLane, PaymentSchedulerProfile> = {
  dev: {
    lane: "dev",
    workerName: "dev-payment-events",
    cadenceEnv: "DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS",
    scheduleInstalledEnv: "DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED",
    defaultCadenceSeconds: 1800,
    minCadenceSeconds: 60,
    maxCadenceSeconds: 3600,
    idleScheduler: "pg_cron",
    idleCron: "*/30 * * * *",
    cronJobName: "dev-payment-event-recovery",
    recoveryFunction: "dev_payment_event_recovery_v1",
    vaultUrlName: "dev_payment_event_url",
    vaultBearerName: "dev_payment_event_bearer",
    vaultBypassName: "dev_payment_event_bypass",
    routePath: "/api/internal/jobs/dev-payment-events",
    scheduleInstalled: false,
    webhookWake: "settlement_events_only",
  },
  production: {
    lane: "production",
    workerName: "payment-events",
    cadenceEnv: "PAYMENT_EVENT_WORKER_CADENCE_SECONDS",
    scheduleInstalledEnv: "PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED",
    defaultCadenceSeconds: 300,
    minCadenceSeconds: 60,
    maxCadenceSeconds: 3600,
    idleScheduler: "uninstalled",
    idleCron: "*/5 * * * *",
    cronJobName: "payment-event-recovery",
    recoveryFunction: "production_payment_event_recovery_v1",
    vaultUrlName: "production_payment_event_url",
    vaultBearerName: "production_payment_event_bearer",
    vaultBypassName: "production_payment_event_bypass",
    routePath: "/api/internal/jobs/payment-events",
    scheduleInstalled: false,
    webhookWake: "settlement_events_only",
  },
}

export const DEFAULT_DEV_PAYMENT_CADENCE_SECONDS = PAYMENT_SCHEDULER.dev.defaultCadenceSeconds
export const DEFAULT_PRODUCTION_PAYMENT_CADENCE_SECONDS = PAYMENT_SCHEDULER.production.defaultCadenceSeconds
export const DEV_PAYMENT_IDLE_CRON = PAYMENT_SCHEDULER.dev.idleCron
export const PRODUCTION_PAYMENT_PREPARED_CRON = PAYMENT_SCHEDULER.production.idleCron

/**
 * One extra cadence window after the expected interval. LATE is the signal
 * that the idle wake (or a settlement webhook) has not reached the worker.
 * Widening this window hides a missed wake; it does not restore the schedule,
 * start a payment, or replay one.
 */
export function paymentLateAfterSeconds(cadenceSeconds: number): number {
  return cadenceSeconds * 2
}

/**
 * Map a minute-aligned cadence onto a pg_cron expression. Values that are not
 * whole minutes in 60–3600 seconds have no schedule.
 */
export function paymentCronExpression(seconds: number): string | null {
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 3600 || seconds % 60 !== 0) {
    return null
  }
  if (seconds === 3600) return "0 * * * *"
  return `*/${seconds / 60} * * * *`
}

/**
 * Parse a lane-specific cadence override. Empty, unparseable, out-of-range, or
 * non-minute-aligned values fall back to that lane's default. The production
 * daily job-worker cadence is a different variable and is ignored here.
 */
export function parsePaymentCadenceSeconds(
  raw: string | undefined,
  lane: PaymentSchedulerLane,
): number {
  const profile = PAYMENT_SCHEDULER[lane]
  if (raw === undefined || raw === "") return profile.defaultCadenceSeconds
  if (!/^[0-9]+$/.test(raw)) return profile.defaultCadenceSeconds
  const value = Number(raw)
  if (
    !Number.isSafeInteger(value)
    || value < profile.minCadenceSeconds
    || value > profile.maxCadenceSeconds
    || value % 60 !== 0
  ) {
    return profile.defaultCadenceSeconds
  }
  return value
}

export type PaymentScheduleObservation = {
  defaultBranch: string
  workflowOnDefaultBranch: boolean
  cron: string | null
  path: string | null
}

export type PaymentScheduleAssessment = {
  scheduled: boolean
  reason: "github_schedule_refused" | "database_recovery" | "wrong_default_branch"
}

/**
 * A cron key in the DEV payment GitHub workflow is refused. Idle recovery
 * stays in the database. workflow_dispatch remains an emergency GET.
 */
export function observeDevPaymentWorkflow(
  source: string,
  placement: { defaultBranch: string; onDefaultBranch: boolean },
): PaymentScheduleObservation {
  const crons = [...source.matchAll(/cron:\s*"([^"]+)"/g)].map(match => match[1])
  return {
    defaultBranch: placement.defaultBranch,
    workflowOnDefaultBranch: placement.onDefaultBranch,
    cron: crons.length === 1 ? crons[0] : crons.length > 1 ? "multiple" : null,
    path: source.includes(PAYMENT_SCHEDULER.dev.routePath) ? PAYMENT_SCHEDULER.dev.routePath : null,
  }
}

export function assessDevPaymentSchedule(observation: PaymentScheduleObservation): PaymentScheduleAssessment {
  if (observation.defaultBranch !== "main") return { scheduled: false, reason: "wrong_default_branch" }
  if (observation.cron) return { scheduled: false, reason: "github_schedule_refused" }
  return { scheduled: false, reason: "database_recovery" }
}
