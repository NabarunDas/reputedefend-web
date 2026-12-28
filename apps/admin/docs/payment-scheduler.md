# Payment reconciliation scheduler

DEV and Production share cadence parsing and heartbeat lateness. They do not
share environment values, credentials, or activation. Signed Stripe webhooks
still apply settlement events immediately; the idle scheduler is the backup
path when no settlement webhook arrives.

## Cadence

| Lane | Default | Environment override | Idle wake |
| --- | --- | --- | --- |
| DEV | 1800 seconds (30 minutes) | `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | GitHub Actions `*/30 * * * *` |
| Production | 300 seconds (5 minutes) | `PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | Uninstalled (Batch 2) |

Heartbeat `late_after` is twice the configured cadence: one extra cadence
window. Values outside 60 to 3600 seconds fall back to that lane's default.
`JOB_WORKER_CADENCE_SECONDS` is a different worker and is ignored here.

A temporary DEV test can set `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` on the
develop Admin Preview without an application code change. That updates the
heartbeat contract. The GitHub workflow remains the default idle poll.
`workflow_dispatch` can run an extra idle reconciliation. Settlement webhooks
do not wait for either.

## Activation

DEV opens only on the develop Admin Preview, the canonical DEV project, Stripe
test mode, `DEV_PAYMENT_EVENT_WORKER_ENABLED=true`, and
`DEV_PAYMENT_EVENT_WORKER_SECRET`. Production uses a separate enable flag,
secret, cadence, and `PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED`, plus the code
latch `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`. That latch is false. Do not
install a Production GitHub or Vercel cron, and do not set the Production
enable flag, until Batch 2.

## Batch 2 (not this change)

1. Confirm DEV heartbeat behaviour at 1800 seconds, including a temporary
   Preview cadence override.
2. Set Production `PAYMENT_EVENT_WORKER_SECRET` and
   `PAYMENT_EVENT_WORKER_CADENCE_SECONDS` (default 300).
3. Install the Production idle schedule at `*/5 * * * *`.
4. Set `PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED=true` and
   `PAYMENT_EVENT_WORKER_ENABLED=true`.
5. Flip `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` in a reviewed change.
6. Preserve immediate webhook processing and the existing payment safety
   controls.
