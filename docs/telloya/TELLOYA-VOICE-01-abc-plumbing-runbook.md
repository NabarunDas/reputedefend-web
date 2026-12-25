# TELLOYA-VOICE-01 — ABC Plumbing DEV test runbook

Current verified state (25 December 2026): canonical DEV is `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). Repository applied-file head is `20261226010000`. `pendingMigrations()` is empty. See `docs/admin/telloya-canonical-dev-ledger.md`. Do not replay applied files. Historical ledger counts and apply instructions below are provenance from this DEV test, not the active gate.

Reference `VC-26-W6WUPJ`. Receptionist Suzzane. Configuration 1. This file does not place a call, send an email, charge a card, buy a number, or turn live answering on. ChatGPT applied the hosted migration and supervised the real DEV test after review.

Reuse the existing Twilio SIP trunk `profilerelaunch-retell-test`, the imported number `+447380328705`, and the Retell agent already assigned to this customer. Do not buy a number, replace the trunk, or infer the agent id or version from the name Suzzane. Read both from the provider before the first test.

## What this change reuses

- Receipt issuer stays ProfileRelaunch Ltd. Setup Centre opens the receipt with `product=telloya` and `return=setup`.
- Signed Retell webhook stays `POST /api/webhooks/retell` on `dev-hooks.profilerelaunch.com`.
- Tenant for an operational call stays `admin_private.commercial_provider_number_owners`.
- Enquiry mail stays on the existing outbox, DEV allowlist, and template approval. `TELLOYA_TEST_SUMMARY` is inserted as DRAFT. This change does not approve it and does not send it.
- A controlled test is `controlled_telephone_test` and is not a `customer_phone` charge. An unexpected caller is not a lead, is not billed, and does not send mail.
- `service_provisions_live_closed` is unchanged. Activation preflight returns `closed`, `providerOperation` `none`.

## Migration

`supabase/migrations/20261210120000_telloya_operational_rpc_names_v1.sql`

- 12873 bytes
- MD5 `ea7866786e8339e8887e8c080fdf5b67`
- SHA-256 `2f45869a8516b7e8316f2a07c603ebd316fb91e6e4051b6bfb8b2d54241722f4`
- `containsDataChange` false. `appliedToDev` true. Not safe to replay. Applied on canonical DEV as of 25 December 2026. Do not replay. See `docs/admin/telloya-canonical-dev-ledger.md`.

This file only names the public ingest and diagnostic arguments and lets a diagnostic row record `unsupported` or `unparsed`. It does not change the ingest body. `20261209160000_telloya_voice_operations_v1.sql` is unchanged: 193218 bytes, MD5 `e8d9115460eda429f3e51f6e5d74099b`, SHA-256 `4786d57935f174a3664d765667bea389fb09240db2e34b929efe6bb78998c130`. `20261209140000_telloya_customer_experience_v1.sql` is unchanged: 102826 bytes, MD5 `09f88c82cd1b8da441b393ca44710567`, SHA-256 `b8c74ee7082a4d640152c8665c48994c3d05b1833be90214e249d08496f3f7cf`.

Hosted DEV already has 152 migrations ending `20261210120000`. Do not replay `20261209140000`, `20261209160000`, or `20261210120000`.

`supabase/migrations/20261210140000_telloya_test_notice_presentation_v1.sql` was the only new file at authoring. Historical PR instruction: apply that file once, on DEV only, after review, and only when the hosted head is already `20261210120000`. It is now applied on canonical DEV. Do not replay it. Do not apply it to Production. It inserts `TELLOYA_TEST_SUMMARY` version 2 as DRAFT, scopes a customer summary view to the summary on screen, and adds a notice preview plus a bounded voice-health read. The health read returns the admission row id and does not return the admission correlation token. Both functions are VOLATILE because they call `admin_session_v1`, which updates `last_seen_at`. PostgREST would reject that update inside a STABLE function. It does not approve the template, activate dispatch, or send mail.

- 37021 bytes
- MD5 `bcb6d69342909a0212bce6d4b098848c`
- SHA-256 `912e6ec75bfa93c42e5a9af5d1454193cfbc73266e86b42ad0093a4c96ee9347`
- `containsDataChange` false. `appliedToDev` true. Not safe to replay. Applied on canonical DEV as of 25 December 2026. Do not replay. See `docs/admin/telloya-canonical-dev-ledger.md`.

The DEV mail link checker in this file is the current function from `20261205010000_telloya_operational_call_integration_v1.sql`, plus one `TELLOYA_TEST_SUMMARY` rule. Offer and enquiry mail keep their existing link rules. The test-summary claim is an extra branch on the existing claim, candidate, and provider-attempt functions. It is not a general template bypass.

## Flags

| Name | Required value for the DEV test | Closed behaviour |
| --- | --- | --- |
| `TELLOYA_VOICE_WEBHOOK_ENABLED` | exactly `true` | webhook returns closed |
| `TELLOYA_RETELL_DEV_API_KEY` | the existing DEV key, not printed here | signature verification fails closed |
| `TELLOYA_INBOUND_ADMISSION_ENABLED` | exactly `true` | inbound returns reject and reserves nothing |
| `TELLOYA_RETELL_PRODUCTION_API_KEY` | leave unset for this test | production lane stays unverified |

Do not print secret values. Production admission stays unverified even when the DEV number has a current configuration read.

## Two journeys

Direct reachability does not use ABC's business number, a forwarding confirmation, or forwarding proof. It proves the dedicated DEV number, the owner agent, call processing, the labelled summary, non-billable usage, and delivery of that summary notice.

Forwarded connection is a separate later test. It still requires the real business number, the current instruction and revert, a release, the customer's current confirmation, and trusted originating evidence of that business number. Twilio SIP Diversion on this trunk carries `+447380328705`, not the customer's number. Do not count Diversion, History-Info, a typed call id, a screenshot, or a destination-only completed call as forwarding proof. A direct test must not be recorded as passed and must not activate the service.

## Direct test, in order

Stop at the first failed check. Do not open the window until step 4 is true.

1. Deploy this revision and apply `20261210120000` once on DEV. Confirm the byte count and both checksums above. Leave Production untouched. Do not replay `20261209160000`.
2. Read the provider configuration. Do not change it in this step.
   - Retell, Test ProfileRelaunch workspace: `GET https://api.retellai.com/get-phone-number/+447380328705` with the DEV key. The number must be custom telephony. `inbound_agent_id` and `outbound_agent_id` must be absent. `inbound_webhook_url` must be `https://dev-hooks.profilerelaunch.com/api/webhooks/retell`.
   - `GET https://api.retellai.com/get-agent/{agent_id}?version={version}` must return the agent id and integer version already stored on the commercial owner row for this location. Record that integer. Do not use configuration version 1 as the agent version, and do not assume version 0.
   - Twilio: the UK mobile `+447380328705` stays voice-enabled in IE1, with incoming handling on the SIP trunk `profilerelaunch-retell-test`. Do not purchase a number or replace the trunk.
