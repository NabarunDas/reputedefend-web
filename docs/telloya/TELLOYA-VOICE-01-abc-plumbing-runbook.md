# TELLOYA-VOICE-01 — ABC Plumbing controlled test runbook

Reference `VC-26-W6WUPJ`. Receptionist Suzzane. Configuration 1. This runbook does not place a call, send an email, charge a card, buy a number, or turn live answering on. ChatGPT applies the hosted migration and supervises the real DEV test after review.

## What this change reuses

- Receipt issuer stays ProfileRelaunch Ltd. Setup Centre now opens the receipt with `product=telloya` and `return=setup`, and the receipt shows one return link.
- Signed Retell webhook stays `POST /api/webhooks/retell` on `dev-hooks.profilerelaunch.com`. No second webhook, queue, lead table, or meter.
- Tenant for an operational call stays `admin_private.commercial_provider_number_owners`. An `alloc:` reference is not an operational binding.
- `public.telloya_voice_number_bindings` can receive an inactive row copied from that owner. `active = true` stays rejected for a commercial agent.
- Enquiry mail stays on the existing outbox, `TELLOYA_ENQUIRY_CAPTURED`, the DEV allowlist, and template approval. Provider acceptance is not delivery. `TELLOYA_TEST_SUMMARY`, `TELLOYA_CONNECTION_READY`, and `TELLOYA_ACTIVATION_CONFIRMATION` are inserted as DRAFT only. `admin_commercial_prepare_test_notice_v1` returns `skipped_draft_template` and inserts no communication.
- Usage stays on `admin_private.commercial_usage_events`. A call correlated to the current open telephone-test session is `controlled_telephone_test` and is metered as non-customer usage. Other inbound calls stay `customer_phone`. A caller who is not the approved test caller is not billed and is not stored as a lead.
- `service_provisions_live_closed` is unchanged. `admin_commercial_activation_v1` still returns `live_activation_closed`. `admin_commercial_activation_preflight_v1` reads the checklist and returns `closed` with `providerOperation` `none`. It does not call a provider.

## Migration

`supabase/migrations/20261209160000_telloya_voice_operations_v1.sql`

- 90503 bytes
- MD5 `3b52762043d81530474dd6d243cb703a`
- SHA-256 `2fdff6fab566d9c8f7dc72cc957c7861b4bc7bab4ceb68e57d5d1057afd71e90`
- `containsDataChange` false. `appliedToDev` false. Not safe to replay.
- `20261209140000_telloya_customer_experience_v1.sql` is unchanged: 102826 bytes, MD5 `09f88c82cd1b8da441b393ca44710567`, SHA-256 `b8c74ee7082a4d640152c8665c48994c3d05b1833be90214e249d08496f3f7cf`.

The repository manifest still lists both `20261209140000` and `20261209160000` as not applied. Hosted DEV was reported at ledger entry 150 ending `20261209140000`. Do not replay that file. Apply `20261209160000` once, on DEV only, after review. Do not apply it to Production.

## Flags, by name only

| Name | Purpose | Safe default |
| --- | --- | --- |
| `TELLOYA_VOICE_WEBHOOK_ENABLED` | Accept signed Retell events | unset, webhook returns closed |
| `TELLOYA_RETELL_DEV_API_KEY` | Verify the DEV Retell signature | unset, verification fails closed |
| `TELLOYA_RETELL_PRODUCTION_API_KEY` | Verify the production Retell signature | unset |
| `TELLOYA_INBOUND_ADMISSION_ENABLED` | Inbound admission lane | unset, fail closed |
| `CUSTOMER_TELLOYA_WORKSPACE_ENABLED` | Customer Telloya reads | unset |
| `CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED` | Setup Centre reads | unset |
| `CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED` | Offer reads | unset |

Do not print the values. Do not add a bypass of Vercel auth or of the Retell signature.

## Evidence map

| Area | Existing | This change | Still blocked |
| --- | --- | --- | --- |
| Receipt shell | Shared ProfileRelaunch document | Setup Centre link carries Telloya context and one return | None in the application |
| Business number | Instruction field, often null | Audited new shared instruction version | ABC's real number is not in the database |
| Release | Ready without a business number | Requires the current instruction, a Twilio line type, recorded revert, the owner row, and verified test-only admission | Admission stays unverified. Release returns `provider_admission_unverified`. The number is not published by the command |
| Forwarding confirmation | Customer confirm and withdraw | Current confirmation is rechecked at open, ingest, and result. Withdrawal or a changed instruction invalidates it | Confirmed is not verified. Do not enable forwarding until the test is authorised |
| Telephone test | Passed always denied | A session can be opened only after admission is verified. Passed stays `provider_forwarding_unverified` because provider evidence cannot be marked verified in this file | No pass is manufactured. A matching `forwarded_from` is stored as unverified and is not a pass |
| Retell ingest | Signed webhook and operational ingest | Correlation requires the approved caller, agent, start time inside the open window, and the current release, allocation, configuration, and owner. A signed payload does not prove custom fields | No Twilio client. No number purchase. Metadata and dynamic-variable `forwarded_from` are ignored |
| Binding | Owner table is the tenant source | Inactive binding copied from the owner | `active = true` stays rejected |
| Summaries | Customer reads persisted leads for `customer_phone` | A labelled `controlled_test` summary is separate. The customer read is audited and tenant-scoped | A stored summary is not operational history |
| Notifications | Enquiry outbox and allowlist | Draft test, connection, and activation templates. Prepare returns skipped and queues nothing | Delivery needs a later approved template, an explicit DEV authorisation, and an allowlisted recipient |
| Usage | `commercial_usage_events` | An accepted test ref is non-customer usage. A `customer_phone` row for that ref keeps usage outstanding | No Stripe charge |
| Activation | Command closed | Readiness uses the current release and current evidence. Unproven rows stay outstanding. Preflight returns closed | Dropping `service_provisions_live_closed` is a later migration and is not in this file |

