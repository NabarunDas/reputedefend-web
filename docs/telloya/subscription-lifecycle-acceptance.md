# Telloya subscription lifecycle acceptance

Executable Stripe test-mode runbook for issue #601. This file does not authorise a charge, a refund, a cancellation, a hosted migration, or a change to ABC Plumbing.

ABC Plumbing `VC-26-W6WUPJ` stays as it is: financially ACTIVE, £49 GBP monthly, current period ending 2 January 2027 18:44:33 UTC, no requested or confirmed cancellation, service not live. Do not advance its period, cancel it, or use it for a destructive lifecycle test.

## What this package reuses

The recurring ledger in `20261128120000_commercial_recurring_billing_v1.sql` already settles a renewal, records a payment failure as `PAST_DUE`, applies a provider-confirmed cancel-at-period-end, and records a cancellation request without calling Stripe.

`commercial_request_cancellation_v1` sets `requested_cancel_at_period_end` only. It does not set `cancel_at_period_end`, does not move the subscription to `CANCEL_AT_PERIOD_END`, and does not call Stripe. It is granted to `service_role` only. The customer portal does not call it.

The review agreement in `apps/admin/lib/commercial/telloya-r9-07-review-agreement.ts` says a customer self-service cancellation command is not enabled, and cancellation is handled through the recorded support process. The payments page therefore links to Messages. That is the existing support route. It is not a new policy and it does not end the subscription.

A billing event does not turn voice or Guard live. Admission suspension is the existing operator command on `telloya_activation_controls`. A suspended row closes new admission. It does not by itself stop a provider that is already answering. Recovery remains that separate command.

## Migration

`supabase/migrations/20261214120000_commercial_subscription_lifecycle_reads_v1.sql`

- 30,789 bytes
- MD5 `9c08b4fa9390a646d121781c0ed0a92c`
- SHA-256 `7468be2e65215801f788c568b4027500734235e53d0ffe5151a50cf55888cfdc`
- Order: after `20261214000000_telloya_setup_handover_projection_v1.sql`
- `containsDataChange` false. `appliedToDev` false. Not safe to replay.
- Do not apply it to hosted DEV or Production from this runbook.

Until that file is applied on a database, the customer billing posture read and the Admin exception read are absent, and receipt history stays on the previous initial-only contract. The payments page hides the new block when the read is missing. The Money page hides the exception panel when the read is missing. Neither page invents a paid status.

The file also replaces `commercial_payment_record_payment_failure_v1`. A failure whose invoice period already overlaps trusted payment evidence returns `already_processed` / `period_already_paid` and does not change the subscription state or the paid period. A failure for a period that has no evidence still moves an eligible subscription to `PAST_DUE` and keeps the earlier evidence.

## Local proof, already executable

These commands use disposable PGlite data. They do not call Stripe and they do not touch ABC Plumbing.

From `apps/admin`:

```bash
npm test -- lib/payments/commercial-recurring.database.test.ts lib/payments/commercial-exceptions-parse.test.ts lib/recovery/manifest.test.ts
```

From `apps/customer`:

```bash
npm test -- app/portal/payments/payments-view.test.tsx lib/portal/payments/commercial-confirmation.test.ts
```

The database file settles an initial invoice and a renewal at 4900 pence, then sends a later `invoice.payment_failed` for that same period. The expected result is `already_processed` / `period_already_paid`, state `ACTIVE`, the renewal period unchanged, and two receipts. It also checks a real failure still becomes `PAST_DUE` without deleting the earlier receipt, a cancellation request stays unconfirmed, a provider update that is not a cancellation does not change state, a different Stripe subscription is rejected, and a staff session sees payment failure, the unconfirmed request, and a suspended admission control.

## Stripe test-mode acceptance

Do this only after a separate owner approval for the external mutation. Use a new disposable test-mode customer and subscription. Do not attach it to `VC-26-W6WUPJ`.

### Prerequisites

All of the following must already be true on the Preview deployment of `develop`. Confirm by name and by the worker's refusal reason. Do not print secret values.

| Name | Required state |
| --- | --- |
| `VERCEL_ENV` | `preview` |
| `VERCEL_GIT_COMMIT_REF` | `develop` |
| `SUPABASE_URL` | the DEV project URL already recognised by `isDevSupabaseUrl` |
| `AWS_EVIDENCE_BUCKET` | `profilerelaunch-evidence-dev-01` |
| `DEV_PAYMENT_EVENT_WORKER_ENABLED` | `true` |
| `PAYMENTS_PROVIDER_MODE` | `stripe_test` |
| `STRIPE_LIVE_ACTIVATION` | unset |
| `STRIPE_SECRET_KEY` | a Stripe test secret, not a live secret |
| `STRIPE_WEBHOOK_SECRET` | present and accepted by `isStripeWebhookSecret` |
| `DEV_PAYMENT_EVENT_WORKER_SECRET` | present, at least 32 characters |
| `CUSTOMER_COMMERCIAL_PAYMENT_VERIFICATION_ENABLED` | `true` |
| `CUSTOMER_COMMERCIAL_PAYMENT_SETTLEMENT_ENABLED` | `true` |

