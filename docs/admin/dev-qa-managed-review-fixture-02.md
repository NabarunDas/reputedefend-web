# DEV QA Managed Review fixture — RV-26-MRVWQ2

This designation is for the expanded isolated Managed Review rehearsal on canonical hosted DEV. It does **not** create hosted records. Do not run SQL, seed, or Admin commands against hosted DEV without separate owner approval.

Preserve:

- `RV-26-QATEST` (Google simulation and dual-product history)
- `RV-26-ZEPMNB` (Harbour QA Two operational templates)
- Meadow `RV-26-KVCR8E` / `QT-26-CJURDT` / `SO-26-EQ28YP`

Do not reset, replace, duplicate, or modify those records. Google simulation stays `RV-26-QATEST` only. This fixture does not receive simulated Google Manager access and does not receive labelled operational templates.

## Designated identity

| Field | `RV-26-MRVWQ2` |
| --- | --- |
| Case ID | `9d4e2a81-6c70-4b15-8e93-2f5a7c1d0b48` |
| Customer ID | `3b8f1c64-0a27-4d9e-91c5-6e4b8a2d7f10` |
| Business ID | `5c7a9e32-1d84-4f06-82b9-0e6d4c8a3f71` |
| Location ID | `6e1b4d90-2c58-4a17-93d0-8f7c5e2a1b64` |
| Business name | Harbour Review Rehearsal — DEV Fictional |
| Location name | Quay Street |
| Track | MANAGED |
| Case type | REVIEW_PROTECTION |
| Service | MANAGED_REVIEW |

A syntactically valid UUID that is not one of these IDs is not enough. Do not rename or modify QATEST, Harbour QA Two, or Meadow records to satisfy the gate.

## Remaining-journey and command coverage

The Admin remaining-journey harness is open only on `RV-26-MRVWQ2`. It writes INTERNAL audit notes. It does not submit to Google, write `location_manager_access` `VERIFIED`, or collect a live charge.

Runnable command-level rehearsal uses the existing payment commands on a disposable PGlite database:

```bash
npx vitest run apps/admin/lib/case-journey/managed-acceptance-walk.database.test.ts
```

That walk covers:

- successful `REMOVED` with success-fee approval, `payment_prepare_invoice_v1`, `payment_record_invoice_v1`, test-mode `payment_apply_provider_event_v1` (`invoice.paid`, `livemode` omitted), customer receipt, and close
- unsuccessful `NOT_REMOVED` with no obligation, invoice, or receipt

It does not weaken production authorisation. Simulated outcomes never attest a genuine Google removal.

Hosted fixture provisioning for `RV-26-MRVWQ2` is not created by this change. Do not apply migrations to Production. Do not seed, reset, or modify Meadow, QATEST, or Harbour QA Two.

## Historical unprocessed `customer.subscription.created` events

Independent read-only observation on 29 December 2026 against canonical DEV `zxrpyhqjlkkyjphctiam`. Three test-mode receipts remain unprocessed:

| Event ID | Observed at | Family | Processed |
| --- | --- | --- | --- |
| `evt_1UiIW8Bq7gpSHBmBZRUYL8mv` | 2026-12-02 18:44 UTC | guard | false |
| `evt_1UpBJpBq7gpSHBmBMUFFYiaI` | 2026-12-21 18:28 UTC | guard | false |
| `evt_1UqGmABq7gpSHBmBOrdBz0SB` | 2026-12-24 18:30 UTC | guard | false |

`admin_private.dev_stripe_event_family_v1` classifies `customer.subscription.%` as `guard`. The DEV payment worker claims settlement events only. These receipts are not Managed Review success-fee settlement. **Do not replay them.** This change does not claim, promote, or apply those events.

Managed Review sandbox reconciliation uses a synthetic `invoice.paid` event id `evt_managed_review_paid` in PGlite. It does not use the historical subscription event ids.
