# Payment reconciliation scheduler

DEV and Production share cadence parsing, cron mapping, and heartbeat
lateness. They do not share environment values, credentials, or activation.
Idle wake is pg_cron plus the `http` extension in schema `extensions`. DEV
mail stays on `pg_net`. Signed Stripe webhooks still apply settlement events
immediately; the idle scheduler is the backup path when no settlement webhook
arrives.

Source-only SQL and the install procedure live in
`apps/admin/docs/dev-payment-scheduler-install.md`. This change does not
apply those files, activate DEV pg_cron, or change Production.

## Cadence

| Lane | Default | Environment override | Idle wake |
| --- | --- | --- | --- |
| DEV | 1800 seconds (30 minutes) | `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | pg_cron `*/30 * * * *` after reviewed install |
| Production | 300 seconds (5 minutes) | `PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | Uninstalled (Batch 2) |

Heartbeat `late_after` is twice the configured cadence: one extra cadence
window. Cadence must be a whole minute between 60 and 3600 seconds. Other
values fall back to that lane's default. `JOB_WORKER_CADENCE_SECONDS` is a
different worker and is ignored here.

The Preview env is the heartbeat contract. The actual job frequency is the
singleton config row (`admin_private.dev_payment_event_schedule_config` on
DEV). After install, keep them aligned. `public.dev_payment_event_reschedule_v1()`
rewrites the cron expression from the config row without touching mail jobs.

Unlike mail, an empty eligible set still HTTP-wakes the payment worker so the
idle heartbeat stays fresh.

## Activation

DEV opens only on the develop Admin Preview, the canonical DEV project, Stripe
test mode, `DEV_PAYMENT_EVENT_WORKER_ENABLED=true`, and
`DEV_PAYMENT_EVENT_WORKER_SECRET`. `DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED`
records that the reviewed recovery job, hold snapshot, and activation row are
in place. It does not open the worker by itself.

Historical pending test-mode settlement, commercial invoice, and subscription
events are snapshotted into `admin_private.dev_payment_legacy_hold` at install
and are also blocked by `active_from`. Queued `PAYMENT_CONFIRMATION` and
`TELLOYA_PAYMENT_CONFIRMATION` communications are snapshotted into
`admin_private.dev_payment_confirmation_legacy_hold`. Automatic idle recovery
must not replay them. New events after activation still apply. Historical
rows stay in place.

GitHub Actions schedules run only from the default branch (`main`). Changing
`develop` does not disable the existing GitHub scheduler. Disable that
default-branch workflow before activating the Supabase scheduler.

Production uses a separate enable flag, secret, cadence, Vault names, and
`PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED`, plus the code latch
`PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED`. That latch is false.
`supabase/dev-only/production_payment_event_schedule.sql` raises.
`public.production_payment_event_reschedule_v1()` returns `denied/unapproved`
until an explicit `admin_private.production_payment_schedule_approval` row
exists. This change does not insert that row. Do not install a Production
GitHub or Vercel cron, and do not set the Production enable flag, until
Batch 2.

## Vault and HTTP access

Dedicated Vault names, never reused from mail, and never stored in
`cron.command`:

- DEV: `dev_payment_event_url`, `dev_payment_event_bearer`, `dev_payment_event_bypass`
- Production (prepared): `production_payment_event_url`, `production_payment_event_bearer`, `production_payment_event_bypass`

The wake is a synchronous HTTPS GET through `extensions.http`. Deployment
protection stays enabled. Vault credentials are read into plpgsql variables
and are not stored as headers, URL, or response body. Timeout is 5000ms. A
302, 401, or other non-2xx status is a blocked wake, not settlement. The
Admin proxy exposes the develop Preview GET only on the protected develop
alias. Payment recovery does not revoke `pg_net` queue tables. Mail recovery
stays on `pg_net`.

## Batch 2 (not this change)

1. Confirm DEV pg_cron heartbeat behaviour at 1800 seconds, including a
   reviewed cadence reschedule.
2. Apply Production source-only recovery SQL on Production only.
3. Store Production Vault credentials and set cadence 300.
4. Install `payment-event-recovery` at `*/5 * * * *` from a later reviewed
   change that no longer raises.
5. Set `PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED=true` and
   `PAYMENT_EVENT_WORKER_ENABLED=true`.
6. Flip `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` in a reviewed change.
7. Preserve immediate webhook processing, historical-hold protection, and
   existing payment safety controls.
