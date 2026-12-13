# Telloya MVP DEV pilot runbook

Reference `VC-26-W6WUPJ` (ABC Plumbing). This runbook is for one supervised DEV rehearsal after review. It does not place a chargeable call, send a real email, buy a number, apply a hosted migration, or turn live answering on. Stop at the first failed check.

The repository ledger still records `20261212230000` as the applied head (157 applied). `20261213000000` and `20261213210000` are pending in this checkout. Issue #593 states that hosted DEV has since applied `20261213000000`. Confirm that on the host before applying anything. Do not replay an applied file.

## Migration that this package adds

`supabase/migrations/20261213210000_telloya_operational_mvp_v1.sql`

- 75145 bytes
- MD5 `3cc48b79c3f01c667cc7b7c0766c2ae9`
- SHA-256 `d82e563befc2adb6bd1dc26b22b4ec62468927bd05b8fc5b4b4b91add16a8014`
- Order: after `20261213000000_telloya_connection_preparation_contract_v1.sql`
- `containsDataChange` false. `appliedToDev` false. Not safe to replay.
- Purpose: expiring test readiness, isolation taken only from a provider read, automatic release when that read is isolated, correlated forwarding proof, customer save without returning the answering number, and a closed activation rehearsal.
- Rollback: do not edit the applied file. A forward migration can revoke readiness and leave `service_provisions_live_closed` in place. This file does not drop that constraint.

`supabase/pilot/telloya_dev_pilot_release.sql` is not a migration. It checks one named subscription and writes nothing. It does not drop `service_provisions_live_closed`.

## Flags and provider requirements

| Check | Safe default | What must be true before a number is shown |
| --- | --- | --- |
| `service_provisions_live_closed` | present | Leave it present. Activation stays closed. |
| Provider read `unexpected_calls` | absent | Must be `isolated_test_number` |
| Provider read `public_traffic` | absent | Must be `false` |
| Provider read `source` | `provider_api_read` | A staff checkbox cannot set isolation |
| Telloya mail flags | off | One labelled allowlisted test notice is a separate owner approval |
| Direct call to the answering number | not proof | Forwarding stays pending |

Until a real provider API read contains those two keys, hosted number disclosure stays closed with reason `route_isolation`. Guidance can still be shown without the number.

## 1. Recheck ABC Plumbing

Stop if the hosted customer is not the existing paid subscription for `VC-26-W6WUPJ`, or if the business number is not one the owner has authorised for a test.

In the Supabase SQL editor for the DEV project, read only:

```sql
select id, public_ref, state, current_period_end
from public.commercial_subscriptions
where public_ref = 'VC-26-W6WUPJ';
```

Expected: one ACTIVE row whose period has not ended. Stop if the row is missing, not ACTIVE, or the period has ended. Do not create a new enquiry, payment, or setup for this customer.

## 2. Read the current binding

```sql
select allocation.e164, allocation.agent_ref, allocation.version,
       owner_row.agent_ref as owner_agent, provision.state, provision.live_at
from public.commercial_subscriptions sub
join admin_private.commercial_location_allocations allocation
  on allocation.subscription_id = sub.id
join public.service_provisions provision
  on provision.location_id = allocation.location_id
left join admin_private.commercial_provider_number_owners owner_row
  on owner_row.e164 = allocation.e164
 and owner_row.subscription_id = sub.id
where sub.public_ref = 'VC-26-W6WUPJ'
order by allocation.version desc
limit 1;
```

Expected: `live_at` is null and `state` is not `LIVE`. Record the E.164 and agent id from this row. Do not invent them. Stop if the owner row agent does not match the allocation agent.

## 3. Safe test admission

Apply `20261213210000` only after the hosted head is confirmed and the owner approves that one file. Then record a provider read through the existing Admin command `admin_commercial_record_provider_configuration_v1`. The stored JSON must come from the provider API, not from a checkbox:

- `unexpected_calls`: `isolated_test_number`
- `public_traffic`: `false`

Expected before that read: release is denied with `route_isolation`, and the customer portal does not show the answering number. Expected after that read: readiness expires in two hours and the number appears only for this allocation. Stop if the portal shows the number before the read, or if any provision becomes LIVE.

## 4. Reversible forwarding

The owner sets conditional forwarding on the authorised test line, using the provider’s own controls, and keeps the original setting. The customer clicks **I've set up call forwarding**. That click is a declaration. Expected portal state: checking, not verified, not live.

## 5. Authorised caller and correlation

Open the existing 30-minute forwarded window for one approved caller. Place one call from that caller to the business number. Do not call the Telloya number directly and treat it as proof.

Expected on the receiving leg: `forwarding_source = provider_call_field` and `forwarded_from` equal to the business number. If the provider does not send that field, the result stays pending. Stop. Do not mark forwarding confirmed from the webhook.

## 6. Summary in the portal

Sign in as the ABC Plumbing customer and open the connection page. Expected: the controlled-test summary for this location only. A different customer must not see it. Opening the summary records a view. It is not an approval and it is not a bill.

## 7. One labelled notification

Approve one `TELLOYA_TEST_SUMMARY` send only to an address already on the DEV allowlist. Expected: provider acceptance is not delivery. Record delivery only from the provider callback. Stop if the recipient is not allowlisted. Do not send a second message from this rehearsal.

## 8. Usage

Expected: the controlled test is excluded from customer usage. A duplicate event does not add a second charge. An unexpected caller does not become a lead.

## 9. Activation rehearsal and rollback

```sql
select public.admin_telloya_activation_rehearsal_v1(
  '<admin session token>',
  gen_random_uuid(),
  '<subscription uuid>',
  '<location uuid>',
  <subscription version>,
  'dev'
);
```

Expected without a rehearsal grant: `status = closed`, `reason = live_constraint_present`, `live = false`, `activationPermitted = false`, `rehearsal = denied`.

A grant row in `admin_private.telloya_pilot_rehearsal_grants` is not inserted by any hosted command. If the owner inserts one for this subscription and a passed forwarded session exists, the same call returns `rehearsal = recorded` and still `live = false`. The provision stays not LIVE.

Rollback the grant:

```sql
update admin_private.telloya_pilot_rehearsal_grants
set revoked_at = now()
where subscription_id = '<subscription uuid>'
  and revoked_at is null;
```

The optional check in `supabase/pilot/telloya_dev_pilot_release.sql` raises unless the two session settings are present. It does not drop the constraint. Do not remove `service_provisions_live_closed` in this rehearsal.

## Stop conditions

Stop if any of these happen: the number appears before an isolated provider read; a direct call is treated as forwarding proof; a notification is sent to an address that is not allowlisted; usage is recorded for the test call; any provision `state` becomes `LIVE` or `live_at` is set; the live constraint is missing.