3. The owner console currently has an inbound agent assigned and the number-level inbound webhook unticked. ChatGPT changes that hosted Retell number only after this code is deployed, and only for this dedicated number: enable the inbound webhook, remove the default inbound agent, leave backup routing disabled, and leave outbound empty. If the console cannot keep the number with no default agent, stop. Do not turn on a permissive fallback. Until that read is safe, do not record configuration evidence and do not open a window.
4. In Admin, record the provider configuration for the location. The command is `record_provider_configuration` on `POST /api/commercial/telephone-test`. It performs the two GETs above and then calls `admin_commercial_record_provider_configuration_v1` only when the number has no default inbound agent, no outbound agent, a custom number, and the webhook path. The operator must also send `approveProviderConfiguration`, `backupRoutingDisabled`, and `diversionIsTrunkDid` as true, plus the trunk name `profilerelaunch-retell-test` and the integer `agentVersion` from step 2. A read that still shows an inbound agent returns `default_inbound_agent` and writes nothing. This record is not proof that a call has happened.
5. Prove rejection before any customer forwarding. With the flags on, send a signed `call_inbound` for `+447380328705` from a number that is not the approved caller. The response is HTTP 200 `{ "call_inbound": { "reject": true } }`. A webhook timeout or a non-2xx response is also a failed attempt: with no default inbound agent, Retell disconnects instead of answering. Do not continue if a failed webhook connects a call.
6. Open the direct window. `POST /api/commercial/telephone-test` with `operation` `open_direct_session`, the location, and the approved caller. The server sets `intent` `direct` and `authorizeDirectTest` true. This requires current payment, acceptance, the passed internal test, the owner row, the current configuration read, the DEV lane, and no other open window. It does not require a business number or a release. It returns a 30-minute session and does not dial.
7. The approved person places one call from the approved phone to `+447380328705`. The application does not place it. The initial webhook has no call id. Use this documented shape, with the real `from_number`, `to_number`, and `event_timestamp`, and without `call_id` or `agent_id`:

```json
{
  "event": "call_inbound",
  "event_timestamp": 1780012672105,
  "call_inbound": {
    "from_number": "+447700900111",
    "to_number": "+447380328705"
  }
}
```

