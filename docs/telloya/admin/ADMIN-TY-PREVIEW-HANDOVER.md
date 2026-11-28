# ADMIN-TY preview handover

**Status:** ADMIN-TY-R9-06 on draft PR #487. Owner-authorised DEV apply of `20261128120000`, `20261128130000`, and `20261128140000` reconciled in manifest (`appliedToDev: true`; exact SQL/checksums unchanged). DEV ledger 127 entries; applied head = repository head `20261128140000`; `pendingMigrations()` empty. Production not applied. Telloya Checkout country fence and recurring/ingest RPCs are on DEV schema only — commercial/mail/voice/Checkout launch gates remain BLOCKED (no Stripe/Retell/email/seed; D10 absent; Complete lane preserved). R9-05 SA redline + catalogue staging plan remain review-ready only. Supabase advisories (241 INFO `rls_enabled_no_policy`, WARN mutable `search_path` / public security-definer / Auth leaked-password) documented for separate audit — no DB change in this task. Not authorisation to call Stripe, seed, send mail, place a call, merge, change Production, or apply further hosted migrations.
**Baseline:** R9-06 tip `50d0a92ab218d652a0a298ef5c416d1f41984df3` on `cursor/telloya-admin-e2e-preview-20261112` / draft PR #487 → `develop`.

## Phase labels (R8)

| Item | Label | Notes |
| --- | --- | --- |
| Interactive draft calculator | DONE in source (R7-C-SIMPLE) | Plan dropdown + auto amounts; Custom editable GBP; Guard + live total; unsaved changes block Approve & Send |
| Draft save / reload | READY on DEV (draft storage applied) | Typed `enquiries.source`, Custom amount/minutes/requirements audited; Save works on Preview/DEV with applied RPC; never sends email |
| Server-side prepare-from-draft | DONE on DEV (R8-B) | Applied `telloya_prepare_offer_from_draft_v1` locks draft + matches approved plan/Custom amount/minutes/Guard IDs |
| Approve & Send Offer | DONE in source (R8-A/B) | One Admin action: prepare-from-draft then queue via existing `telloya_offer_mail_v1`; recoverable OFFERED / NOT_QUEUED |
| Personalised offer email | DONE in source (R8-C) | Telloya — a ProfileRelaunch company greeting, itemised totals, Review your offer portal CTA; still DRAFT template + empty mail control |
| Read-only email preview | DONE in source (R8-C) | `telloya_offer_preview_v1`; preview does not queue |
| Admin delivery status | DONE in source (R8-C) | Queued / Provider accepted / Delivered / Failed / Blocked / Awaiting approval from real communication fields |
| Progress stages | DONE in source (R8-A) | Enquiry → Demo → Quote → Offer Sent → Customer Response → Agreement → Payment → Setup → Active |
| Demo Completed → sales-context bootstrap | READY on DEV (composite applied) | `20261112180000` applied once to DEV; fail-closed when RPC unavailable |
| Shared commercial agreement / portal accept / durable mail / payment evidence | REUSED | No second terms or payment architecture |
| Monthly Stripe Checkout | SOURCE-READY / OPERATIONAL BLOCKED | Product-aware portal gate (R9-04A); Telloya TEST needs D10 env; Complete lane preserved; `startTelloyaCheckout` still `not_created` |
| Hosted catalogue / Telloya service agreement / tax / mail enablement | BLOCKED (R8-D) | Official send stays not sendable until owner-approved catalogue, agreement, tax, template, and mail control. Decision pack: `ADMIN-TY-R8-D-00-commercial-enablement-decision-pack.md`. Bounded plan: `ADMIN-TY-R8-D-01-enablement-plan.md`. |
| `20261112120000` | DONE applied once to DEV | Byte-identical; do not replay or apply to Production |
| `20261112180000` | DONE applied once to DEV | Byte-identical 18,615 chars; do not replay or apply to Production |
| `20261112210000` | DONE applied once to DEV | Draft storage; 17,672 chars; do not replay or apply to Production |
| `20261112223000` | DONE applied once to DEV | R8 approve/send + draft preview + published price match + composer contract V1; 45,006 chars; do not replay or apply to Production |
| `20261113120000` | APPLIED once to DEV | R2-FINAL fail-closed allowlist + `telloya_offer_mail_provider_ready_v1` last-mile; tables empty; RLS on; grants revoked; RPCs service-role-only; 0 grants/recipients; mail OFF; TELLOYA_OFFER DRAFT; do not replay; do not apply to Production |
| `20261128120000` | APPLIED once to DEV (R9-06) | R9-02 recurring renewal / failure / lifecycle; do not replay; do not apply to Production |
| `20261128130000` | APPLIED once to DEV (R9-06) | PR #490 inbound admission usage ingest; do not replay; do not apply to Production |
| `20261128140000` | APPLIED once to DEV (R9-06) | R9-05 Telloya Checkout country eligibility; do not replay; do not apply to Production |

## R9-02 reuse matrix

