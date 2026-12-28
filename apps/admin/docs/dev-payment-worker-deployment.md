# DEV payment worker deployment

The dedicated DEV payment event worker is restricted to the `develop` Vercel Preview environment and Stripe Sandbox. Changes to the branch-scoped worker authentication setting require a new Admin deployment; a previously published deployment retains the environment snapshot captured at build time.

The idle wake is pg_cron (`dev-payment-event-recovery`) after a reviewed source-only install, default 1800 seconds, using `extensions.http` rather than pg_net. GitHub Actions is `workflow_dispatch` only. The heartbeat expects 1800 seconds by default and is late after twice that cadence. `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` is the heartbeat contract; the actual job frequency is the database config row. Signed settlement webhooks still drain the queue immediately and do not wait for cron. Do not apply the source-only SQL from this change.

Review the build status and worker heartbeat before treating the payment event queue as reconciled. Do not submit another payment while previously signed events are awaiting processing. Do not install or activate the Production payment scheduler from this DEV worker.
