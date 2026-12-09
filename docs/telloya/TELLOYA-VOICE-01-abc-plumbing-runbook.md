# TELLOYA-VOICE-01 — ABC Plumbing controlled test runbook

Reference `VC-26-W6WUPJ`. Receptionist Suzzane. Configuration 1. This runbook does not place a call, send an email, charge a card, buy a number, or turn live answering on. ChatGPT applies the hosted migration and supervises the real DEV test after review.

## What this change reuses

- Receipt issuer stays ProfileRelaunch Ltd. Setup Centre now opens the receipt with `product=telloya` and `return=setup`, and the receipt shows one return link.
- Signed Retell webhook stays `POST /api/webhooks/retell` on `dev-hooks.profilerelaunch.com`. No second webhook, queue, lead table, or meter.
- Tenant for an operational call stays `admin_private.commercial_provider_number_owners`. An `alloc:` reference is not an operational binding.
- `public.telloya_voice_number_bindings` can receive an inactive row copied from that owner. `active = true` stays rejected for a commercial agent.
- Enquiry mail stays on the existing outbox, `TELLOYA_ENQUIRY_CAPTURED`, the DEV allowlist, and template approval. Provider acceptance is not delivery. No new template is inserted, so a new subject cannot be sent until a later approved catalogue change.
- Usage stays on `admin_private.commercial_usage_events`. A call correlated to an open telephone-test session is `controlled_telephone_test` and is metered as non-customer usage. Other inbound calls stay `customer_phone`.
- `service_provisions_live_closed` is unchanged. `admin_commercial_activation_v1` still returns `live_activation_closed`.

## Migration

`supabase/migrations/20261209160000_telloya_voice_operations_v1.sql`

- 62720 bytes
- MD5 `df07fbd6e233ea18d80d0965edf385cf`
- SHA-256 `b7a3c0c32fda9b2854819d8839c84066d88f5867693b47e710c85e981b6ff0ec`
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
| Release | Ready without a business number | Requires E.164, no "do not enable", and a revert phrase | Do not release until the number is recorded |
| Forwarding confirmation | Customer confirm and withdraw | Unchanged. Confirmed is not verified | Customer must not enable forwarding until the test is authorised |
| Telephone test | Passed always denied | 30-minute session. Passed only with correlated `forwardedFrom` equal to the business number | Carrier may omit `ForwardedFrom`. That stays pending |
| Retell ingest | Signed webhook and operational ingest | Optional `fromNumber` and `forwardedFrom`. Open session classifies the call as a test | No Twilio client. No number purchase |
| Binding | Owner table is the tenant source | Inactive binding copied from the owner | `active = true` stays rejected |
| Summaries | Customer reads persisted leads for `customer_phone` | Test scope is excluded from that usage | Do not show a test call as production history |
| Notifications | Enquiry outbox and allowlist | Reused. No send from this change | New subjects stay unsent until a template is approved |
| Usage | `commercial_usage_events` | Test window is not `customer_phone` | No Stripe charge |
| Activation | Command closed | Checklist adds business number, revert instruction, and forwarding evidence. Permitted stays false | Dropping `service_provisions_live_closed` is a later migration and is not in this file |

## ABC Plumbing steps for the later DEV test

1. Confirm payment, published configuration 1, Suzzane, acceptance, and the passed internal browser test are still current. Do not treat that browser test as a telephone test.
2. In Admin telephone connection, record the real business number in E.164 and an instruction that names the allocated answering number and says to turn forwarding off if the test fails. Do not invent the number. A new instruction version drops the previous release match. History rows stay.
3. Register the inactive binding only after the commercial owner row matches that allocation. If the owner row is missing, stop. Do not type a tenant id.
4. Release the answering number only when the panel has no blockers. The customer can then see the number. That is not verification and not live answering.
5. The customer confirms forwarding only after the authorised test, with their own provider. Withdrawal stays available. Confirmed is not verified.
6. Open a 30-minute test and name the approved caller. The application does not dial.
7. From that separate phone, call the business number under the agreed forwarding condition. A call placed directly to the answering number proves the agent can be reached. It does not pass forwarding.
8. The signed Retell event must include `from_number` and, when the carrier supplies it, `forwarded_from` (also read from `metadata.forwarded_from` or `retell_llm_dynamic_variables.forwarded_from`). Record the provider call id. Passed is stored only when the lead is `controlled_telephone_test` for this location and `forwarded_from` equals the recorded business number.
9. If `ForwardedFrom` is absent, leave the technical result pending. An operator-assisted alternative is a provider CDR for the originating call plus the correlated receiving call, reviewed by a person. This change does not auto-approve that alternative.
10. Expect no customer invoice line for the test call, no customer-history lead, and no email unless a later explicit allowlisted send is authorised. Live answering stays off.
11. To revert a test the customer already configured: the customer turns forwarding off with their telephone provider. Do not change their line from this application. Revoke the test window in Admin. Do not press activation.

## What ChatGPT can do after review, and what stays with the account owner

ChatGPT can apply `20261209160000` on DEV, confirm the checksum, and leave the webhook flag and signature key as they already are. ChatGPT can watch one allowlisted mail only after a separate approval.

The account owner, in the provider consoles, confirms the Twilio number already allocated to the Retell agent, the webhook URL, and the signature key's presence. Nobody buys a number, creates an agent, or edits production from this change. A real call and a real email wait for that later supervised test.

## Provider gap

Twilio documents `ForwardedFrom` as carrier-dependent. This repository does not call Twilio. Until a signed event or an approved CDR shows the original business number, routing can be checked and forwarding stays pending.