| Concern | Reused existing path | Not duplicated |
| --- | --- | --- |
| Signed webhook intake + worker | `dev-payment-events`, payment event fence/claim | No second webhook verifier or worker |
| Provider verification | `commercial-verification` + Stripe retrieve helpers | No Telloya-only verifier |
| Initial paid settle | `assessCommercialSettlement` + `commercial_payment_settle_initial_invoice_v1` | Unchanged; renewals rejected |
| Recurring assessor | New `assessCommercialRecurringSettlement` | Separate fail-closed path |
| Evidence / invoices / receipts | `commercial_payment_evidence` + existing Admin/Portal presentation | No second billing ledger |
| Cancellation request vs CAPE | `requested_cancel_at_period_end` + provider lifecycle RPC; Telloya stubs mirror states | No real Stripe cancel API |
| Guard pricing | Same accepted amount + Guard quantity gates (£88.99 / £98.98) | No catalogue rewrite |
| Voice / Guard activation | Explicitly not opened by billing evidence | No Retell / coverage / entitlement writes |

## R9-04 reuse / dependency map

| Concern | Reused existing path | R9-04 addition | Not duplicated / still blocked |
| --- | --- | --- | --- |
| Accepted-offer ownership + prepare | `customer_portal_commercial_payment_prepare_v1` + portal session | Telloya plan/Guard/tax/authority gates before initiate | Browser cannot choose amount/price/customer |
| Checkout initiation | Portal `openCommercialCheckout` | Shared `lib/payments/commercial-checkout-initiation.ts`; Telloya wrapper `telloya-checkout-initiation.ts` | No second ledger; no direct browser→Stripe |
| Provider methods | `PaymentProvider.createCustomer` / `createRecurringPrice` / `createSubscriptionCheckout` | Injected fake in tests; D10 gate for Stripe TEST network | No real Stripe TEST/LIVE calls in this phase |
| Idempotent operations | `commercial_payment_record_price_v1` / `commercial_payment_record_checkout_v1` + prep keys | Same durable operation ids / metadata bind | No free-form amount or customer-supplied Stripe id |
| Success redirect | Existing `/pay/return` + `COMMERCIAL_VERIFICATION_MESSAGE` | `telloyaCommercialCheckoutReturnState` → verifying | Never marks PAID from redirect |
| Settlement | `assessCommercialSettlement` / recurring assessor; `checkout.session.*` → `checkout_not_payment` | Unchanged | PAID only after verified `invoice.paid` |
| Operational stub | `startTelloyaCheckout` | Documented as closed; tests use initiation adapter | Remains `not_created` until D1 encode + D4 + D10 |
| Portal Stripe TEST auth | Backend `productName` + `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED` | R9-04A closes provider.mode bypass for Telloya | Complete lane TEST/LIVE unchanged; Telloya never LIVE |
| Migration | Applied tips `20261128120000` then `20261128130000` then `20261128140000` | R9-06 reconciles DEV apply; pending empty | Do not replay; not Production |

## What is implemented

These functions write or read the shared ProfileRelaunch records. They stay closed unless `TELLOYA_ADMIN_JOURNEY_ENABLED` is exactly `true` and `20261112120000` has been applied. Neither is true on Preview by default.

