# Managed Business Number — release controls

Do not enable this add-on on the public MVP until the owner coordinates database application, Stripe catalogue review, and telephony cutover separately.

## Flags (all fail closed; exact string `true`)

| Variable | Cutover default | Effect when absent |
| --- | --- | --- |
| `TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED` | absent | Marketing, enquiry questions, Admin composer selection, and `/business-number` stay hidden. Existing-number forwarding remains the only public connection method. |
| `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED` | absent | Usage ingest is refused. |
| `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` | absent | HMAC ingest cannot authenticate. |

These are independent of `TELLOYA_LAUNCHED` and `TELLOYA_ENQUIRY_ENABLED`.

## Database

Migration `20261218230000_telloya_managed_business_number_v1.sql` is applied on canonical DEV as of 25 December 2026. Do not replay it. Do not apply it to Production from this document. See `docs/admin/telloya-canonical-dev-ledger.md`. Historical PR instruction: source-only at authoring.

## Stripe and billing

Reuse the existing Stripe subscription lifecycle. Do not create a parallel billing system and do not modify live Stripe products from this change. Payable totals remain integer pence, server-side: plan + Guard locations + 999 when the add-on is explicitly selected.

## Assumptions

- Existing customers stay on `existing_forwarding` until Admin selects the add-on on a new or amended offer.
- Enquiry preference is not a commercial selection and never creates a charge.
- One managed number per standard subscription.
- Custom remains quotation-only.
- In-app usage notes warn at 80% and 100% of the routing allowance. Customer email warnings at those thresholds reuse the existing communications pipeline once a template is approved; they are not enabled from this change.
- Admin discussion records (`agreedConnectionMethod`) stay separate from offer composer selection (`proposedManagedBusinessNumber`).
