import {
  DEFAULT_DEV_PAYMENT_CADENCE_SECONDS,
  DEV_PAYMENT_IDLE_CRON,
  PAYMENT_SCHEDULER,
} from "./payment-schedule"

/**
 * The develop Admin preview is the only host the DEV payment schedule may call.
 * Production, the marketing site, and any path or query string are refused.
 */
const DEVELOP_ADMIN_PREVIEW = /^https:\/\/profilerelaunch-admin-git-develop-[a-z0-9-]+\.vercel\.app$/

export function devPaymentScheduleUrl(origin: string): string | null {
  if (!DEVELOP_ADMIN_PREVIEW.test(origin)) return null
  return `${origin}${PAYMENT_SCHEDULER.dev.routePath}`
}

/**
 * Expected idle heartbeat for the DEV payment-event worker.
 *
 * Mail (`dev-mail-dispatch-recovery`) still wakes through pg_net. Payment
 * events use pg_cron plus `extensions.http`. Payment still HTTP-wakes on an
 * empty eligible set so the idle heartbeat stays fresh. A Stripe webhook
 * only wakes this worker for settlement events and does not wait for cron.
 *
 * GitHub Actions is no longer the idle poll. workflow_dispatch remains an
 * emergency GET. Until the source-only DEV SQL is applied,
 * DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED stays unset and LATE after one
 * extra cadence window is the correct idle signal. Widening late_after hides
 * a missed wake; it does not restore the schedule, start a payment, or replay
 * one.
 */
export const DEV_PAYMENT_IDLE_HEARTBEAT = {
  scheduler: "pg_cron",
  httpTransport: "extensions.http",
  workflow: "dev-payment-event-worker.yml",
  cadenceSeconds: DEFAULT_DEV_PAYMENT_CADENCE_SECONDS,
  cron: DEV_PAYMENT_IDLE_CRON,
  cronJobName: PAYMENT_SCHEDULER.dev.cronJobName,
  recoveryFunction: PAYMENT_SCHEDULER.dev.recoveryFunction,
  routePath: PAYMENT_SCHEDULER.dev.routePath,
  defaultBranchOnly: true,
  idleDatabaseWake: true,
  emptyQueueHttpWake: true,
  scheduleInstalled: false,
  webhookWake: PAYMENT_SCHEDULER.dev.webhookWake,
} as const

export const DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS = [
  "pg_cron_uninstalled_or_job_missing",
  "http_extension_uninstalled_or_non_2xx",
  "vault_credentials_missing_or_invalid",
  "preview_protection_intercepted_authenticated_request",
  "develop_preview_origin_stale",
  "worker_gate_closed",
  "no_settlement_webhook_in_the_gap",
] as const