- Offline demonstration booking and completion. The actor is the verified staff session. The command rejects a ProfileRelaunch enquiry, a stale version, a bad time zone, and a missing session. Demonstration rows cascade when an eligible Telloya enquiry is deleted. Destructive deletion stays off in the migration.
- After Demo Completed, Preview-only sales-context bootstrap opens or resumes a TELLOYA `onboarding_requests` row, matches or creates a provisional customer, and links a business only with matching enquiry evidence or Admin confirmation. A sole unrelated business or location is not selected automatically. Location confirmation and prepare-offer stay in the main offer workspace.
- Interactive Personalised Offer calculator: Admin chooses Basic / Growth / Pro / Custom and optional Relaunch Guard, sees a live itemised GBP draft total from `apps/telloya/lib/pricing.ts`, and can save or update a draft without approved catalogue, terms or tax. Draft persistence uses applied `20261112210000` (`admin_private.telloya_offer_drafts`). When storage is not installed the calculator still works for the session. An official offer still uses existing `prepare_offer` once catalogue, agreement, authority and location gates pass. Draft editing locks after an official offer exists.
- Applied composite `public.telloya_sales_context_command_v1` (`20261112180000`) provides single-transaction bootstrap with rollback on unsafe ambiguity, including expired recent Admin sign-in. When the composite RPC fails ambiguously, Admin fails closed: the offer draft stays visible and read-only, and no separate `admin_commercial_command_v1` onboarding writes run.
- Customer amendment requests stored against `public.commercial_subscriptions`. The Customer Portal proxy classifies `POST /api/portal/onboarding/offer/amendment` as a portal-session mutation. A pending request blocks acceptance of that offer. A revised offer is created only when the approved plan or the confirmed Guard locations change, and the monthly total is recalculated from those records. An identical selection returns `unchanged`. A receptionist or greeting request can be noted without a second subscription. Decline leaves the offer unchanged. Amendments and mail require a Telloya enquiry, a TELLOYA onboarding request, and the matching customer.
- Offer email through `public.communications` and the existing `SEND_EMAIL` outbox. The queued subject and body use the TY enquiry reference, the approved plan, the exact GBP monthly price, the included minutes, Guard add-on cost, and one Customer Portal review link. The VC subscription selector stays only in the authenticated link path. A first send also requires an APPROVED Telloya service agreement for the stored terms reference, `tax_behaviour = NOT_APPLICABLE`, verified business authority, and no REQUESTED amendment. An already queued message still returns the same row. The queue row stays `delivery_status = NONE` with a `QUEUED` delivery event. Queued is not provider-accepted and not delivered. The subscription is locked before the communication lookup, and a unique conflict returns the same row. The TELLOYA_OFFER template is inserted as DRAFT and must be approved through `admin_settings_command_v1`. The database mail control is empty, so the function queues nothing until that row is explicitly enabled.
- Admin progress on the enquiry page reads the recorded demonstration, offer, agreement, payment and provision states. Marking a demonstration completed moves the next step off Demo. Preparing or queueing a Telloya offer before that demonstration returns `demonstration_not_completed` from the authenticated command.
- Recurring-invoice classification after a provider verifier accepts the payload. The amount, currency and Stripe subscription id are compared with the stored commercial subscription. This does not create a Checkout session.
- **ADMIN-TY-R9-02 (applied on DEV):** separate fail-closed recurring reconciliation for verified `invoice.paid` + `subscription_cycle` renewals, `invoice.payment_failed` / past_due, provider-confirmed `cancel_at_period_end`, and terminal `customer.subscription.deleted`. Automatic ledger progress on verified events (no Admin “mark paid/failed”). Customer cancellation request is recorded separately from provider CAPE. One evidence row per paid cycle on the shared `commercial_payment_evidence` ledger. Initial settle remains initial-only. Voice, Guard coverage, entitlements and mail are not opened by renewals. Applied once to DEV; do not replay; do not apply to Production.
- **ADMIN-TY-R9-03 / PR #490 (applied on DEV):** `commercial_usage_ingest_inbound_admission_v1` binds an admitted call and records call lifecycle usage in one transaction. Unmatched calls stay non-billable. An admitted call does not open a second reservation. Webhook remains unmounted; Retell live routing and usage flags stay off. Applied once to DEV; do not replay; do not apply to Production.
- **ADMIN-TY-R9-04 (source-only):** gated commercial Checkout initiation. Shared adapter opens or reuses a reserved monthly Checkout from preparation facts with durable idempotency keys and commercial metadata. Telloya wrapper enforces ACCEPTED offer, APPROVED agreement+hash, tax approval, authority, customer match, Basic/Growth/Pro/Custom+Guard totals (£88.99 / £98.98).
- **ADMIN-TY-R9-04A (source-only):** Portal route is product-aware. Telloya Stripe TEST requires `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED===true` (absent). Provider mode alone never authorises Telloya. Telloya LIVE refused. Complete retains lane-governed stripe_test and stripe_live. Owner policy approvals reconciled; technical document/encode gaps listed in `ADMIN-TY-R9-04A-approval-to-artifact-map.md`. No new migration.
- **ADMIN-TY-R9-05 (applied on DEV):** `telloya_commercial_checkout_eligibility_v1` fences Telloya prepare using verified `business_establishments` + `seller_vat_status_v1` before provider operations and on retries. UK verified + not-VAT-registered + `NOT_APPLICABLE` allowed. Foreign/missing/stale establishment or seller VAT change → unsupported; no operations created. Complete/Guard Recovery eligibility paths unchanged. Review-ready SA redline + DEV catalogue staging plan; no hosted seed. Applied once to DEV; do not replay; do not apply to Production.

## What is mocked or display-only

- The draft calculator total is a marketing-price estimate. It is not an approved commercial subscription amount. Official totals still come from approved `plan_versions` at `prepare_offer` time.
- The catalogue illustration, including the £98.98 Growth plus two Guard locations figure. That figure is not written to a subscription until Admin prepares a commercial offer.
- The in-memory offer, amendment and checkout helpers under `apps/admin/lib/commercial/telloya-offer.ts`, `telloya-offer-delivery.ts` and `telloya-checkout.ts`. They cover rules in unit tests. They are not the operating ledger. Cancellation request / CAPE / “Payment needs attention” stubs mirror the recurring states for Preview UI tests only.
- `startTelloyaCheckout` returns `not_created`. Real Stripe TEST/LIVE Checkout stays blocked until D1/D3/D4/D10. Disposable tests use `initiateTelloyaCommercialCheckout` / `initiateCommercialCheckout` with an injected fake provider. Recurring settle RPCs are present on DEV after R9-06; Checkout/mail/voice launch remains blocked. A return from a payment page stays “Payment being verified”.
- The setup checklist and the operations view. They describe the existing step names and do not place a call, buy a number, or show usage.

## What is blocked

