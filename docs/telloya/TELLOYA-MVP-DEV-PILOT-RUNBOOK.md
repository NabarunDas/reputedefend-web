# Telloya MVP DEV pilot runbook

Reference `VC-26-W6WUPJ` (ABC Plumbing). This runbook is for one supervised DEV rehearsal after review. It does not place a chargeable call, send a real email, buy a number, apply a hosted migration, or turn live answering on. Stop at the first failed check.

The repository ledger records `20261213000000` as the applied head (158 applied). `20261213210000` is migration 159 and is the only pending file. Do not replay `20261213000000`. Do not apply `20261213210000` until the owner approves that one file.

## Migration that this package adds

`supabase/migrations/20261213210000_telloya_operational_mvp_v1.sql`

- 135761 bytes
- MD5 `54781dbbf2ded7ba936e08f44f6b2367`
- SHA-256 `c01e98d56561bc8821d924adc42efb75f8a0583999402d82694231b88def05d8`
- Order: after `20261213000000_telloya_connection_preparation_contract_v1.sql`
- `containsDataChange` false. `appliedToDev` false. Not safe to replay.
- Purpose: expiring test readiness, isolation taken from a real Retell number read, a test-owned business line, correlated forwarding proof, a customer instruction created without an Admin share, and activation that stays closed while `service_provisions_live_closed` exists.
- Rollback: do not edit an applied file. This file does not drop `service_provisions_live_closed` and does not set any provision LIVE.

`supabase/pilot/telloya_dev_pilot_release.sql` is not a migration. Loading the file only defines functions. Calling `admin_private.telloya_dev_pilot_release_v1()` is the separately approved DEV step. It is not part of migrate.

## Flags and provider requirements

| Check | Safe default | What must be true before a number is shown |
| --- | --- | --- |
| `service_provisions_live_closed` | present | Leave it present until the named DEV release below. |
| Retell `inbound_agent_id` and `inbound_agents` | empty | A default inbound agent still answers if the inbound webhook fails. |
| Retell `inbound_fallback_enabled` and `fallback_number` | off and empty | A fallback would transfer a call the webhook rejected. |
| Retell `inbound_webhook_url` | the DEV webhook | Must match the stored configuration URL. |
| Retell `phone_number_type` | `custom` | This trunk is custom telephony. Do not record it as a Retell-Twilio number. |
| Test-owned business line | not recorded | Record one operator-owned line that is not the allocated number. |
| Readiness `expires_at` | required | Null or past expiry hides the number. |
| Telloya mail flags | off | One labelled allowlisted test notice is a separate owner approval |
| Direct call to the answering number | not proof | Forwarding stays pending. A Diversion header that only repeats the allocated number is not proof. |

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

Apply `20261213210000` only after the hosted head is `20261213000000` and the owner approves that one file.

In the Retell dashboard, or with `GET /get-phone-number/{e164}` using the DEV key, confirm the allocated number:

- `phone_number_type` is `custom`
- `inbound_agent_id` is null and `inbound_agents` is empty or absent
- `outbound_agent_id` is null and `outbound_agents` is empty or absent
- `inbound_webhook_url` is `https://dev-hooks.profilerelaunch.com/api/webhooks/retell`
- `inbound_fallback_enabled` is false and `fallback_number` is empty

If any inbound agent or fallback is set, remove it before recording the read. Retell connects an inbound agent when every webhook attempt fails, so an agent left on the number can admit a call the webhook rejected. Record the returned JSON through `admin_commercial_record_provider_configuration_v1`. Do not add keys the API did not return.

Then record the test-owned business line in `admin_private.telloya_controlled_test_lines` for this subscription and location. `basis` is `operator_owned_test_line`. Its number is the customer's business number and must differ from the allocated number. This is an operator control, not a Retell response field.

Expected before the read: release is denied with `route_isolation`. Expected after the read and before the test line: `test_line`. Expected after both, with unexpired readiness: the portal shows the answering number for this allocation only. A null or past `expires_at`, a withdrawn confirmation, a revoked provider read, or a newer allocation hides the number again. An older passed test does not verify a later business number: the portal check and the forwarding proof both follow the latest shared instruction, the current allocation, the current release, and unexpired readiness. Stop if the portal shows the number earlier, or if any provision becomes LIVE.

## 4. Reversible forwarding

The owner sets conditional forwarding on the authorised test line, using the provider’s own controls, and keeps the original setting. The customer clicks **I've set up call forwarding**. That click is a declaration. Expected portal state: checking, not verified, not live.

## 5. Authorised caller and correlation

Open the existing 30-minute forwarded window for one approved caller. Place one call from that caller to the business number. Do not call the Telloya number directly and treat it as proof.

Expected on the receiving leg: `forwarded_from` equals the business number and is not the allocated number. The source is `provider_call_field` when Retell sends `call.forwarded_from`, or `provider_sip_header` when Diversion, History-Info, or P-Asserted-Identity carries that business number. A header that only repeats the allocated trunk DID stays unproven. A direct call stays unproven. If neither source is present, the result stays pending. Stop. Do not mark forwarding confirmed from the webhook.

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

The ordinary migration leaves the provision not LIVE. The separately approved DEV release is a different call, and only after a current passed forwarded test and an isolated number:

```sql
select set_config('telloya.pilot_approval', 'approve-dev-only', true);
select set_config('telloya.pilot_subscription', '<subscription uuid>', true);
select set_config('telloya.pilot_location', '<location uuid>', true);
select admin_private.telloya_dev_pilot_release_v1();
```

Expected: `status = released` and `live = false`. The function drops `service_provisions_live_closed`, allows LIVE only for that one unrevoked grant, and records the dev environment release plus that location release. It does not set the provision LIVE.

Then call `admin_telloya_activation_command_v1` with operation `release` for that same subscription and location. Expected when the readiness checklist is met: `status = live`, `live = true`. Operation `suspend` then returns `suspended` and the provision is `SUSPENDED`. Operation `recover` returns `live = true` again. Another location stays not LIVE.

Do not run this release in this rehearsal unless the owner has approved that named subscription and location. Rollback with the same three settings:

```sql
select admin_private.telloya_dev_pilot_rollback_v1();
```

Expected: the named provision is back to `READY_FOR_PROVIDER_VERIFICATION`, the grant and releases are revoked, and `service_provisions_live_closed` is present again.

## Stop conditions

Stop if any of these happen: the number appears before an isolated provider read; a direct call is treated as forwarding proof; a notification is sent to an address that is not allowlisted; usage is recorded for the test call; any provision `state` becomes `LIVE` or `live_at` is set; the live constraint is missing.
