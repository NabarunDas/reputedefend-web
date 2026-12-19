# Managed Business Number — application contract and telephony boundary

Source-only. This file does not authorise live AWS Asterisk, VoIPline, Retell, or Stripe changes. It does not provision telephone numbers. Mocked routing is not evidence of a successful live integration.

## Product rules

- Optional add-on name: Managed Business Number.
- Monthly price: 999 minor units (£9.99). Independent of Relaunch Guard.
- Included mobile routing: 1,000 minutes per monthly billing period. Unused minutes do not carry forward. No routing overage charge.
- When the routing allowance is exhausted, subsequent inbound calls go to the AI receptionist, subject to the existing AI allowance and authorised overage policy.
- An already connected human call is not torn down because the allowance is reached.
- Callers must dial the assigned managed business number. The add-on does not intercept calls made to the customer's original mobile.

## Application surface (this repository)

| Concern | Location |
| --- | --- |
| Feature flag | `TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED=true` (fail closed) |
| Ingest flag | `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true` (fail closed) |
| Ingest HMAC | `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` (≥32 characters) |
| Routing decision | `apps/admin/lib/commercial/managed-routing-decision.ts` |
| Usage ingest HTTP | `POST /api/telloya/managed-routing/ingest` |
| Routing decision HTTP | `POST /api/telloya/managed-routing/decision` |
| Ledger | `admin_private.telloya_managed_routing_usage` (idempotent on `event_id`) |
| Commercial add-on row | `admin_private.commercial_offer_managed_number` |
| Manual setup | `admin_private.telloya_managed_number_setup` |

## Ingest contract

The wholesale SIP/Asterisk layer posts one JSON body per completed mobile-routing leg:

```json
{
  "eventId": "evt_unique_id",
  "subscriptionId": "uuid",
  "numberE164": "+44...",
  "callId": "call_unique_id",
  "billableSeconds": 61,
  "startedAt": "2026-12-18T10:00:00.000Z",
  "endedAt": "2026-12-18T10:01:01.000Z"
}
```

Headers:

- `content-type: application/json`
- `x-telloya-routing-signature`: hex SHA-256 HMAC of the raw body using `TELLOYA_MANAGED_ROUTING_INGEST_SECRET`

Billing periods are taken from `commercial_subscriptions.current_period_start` / `current_period_end`. HTTP period headers are not accepted. The optional `callId` settles the matching reservation.

Retries with the same `eventId` and payload return success with `duplicate: true`. A same `eventId` with a different payload returns 409. Billable minutes are `ceil(seconds / 60)` and are independent of Retell AI minutes. There is no routing overage charge.

The same HMAC authenticates `POST /api/telloya/managed-routing/decision` with:

```json
{
  "numberE164": "+44...",
  "callId": "call_unique_id",
  "reserveMinutes": 1
}
```

The database binds each reservation to that call, subscription, assigned number and authoritative billing period. A retry of the same `callId` continues an already connected human call and never asks the PBX to tear it down. The response names `ring_mobile` or `ai_receptionist` and may include the verified destination mobile.

## Routing decision the PBX must honour

1. Confirm the assigned number belongs to an accepted, paid, active, non-suspended Managed Business Number subscription with verified destination routing.
2. Sum persisted minutes plus unexpired open reservations for the subscription's current billing period.
3. If remaining allowance exists, reserve minutes atomically and ring the verified destination mobile. Pass through the original caller identity. If the mobile is not accepted (including voicemail incorrectly answering), send the caller to the existing AI receptionist.
4. If no remaining allowance, skip the mobile and send the caller to the AI receptionist. Do not generate additional mobile routing charges.
5. Do not disconnect an already connected human call. An open reservation for the same `callId` continues to ring the mobile.
6. On usage ingest, settle the matching reservation against the assigned number and subscription. Abandoned reservations expire and stop occupying allowance. A new billing period starts used and reserved minutes at zero.

## Out of scope for this repository

- Automatic number provisioning
- Changes to the live AWS Asterisk server
- Live VoIPline or Retell configuration
- Twilio as another managed routing layer

Those remain a coordinated operations step after review.