- Replaying `20261112120000` or `20261112180000`, or applying either to Production.
- Replaying `20261128120000`, `20261128130000`, or `20261128140000`, or applying any of them to Production.
- Sending email. The journey flag is off, the mail control row is not inserted, and the new template is not approved in hosted databases.
- Stripe products, prices, customers, Checkout sessions, and live mode.
- Retell, number purchase, forwarding, inbound webhook mounting, and a real test call.
- Going live. Voice stays off after any payment classification.
- Owner and legal approval of the paid Telloya Service Agreement.
- Tax treatment for a recurring GBP subscription. International tax is unsupported.
- Hosted Telloya plan versions and commercial agreement versions. A real `prepare_offer` stays `terms_unconfigured` until those exist. This branch does not seed them.
- Production and Vercel environment variables. Superseded PR #457 / never-applied `20261107130000` remain closed/absent; tip chain ends at `20261128140000`.

## Phase record

| Phase | Result after R2 | Commit | What it means now |
| --- | --- | --- | --- |
| ADMIN-TY-00 | DONE | `c79d1a33` | Reuse matrix. No behaviour change. |
| ADMIN-TY-01 | DONE | `60ea404f`, R2c `47192179` | Progress reads recorded demo, offer, agreement, payment and setup states. |
| ADMIN-TY-02 | IMPLEMENTED, gated | `ef46f7cf`, R1b `6972df15` | Staff demonstration command. Unapplied migration. Flag off. |
| ADMIN-TY-03 | PARTIAL | `717da3fd` | Catalogue illustration only. The operating offer is the commercial subscription. |
| ADMIN-TY-04 | IMPLEMENTED, gated | `ffd2d1ef`, R1c `03d67f0b`, R2a `a930d731`, R2b `a0f632dd` | Real revised offers, noted non-commercial requests, TY-referenced queued email, approval-gated template. Flag off. Mail control empty. |
| ADMIN-TY-05 | PARTIAL | `ead1c8c8`, R1d `09a757bd` | Verified-invoice classifier. No Checkout object and no ledger write. |
| ADMIN-TY-06 | BLOCKED | `912c4856` | Setup checklist. Going live stays blocked. |
| ADMIN-TY-07 | BLOCKED | `7bcd1a04` | Usage and voice stay unavailable. |
| ADMIN-TY-08 | DONE as documentation | `cf9880a2` | This handover. It is not an end-to-end launch test. |
| R1a | DONE | `4765097d` | Manifest records 119 applied DEV migrations, head `20261111130000`. |
| R2a | DONE | `a930d731` | Plan and Guard location revisions with recalculated totals. Unchanged clone refused. |
| R2b | DONE | `a0f632dd` | Persisted TY-referenced offer email. Template stays DRAFT until settings approval. |
| R2c | DONE | `47192179` | Progress from recorded states. Demo required before prepare_offer and mail. Scoped amendments and idempotent queue. |
| R2d | DONE | `84adb199` | Full disposable database and package verification. Honest statuses above. |
| R3-A | DONE | `ed4e3874` | Offer email refuses retired agreement, unsupported tax, revoked authority and a REQUESTED amendment. Replay stays idempotent. |
| R3-B | DONE | `ed4e3874` | Manifest marks `20261112120000` `containsDataChange: true` for the DRAFT template catalogue INSERT. |
| Post-migration reconcile | DONE | `cb692ad1` | Manifest records 120 applied DEV migrations, head `20261112120000`. |
| ADMIN-TY-R4 | PARTIAL | `15af6d75`, `08250127` | Offer-first workspace after Demo Completed. Sole-business/location auto-link and non-atomic reconcile required R5 correction. |
| ADMIN-TY-R5 | DONE for Preview path; PARTIAL for hosted composite | `5ef9eb43` | Evidence-safe matching, composite source-only `20261112180000`, offer workspace Prepare/confirm, disposable PG coverage. Hosted apply of `20261112180000` remains blocked pending owner approval. Monthly Stripe Checkout remains BLOCKED. |
| ADMIN-TY-R6 | DONE for source corrections | `f9819cb0` | Removed mutating exception fallback; composite reauth rolls back bootstrap writes; disposable PG covers expired sign-in, retry, concurrency and idempotency. Hosted apply of `20261112180000` still blocked. |
| Post-R6 migration reconcile | DONE | `06fe08b9` | Manifest records 121 applied DEV migrations, head `20261112180000`. |
| ADMIN-TY-R7 | DONE in source | `b4aaccd4` | Interactive draft calculator, draft persistence source-only `20261112210000`, prepare_offer unchanged, UI simplified. |
| ADMIN-TY-R7-B | DONE in source | `692db05c` | Typed source + active request, independent Guard locations, proposed-overage wording/GBP cap, prepare matches saved draft, draft audit events, Save disabled when storage unavailable. Do not apply the draft migration. |
| ADMIN-TY-R7-C-SIMPLE | DONE in source | `bddf0d26` | Plan dropdown, Custom editable amount, unsaved-draft prepare gate, Custom approval required before official offer. |
| Post-R7 migration reconcile | DONE | `0afda76da686ea6aa0054959ad99c6e09db51c86` | Manifest records 122 applied DEV migrations, head `20261112210000`; `pendingMigrations()` empty. |
| ADMIN-TY-R8-A/B/C | DONE in source | `82cef2f1350bcb9ed530e60e4fc385f25df8585e` | Approve & Send, prepare-from-draft, personalised email, preview, delivery status, progress stages. R8-D enablement remains blocked. |
| ADMIN-TY-R8-R1 | DONE in source | `06f0e48ee48d2419b38086cd574c931b87a84797` | Draft-estimate preview without catalogue/`CUSTOMER_ORIGIN`; advisory-lock receipt race fix; composer V1 contract; sandboxed HTML preview UI. |
| ADMIN-TY-R8-R2 | DONE in source | `da93bfa9b77594ea5d5a797ce947d98ac1ed8787` | Exact Basic/Growth/Pro quotation match; plain text without composer id; approved template body bound to `TELLOYA_OFFER_COMPOSER_CONTRACT_V1`. |
| Post-R8 migration reconcile | DONE | `8f789041f58f3aa81198287dfaabe2fe85ce8749` | Manifest records 123 applied DEV migrations, head `20261112223000`; `pendingMigrations()` empty. Send remains blocked; R8-D gated. |
| ADMIN-TY-R8-D-00 | DONE as documentation | `8bdcfc4630903e0723e8c8d8a5ca2f9e6ac88d3e` | Commercial reuse audit and owner decision pack only. Pricing/policy already approved are not re-asked. Open: agreement, privacy supplement, tax, hosted catalogue, template, sender/recipient, mail-control, controlled DEV send, Stripe Checkout deps (R9). |
| ADMIN-TY-R8-D-01 | PLANNED (not authorised) | — | Bounded enablement plan after owner signs R8-D-00 open rows. No seed, send, Stripe, or Production in this docs slice. |
| ADMIN-TY-R8-D-01A | DONE in source | `516a58dbf3e55c29068ebe292773d1201a530324` | Legal candidates + unresolved confirmations; source-only mail test allowlist migration; DRAFT catalogue runbook. No hosted apply, send, template approve, or Stripe. |
| ADMIN-TY-R8-D-01A-R1 | DONE in source | `e70f5a133f679c221712e195d4016c2b46a7b05b` | Owner-grant provision only; required customer_id + verified email; Admin authorize denied; TELLOYA_OFFER dispatch recheck; shutdown/revoke. Allowlist remains source-only. |
| ADMIN-TY-R8-D-01A-R2 | DONE in source | `c4eef5478f21dfe9ad298febfaf816bd150dfda9` | Grants bind `bound_customer_id` + `bound_email_hash`; automatic develop dispatcher leases TELLOYA_OFFER once; last-mile `communication_begin_provider_attempt_v1` recheck; Guided/Guard unchanged. Allowlist remains source-only. |
| ADMIN-TY-R8-D-01A-R2-FINAL | DONE in source | `cdb4666590a7ebab9512dd5b1bc4240537decf42` | Adds `telloya_offer_mail_provider_ready_v1`; candidates/claim/begin_provider require NULL ready reason; rechecks membership for that business, mail_control, OFFERED, no pending amendment, allowlist, composer contract. |
| ADMIN-TY-R8-D-01A-DEV-RECONCILE | DONE | `ceaf55a2f365f1dbe1bf49ea145dba18888203f4` | Manifest records 124 applied DEV migrations, head `20261113120000`; `pendingMigrations()` empty. Allowlist applied once; do not replay; do not apply to Production. Grants not seeded; send/catalogue still disabled. |
| ADMIN-TY-R9-01 | DONE | `66f2dccbbc66e740caf5e13a431b62d94bc78c62` | Initial Telloya settlement accepts eligible Guard quantities; Growth £79 + 1 Guard (£88.99) and 2 Guards (£98.98); neither activates coverage or live receptionist. Initial settle stays `subscription_create` / `PAYMENT_PENDING` only. |
| ADMIN-TY-R9-02 | DONE in source | `c730121e096c7a914b899c4452513e0bf14cea24` | Separate recurring assessor + source-only `20261128120000`; renewals/failures/CAPE/terminal cancel; one shared evidence ledger; cancel request ≠ provider CAPE; Checkout/mail/voice still blocked; do not apply migration to DEV/Production. |
| ADMIN-TY-R9-03 | DONE in source | `82b44cb25193d61e5126a58fbd86c478b4bfa62e` | Merged `origin/develop` after PR #490 into draft PR #487 (merge `82d2042b`); both tip migrations pending; R9-01/R9-02 + inbound ingest protections preserved; telloya smoke retries Next security nudge; no hosted apply. |
| ADMIN-TY-R9-04 | DONE in source | `c7475cc6d083a07aaed0a70af214f3f3d410fccd` | Gated Checkout initiation adapter + Telloya plan/Guard gates; portal reuses shared initiator; fake-provider unit + payment-replay disposable DB; `startTelloyaCheckout` still `not_created`; no Stripe network; no new migration. |
| ADMIN-TY-R9-04A | DONE in source | `8f5094c8af33ed44676ab100eddbdc0dff5477da` | Portal product gate + Complete LIVE preserved; D1–D10 pack/handover policy-vs-technical reconcile; approval-to-artifact map; portal route gate tests. |
| ADMIN-TY-R9-05 | DONE in source | `370001194c0f3468fdca92b875975da6665e28d4` | Source-only `20261128140000` Telloya Checkout country eligibility; UK verified path; international fail-closed; SA redline + DEV catalogue staging plan; disposable eligibility tests. |
| ADMIN-TY-R9-06 | DONE (manifest reconcile) | `50d0a92ab218d652a0a298ef5c416d1f41984df3` | Reconcile after owner-authorised DEV apply of `20261128120000`/`130000`/`140000`; ledger 127; head `20261128140000`; `pendingMigrations()` empty; Production/activation gates unchanged; advisories documented only. |

