# DEV payment worker deployment

The dedicated DEV payment event worker is restricted to the `develop` Vercel Preview environment and Stripe Sandbox. Changes to the branch-scoped worker authentication setting require a new Admin deployment; a previously published deployment retains the environment snapshot captured at build time.

The idle GitHub schedule is every 30 minutes. The heartbeat expects 1800 seconds by default and is late after twice that cadence. Set `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` on the develop Admin Preview to test a different interval without an application code change. Signed settlement webhooks still drain the queue immediately and do not wait for the GitHub schedule.

Review the build status and worker heartbeat before treating the payment event queue as reconciled. Do not submit another payment while previously signed events are awaiting processing. Do not install or activate the Production payment scheduler from this DEV worker.
