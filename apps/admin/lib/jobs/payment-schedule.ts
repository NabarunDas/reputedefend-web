/**
 * Payment reconciliation scheduler policy for DEV and Production.
 *
 * The two lanes share cadence parsing and heartbeat lateness. They do not
 * share credentials, enable flags, or activation. Immediate Stripe webhook
 * processing is outside this module and stays on the signed settlement path.
 */

export type PaymentSchedulerLane = "dev" | "production"

export type PaymentSchedulerProfile = {
  lane: PaymentSchedulerLane
  workerName: string
  cadenceEnv: string
  defaultCadenceSeconds: number
  minCadenceSeconds: number
  maxCadenceSeconds: number
  idleScheduler: "github_actions" | "uninstalled"
  idleCron: string
  routePath: string
  scheduleInstalled: boolean
  webhookWake: "settlement_events_only"
}

export const PAYMENT_SCHEDULER: Record<PaymentSchedulerLane, PaymentSchedulerProfile> = {
  dev: {
    lane: "dev",
    workerName: "dev-payment-events",
    cadenceEnv: "DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS",
    defaultCadenceSeconds: 1800,
    minCadenceSeconds: 60,
    maxCadenceSeconds: 3600,
    idleScheduler: "github_actions",
    idleCron: "*/30 * * * *",
    routePath: "/api/internal/jobs/dev-payment-events",
    scheduleInstalled: true,
    webhookWake: "settlement_events_only",
  },
  production: {
    lane: "production",
    workerName: "payment-events",
    cadenceEnv: "PAYMENT_EVENT_WORKER_CADENCE_SECONDS",
    defaultCadenceSeconds: 300,
    minCadenceSeconds: 60,
    maxCadenceSeconds: 3600,
    idleScheduler: "uninstalled",
    idleCron: "*/5 * * * *",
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
 * Parse a lane-specific cadence override. Empty, unparseable, or out-of-range
 * values fall back to that lane's default. The production daily job-worker
 * cadence is a different variable and is ignored here.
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
  ) {
    return profile.defaultCadenceSeconds
  }
  return value
}