## Test matrix

| Behaviour | Where it is tested |
| --- | --- |
| Applied DEV head `20261128140000`; repository head `20261128140000`; `pendingMigrations()` empty; applied count 127 | `apps/admin/lib/recovery/manifest.test.ts`, `history.test.ts`, `readiness.test.ts` |
| Telloya prepare country eligibility: UK ok; foreign/missing/stale/VAT change fail; retries; Guard amount; Complete unchanged | `apps/admin/lib/customer-portal/telloya-checkout-country-eligibility.database.test.ts` |
| Checkout initiation: fake ready/reuse/concurrency; Telloya live/unauthorised TEST refused; Complete TEST/LIVE allowed; timeout/URL/price/activated negatives | `lib/payments/commercial-checkout-initiation.test.ts` |
| Telloya gates: Basic/Growth/Pro/Custom + Guard £88.99/£98.98; tax/terms/authority/amendment/tamper; stub stays `not_created`; return verifying-only | `apps/admin/lib/commercial/telloya-checkout-initiation.test.ts` |
| Portal route product gates: Telloya refuses TEST without D10; Telloya never LIVE; Complete TEST/LIVE; forged browser product ignored | `apps/customer/lib/portal/onboarding/payment-command-product-gate.test.ts` |
| Portal `openCommercialCheckout` via shared adapter; replay/idempotency disposable DB | `apps/customer/lib/portal/onboarding/payment-command.test.ts`, `payment-replay.database.test.ts` |
| `checkout.session.*` never settles commercial as paid (`checkout_not_payment`) | `lib/payments/commercial-settlement.test.ts` |
| Inbound admission usage ingest: unmatched non-billable; admitted call no second reservation; period evidence preserved | `apps/admin/lib/commercial/inbound-usage-ingest.test.ts`, `supabase/tests/database/telloya-inbound-admission.database.test.ts` |
| Recurring assessor: renewal, failure, CAPE, terminal cancel; Guard 8899/9898; initial settle rejects renewals | `lib/payments/commercial-recurring-settlement.test.ts` |
| Disposable DB: renewal settle, fail→retry paid, cancel request→CAPE→terminal, mismatches, exclusive claim lease | `apps/admin/lib/payments/commercial-recurring.database.test.ts` |
| Telloya billing stubs: cancellation_requested vs cancel_at_period_end; Payment needs attention | `apps/admin/lib/commercial/telloya-operations.test.ts`, `telloya-admin-journey.e2e.test.ts` |
| Draft calculator pence totals, Custom £150 + Guard, invalid Custom amounts, unsaved equality | `apps/admin/lib/commercial/telloya-offer-draft.test.ts` |
| Draft command parse rejects bad payloads | `apps/admin/lib/commercial/telloya-offer-draft-command.test.ts` |
| Draft save/reload/stale version/lock after prepare_offer/cascade | `apps/admin/lib/commercial/telloya-offer-draft.database.test.ts` |
| Approve-from-draft, Custom £150 + 2 Guard queue once, preview, stale/unresolved/custom mismatch | `apps/admin/lib/commercial/telloya-approve-send.database.test.ts` |
| Automatic TELLOYA_OFFER develop dispatch claim/revoke/origin + case-less denial + R2-FINAL provider_ready gates | `apps/admin/lib/commercial/telloya-offer-mail-dispatch.database.test.ts` |
| Evidence-safe sales-context bootstrap, sole-business/location confirmation, revoked ownership, concurrency, prepare_offer, expired recent sign-in rollback/retry | `apps/admin/lib/commercial/telloya-sales-context.database.test.ts` |
| Offer workspace calculator, Save draft, checklist, Approve & Send, Preview email | `apps/admin/app/enquiries/telloya-offer-workspace.test.tsx`, `telloya-sales-context.test.ts` |
| Fail-closed composite errors never trigger legacy commercial writes | `apps/admin/lib/commercial/telloya-sales-context-command.test.ts` |
| Staff session, non-Telloya rejection, spoofed session, stale version, time zone, retention cascade | `supabase/tests/database/telloya-admin-journey.database.test.ts` |
| Flag-off demonstration command does not call the database | `apps/admin/lib/commercial/telloya-demo-command.test.ts` |
| Growth + 2 Guard (£98.98) to Growth + 1 Guard (£88.99), unchanged selection, greeting note, Basic to Growth, demo gate, TY-referenced mail for Basic/Growth/Pro/Custom/Guard, wrong customer, phone-source ineligible, retired agreement, unsupported tax, revoked authority, pending amendment | `apps/admin/lib/commercial/telloya-commercial-readiness.database.test.ts` |
| Simultaneous mail queue returns one communication | `apps/admin/lib/commercial/guard-addon.concurrency.database.test.ts` |
| Completed demonstration advances the Admin next step | `apps/admin/app/enquiries/telloya-journey.test.tsx`, `telloya-admin-journey.test.ts` |
| Customer amendment route stays closed and rejects a non-offer selector | `apps/customer/lib/portal/onboarding/telloya-amendment-command.test.ts` |
| The amendment route is in the portal inventory and the proxy refuses an unclassified portal API | `apps/customer/lib/portal/route-inventory.test.ts` |
| Spoofed provider signature and stored-amount mismatch | `apps/admin/lib/commercial/telloya-checkout.test.ts` |