`devPaymentEventWorkerBlock` returns a reason and the worker does no database work when any row above is wrong. `GET /api/internal/jobs/dev-payment-events` with `Authorization: Bearer` and that worker secret is the existing trigger. A wrong or missing bearer returns 401. A closed gate returns 403 with `reason`.

The worker may call only the existing commercial settlement RPCs. `commercial_request_cancellation_v1` is not one of them.

### Distinguish fixtures from provider events

The PGlite tests call the SQL functions with synthetic JSON. That is not a signed Stripe event.

A test-mode acceptance event must arrive through the existing webhook signature check, or be retrieved by the existing worker from the test-mode Stripe API. `livemode` must be false. Metadata must identify the disposable commercial customer, subscription, acceptance, and checkout operation. A missing or conflicting identifier is quarantined. The worker must not mark it paid.

### Renewal

1. Confirm the disposable subscription is financially `ACTIVE`, the accepted amount is the amount on the agreement, and the Stripe price, currency, and test-mode customer match that agreement.
2. If the Stripe test account has Billing test clocks, create the clock on this disposable subscription only and advance one cycle. If test clocks are not available, do not advance ABC Plumbing. Stop and use the local harness above, or ask the owner for a separate compatible test subscription.
3. Let the signed `invoice.paid` webhook arrive, then trigger the DEV payment worker once.
4. Expected evidence: one new `commercial_payment_evidence` row for the new period, amount equal to the accepted agreement, state still `ACTIVE` unless `cancel_at_period_end` was already true, `current_period_end` moved forward, no new entitlement, provision, communication, or Guard coverage.
5. Stop if the amount, currency, price, customer, subscription, or period does not match. Stop if a second evidence row appears for the same event.

### Payment failure and recovery

1. On the same disposable subscription, cause the next invoice to fail with a Stripe test payment method that fails. Do not use a live card.
2. After the worker runs, the subscription is `PAST_DUE`. The previous evidence row and the previous paid period remain. The customer payments page says payment needs attention and links to Messages. It does not open a second checkout.
3. Update the disposable test payment method so the same open invoice can be paid, or let Stripe retry it. After `invoice.paid` is verified, the worker settles the renewal and the state returns to `ACTIVE` with a second evidence row.
4. Deliver a late `invoice.payment_failed` for a period that already has evidence. Expected result after this migration is applied: `period_already_paid`, state and period unchanged.
5. Stop if the failure deletes evidence, moves the period backwards, or cancels the subscription. Payment failure is not termination and is not an admission suspension.

### Cancellation

1. The customer action on the payments page is "Request cancellation", which opens Messages. Do not expect that message to set `cancel_at_period_end`.
2. A recorded request, if `commercial_request_cancellation_v1` is later called by an approved support process, sets `requested_cancel_at_period_end` only. The state stays `ACTIVE` or `PAST_DUE`. The customer page says the provider has not confirmed the end date.
3. Provider confirmation is a signed `customer.subscription.updated` with cancel at period end for this subscription only. The worker applies `commercial_payment_apply_subscription_lifecycle_v1`. Expected state: `CANCEL_AT_PERIOD_END`. Paid access continues until `current_period_end`.
4. A later `customer.subscription.deleted` moves the state to `CANCELED`. That is the terminal end. It is not a refund.
5. An update that is not a cancellation returns `subscription_noop` and leaves the state unchanged. A different Stripe subscription id is rejected and does not change this subscription.
6. Stop if the event would cancel any other subscription, product, or ABC Plumbing. Do not call the Stripe cancel API from this runbook. That call needs its own approval.

### Suspension and recovery

1. Confirm the disposable subscription's admission control separately from its billing state. A `PAST_DUE` subscription is not suspended by the failure function.
2. Suspension and recovery stay on the existing operator command. The Money exception list shows `service_suspended` when `telloya_activation_controls.state` is `suspended`.
3. Do not place a provider call. Do not treat the database flag as proof that answering has stopped. If the provider must be rolled back, that is an explicit operator step outside this runbook, with its own approval.

## Stop conditions

Stop and leave the disposable subscription unchanged when any of these are true:

- The event is `livemode` true, or the secret is a live Stripe key.
- The metadata customer, subscription, acceptance, price, currency, amount, or period does not match the disposable agreement.
- The event refers to `VC-26-W6WUPJ` or any other existing hosted subscription.
- The worker gate returns anything other than an open Preview `develop` DEV lane.
- A settlement would insert a second evidence row for one event, or would change the accepted amount.
- Someone proposes a new price, a grace period, a fee, a notice period, or an automatic refund. Those are owner decisions. This package does not add them.

## Owner decisions still open

Self-service cancellation is not enabled. Wiring `commercial_request_cancellation_v1` to a customer button would contradict the current review agreement. Leave it closed until the owner approves both the command and the terms.

No Telloya payment-recovery checkout exists for `PAST_DUE`. The approved recovery path on the payments page is Messages. Do not add a second checkout unless the owner approves that route.

Hosted application of `20261214120000` is a separate approval. Do not apply it while running this acceptance.