The webhook returns `override_agent_id` from the owner row, `override_agent_version` from the recorded read, and `metadata.admission_id` generated by the server. `provider_call_id` stays empty. A retry with the same `event_timestamp`, caller, and destination returns the same admission reference, even if a call id is attached to that retry. A later `event_timestamp` in the same window is rejected. Asserted subscription, business, and location ids are ignored. A supplied `call_id` on this webhook is ignored.
8. Inspect the signed `call_started`, `call_ended`, and `call_analyzed` events. Each must echo `call.metadata.admission_id` with the reference from step 7, plus the real `call_id`, the approved caller, the destination, the owner agent, and a start time inside the window. The first such event binds that one call id. The same call id may continue. A second call id, a missing or different admission reference, a wrong caller, a wrong agent, or a start outside the window stays unbound: no lead, no bill, no email. If two real calls cannot be told apart on the initial webhook, only the first echoed call id binds and the others stay unbound. The admitted call is `controlled_telephone_test`. It has no `customer_phone` usage row and no minute reservation. Diversion is not stored as forwarding proof.
9. The authorised customer opens Telephone connection and sees the newest labelled controlled-test summary for that location. The page records a read for that summary id only. Another summary at the same location, and another customer, stay unread.
10. Leave the template DRAFT until a person approves `TELLOYA_TEST_SUMMARY` outside this migration. Preview with `admin_commercial_preview_test_notice_v1` for the exact `summaryId`. Queue with `admin_commercial_prepare_test_notice_v1` only when that preview is still current: send `authorizeTestDelivery` true, the same `summaryId` and `locationId`, the approved `templateVersion`, the server content fingerprint, and the DEV customer origin `https://profilerelaunch-customer-git-develop-<name>.vercel.app`. Do not send a recipient or HTML from the browser. A stale fingerprint or version returns `preview_stale` and writes nothing. The recipient must already be an enabled row in `telloya_enquiry_notification_test_recipients`. The stored body contains the escaped summary and one link to `/portal/onboarding/setup/<VC-ref>/connection`. A second request for the same summary does not create a second communication.
11. DEV dispatch must already be active (`dev_mail_dispatch_activation.active_from` at or before the queue). If it is not, prepare returns `dispatch_inactive` and writes nothing, so a later activation cannot leave this notice permanently unclaimable. `dev_mail_dispatch_claim_v1` can then claim that one communication. A second claim while the lease is live returns `leased`. `communication_mark_provider_accepted_v1` is not delivery. `communication_apply_provider_event_v1` with `email.delivered` for that provider message is delivery. Readiness notification is met only for that linked communication. Another subscription's delivered notice does not count. Do not send the email while developing this change. The supervised DEV test sends it only to the allowlisted address after the template approval.
12. Close the window in Admin by revoking the session. Revoke the provider-configuration row before any unrelated traffic should be classified again. To stop answering immediately, disable `TELLOYA_INBOUND_ADMISSION_ENABLED` or remove the inbound webhook. Do not assign a default inbound agent as the rollback. A default agent would answer when the webhook fails.

Direct results may show routing, call processing, the summary read, exact usage, and exact delivery as met. Forwarding stays outstanding. Activation stays closed.

## Normal service usage

The owner has agreed this rule for ordinary customer calls. It is not activated by this change, and this test does not exercise it.

Before a new customer call is admitted, completed-call usage for the current entitlement must be strictly below the included allowance plus any explicitly authorised extra. The whole call is then allowed to finish. The actual completed duration is recorded once, and the remaining allowance is recomputed afterwards. The displayed remainder never goes below zero. A later new call at or above the limit is rejected. There is no advance minute reservation, no mid-call cutoff, and no charge beyond the authorised allowance. One call that starts just under the limit may finish over it, including when a delayed event arrives. That overshoot is an accepted initial tradeoff. Ordinary abuse controls stay.

`public.commercial_usage_reserve_inbound_v1` still contains the older minute-reservation decision. It is not called by this DEV direct test, and production inbound admission stays unverified. Review that function against this rule before any live launch. Do not turn it on as part of this test. The direct-test admission reference is not a billable minute reservation.

## Forwarded test, only after the direct test

Do this only when ABC's business number is known. Do not invent it.

1. Record the business number, Twilio line type, and a revert instruction that says how to turn forwarding off.
2. Release the answering number with `admin_commercial_release_connection_test_v1`. Release stays denied with `provider_admission_unverified` until the configuration read for the allocated number is current.
3. The customer confirms that release. Withdrawal or a newer instruction invalidates it. Confirmed is not verified.
4. Open `open_session` for the approved caller. This is `FORWARDED_CONNECTION`. It still requires the release, the business number, and the current confirmation.
5. The approved person calls the business number. The signed event must show the business number from a trusted originating field. Diversion on this trunk is the Twilio DID and is not that proof. `admin_commercial_record_telephone_test_v1` with `passed` stays `provider_forwarding_unverified` until that evidence exists.
6. A forwarded pass still does not set the service LIVE.

## Rollback

- Revoke the open session and the current provider-configuration row.
- Set `TELLOYA_INBOUND_ADMISSION_ENABLED` to any value other than `true`, or remove the number's inbound webhook.
- Do not assign a default inbound agent and do not enable backup routing. Either one answers when the webhook fails.
- If the customer already changed forwarding, they turn it off with their own telephone provider. This application does not change their line.