Disposable database tests use PGlite. Concurrent mail and commercial settlement checks use a disposable local PostgreSQL cluster. Neither connects to hosted DEV or Production.

## Applied DEV migration

`supabase/migrations/20261112120000_telloya_admin_journey_v1.sql`

`appliedToDev` is true. `containsDataChange` is true because the migration inserts one DRAFT `TELLOYA_OFFER` communication template catalogue row outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication or session record, and the template stays DRAFT until settings approval. `safeToReplay` is false. Public functions are executable by `service_role` only. Private tables have row level security and no policies. The repository file is 79,175 characters. The mail-control table has 0 rows. Zero demonstration rows, zero commercial subscriptions, zero amendments and zero Telloya offer emails were created. Do not edit or replay `20261112120000`. Do not apply `20261112120000` to Production.

The verified DEV ledger previously contained 120 entries and ended at `20261112120000`. The verified DEV ledger previously contained 121 entries and ended at `20261112180000`. The verified DEV ledger previously contained 122 entries and ended at `20261112210000`. The verified DEV ledger previously contained 123 entries and ended at `20261112223000`. The verified DEV ledger previously contained 124 entries and ended at `20261113120000`. The verified DEV ledger now contains 127 entries and ends at `20261128140000`. `20261111130000_telloya_marketing_enquiry_retention_v1.sql` remains applied once to DEV. The hosted `schema_migrations` statement for that retention file is 10,710 characters and the repository file is 10,712 characters. The two-byte difference is the dollar sign and closing quote at the end of the reason check, around character 1075. The installed `telloya_marketing_enquiry_holds_reason_check` is correct. Do not edit or replay the applied retention SQL. Do not apply `20261111130000` to Production.