## ABC Plumbing steps for the later DEV test

Do this in order. Stop at the first blocked step. Do not invent the business number. Do not treat a browser test, a typed call id, a screenshot, or a call placed only to the answering number as a pass.

1. Confirm payment is current, configuration 1 is the published receptionist Suzzane, acceptance is current, and the internal test matches that configuration.
2. Record ABC Plumbing's authorised business number in E.164, with provider `twilio`, line type `landline`, `mobile`, or `voip`, and revert evidence that names how to turn forwarding off. A phrase in the instruction is not enough by itself. A new instruction version invalidates the previous release.
3. Verify the provider configuration and safe test-only admission before any release. Today `call_inbound` stays `UNVERIFIED`, the reserve path returns `launch_blocked`, and a default inbound agent has not been verified. `admin_commercial_release_connection_test_v1` and `admin_commercial_open_telephone_test_v1` therefore return `provider_admission_unverified` even when every other gate passes. Leave the answering number hidden. Do not tell the customer to turn forwarding on.
4. Publish the current release only after step 3 is actually verified in a later change. The customer then sees the answering number for that release. That is not verification and not live answering.
5. The customer confirms forwarding for that release, with their own provider, only after the test is authorised. Withdrawal, an expired payment, or a changed instruction or allocation invalidates the confirmation. Confirmed is not verified.
6. Open the 30-minute window and name the approved caller. The application does not dial. Execute the call only under the later supervised DEV test: from that approved phone, to the business number, under the agreed forwarding condition.
7. Accept the signed Retell event only when the schema, signature, and call identity are valid. Correlate it only when the caller, agent, start time, release, allocation, configuration, and owner match the open window. Ignore `metadata.forwarded_from` and `retell_llm_dynamic_variables.forwarded_from`. A top-level `call.forwarded_from` is stored as unverified evidence. It does not pass the test. `admin_commercial_record_telephone_test_v1` with operation `passed` stays `provider_forwarding_unverified` until a later verified carrier record exists. Do not mark the test passed in this change.
8. After a correlated analysed call, the authorised customer can open the labelled controlled-test summary. That read is audited. Another customer does not see it. It is not operational call history.
9. A test notice requires `TELLOYA_TEST_SUMMARY` to be approved, an explicit DEV authorisation, and an allowlisted recipient. Until then prepare returns `skipped_draft_template` and sends nothing. Accepted is not delivered.
10. Reconcile usage after the call: the accepted test ref is non-customer usage, and there is no `customer_phone` invoice line for that ref. An unexpected caller during the window is not a lead, is not billed, and does not send mail.
11. Readiness may show individual rows as met only for evidence that is current. Forwarding stays outstanding while the test is not passed. Activation preflight stays `closed`, `providerOperation` is `none`, and there is nothing to roll back because nothing was attempted. Do not press activation.

To revert a test the customer already configured: the customer turns forwarding off with their telephone provider. Do not change their line from this application. Revoke the test window in Admin.

## What ChatGPT can do after review, and what stays with the account owner

ChatGPT can apply `20261209160000` on DEV, confirm the checksum, and leave the webhook flag and signature key as they already are. ChatGPT can watch one allowlisted mail only after a separate approval.

The account owner, in the provider consoles, confirms the Twilio number already allocated to the Retell agent, the webhook URL, and the signature key's presence. Nobody buys a number, creates an agent, or edits production from this change. A real call and a real email wait for that later supervised test.

## Provider gap

These stay blocked. This change does not invent a pass or a verified inbound response.

- Retell `call_inbound` remains `UNVERIFIED`. The reserve path returns `launch_blocked`. A default inbound agent has not been verified, so a failed inbound attempt must not connect a call. Release and open stay denied with `provider_admission_unverified`.
- A signed Retell payload authenticates the sender. It does not prove `forwarded_from`, metadata, or dynamic variables. This file stores a top-level `call.forwarded_from` as `unverified` and has no function that can set that evidence to verified.
- Twilio `ForwardedFrom` is carrier-dependent. This repository has no Twilio client and does not request a call detail record. Until a verified provider CDR shows the original business number on the same call, forwarding stays `provider_forwarding_unverified`.
- Draft templates are not approved, so no test, connection, or activation email can be queued. Delivery still needs the existing allowlist and an explicit DEV authorisation.
- `service_provisions_live_closed` remains. Preflight does not attempt a provider operation.
