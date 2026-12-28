# DEV payment idle scheduler — source-only install

Do not apply this procedure from CI, from this pull request, or on Production.
`pendingMigrations()` must stay empty. Signed Stripe webhooks already drain
settlement events immediately and stay that way.

The idle scheduler is pg_cron. The HTTP transport is the Supabase `http`
extension in schema `extensions`, not `pg_net`. Vault holds the URL, bearer,
and bypass. Unlike mail, an empty eligible set still wakes the worker so the
heartbeat stays fresh. Mail recovery stays on `pg_net`. This procedure does
not revoke `net.http_request_queue` or `net._http_response`: those tables are
owned by `supabase_admin` and `postgres` cannot revoke them.

## Defaults

| Lane | Cadence | Cron | Installed in this change |
| --- | --- | --- | --- |
| DEV | 1800 seconds (30 minutes) | `*/30 * * * *` | No. Files are source-only. |
| Production | 300 seconds (5 minutes) | `*/5 * * * *` | No. Schedule file refuses to run. |

Heartbeat `late_after` is twice the configured cadence. Changing the Preview
env `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` updates the heartbeat contract
only. The actual job frequency is `admin_private.dev_payment_event_schedule_config`.
After install, keep those two values aligned. To change the real schedule,
update the config row, call `public.dev_payment_event_reschedule_v1()`, and
match the Preview env.

Supported scheduling intervals are whole minutes from 60 through 3600 seconds.
`public.dev_payment_event_readiness_v1()` reports `supportedCadence`,
`cronActive`, `heartbeat` (`fresh` / `stale` / `missing`), and `httpFresh`.
After activation, `automatic` is true only when the cadence maps to a cron
expression, the `dev-payment-event-recovery` job is active, the last
`extensions.http` response is 2xx within two cadences, and the worker
heartbeat is fresh.

## Files

1. `supabase/dev-only/dev_payment_event_recovery_v1.sql` — tables and functions.
2. `supabase/dev-only/dev_payment_event_preflight.sql` — read-only checks.
3. `supabase/dev-only/dev_payment_event_schedule.sql` — hold snapshot, activation, cron.

Mail jobs and mail Vault names are out of scope. Dedicated payment Vault names:

- `dev_payment_event_url` — `https://profilerelaunch-admin-git-develop-<name>.vercel.app/api/internal/jobs/dev-payment-events`
- `dev_payment_event_bearer` — develop payment worker secret, at least 32 characters
- `dev_payment_event_bypass` — Vercel automation bypass, sent as `x-vercel-protection-bypass`

Do not put any of those values in `cron.command`. The command is only
`SELECT public.dev_payment_event_recovery_v1()`. Vault values are read into
plpgsql variables and never stored as request headers, URL, or response body.

## DEV install (reviewed, later)

GitHub Actions schedules run only from the repository default branch (`main`).
Changing `develop` (or this PR branch) does not disable the existing GitHub
scheduler still registered from `main`. The Supabase scheduler must not be
activated while that GitHub cron is still live.

1. Disable the existing GitHub scheduler on the default branch `main` first.
   Land `dev-payment-event-worker.yml` with `workflow_dispatch` only (no
   `on.schedule` / `cron`) onto `main`. Confirm the Actions schedule on the
   default branch is gone. Do not apply `dev_payment_event_schedule.sql` until
   that default-branch disable is done.
2. Confirm this branch's workflow is `workflow_dispatch` only.
3. Enable `pg_cron` (already required for mail) and the `http` extension in
   schema `extensions` on canonical DEV. Do not disable `pg_net`; mail still
   uses it.
4. Store the three Vault secrets. Deployment protection stays on. The wake is
   HTTPS GET to the approved develop Admin preview only, with a 5000ms timeout
   and one recovery at a time.
5. Apply `dev_payment_event_recovery_v1.sql`. Do not revoke `pg_net` queue
   tables. Mail recovery must still be able to wake.
6. Run `dev_payment_event_preflight.sql`. Confirm mail cron rows are unchanged and payment Vault names exist without selecting values.
7. Apply `dev_payment_event_schedule.sql`. It snapshots currently pending
   test-mode settlement, commercial invoice, and subscription events into
   `admin_private.dev_payment_legacy_hold`, snapshots queued
   `PAYMENT_CONFIRMATION` and `TELLOYA_PAYMENT_CONFIRMATION` communications
   into `admin_private.dev_payment_confirmation_legacy_hold`, inserts
   `active_from = now()`, and schedules `dev-payment-event-recovery` at
   `*/30 * * * *`.
8. Set `DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED=true` and `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS=1800` on the develop Admin Preview only.
9. Confirm `public.dev_payment_event_readiness_v1()` reports a supported
   cadence, `cronActive=true`, `httpFresh=true`, and a fresh heartbeat after
   the first wake. An empty queue still returns `wake=completed` with the
   actual HTTP status. Held settlement, invoice, subscription, and
   confirmation ids are not claimed. A new settlement webhook still applies
   immediately.

Do not set `DEV_MAIL_DISPATCH_*`. Do not replay applied migrations.

## Production Batch 2 (not this change)

The same design is prepared in:

- `supabase/dev-only/production_payment_event_recovery_v1.sql`
- `supabase/dev-only/production_payment_event_schedule.sql` (raises; refuses to install)

`PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` stays false.
`public.production_payment_event_reschedule_v1()` returns `denied/unapproved`
until `admin_private.production_payment_schedule_approval` has an explicit
row. This change does not insert that row. Do not set Production payment env
flags, do not write Production Vault, and do not schedule
`payment-event-recovery`.