## Applied DEV migration (sales-context composite)

`supabase/migrations/20261112180000_telloya_sales_context_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is 18,615 characters. MD5 `914c95e0534e4d26cd07cbab1ae8aa18`. SHA-256 `7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb`. It adds `public.telloya_sales_context_command_v1` for single-transaction, evidence-safe bootstrap after a completed demonstration. The public composite is executable by `service_role` only. Zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay `20261112180000`. Do not apply `20261112180000` to Production. Do not edit or replay `20261112120000`.

## Applied DEV migration (offer draft)

`supabase/migrations/20261112210000_telloya_offer_draft_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is 17,672 characters. MD5 `199dbfa368261693ed869a134a5fc664`. SHA-256 `e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55`. It adds `admin_private.telloya_offer_drafts` (including `custom_amount_minor`, `custom_included_minutes`, `custom_requirements`), append-only `admin_private.telloya_offer_draft_events`, plus service-role-only `public.telloya_offer_draft_v1` and `public.telloya_offer_draft_command_v1`. Reads/writes require typed `enquiries.source='telloya'` and the current active TELLOYA onboarding request. Custom amount is an internal proposed price only and is never written to `plan_versions` by draft save. This is Admin draft-selection storage and revision audit only. It is not a commercial offer, subscription, approved plan, customer quote, email, Stripe object, or Retell action. Post-apply DEV had zero draft rows, zero draft audit events, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows. Do not edit or replay `20261112210000`. Do not apply `20261112210000` to Production. Do not edit or replay `20261112120000` or `20261112180000`.

## Applied DEV migration (approve and send)

`supabase/migrations/20261112223000_telloya_approve_send_offer_v1.sql`

`appliedToDev` is true. `containsDataChange` is true. `safeToReplay` is false. The repository file is 45,006 characters. MD5 `d8bdfefcb0bef55f8dcc8b62979e20bf`. SHA-256 `f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea`. It adds approve/send orchestration including `public.telloya_prepare_offer_from_draft_v1`, `public.telloya_offer_preview_v1`, personalised `telloya_offer_mail_v1`, Admin delivery fields, and `admin_private.telloya_approve_send_receipts` with RLS. Verified post-apply: receipts RLS enabled; service-role-only RPCs; `TELLOYA_OFFER` still DRAFT at `record_version` 2; 0 approved templates; 0 mail-control enabled; 0 commercial subscriptions; 0 Telloya offer communications. Customer-facing send stays blocked and R8-D gated. Do not edit or replay `20261112223000`. Do not apply `20261112223000` to Production. Do not edit or replay `20261112210000`, `20261112180000`, or `20261112120000`.

## Applied DEV migration (recurring billing)

