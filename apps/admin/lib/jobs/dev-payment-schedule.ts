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
 * Mail (`dev-mail-dispatch-recovery`) is woken by pg_cron even on an empty
 * queue, so its heartbeat stays fresh. Payment events have no database idle
 * wake. The thirty-minute GitHub Actions workflow on the default branch
 * (`main`) is the idle path. A Stripe webhook only wakes this worker for
 * settlement events, so an idle period with a healthy mail worker and a LATE
 * payment worker is a scheduling gap, not a customer charge.
 *
 * GitHub can delay or skip a scheduled run for hours. LATE after one extra
 * cadence window is the correct signal. Widening late_after hides a missed
 * schedule; it does not restore the wake, start a payment, or replay one.
 * DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS can temporarily change the
 * expected interval for testing without an application code change; the
 * GitHub cron below is the default idle wake.
 */
export const DEV_PAYMENT_IDLE_HEARTBEAT = {
  scheduler: "github_actions",
  workflow: "dev-payment-event-worker.yml",
  cadenceSeconds: DEFAULT_DEV_PAYMENT_CADENCE_SECONDS,
  cron: DEV_PAYMENT_IDLE_CRON,
  routePath: PAYMENT_SCHEDULER.dev.routePath,
  defaultBranchOnly: true,
  idleDatabaseWake: false,
  webhookWake: PAYMENT_SCHEDULER.dev.webhookWake,
} as const

export const DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS = [
  "github_schedule_skipped_or_delayed",
  "github_actions_disabled_or_secrets_missing",
  "preview_protection_intercepted_authenticated_request",
  "develop_preview_origin_stale",
  "worker_gate_closed",
  "no_settlement_webhook_in_the_gap",
] as const
