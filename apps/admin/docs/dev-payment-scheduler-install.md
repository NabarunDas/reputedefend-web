# DEV payment idle scheduler — source-only install

Do not apply this procedure from CI, from PR #669, or on Production.
`pendingMigrations()` must stay empty. Signed Stripe webhooks already drain
settlement events immediately and stay that way.

The idle wake matches DEV mail: `pg_cron` calls a database recovery function,
which issues one HTTP GET through `pg_net` using Vault credentials. Unlike
mail, an empty eligible set still wakes the worker so the heartbeat stays
fresh.

## Defaults

| Lane | Cadence | Cron | Installed in this change |
| --- | --- | --- | --- |
| DEV | 1800 seconds | `*/30 * * * *` | No. Files are source-only. |
| Production | 300 seconds | `*/5 * * * *` | No. Schedule file refuses to run. |

Heartbeat `late_after` is twice the configured cadence. Changing the Preview
env `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` updates the heartbeat contract
only. The actual job frequency is `admin_private.dev_payment_event_schedule_config`.
After install, keep those two values aligned. To change the real schedule,
update the config row, call `public.dev_payment_event_reschedule_v1()`, and
match the Preview env.

## Files

1. `supabase/dev-only/dev_payment_event_recovery_v1.sql` — tables and functions.
2. `supabase/dev-only/dev_payment_event_preflight.sql` — read-only checks.
3. `supabase/dev-only/dev_payment_event_schedule.sql` — hold snapshot, activation, cron.

Mail jobs and mail Vault names are out of scope. Dedicated payment Vault names:

- `dev_payment_event_url` — `https://profilerelaunch-admin-git-develop-<name>.vercel.app/api/internal/jobs/dev-payment-events`
- `dev_payment_event_bearer` — develop payment worker secret, at least 32 characters
- `dev_payment_event_bypass` — Vercel automation bypass, sent as `x-vercel-protection-bypass`

Do not put any of those values in `cron.command`. The command is only
`SELECT public.dev_payment_event_recovery_v1()`.

## DEV install (reviewed, later)

1. Confirm GitHub workflow `dev-payment-event-worker.yml` has `workflow_dispatch` only.
2. Enable `pg_cron` and `pg_net` on canonical DEV if they are not already enabled for mail.
3. Store the three Vault secrets. Deployment protection stays on. The wake is GET.
4. Apply `dev_payment_event_recovery_v1.sql`.
5. Run `dev_payment_event_preflight.sql`. Confirm mail cron rows are unchanged and payment Vault names exist without selecting values.
6. Apply `dev_payment_event_schedule.sql`. It snapshots currently pending test-mode settlement events into `admin_private.dev_payment_legacy_hold`, inserts `active_from = now()`, and schedules `dev-payment-event-recovery` at `*/30 * * * *`.
7. Set `DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED=true` and `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS=1800` on the develop Admin Preview only.
8. Confirm `public.dev_payment_event_readiness_v1()` reports schedule and credentials. An empty queue still returns `wake=requested`. Held event ids are not in `dev_payment_event_candidates_v1`. A new settlement webhook still applies immediately.

Do not set `DEV_MAIL_DISPATCH_*`. Do not replay applied migrations.

## Production Batch 2 (not this change)

The same design is prepared in:

- `supabase/dev-only/production_payment_event_recovery_v1.sql`
- `supabase/dev-only/production_payment_event_schedule.sql` (raises; refuses to install)

`PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` stays false. Do not set Production
payment env flags, do not write Production Vault, and do not schedule
`payment-event-recovery`.