`supabase/migrations/20261128120000_commercial_recurring_billing_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is unchanged: 83,349 characters. MD5 `9021cb911a092f9ef24621d4ebcc26f3`. SHA-256 `837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4`. Adds `requested_cancel_at_period_end`, renewal settle, payment-failure recording, subscription lifecycle apply, and cancellation-request RPC (service-role-only). Initial settle stays initial-only. Does not insert entitlements, provisions, communications or Guard coverages. Applied once to DEV on 2026-11-28 (ADMIN-TY-R9-06). Do not replay `20261128120000`. Do not apply `20261128120000` to Production.

## Applied DEV migration (inbound admission usage ingest)

`supabase/migrations/20261128130000_telloya_inbound_admission_usage_ingest_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is unchanged: 24,317 characters. MD5 `d5c3a40884fbdde9fdef4dcbd4d03d74`. SHA-256 `1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29`. Squash-merged via PR #490 as `55ad2eeb`. Adds `public.commercial_usage_ingest_inbound_admission_v1` (service-role-only). Webhook unmounted. Applied once to DEV on 2026-11-28 (ADMIN-TY-R9-06). Do not replay `20261128130000`. Do not apply `20261128130000` to Production.

## Applied DEV migration (Telloya Checkout country eligibility)

`supabase/migrations/20261128140000_telloya_commercial_checkout_country_eligibility_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is unchanged: 13,612 characters. MD5 `b5b677b24e5ba1d63787ef143a46d40d`. SHA-256 `73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96`. Adds `admin_private.telloya_commercial_checkout_eligibility_v1` and replaces `public.customer_portal_commercial_payment_prepare_v1` with a Telloya-only fence before livemode / existing-prep reuse (retries included). Complete unchanged. Repository migration head and applied DEV head are `20261128140000`. `pendingMigrations()` is empty. Applied once to DEV on 2026-11-28 (ADMIN-TY-R9-06). Do not replay `20261128140000`. Do not apply `20261128140000` to Production.

## Security advisories (document only; no DB change in R9-06)

Supabase Security Advisor after the three applies reported 241 INFO `rls_enabled_no_policy` for mostly private deny-by-default tables (including new diagnostics — expected closed). Unrelated WARNs remain: `public.set_case_public_ref` mutable `search_path`, `public.rls_auto_enable()` security-definer executable by anon/authenticated, and Supabase Auth leaked-password protection disabled. Escalate the public execution warning for owner review. Do not modify the database for these findings in this task; track a separate targeted security audit.

## Applied DEV migration (offer mail test allowlist)

`supabase/migrations/20261113120000_telloya_offer_mail_test_allowlist_v1.sql`

`appliedToDev` is true. `containsDataChange` is false. `safeToReplay` is false. The repository file is 70,342 characters. MD5 `0ed68955835e7045e967f0f8882e3338`. SHA-256 `107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5`. Fail-closed test-recipient allowlist and owner-grant tables with RLS; grants revoked from anon/authenticated/service_role; RPCs service-role-only. Post-apply DEV: 0 owner grants; 0 allowlist recipients; mail control OFF; 0 commercial subscriptions; `TELLOYA_OFFER` remains DRAFT. Automatic send remains not operationally enabled. Do not edit or replay `20261113120000`. Do not apply `20261113120000` to Production. Grants are still not seeded.

## Flags

`TELLOYA_ADMIN_JOURNEY_ENABLED` is exactly `true` on the branch-scoped Admin Preview for `cursor/telloya-admin-e2e-preview-20261112` only. It remains absent/OFF outside that Preview. Exactly `true` opens the demonstration, amendment, revision, sales-context and draft commands. It does not approve a service agreement, a tax treatment, a payment, or live answering. Mail still requires the empty `telloya_offer_mail_control` row to be enabled and an APPROVED TELLOYA_OFFER template.

`TELLOYA_ENQUIRY_ENABLED`, `TELLOYA_USAGE_EVENTS_ENABLED`, and `TELLOYA_INBOUND_ADMISSION_ENABLED` were not enabled.

## Remaining blockers (policy vs technical)

**Owner policy already approved (do not re-ask):** prices, Guard, overage, renewal/cancel, ProfileRelaunch Ltd as operator, UK not-VAT-registered treatment (no UK VAT while unregistered and applicable), international welcome with country-by-country eligibility. Map: `ADMIN-TY-R9-04A-approval-to-artifact-map.md`.

**Still blocking a real offer / Checkout (technical):**
- **D1** Versioned paid Telloya SA (candidate + R9-05 redline for counsel; 0 hosted APPROVED TELLOYA agreements).
- **D2** Published privacy supplement / subprocessors evidence.
- **D3** Encode UK tax policy into APPROVED plans; country reviews before non-UK paid orders (`productionTaxBehaviour` still null). Prepare fence already fail-closes non-UK Checkout in source.
- **D4** Hosted APPROVED Basic/Growth/Pro (+ Guard) catalogue — staging plan only in `ADMIN-TY-R9-05-dev-catalogue-staging-plan.md`.
- **D5–D9** Custom process, template, sender/recipient, mail-control.
- **D10** Explicit `TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED=true` after the above; Telloya LIVE stays refused.
- Retell / numbers / Production / merge of #487 remain out of scope.

PR #457 and `20261107130000` were not edited.
