# Production cutover and readiness

**STEP 24A COMPLETE / FINAL PRODUCTION SIGN-OFF PENDING EXTERNAL AND STEP 22B GATES**

This document and the modules under `apps/admin/lib/release` are the readiness
package for putting the ProfileRelaunch Admin workspace into production. They
describe what is ready, what is deliberately switched off, what has to happen
in an external account, and the order in which it happens.

Nothing in this step performs a cutover. No DNS record, Vercel resource,
Supabase setting, AWS object, webhook registration or provider configuration is
created or changed from here, and no migration is created or applied. Every
live capability stays off.

## What this document is, and is not

It is a record of state that can be checked. The readiness model is a module,
not a table of prose, and the table below is verified against it on every test
run, so the document cannot claim a readiness the model does not hold.

It is not a claim that production exists. A repository cannot observe a DNS
record, a Vercel environment variable, a Supabase project setting or an AWS
role. Everything of that kind is recorded as `ACTION_REQUIRED` with the account
named and the observation that would settle it, and it stays that way until a
person observes it and writes down what they saw.

It contains no secret value. The environment contract records expected
*presence* and has no field a value could be written into, and
`apps/admin/lib/release/secrets.test.ts` scans these artifacts for credential
shapes on every run.

## Readiness model

Statuses mean: `READY` proven in this repository; `READY_DISABLED` the code is
complete and the capability is intentionally off; `ACTION_REQUIRED` something
must be done, usually in an external account; `BLOCKED` a named prerequisite or
decision is unresolved; `DEFERRED` postponed to a named later step.

| ID | Area | Status | Requirement |
| --- | --- | --- | --- |
| `admin.single-identity` | Admin application | READY | Exactly one Admin identity exists and the database refuses to delete, disable or rebind it. There is no second Owner, no staff hierarchy and no invitation flow. |
| `admin.single-operator-continuity` | Admin application | ACTION_REQUIRED | The consequence of a single Admin identity is recorded rather than engineered away: if that identity cannot sign in, nobody can operate the system. |
| `admin.session-and-cookie` | Admin application | READY | Production serves the session as a host-only __Host-pr-admin cookie that is httpOnly, Secure, SameSite=strict and path-scoped to /, with only the SHA-256 hash stored server-side. |
| `admin.mutation-boundary` | Admin application | READY | Every mutation goes through a route handler that re-checks the session and a SECURITY DEFINER RPC that re-checks it again. No page relies on the proxy alone. |
| `admin.no-runtime-errors` | Admin application | READY | Every Admin page and command renders and answers without a runtime error on the production build. |
| `vercel.admin-project-and-domain` | Vercel | ACTION_REQUIRED | The Admin workspace is deployed as its own project served at admin.profilerelaunch.com, separate from the marketing project. |
| `vercel.environment-contract` | Vercel | ACTION_REQUIRED | Production environment variables match the contract in apps/admin/lib/release/environment.ts: everything marked PRESENT is set, and everything marked ABSENT is not. |
| `vercel.static-aws-credentials-absent` | Vercel | READY_DISABLED | No static AWS credential is configured in production. Evidence storage is reached by assuming a role through Vercel OIDC. |
| `vercel.cron-unchanged` | Vercel | READY | The scheduler stays at 0 4 * * *. The daily cadence is itself a safety property, because live mail requires a cadence of 300 seconds or less. |
| `email.dev-mail-schedule` | Email — outgoing transactional | BLOCKED | Automatic DEV customer-mail recovery is not a GitHub Actions schedule. The database function checks for eligible queued mail and returns without an HTTP call when the count is zero. pg_cron and pg_net are not enabled by this change. Queued communications present at apply time are held in admin_private.dev_mail_legacy_hold and are not claimed automatically. Newly generated eligible DEV mail uses the same pipeline as Production without a per-session activation row. Payment confirmations stay on the DEV payment-event worker. Production mail is unchanged. |
| `supabase.applied-head` | Supabase | READY | Observed DEV ledger head is 20261224180000 telloya_e2e_remediation_v1. The verified DEV ledger contains 181 entries and ends at 20261224180000. The repository migration head is 20261225240000. The repository applied-file head is 20261224180000. pendingMigrations() contains 20261224200000_telloya_service_lifecycle_v1.sql, 20261225120000_telloya_managed_routing_admit_v1.sql, 20261225140000_telloya_managed_routing_settlement_v1.sql, 20261225160000_telloya_managed_routing_admission_bind_v1.sql, 20261225180000_telloya_managed_routing_provider_verify_v1.sql, 20261225200000_telloya_managed_routing_journey_v1.sql, 20261225220000_telloya_managed_routing_progress_v1.sql, 20261225240000_telloya_managed_activation_journey_v1.sql, which is not applied on DEV. Do not apply 20261224200000 to DEV or Production. 20261224180000 was applied once to DEV and must not be replayed. Do not apply 20261224180000 to Production. Historical pending note: 20261214000000_telloya_setup_handover_projection_v1.sql, 20261214120000_commercial_subscription_lifecycle_reads_v1.sql, 20261218230000_telloya_managed_business_number_v1.sql, 20261219180000_telloya_enquiry_connection_preference_v1.sql, 20261220120000_telloya_offer_email_managed_number_v1.sql, 20261220180000_telloya_prepare_offer_managed_number_v1.sql, 20261220190000_telloya_offer_mail_managed_number_v1.sql, 20261220200000_customer_offer_eligibility_managed_number_v1.sql, 20261220210000_telloya_connection_agreement_v1.sql, 20261221120000_telloya_issued_offer_revision_v1.sql, 20261221140000_telloya_payment_prepare_managed_number_v1.sql, 20261221180000_telloya_post_payment_setup_v1.sql, 20261222120000_telloya_setup_defect_remediation_v1.sql, 20261222180000_telloya_mbn_provisioning_progress_v1.sql, 20261222210000_telloya_dev_test_number_release_v1.sql, 20261223120000_telloya_setup_activation_readiness_v1.sql, 20261223140000_telloya_customer_journey_polish_v1.sql, and 20261223180000_telloya_receptionist_reapproval_v1.sql, 20261223200000_telloya_operational_e2e_v1.sql, 20261223210000_telloya_activation_lifecycle_v1.sql, 20261224120000_telloya_operational_inbound_caller_v1.sql, 20261224180000_telloya_e2e_remediation_v1.sql, which are not applied on DEV. Do not apply 20261214000000 to DEV or Production. It does not release an answering number, mark forwarding as verified, or turn answering on. 20261213210000 was applied once to DEV and must not be replayed. Do not apply 20261213210000 to Production. It does not activate a customer or turn answering on. 20261213000000 was applied once to DEV and must not be replayed. Do not apply it to Production. It does not release a number, mark forwarding as verified, or turn answering on. A provider name is not proof that a service can be connected. 20261212230000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261212150000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261211210000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261211160000 was applied once to DEV and must not be replayed. Do not apply it to Production. 20261210140000, 20261210120000, 20261209160000 and 20261209140000 were applied once to DEV and must not be replayed. Do not apply them to Production. Earlier notes that called 20261211160000 source-only describe the status before this ledger read. The previous verified DEV ledger contained 153 entries and ended at 20261210140000. The previous verified DEV ledger contained 149 entries and ended at 20261208210000. The previous verified DEV ledger contained 148 entries and ended at 20261208180000. The previous verified DEV ledger contained 147 entries and ended at 20261208150000. The previous verified DEV ledger contained 146 entries and ended at 20261208120000. The previous verified DEV ledger contained 145 entries and ended at 20261207180000. The previous verified DEV ledger contained 144 entries and ended at 20261207120000. The previous verified DEV ledger contained 143 entries and ended at 20261207010000. The previous verified DEV ledger contained 142 entries and ended at 20261205010000. The previous verified DEV ledger contained 141 entries and ended at 20261204200000. The previous verified DEV ledger contained 140 entries and ended at 20261203200000. The previous verified DEV ledger contained 139 entries and ended at 20261203180000. The previous verified DEV ledger contained 138 entries and ended at 20261203120000. The previous verified DEV ledger contained 137 entries and ended at 20261203010000. The previous verified DEV ledger contained 136 entries and ended at 20261202200000. The verified DEV ledger previously contained 134 entries and ended at 20261201220000. Draft TELLOYA_OFFER V2 catalogue row exists and delivered V1 snapshots remain sendable. The verified DEV ledger previously contained 131 entries and ended at 20261130140000. The verified DEV ledger previously contained 127 entries and ended at 20261128140000. The verified DEV ledger previously contained 124 entries and ended at 20261113120000. The verified DEV ledger previously contained 123 entries and ended at 20261112223000. The verified DEV ledger previously contained 122 entries and ended at 20261112210000. The verified DEV ledger previously contained 121 entries and ended at 20261112180000. The verified DEV ledger previously contained 120 entries and ended at 20261112120000. The verified DEV ledger previously contained 119 entries and ended at 20261111130000. The verified DEV ledger previously contained 118 entries and ended at 20261110170000. The verified DEV ledger previously contained 117 entries and ended at 20261107120000. The verified DEV ledger previously contained 116 entries and ended at 20261107110000. The verified DEV ledger previously contained 115 entries and ended at 20261106200000. The verified DEV ledger previously contained 114 entries and ended at 20261106140000. The verified DEV ledger previously contained 112 entries and ended at 20261106003939. The verified DEV ledger previously contained 105 entries and ended at 20261105120000. Telloya voice persistence was applied once to DEV only with the canonical version and the original 29,033-character SQL. Its MD5 is e786c89df769c12f71d8815011a5c1b5. Its SHA-256 is e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3. GitHub SQL blob SHA is 03afff8e2a0edf9e965bb8add3ab50b650d5fa73. Schema and function changes only. containsDataChange is false. It creates no commercial, enquiry, or customer rows. No commercial subscription or Telloya entitlement was created. Telloya feature flags remain false. Do not replay 20261105120000 or apply it to Production. The verified DEV ledger previously contained 104 entries and ended at 20261104220000. Commercial setup handover was applied once to DEV only with the canonical version and the original 25,436-character SQL. Its MD5 is 690e88917f0166f376d3e8189b60b427. Its SHA-256 is dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3. GitHub SQL blob SHA is 639b5c553348537db401e46c15fa7af7bb6d95a3. Schema and function changes only. containsDataChange is false. Public Admin and Customer handover RPCs are service-role-only. Existing customer_portal_products_v1 permissions were preserved. Invalid Admin and customer sessions were rejected. No settlement, entitlement or provisioning data was created. service_provisions_live_closed remains enforced. Commercial feature flags remain OFF. Do not replay 20261104220000 or apply it to Production. The verified DEV ledger previously contained 103 entries and ended at 20261104190000. Commercial payment settlement was applied once to DEV only with the canonical version and the original 71,495-character SQL. Its MD5 is f09048135272dbc84b7ff1c794f18361. Its SHA-256 is 950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1. Schema and function changes only. containsDataChange is false. Service-role-only settlement RPC permissions were verified. Ordinary payment-evidence inserts remain blocked. Invalid invoice claims and untrusted settlement payloads were rejected. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. Do not replay 20261104190000 or apply it to Production. The verified DEV ledger previously contained 102 entries and ended at 20261103230000. Commercial payment verification was applied once to DEV only with the canonical version and the original 12,838-character SQL. Its MD5 is de03ef27a623a72ae3e4015a33782406. Its SHA-256 is 9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a. Schema and function changes only. containsDataChange is false. The new public verification functions are restricted to service_role. Invalid provider references are rejected. The commercial payment-evidence blocking trigger remains intact. No commercial subscription or payment evidence was created. Commercial feature flags remain OFF. The Checkout session constraint supports legitimate Stripe test and live ids. Do not replay 20261103230000 or apply it to Production. The verified DEV ledger previously contained 101 entries and ended at 20261103213000. Commercial payment preparation was applied once to DEV only with the canonical version and the original 44,920-character SQL. Its MD5 is 8db49c31c5d8b41e93e3768017120137. Its SHA-256 is 8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d. Schema and function changes only. containsDataChange is false. Payment-preparation functions and permissions were verified. Invalid-session and unknown-operation checks passed. No customer or payment records were created. Commercial feature flags remain OFF. Do not replay 20261103213000 or apply it to Production. The verified DEV ledger previously contained 100 entries and ended at 20261103200518. The Telloya validation migration was applied once to DEV only with the canonical version and the original 10,317-character SQL. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. containsDataChange is false. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. Do not replay 20261103200518 or apply it to Production. The verified DEV ledger previously contained 99 entries and ended at 20261103140000. The commercial offer migration was applied once to DEV only with the canonical version and the original 60,883-character SQL; schema and function changes only, containsDataChange false. public.customer_portal_commercial_offer_v1(text, text) and public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) permit service-role execution only. RLS is enabled. An invalid session is rejected. No plan, agreement, subscription, payment, or acceptance was created. Customer commercial offer read and accept flags remain off. Do not replay 20261103140000 or apply it to Production. The verified DEV ledger previously contained 98 entries and ended at 20261103120000. The verified DEV ledger previously contained 97 entries and ended at 20261102200000. The Telloya migration was applied once to DEV only with canonical version and original 14,815-character SQL; schema and function changes only, containsDataChange false, service-role-only public enquiry RPC execution, no enquiry or mail created. Do not replay 20261102200000 or apply it to Production. The prior invitation migration 20261102110000 is already applied and the prior DEV ledger contained 96 entries. The verified DEV ledger previously contained 95 entries and ended at 20261101200000. 20261101200000 customer_portal_products_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101200000. Do not apply 20261101200000 to Production. The products statement is schema only, so containsDataChange is false. It created no customer, subscription, entitlement, provision, allocation or invitation rows. public.customer_portal_products_v1(text) is service-role-only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. The repository file is 20,248 characters and its SHA-256 is 2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148. 20261101190000 customer_invited_mailbox_otp_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101190000. Do not apply 20261101190000 to Production. The invited mailbox statement is schema only, so containsDataChange is false. Existing contact verifications remain 4, all ADMIN_RECORDED. New MAILBOX_OTP records are 0. Invitations are 0. Commercial subscriptions are 0. The five new public invited OTP functions customer_portal_begin_invited_login_v1, customer_portal_confirm_invited_otp_sent_v1, customer_portal_begin_invited_resend_v1, customer_portal_attempt_invited_otp_v1 and customer_portal_finish_invited_otp_v1 are service-role-only. The repository file is 33,172 characters and its SHA-256 is 807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67. 20261101180000 admin_commercial_onboarding_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101180000. The onboarding statement is schema only, so containsDataChange is false. It created no customer, invitation, subscription, or payment rows. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. The repository file is 45,724 characters and its SHA-256 is 8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494. 20261101170000 commercial_foundation_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261101170000. The commercial foundation statement is schema only, so containsDataChange is false. It created no customer, subscription, entitlement, or payment rows. All 15 commercial tables exist and have RLS enabled. The repository file is 51,901 characters and its SHA-256 is 5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb. 20261031160000 customer_portal_idle_timeout_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031160000. The idle-timeout statement initialises existing session rows with last_activity_at = authenticated_at. That UPDATE is DML outside a function body, so containsDataChange is true. It does not change customer, case, payment, message, or quotation rows. The repository file is 7,609 bytes and its SHA-256 is bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f. 20261031150000 customer_case_reference_subjects_v1 is already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031150000. The case-reference file does not rewrite stored communications, quotations, receipts or catalogue rows. The repository file is 29,230 bytes and its SHA-256 is a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1. 20261031120000 guided_pack_ready_dispatch_v1 and 20261031140000 guided_customer_outcome_v1 are already applied on DEV and must not be replayed or applied to Production. Do not replay 20261031120000 or 20261031140000. The pack-ready file does not send mail or change stored case rows by itself. The outcome file does not send mail, close a case, change a payment, or edit a stored outcome. 20261030120000 guided_pack_stage_sync_v1, 20261030130000 guided_assessment_pack_basis_v1 and 20261030200000 guided_payment_request_after_acceptance_v1 are already applied on DEV and must not be replayed or applied to Production. Do not replay 20261030200000. The action-session queue function does not insert an action, queue an email, or mark a payment by itself. Shared develop mail dispatch 20261029010000 remains applied on DEV and appears once. The repository file is 35,478 characters and its SHA-256 is db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56. The reviewer aligned generated ledger version 20261029150239 to canonical 20261029010000 after verifying the 35,478-character source. Do not replay it. It remains unapplied to Production. Develop mail dispatch 20261029000000 remains applied on DEV and appears once. The repository file is 20,338 characters and its SHA-256 is 9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a. The reviewer aligned generated ledger version 20261029150125 to canonical 20261029000000 after verifying the 20,338-character source. Do not replay it. It remains unapplied to Production. The hour-24 name 20261028240000 is not a migration and was not applied. Neither statement inserts an activation row, enables pg_cron or pg_net, or sends mail. Context function volatility 20261028223000 remains applied on DEV and appears once. The repository file is 1,698 characters and its SHA-256 is d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c. The reviewer aligned generated ledger version 20261028200606 to canonical 20261028223000 after verifying the 1,698-character source. Do not replay it. It remains unapplied to Production. It changes only the volatility of public.admin_guided_pack_mail_context_v1(text, uuid, uuid), public.admin_guided_completion_context_v1(text, uuid) and public.admin_managed_notice_context_v1(text, text, uuid, uuid) to VOLATILE, restates their service_role-only grants, and runs NOTIFY pgrst, 'reload schema'. Draft document role 20261028200000 remains applied on DEV and appears once. The repository file SHA-256 is 75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368. The reviewer aligned generated ledger version 20261028185030 to canonical 20261028200000 after verifying the 23,704-character source. Do not replay it. It remains unapplied to Production. Guided pack publication 20261028160000 remains applied on DEV and appears once. The repository file SHA-256 is ce08c89bb8a5388bf75c1edb2c33979eca396ea5d92665cf0f799ef9d858ef83. The reviewer aligned generated ledger version 20261028161444 to canonical 20261028160000 after verifying the 30,023-character source. Do not replay it. It remains unapplied to Production. Guided post-payment handover 20261028120000 remains applied on DEV and appears once. The repository file SHA-256 is 01f1e7c1a91d5414177da91a8f109e5dd24062ad1d2a863a5b5395b58b01baa4. Do not replay it. It remains unapplied to Production. Billing documents 20261027120000 remains applied on DEV and appears once. The repository file SHA-256 is bb3ff59154e28d73208529557f67cdce144a4cf1b017257198c8be4301ab52e0. Do not replay it. It remains unapplied to Production. Guided payment request 20261025020000, Guided fulfilment handover 20261025140000, Guided fulfilment closure 20261025160000, Managed success verification 20261025163000, checkout presentation 20261026140000, checkout refresh 20261026170000, DEV payment event worker 20261026180000 and payment receipt delivery 20261026190000 are already in the DEV ledger and must not be replayed. Compare the source SHA-256 of 20261026180000 and 20261026190000 with the DEV schema_migrations statements before applying anything further. Step 7 SQL was applied once to DEV only without modifying case records, generating payment links or charging cards; source filename aligned without replay. The quote email validation was updated on DEV only without modifying the offered quotation, generating an email, or changing Production; source filename aligned without SQL replay. Step 6 quote readiness 20261023221028 and DEV mail recent-login 20261023221042 applied once to DEV only; source filename versions aligned without SQL replay. The seven already-applied versions 20261016175917, 20261017111446, 20261017113702, 20261017145801, 20261017210826, 20261017215625 and 20261019163645 were recovered from applied source and recorded without replay. 20261015230000 remains the previous repository file. Step 10B 20261019183000 admin_journey_10b_record_outcome_v1 was applied to DEV only, with the Supabase-generated ledger version aligned to canonical 20261019183000 after verifying the exact SQL and grants. Step 12A 20261019235000 admin_journey_12a_close_billing_v1 was applied to DEV only, with its canonical ledger version aligned after exact SQL and privilege verification. ADMIN-JOURNEY-E2E-02 20261020120000 admin_journey_e2e_02_managed_stage_v1 was independently applied to DEV only, with its exact stored SQL, canonical version and function grants verified. ADMIN-JOURNEY-E2E-03 20261020150000 admin_journey_e2e_03_success_fee_guard_v1 was independently applied to DEV only after exact SQL and ACL verification; generated ledger version aligned to canonical. ADMIN-JOURNEY-E2E-04 20261020210000 admin_journey_e2e_04_customer_outcome_v1 was independently applied to DEV only on 20 October 2026 after exact source-to-ledger SQL and privilege verification; generated ledger version 20261020122920 was aligned to canonical 20261020210000. It is not applied to Production. Do not replay. It was not applied to Production. Production applied head and AWS ApprovedMigrationHead remain 20261014170000 evidence_content_sha256_v1 after the verified SEC-03 backup 20261014T153911Z and reviewed CloudFormation update. A genuine scheduled SEC-08 new-head backup 20261014T213909Z subsequently passed completed-marker, manifest, source/migration-head alignment and streamed S3 archive SHA-256 validation. CodeBuild project, IAM role and ENABLED three-hour Scheduler identities were preserved. PAY-ENV-04 20261015230000 dev_stripe_one_shot_v1 was reviewed in PR #203 and applied to DEV only on 16 October 2026; Supabase generated version 20261015231210 was aligned in the DEV ledger to canonical 20261015230000. The new claim RPC is service_role-only and no queued events were processed. Production and AWS ApprovedMigrationHead remain at SEC-08. DEV-MAIL-01 dev_send_email_claim_v1 was applied to DEV only. The Supabase runner recorded version 20261021132018 and the repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. Applying that chain to Production later does not enable Production mail, the scheduled worker, or the develop send route. Repository migration 20261021155147 communication_access_preliminary_evidence_v1 was applied to DEV only. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. Repository migration 20261021214813 gross_customer_price_v1 was applied to DEV. The repository filename was aligned to that ledger version. The stored SQL was not replayed and it was not applied to Production. ADMIN-SEC-REAUTH-30 migration 20261024085235 admin_recent_signin_30m_v1 was applied once to DEV only. The source filename matches the Supabase-assigned ledger version, without replaying SQL. It remains unapplied to Production. Repository migrations 20261029000000 dev_mail_dispatch_v1 and 20261029010000 dev_mail_shared_dispatch_v1 were applied once to DEV on 29 October 2026 from merged commit dadb136dc1340ec7232cc99a7f40d2d2508f105a. Temporary ledger versions 20261029150125 and 20261029150239 were aligned to those canonical versions after comparing stored SQL length, name and SHA-256. The stored SQL was not replayed. Both remain unapplied to Production. Do not process a queued pack-ready email from this change. Repository file 20261101180000 admin_commercial_onboarding_v1 was applied once to DEV from merged commit 63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f. Do not replay 20261101180000. Do not apply 20261101180000 to Production. Repository file 20261101190000 customer_invited_mailbox_otp_v1 was applied once to DEV from merged commit 4c251f9de7c73b8bd8334ddfd3a1c14da7cef982. Do not replay 20261101190000. Do not apply 20261101190000 to Production. Repository file 20261101200000 customer_portal_products_v1 was applied once to DEV from merged commit bc0e60e5d37d7800cbbccd06e922e27ed75d328e. Do not replay 20261101200000. Do not apply 20261101200000 to Production. 20261102110000 customer_invitation_dispatch_v1 is already applied on DEV and must not be replayed. Do not replay 20261102110000. Do not apply 20261102110000 to Production. That invitation file is already applied on DEV. The file inserts one communication template catalogue row and updates that row to APPROVED. That INSERT and that UPDATE are DML outside a function body, so containsDataChange is true. The catalogue change is not a customer, payment, subscription, invitation, communication, or session record. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is 2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f. Exactly one APPROVED CUSTOMER_PORTAL_INVITATION template exists. Invitations are 0. Commercial subscriptions are 0. Product entitlements are 0. public.admin_customer_invitation_command_v1, public.admin_customer_invitation_view_v1 and public.dev_mail_dispatch_claim_invitation_v1 are service-role-only. It was applied once from merged commit ae7d7e29a1fb879356b4e9974eb59978ced620c2. Telloya marketing and enquiry pull request 398 stays separate and any later migration must be reconciled against 20261102110000 before merge. 20261103120000 customer_portal_onboarding_status_v1 is already applied on DEV and must not be replayed. Do not replay 20261103120000. Do not apply 20261103120000 to Production. public.customer_portal_onboarding_status_v1(text) is service-role-only. The onboarding progress statement is schema only, so containsDataChange is false. It creates no customer, subscription, entitlement, provision, payment or invitation rows. The repository file is 16,642 characters and its SHA-256 is 52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd. 20261105120000 telloya_voice_persistence_v1 is already applied on DEV and must not be replayed. Do not replay 20261105120000. Do not apply 20261105120000 to Production. pendingMigrations() contains source-only 20261203010000_customer_setup_questionnaire_v1.sql. The repository migration head is 20261203010000. Do not replay applied 20261201220000. Do not apply 20261201220000 to Production. 20261201220000_customer_portal_telloya_workspace_reads_v1.sql (62521 bytes. MD5 9a8ed8c382505db846372b9ed9586a67. SHA-256 20c4cab24c737e7a651d17d85cdbea362e0b0feb65fdd2bd661b8edd7a6b1cd0) was applied once to DEV. appliedToDev true. containsDataChange false. Schema and functions only. Do not replay. 20261201120000_telloya_offer_premium_email_v2.sql (62271 characters. MD5 6a14fa5d79d0210636167dfc3750d506. SHA-256 d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94) was applied once to DEV. containsDataChange is true because the file inserts one DRAFT TELLOYA_OFFER catalogue row bound to TELLOYA_OFFER_COMPOSER_CONTRACT_V2 outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication or session record. Draft V2 exists; delivered V1 snapshots remain sendable. Do not approve the draft, enable mail, resend historical offers, replay, or apply 20261201120000 to Production. 20261130150000_telloya_offer_immediate_dispatch_v1.sql (23366 characters. MD5 69e2a6fd687fff34d7374f87c63933ab. SHA-256 f0248fee7bfd6d394a6191d7a1332ec279520ce183e392dccef9f780fefe1590) was applied once to DEV. containsDataChange is false. Schema and functions only. Do not replay 20261130150000 or apply it to Production. 20261130140000 telloya_r9_15_offer_after_demo_v1 was applied once to DEV and must not be replayed. Do not apply 20261130140000 to Production. The repository file is 113503 characters. MD5 781e0ac50b311cffde9102f303bf9d68. SHA-256 b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664. containsDataChange is false. The repository migration head is 20261203010000. 20261128120000 commercial_recurring_billing_v1 was applied once to DEV and must not be replayed. Do not apply 20261128120000 to Production. The repository file is 83,349 characters. MD5 9021cb911a092f9ef24621d4ebcc26f3. SHA-256 837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4. containsDataChange is false. Schema and functions only. Renewal settle, payment-failure recording, subscription lifecycle apply and cancellation-request RPC are service-role-only. Initial settle stays initial-only. 20261128130000 telloya_inbound_admission_usage_ingest_v1 was applied once to DEV and must not be replayed. Do not apply 20261128130000 to Production. The repository file is 24,317 characters. MD5 d5c3a40884fbdde9fdef4dcbd4d03d74. SHA-256 1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29. containsDataChange is false. public.commercial_usage_ingest_inbound_admission_v1 is service-role-only. admin_private.commercial_usage_ingest_diagnostics has RLS enabled with no public/anon/authenticated/service_role direct SELECT. Zero diagnostics. Webhook remains unmounted. TELLOYA_USAGE_EVENTS_ENABLED and TELLOYA_INBOUND_ADMISSION_ENABLED stay off. 20261128140000 telloya_commercial_checkout_country_eligibility_v1 was applied once to DEV and must not be replayed. Do not apply 20261128140000 to Production. The repository file is 13,612 characters. MD5 b5b677b24e5ba1d63787ef143a46d40d. SHA-256 73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96. containsDataChange is false. admin_private.telloya_commercial_checkout_eligibility_v1 is private and not executable by service_role. public.customer_portal_commercial_payment_prepare_v1 remains service-role-only. Complete unchanged. Zero APPROVED TELLOYA plans, zero APPROVED TELLOYA agreements, zero voice subscriptions, zero mail-control rows and zero usage admissions. 20261113120000 telloya_offer_mail_test_allowlist_v1 was applied once to DEV and must not be replayed. Do not apply 20261113120000 to Production. The repository file is 70,342 characters. MD5 0ed68955835e7045e967f0f8882e3338. SHA-256 107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5. containsDataChange is false. Allowlist and owner-grant tables have RLS enabled with grants revoked from anon, authenticated and service_role. Provision and related RPCs are service-role-only. Zero owner grants, zero allowlist recipients, zero enabled mail-control rows, zero commercial subscriptions and TELLOYA_OFFER remains DRAFT. Automatic send remains not operationally enabled. Do not edit or replay the applied SQL. 20261112223000 telloya_approve_send_offer_v1 was applied once to DEV and must not be replayed. Do not apply 20261112223000 to Production. The repository file is 45,006 characters. MD5 d8bdfefcb0bef55f8dcc8b62979e20bf. SHA-256 f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea. containsDataChange is true. admin_private.telloya_approve_send_receipts has RLS enabled. public.telloya_offer_preview_v1, public.telloya_prepare_offer_from_draft_v1, public.telloya_offer_mail_v1 and public.telloya_offer_admin_v1 are service-role-only. TELLOYA_OFFER template v1 remains DRAFT at record_version 2 with the composer-contract body. Zero approved template versions, zero approval receipts, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112210000 telloya_offer_draft_v1 was applied once to DEV and must not be replayed. Do not apply 20261112210000 to Production. The repository file is 17,672 characters. MD5 199dbfa368261693ed869a134a5fc664. SHA-256 e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55. containsDataChange is false. public.telloya_offer_draft_v1 and public.telloya_offer_draft_command_v1 are service-role-only. Zero draft rows, zero draft audit events, zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112180000 telloya_sales_context_v1 was applied once to DEV and must not be replayed. Do not apply 20261112180000 to Production. The repository file is 18,615 characters. MD5 914c95e0534e4d26cd07cbab1ae8aa18. SHA-256 7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb. containsDataChange is false. public.telloya_sales_context_command_v1 is service-role-only. Zero commercial subscriptions, zero Telloya offer emails and zero enabled mail-control rows were created by the apply. Do not edit or replay the applied SQL. 20261112120000 telloya_admin_journey_v1 was applied once to DEV and must not be replayed. Do not apply 20261112120000 to Production. The repository file is 79,175 characters. containsDataChange is true because the file inserts one DRAFT TELLOYA_OFFER communication template catalogue row outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication or session record. The template stays DRAFT. The mail-control table has 0 rows. Zero demonstration rows, zero commercial subscriptions, zero amendments and zero Telloya offer emails were created. TELLOYA_ADMIN_JOURNEY_ENABLED remains off. Do not edit or replay the applied SQL. 20261111130000 telloya_marketing_enquiry_retention_v1 was applied once to DEV and must not be replayed. Do not apply 20261111130000 to Production. The hosted schema_migrations statement for 20261111130000 is 10,710 characters and the repository file is 10,712 characters. The two-byte difference is the dollar sign and closing quote at the end of the reason check, around character 1075. The installed telloya_marketing_enquiry_holds_reason_check is the correct expression. Do not edit or replay the applied SQL. 20261110170000 telloya_enquiry_receptionist_questions_v1 was applied once to DEV and must not be replayed. Do not apply 20261110170000 to Production. 20261107120000 telloya_inbound_admission_reservation_v1 was applied once to DEV and must not be replayed. Do not apply 20261107120000 to Production. The migration is registered once. The stored SQL matches the committed source. Two private tables have RLS enabled. Three public functions are service-role only. Three triggers were added. Admission records are zero. Retell live routing stays disabled. TELLOYA_INBOUND_ADMISSION_ENABLED and TELLOYA_USAGE_EVENTS_ENABLED stay off. 20261107110000 telloya_subscription_usage_ledger_v1 was applied once to DEV and must not be replayed. Do not apply 20261107110000 to Production. No usage events, reservations or legal holds were created. 20261106200000 admin_commercial_initiate_agent_test_call_v1 was applied once to DEV and must not be replayed. Do not apply 20261106200000 to Production. Zero test attempts were created. The controlled test-call flag remains off. 20261106120000 admin_commercial_verify_agent_test_call_v1 and 20261106140000 telloya_standard_location_cap_v1 are already applied on DEV and must not be replayed. Do not apply 20261106120000 or 20261106140000 to Production. 20261105130000 admin_commercial_begin_setup_v1, 20261105144256 admin_commercial_confirm_preferences_v1, 20261105172055 admin_commercial_confirm_ai_configuration_v1, 20261105180000 telloya_tier_catalogue_v1, 20261105190000 telloya_guard_addon_v1, 20261105200000 admin_commercial_record_number_allocation_v1 and 20261106003939 admin_commercial_record_forwarding_instructions_v1 are already applied on DEV and must not be replayed. Do not replay 20261105130000. Do not replay 20261105144256. Do not replay 20261105172055. Do not replay 20261105180000. Do not replay 20261105190000. Do not replay 20261105200000. Do not replay 20261106003939. Do not apply 20261105130000 to Production. Do not apply 20261105144256 to Production. Do not apply 20261105172055 to Production. Do not apply 20261105180000 to Production. Do not apply 20261105190000 to Production. Do not apply 20261105200000 to Production. Do not apply 20261106003939 to Production. 20261104220000 customer_commercial_setup_handover_v1 is already applied on DEV and must not be replayed. Do not replay 20261104220000. Do not apply 20261104220000 to Production. 20261104190000 customer_commercial_payment_settlement_v1 is already applied on DEV and must not be replayed. Do not replay 20261104190000. Do not apply 20261104190000 to Production. 20261103230000 customer_commercial_payment_verification_v1 is already applied on DEV and must not be replayed. Do not replay 20261103230000. Do not apply 20261103230000 to Production. 20261103213000 customer_commercial_payment_preparation_v1 is already applied on DEV and must not be replayed. Do not replay 20261103213000. Do not apply 20261103213000 to Production. 20261103200518 telloya_enquiry_phase_05a_02_validation is already applied on DEV and must not be replayed. Do not replay 20261103200518. Do not apply 20261103200518 to Production. The repository file is 10,317 characters. Its MD5 is ce8975868e0727760bb283a99b2f5dc9. Its SHA-256 is d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab. CREATE OR REPLACE replaces admin_private.valid_enquiry_v1 only. The function signature, IMMUTABLE, search_path and grants are unchanged. containsDataChange is false. Live validator checks passed. Permissions are unchanged. No enquiry or email was created. Telloya feature flags remain false. 20261103140000 customer_commercial_offer_acceptance_v1 is already applied on DEV and must not be replayed. Do not replay 20261103140000. Do not apply 20261103140000 to Production. It does not approve a plan or an agreement, collect a payment, grant an entitlement, or activate a service. The repository file is 60,883 characters and its SHA-256 is 8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76. |
| `supabase.migration-ledger-discrepancy` | Supabase | READY | Strategy A was chosen and production was built from the canonical repository chain, so the historical DEV ledger discrepancy is not inherited by production. |
| `supabase.legacy-objects` | Supabase | READY | Production inspection confirms public.set_case_public_ref and public.rls_auto_enable are absent; neither is created by the canonical chain. |
| `supabase.rls-and-grants` | Supabase | READY | Every table carries row-level security, every function pins an empty search_path, and service_role is the only role that can execute an Admin RPC. |
| `supabase.leaked-password-protection` | Supabase | READY | Leaked-password protection is enabled on the Supabase project as a project-level hardening measure. |
| `supabase.recovery-rehearsal` | Supabase | DEFERRED | A recovery rehearsal against a real restored project proves the database and its evidence objects can be recovered together. |
| `aws.evidence-role-and-bucket` | AWS evidence | ACTION_REQUIRED | The evidence bucket exists, is private, and the Admin and Customer runtimes reach it through two separate assumed roles scoped to what each one needs. |
| `aws.evidence-scan-boundary` | AWS evidence | READY | An uploaded file is reviewable only after a clean scan result is recorded. |
| `email.auth-otp` | Email — Supabase Auth OTP | ACTION_REQUIRED | Supabase Auth can deliver a one-time code to admin@profilerelaunch.com. This is the only email path Admin sign-in depends on, and it is not the transactional mail path. |
| `email.otp-attempt-limits` | Email — Supabase Auth OTP | READY | Code verification is rate-limited and a code cannot be brute-forced or reused. |
| `email.outgoing-disabled` | Email — outgoing transactional | READY_DISABLED | Outgoing transactional mail is off at cutover and cannot be turned on by a single setting. |
| `email.outgoing-activation` | Email — outgoing transactional | DEFERRED | Activation of outgoing mail happens as its own phase, after a verified sending domain and a registered delivery webhook. |
| `email.cadence-ceiling` | Email — outgoing transactional | ACTION_REQUIRED | The worker cadence required for live mail is treated as a decision, not an incidental setting. |
| `email.inbound-disabled` | Email — inbound | READY_DISABLED | Inbound mail ingestion is off at cutover, and the existing Google Workspace mailbox on profilerelaunch.com is untouched. |
| `email.inbound-activation` | Email — inbound | DEFERRED | Inbound activation uses a dedicated subdomain and never changes the MX records of the root domain. |
| `stripe.code-readiness` | Stripe | READY_DISABLED | The payment code is complete and correct, independently of whether Stripe is ever switched on. |
| `stripe.live-key-structurally-refused` | Stripe | READY_DISABLED | A live Stripe key cannot move money unless Production, stripe_live, the activation flag, an explicit Production database lane, the Production Supabase project, the Production evidence bucket and a webhook secret all agree, and Preview can never initialise that key. |
| `stripe.account-and-webhook` | Stripe | ACTION_REQUIRED | A Stripe account exists with the webhook registered against the production Admin domain, before any provider mode is set. |
| `stripe.commercial-decisions` | Stripe | BLOCKED | Tax treatment, VAT registration and the legal terms shown at the point of payment are decided before any money moves. |
| `guard.manual-operation-ready` | Guard | READY | Manual Guard can be operated at launch: an operator records an observation by hand, and that needs no provider, no automation flag and no Google API access. |
| `guard.automation-disabled` | Guard | READY_DISABLED | Guard automation — scheduled obligation generation, alert maintenance and alert notification — stays off. |
| `guard.operating-decisions` | Guard | BLOCKED | The clock windows, the first-response target and the number of locations one operator can actually check by hand each day are decided before Guard is sold. |
| `google.manual-workflow-supported` | Google | READY | The manual Google Business Profile workflow is fully supported at launch. API access is not required for it. |
| `google.api-inactive` | Google | READY_DISABLED | The Google Business Profile API stays inactive, and that cannot be changed by configuration alone. |
| `privacy.deletion-disabled` | Privacy | READY_DISABLED | Physical deletion stays off. A privacy request records the decision and deletes nothing. |
| `privacy.export-and-holds` | Privacy | READY | A subject access export works and a legal hold blocks deletion in the database, not only in the interface. |

Fifteen items are `READY`, eight are `READY_DISABLED`, seven are
`ACTION_REQUIRED`, three are `BLOCKED` and three are `DEFERRED` — the Step 22B
recovery rehearsal plus the two mail activations, each deferred to its own
phase.

Each item also carries evidence, the code action, the external action, whether
it blocks Admin production access, which capability activations it gates, how
it is verified and what to do when verification fails. Those fields live in
`apps/admin/lib/release/readiness.ts` rather than being duplicated here, so
there is one copy of each.

## Environment contract

Derived from the code that reads each variable, not from documentation. The
scan in `apps/admin/lib/release/environment.test.ts` re-derives the set on
every run and fails if this contract and the code disagree in either
direction, so a new configuration read cannot reach production unclassified.

`At cutover` is the expected *presence* for Admin production access, before any
capability activation. `ABSENT` is a real requirement: static AWS credentials
present in production deliberately disable evidence storage, and every live
capability gate is expected to be missing.

| Variable | Apps | Classification | Secrecy | At cutover | Behaviour when absent |
| --- | --- | --- | --- | --- | --- |
| `ADMIN_AUTH_ENABLED` | admin | FEATURE_GATE | non-secret | PRESENT | authConfig() is null, every Admin page redirects to /login and /login says sign-in is not available yet. |
| `ADMIN_ORIGIN` | admin | REQUIRED_FOR_ADMIN_CORE | non-secret | PRESENT | authConfig() is null, so Admin has no sign-in at all. |
| `SUPABASE_URL` | marketing, admin, customer | REQUIRED_FOR_ADMIN_CORE | non-secret | PRESENT | authConfig() and customerBackendConfig() are null, so customer actions and the Customer Portal both stay closed. The marketing site falls back to its email-only intake path. |
| `SUPABASE_SECRET_KEY` | marketing, admin, customer | PROVIDER_SECRET | secret | PRESENT | authConfig() and customerBackendConfig() are null, so no Admin, customer-action, or Customer Portal request can reach the database. |
| `SUPABASE_PUBLISHABLE_KEY` | admin, customer | REQUIRED_FOR_ADMIN_CORE | non-secret | PRESENT | authConfig() and customerBackendConfig() are null, so no Admin or customer one-time code can be issued or verified. |
| `CUSTOMER_AUTH_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | customerConfig() is null, so no customer action link can be opened. The Customer Portal keeps its own gate. Admin is unaffected. |
| `CUSTOMER_PORTAL_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | Portal login, /portal and the portal auth routes stay closed. Existing customer action links keep using CUSTOMER_AUTH_ENABLED. |
| `CUSTOMER_INVITED_LOGIN_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | Invitation URLs redirect away and the invited OTP routes answer 404. Ordinary Customer Portal sign-in is unchanged. No invitation email is sent. |
| `CUSTOMER_PRODUCTS_HUB_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | /portal/products and /portal/recovery stay closed. A valid session returns to /portal, which keeps the existing Recovery dashboard. Production does not inherit a DEV value. |
| `CUSTOMER_PRODUCTS_READ_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | My Products shows Recovery, Relaunch Guard and Telloya without a commercial status. No entitlement is read and Telloya has no workspace. Production does not inherit a DEV value. |
| `CUSTOMER_ONBOARDING_STATUS_READ_ENABLED` | customer | FEATURE_GATE | non-secret | OPTIONAL | My Products keeps its existing behaviour and does not call the onboarding read. Setup progress returns to My Products without querying an unapplied function. Production does not inherit a DEV value. |
| `CUSTOMER_INVITATION_DISPATCH_ENABLED` | admin | FEATURE_GATE | non-secret | OPTIONAL | The invitation action stays hidden and the invitation route answers that sending is switched off. No invitation row or email is created. |
| `CUSTOMER_ORIGIN` | admin, customer, marketing | REQUIRED_FOR_OPTIONAL_FEATURE | non-secret | OPTIONAL | customerBackendConfig() is null, so customer actions and the Customer Portal both stay closed and no customer-facing link can be composed. |
| `CUSTOMER_PORTAL_LINK` | marketing | FEATURE_GATE | non-secret | OPTIONAL | Marketing omits Customer login and the footer Customer portal link on production. Preview keeps its own DEV origin check and never substitutes the production portal. |
| `NODE_ENV` | marketing, admin, customer | NON_SECRET_CONFIGURATION | non-secret | PRESENT | Next.js sets it. A non-production value would select the development cookie names, which is why the production smoke test checks the cookie name. |
| `VERCEL_ENV` | marketing, admin, customer | NON_SECRET_CONFIGURATION | non-secret | PRESENT | Every one of those capabilities stays off, which is the safe direction. |
| `VERCEL_DEPLOYMENT_ID` | admin | NON_SECRET_CONFIGURATION | non-secret | PRESENT | The heartbeat records null. Nothing else changes. |
| `VERCEL_GIT_COMMIT_REF` | admin | NON_SECRET_CONFIGURATION | non-secret | PRESENT | The DEV Stripe one-shot refuses the request. No other Admin behaviour reads it. |
| `VERCEL_ORG_ID` | admin | NON_SECRET_CONFIGURATION | non-secret | PRESENT | The customer mail event refuses the caller. Queued email stays queued. Production scheduled mail does not read it. |
| `CRON_SECRET` | admin | PROVIDER_SECRET | secret | PRESENT | jobWorkerConfig() reports disabled and the cron entry point answers 503 rather than running work. |
| `JOB_WORKER_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The scheduled worker is disabled and no batch of jobs is claimed. Production outgoing mail stays closed. A customer acceptance can still queue a payment email. The develop DEV email runner does not use this flag. |
| `JOB_PROVIDER_MODE` | admin | FEATURE_GATE | non-secret | ABSENT | Provider mode is "disabled" and no handler performs an external effect. |
| `JOB_WORKER_CADENCE_SECONDS` | admin | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | Falls back to 86400 seconds, matching the unchanged 0 4 * * * schedule. |
| `AWS_REGION` | admin, customer | NON_SECRET_CONFIGURATION | non-secret | PRESENT | Evidence and inbound storage config are null, so no upload can be presigned and no attachment fetched. |
| `AWS_EVIDENCE_BUCKET` | admin, customer | NON_SECRET_CONFIGURATION | non-secret | PRESENT | Evidence storage config is null and the Admin evidence surface cannot presign an upload. |
| `AWS_EVIDENCE_ROLE_ARN` | admin | NON_SECRET_CONFIGURATION | non-secret | PRESENT | Evidence storage config is null. |
| `AWS_ROLE_ARN` | admin | TEST_ONLY | non-secret | ABSENT | The operator script assumes the evidence role with Vercel OIDC instead of a token file. |
| `AWS_WEB_IDENTITY_TOKEN_FILE` | admin | TEST_ONLY | non-secret | ABSENT | The operator script uses Vercel OIDC. Production trust stays environment:production. |
| `AWS_CUSTOMER_EVIDENCE_ROLE_ARN` | customer | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | Customer evidence upload config is null; Admin-side evidence is unaffected. |
| `AWS_INBOUND_MAIL_BUCKET` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | Inbound storage config is null, so an inbound attachment cannot be fetched. |
| `AWS_INBOUND_MAIL_ROLE_ARN` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | Inbound storage config is null. |
| `AWS_ACCESS_KEY_ID` | admin, customer | PROVIDER_SECRET | secret | ABSENT | The intended state. Credentials come from Vercel OIDC role assumption instead. |
| `AWS_SECRET_ACCESS_KEY` | admin, customer | PROVIDER_SECRET | secret | ABSENT | The intended state. |
| `AWS_SESSION_TOKEN` | admin, customer | PROVIDER_SECRET | secret | ABSENT | The intended state. |
| `COMMUNICATIONS_SEND_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | communicationsSendEnabled() is false, the Admin queue command refuses and neither the scheduled worker nor the develop DEV runner sends. A customer acceptance can still queue a payment email from the stored quotation. |
| `COMMUNICATIONS_INBOUND_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | communicationsInboundEnabled() is false and the inbound webhook answers 503. |
| `COMMUNICATIONS_FROM_EMAIL` | admin | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | The outgoing gate reads false because it requires a parseable from-address. A customer acceptance can still queue a payment email from the stored quotation. |
| `COMMUNICATIONS_LINK_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | linkSecret() is null, so an EVIDENCE_REQUEST communication cannot be drafted or sent. |
| `COMMUNICATIONS_LINK_KEY_VERSION` | admin | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | Falls back to version 1. An unparseable or out-of-range value also falls back to 1 rather than failing. |
| `RESEND_API_KEY` | marketing, admin | PROVIDER_SECRET | secret | OPTIONAL | Marketing enquiry config is not ready and both Admin mail gates read false. |
| `RESEND_WEBHOOK_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | The outgoing webhook rejects every request, so no delivery state is recorded. |
| `RESEND_INBOUND_WEBHOOK_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | The inbound webhook rejects every request. |
| `INBOUND_MAIL_DOMAIN` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The inbound gate reads false. |
| `INBOUND_OWNED_ADDRESSES` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The owned-address list is empty; the inbound gate is already false without it. |
| `PAYMENTS_PROVIDER_MODE` | admin, customer | FEATURE_GATE | non-secret | ABSENT | Payment provider mode is "disabled" and no Stripe object can be created. |
| `STRIPE_LIVE_ACTIVATION` | admin, customer | FEATURE_GATE | non-secret | ABSENT | Production stays disabled even if a live key and stripe_live are present. |
| `DEV_STRIPE_ONE_SHOT_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The DEV Stripe one-shot endpoint refuses every request. The production worker stays unchanged. |
| `DEV_PAYMENT_EVENT_WORKER_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The DEV payment event route refuses every request before it reads the queue. The production worker stays unchanged. |
| `DEV_PAYMENT_EVENT_WORKER_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | The DEV payment event route refuses every request. The production cron route does not read this secret. |
| `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The DEV payment heartbeat expects a run every 300 seconds. The production worker cadence is unchanged. |
| `DEV_MAIL_DISPATCH_WORKER_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The develop mail route refuses every request before it reads the queue. Queued email stays queued. The production worker stays unchanged. |
| `DEV_MAIL_DISPATCH_WORKER_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | The develop mail route refuses every request. The production cron route does not read this secret. |
| `DEV_MAIL_DISPATCH_WORKER_CADENCE_SECONDS` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The develop mail heartbeat expects a run every 300 seconds. The production worker cadence is unchanged. |
| `DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED` | admin | FEATURE_GATE | non-secret | ABSENT | Step 8 says automatic sending is not active. The develop mail route still refuses work until its own worker gate is open. Production mail stays on its own schedule. |
| `STRIPE_SECRET_KEY` | admin, customer | PROVIDER_SECRET | secret | ABSENT | No Stripe client is constructed. |
| `STRIPE_WEBHOOK_SECRET` | admin, customer | PROVIDER_SECRET | secret | ABSENT | The Stripe webhook rejects every request. |
| `GUARD_ACTIVATION_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | Activation stays manual and direct billing stays PENDING. |
| `GUARD_SUBSCRIPTIONS_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | No subscription is created or reconciled. |
| `GUARD_REFUNDS_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | No refund can be issued. |
| `GUARD_CHECKS_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | No MAINTAIN_GUARD_CHECKS job or obligation is generated. An operator can still record a manual observation. |
| `GUARD_ALERTS_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | No alert is raised, escalated or closed automatically. |
| `GUARD_ALERT_NOTIFICATIONS_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | No Guard alert notification is composed or queued. |
| `GOOGLE_BUSINESS_PROFILE_API_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The manual adapter resolves and the API is reported disabled. |
| `GOOGLE_BUSINESS_PROFILE_PROVIDER` | admin | FEATURE_GATE | non-secret | ABSENT | Mode is "manual". |
| `GOOGLE_BUSINESS_PROFILE_CLIENT_ID` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | googleOAuthConfig() is null and the configuration blocker oauth_not_configured is reported. |
| `GOOGLE_BUSINESS_PROFILE_CLIENT_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | googleOAuthConfig() is null. |
| `GOOGLE_BUSINESS_PROFILE_REDIRECT_URI` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | googleOAuthConfig() is null. |
| `GOOGLE_BUSINESS_PROFILE_TOKEN_KEY` | admin | PROVIDER_SECRET | secret | ABSENT | googleTokenEncryptionKey() is null and the blocker token_key_missing is reported. |
| `GOOGLE_BUSINESS_PROFILE_TOKEN_KEY_VERSION` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | Falls back to "v1". |
| `GOOGLE_LIVE_ACCEPTANCE_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The harness does not run. |
| `GOOGLE_SITE_VERIFICATION` | marketing | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | No verification meta tag is emitted. |
| `PRIVACY_DELETION_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | Deletion performs nothing and the privacy page says so instead of offering an action that would not run. |
| `CASE_PERSISTENCE_ENABLED` | marketing | FEATURE_GATE | non-secret | PRESENT | Intake stays on the email-only path and no row reaches the Admin queue. |
| `MONITORING_PERSISTENCE_ENABLED` | marketing | FEATURE_GATE | non-secret | OPTIONAL | The monitoring form reports itself temporarily unavailable. |
| `SITE_LAUNCHED` | marketing | FEATURE_GATE | non-secret | OPTIONAL | Pre-launch mode: noindex, robots.txt disallows everything, the sitemap is empty. |
| `ENQUIRY_FROM_EMAIL` | marketing | REQUIRED_FOR_OPTIONAL_FEATURE | non-secret | PRESENT | Enquiry email config is not ready and the notification is not sent. |
| `ENQUIRY_TO_EMAIL` | marketing | REQUIRED_FOR_OPTIONAL_FEATURE | non-secret | PRESENT | Enquiry email config is not ready. |
| `ENQUIRY_REPLY_TO_EMAIL` | marketing | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | Only the customer's own address is used as Reply-To. |
| `ENQUIRY_SEND_CUSTOMER_ACK` | marketing | FEATURE_GATE | non-secret | OPTIONAL | No acknowledgement is sent; internal delivery only. |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | marketing | NON_SECRET_CONFIGURATION | non-secret | OPTIONAL | No analytics script is loaded and no consent banner is rendered. |
| `VITEST` | admin | TEST_ONLY | non-secret | ABSENT | The intended state in every deployment. |

Develop DEV Get Help uses the same customer acknowledgement and internal notice as Production. It reads `ENQUIRY_FROM_EMAIL`, `ENQUIRY_TO_EMAIL` and `RESEND_API_KEY`. It does not read a separate enable flag, recipient allowlist, or no-email switch. The exact original suppression check is undetermined; those DEV-only gates are no longer read. Other Preview branches do not send, including when case persistence is off and the request would otherwise use the legacy enquiry sender. Production configuration is unchanged.

One family cannot be found by scanning, because it is read by a computed name:
`COMMUNICATIONS_LINK_SECRET_V{n}` holds a superseded evidence-link HMAC key so
that a communication stamped with an older version can still be re-derived on
retry. It is recorded in `computedEnvFamilies` rather than being silently
missing.

Five variables block Admin production access on their own:
`ADMIN_AUTH_ENABLED`, `ADMIN_ORIGIN`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and
`SUPABASE_PUBLISHABLE_KEY`. Without them `authConfig()` returns null and there
is no sign-in at all.

## Live capability gates

Six capabilities produce an effect outside ProfileRelaunch. All six are off,
and `apps/admin/lib/release/gates.test.ts` proves it from the gate functions
the runtime itself calls, over synthetic configurations only.

| Capability | How it is held off | Code-level block that no setting can clear |
| --- | --- | --- |
| Google Business Profile API | `GOOGLE_BUSINESS_PROFILE_API_ENABLED` unset and the provider mode defaults to manual | `googleLiveStack` is `null`, so a fully configured deployment still reports `connection_not_implemented` |
| Stripe payments | `PAYMENTS_PROVIDER_MODE` unset, so the mode resolves to disabled. Production live mode also requires `STRIPE_LIVE_ACTIVATION=enabled` | Preview accepts only `stripe_test` with `sk_test_` or `rk_test_`. Production accepts only `stripe_live` with `sk_live_` or `rk_live_`, and only when `STRIPE_LIVE_ACTIVATION` is `enabled`. A secret alone does not select a lane |
| Outgoing transactional mail | Six conditions, all required | The 300-second cadence ceiling means the unchanged daily schedule cannot carry live mail |
| Inbound mail ingestion | Its own flag, independent of outgoing mail | `inboundMailDomain()` refuses the apex `profilerelaunch.com`, so inbound MX cannot be pointed at the mailbox domain |
| Guard automation | Three independent flags, all unset | `guard_check_observations.capture_method` accepts only `MANUAL` |
| Physical deletion | `PRIVACY_DELETION_ENABLED` unset | A legal hold blocks deletion in the database independently of the flag |

What the test proves, in order of importance:

1. An environment in which **every credential is present and no enable flag is
   set** turns nothing on. Provider credentials alone are never sufficient.
2. An empty environment turns nothing on, and neither does a production
   deployment with nothing optional configured.
3. Every near-miss spelling of yes — `1`, `yes`, `on`, `TRUE`, `True`,
   `true ` — leaves every gate closed. The gates accept exactly `true`.
4. Outside a Vercel production deployment, mail and Google stay off even with
   every flag set.
5. Removing any single one of the six outgoing-mail conditions closes that gate
   again, and a daily worker cadence closes it on its own.
6. A live-shaped Stripe key is refused rather than used.
7. Enabling outgoing mail does not enable inbound mail, and the three Guard
   automation flags are three switches rather than one.

None of this depends on a production secret, so it runs in CI unchanged.

## Customer invitation DEV activation

`20261102110000_customer_invitation_dispatch_v1.sql` was applied once to DEV (`profilerelaunch-dev`) from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Do not replay it. Do not apply it to Production. The previously verified DEV ledger contained 96 entries and ended at `20261102110000`. The ledger before the commercial offer contained 98 entries and ended at `20261103120000`. The ledger before that contained 97 entries and ended at `20261102200000`. The previous DEV ledger contained 100 entries and ended at `20261103200518`. The ledger before that contained 99 entries and ended at `20261103140000`. The previous DEV ledger contained 101 entries and ended at `20261103213000`. The ledger before the payment settlement contained 102 entries and ended at `20261103230000`. The ledger before the setup handover contained 103 entries and ended at `20261104190000`. The previous DEV ledger contained 104 entries and ended at `20261104220000`. The previous DEV ledger contained 105 entries and ended at `20261105120000`. The previous DEV ledger contained 112 entries and ended at `20261106003939`. The previous DEV ledger contained 114 entries and ended at `20261106140000`. The current DEV ledger contains 115 entries and ends at `20261106200000`. The ledger statement is one statement of 53,986 characters. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` exist and permit service-role execution only.

`CUSTOMER_INVITED_LOGIN_ENABLED` and `CUSTOMER_INVITATION_DISPATCH_ENABLED` stay disabled. Do not send a customer invitation. A later, separate approval is required before either flag changes. If that approval is given, verify invited login on the DEV Customer Portal before enabling invitation dispatch on the DEV Admin Portal. Keep `CUSTOMER_PRODUCTS_READ_ENABLED` and `CUSTOMER_PRODUCTS_HUB_ENABLED` unchanged.

Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against the applied `20261102110000` version before a later merge.

## Migration state

DEV (`rmzozuiamjcclvtgutgd`) has observed ledger head and repository applied-file head
`20261102110000 customer_invitation_dispatch_v1`. The historical DEV ledger contained 96 entries and ended there. The ledger before the commercial offer had 98 entries and ended at `20261103120000`. The ledger before that had 97 entries and ended at `20261102200000`. The previous DEV ledger had 100 entries and ended at `20261103200518`. The ledger before that had 99 entries and ended at `20261103140000`. The previous DEV ledger had 101 entries and ended at `20261103213000`. The ledger before the payment settlement had 102 entries and ended at `20261103230000`. The ledger before the setup handover had 103 entries and ended at `20261104190000`. The previous DEV ledger had 104 entries and ended at `20261104220000`. The previous DEV ledger had 105 entries and ended at `20261105120000`. The previous DEV ledger had 112 entries and ended at `20261106003939`. The previous DEV ledger had 114 entries and ended at `20261106140000`. The current DEV ledger has 115 entries and ends at `20261106200000`. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. The Admin invitation command, view and dispatch-claim functions permit service-role execution only. Do not replay `20261102110000`. Do not apply `20261102110000` to Production. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Production was not modified. `CUSTOMER_INVITED_LOGIN_ENABLED` and `CUSTOMER_INVITATION_DISPATCH_ENABLED` stay disabled. The previous head `20261101200000 customer_portal_products_v1` remains applied. The verified DEV ledger previously contained 95 entries and ended there. The ledger statement is one statement of 20,248 characters. SHA-256 `2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148`. `containsDataChange` is false. No customer, subscription, entitlement, provision, allocation or invitation rows were created. `public.customer_portal_products_v1(text)` is executable by `service_role` only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. `20261101200000 customer_portal_products_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. It was applied once from merged commit `bc0e60e5d37d7800cbbccd06e922e27ed75d328e`. Production was not modified. The previous head `20261101190000 customer_invited_mailbox_otp_v1` remains applied. The verified DEV ledger previously contained 94 entries and ended there. The ledger statement is one statement of 33,172 characters. SHA-256 `807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67`. `containsDataChange` is false. Existing contact verifications remain 4, all `ADMIN_RECORDED`. New `MAILBOX_OTP` records are 0. Invitations are 0. Commercial subscriptions are 0. Five new public invited OTP functions are service-role-only: `customer_portal_begin_invited_login_v1`, `customer_portal_confirm_invited_otp_sent_v1`, `customer_portal_begin_invited_resend_v1`, `customer_portal_attempt_invited_otp_v1` and `customer_portal_finish_invited_otp_v1`. `20261101190000 customer_invited_mailbox_otp_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. It was applied once from merged commit `4c251f9de7c73b8bd8334ddfd3a1c14da7cef982`. Production was not modified. The previous head `20261101180000 admin_commercial_onboarding_v1` remains applied. The verified DEV ledger previously contained 93 entries and ended there. The ledger statement is one statement of 45,724 characters. SHA-256 `8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494`. `containsDataChange` is false. No customer, invitation, subscription, or payment rows were created. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. `20261101180000 admin_commercial_onboarding_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. It was applied once from merged commit `63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f`. Production was not modified. The previous head `20261101170000 commercial_foundation_v1` remains applied. The verified DEV ledger previously contained 92 entries and ended there. The ledger statement is one statement of 51,901 characters. SHA-256 `5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb`. `containsDataChange` is false. No customer, subscription, entitlement, or payment rows were created. All 15 commercial tables exist and have RLS enabled. `20261101170000 commercial_foundation_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101170000`. The previous head `20261031160000 customer_portal_idle_timeout_v1` remains applied. The verified DEV ledger previously contained 91 entries and ended there. SHA-256 `bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f`. `20261031160000 customer_portal_idle_timeout_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000 customer_case_reference_subjects_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. Its SHA-256 is `a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1`. `20261031120000 guided_pack_ready_dispatch_v1` and `20261031140000 guided_customer_outcome_v1` are already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031120000` or `20261031140000`. `20261030120000 guided_pack_stage_sync_v1`, `20261030130000 guided_assessment_pack_basis_v1` and `20261030200000 guided_payment_request_after_acceptance_v1` are already applied on DEV and must not be replayed or applied to Production. Do not replay `20261030200000`. Shared develop mail dispatch `20261029010000 dev_mail_shared_dispatch_v1` remains applied. The reviewer aligned generated ledger version `20261029150239` to canonical `20261029010000` after verifying the 35,478-character source, SHA-256 `db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56`. It appears once. Do not replay it. It is not applied to Production. Develop mail dispatch `20261029000000` remains applied. The reviewer aligned generated ledger version `20261029150125` to canonical `20261029000000` after verifying the 20,338-character source, SHA-256 `9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a`. It appears once. Do not replay it. It is not applied to Production. Context function volatility `20261028223000` remains applied. The reviewer aligned generated ledger version `20261028200606` to canonical `20261028223000` after verifying the 1,698-character source, SHA-256 `d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c`. It appears once. Do not replay it. It is not applied to Production. Draft document role `20261028200000` remains applied. The reviewer aligned generated ledger version `20261028185030` to canonical `20261028200000` after verifying the 23,704-character source, SHA-256 `75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368`. It appears once. Do not replay it. It is not applied to Production. Guided pack publication `20261028160000` remains applied and must not be replayed. `pendingMigrations()` is empty. `20261106200000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106120000` and `20261106140000` are applied on DEV and must not be replayed. Do not apply either file to Production. `20261105130000_admin_commercial_begin_setup_v1.sql`, `20261105144256_admin_commercial_confirm_preferences_v1.sql`, `20261105172055_admin_commercial_confirm_ai_configuration_v1.sql`, `20261105180000_telloya_tier_catalogue_v1.sql`, `20261105190000_telloya_guard_addon_v1.sql`, `20261105200000_admin_commercial_record_number_allocation_v1.sql` and `20261106003939_admin_commercial_record_forwarding_instructions_v1.sql` were applied once to DEV under their canonical versions. Do not replay them. Do not apply them to Production. `20261106200000` is the DEV ledger head. `20261106140000` remains applied and must not be replayed. Do not apply `20261106140000` to Production. `20261106003939` remains applied and must not be replayed. Do not replay `20261105120000`. Do not apply `20261105120000` to Production. `20261104220000` remains applied. Do not replay `20261104220000`. Do not apply `20261104220000` to Production. `20261104190000` is already applied on DEV and must not be replayed. Do not replay `20261104190000`. Do not apply `20261104190000` to Production. `20261102110000_customer_invitation_dispatch_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261102110000` to Production. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` permit service-role execution only. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against `20261102110000` before a later merge. `20261101200000_customer_portal_products_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. `20261101190000_customer_invited_mailbox_otp_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. `20261101180000_admin_commercial_onboarding_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. `20261031160000_customer_portal_idle_timeout_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000_customer_case_reference_subjects_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. `20261031120000_guided_pack_ready_dispatch_v1.sql` and `20261031140000_guided_customer_outcome_v1.sql` are already applied on DEV and must not be replayed or applied to Production. The pack-ready file does not send mail or change stored case rows by itself. The outcome file does not send mail, close a case, change a payment, or edit a stored outcome. Both mail-dispatch statements were applied once to DEV and must not be replayed. They are not applied to Production. Production and AWS ApprovedMigrationHead remain `20261014170000`. Earlier recorded head
`20261019163645 admin_journey_05_assessment_dev_v1` stays applied. DEV-HISTORY-01 recorded seven versions already present in that ledger after `20261015230000`: `20261016175917`, `20261017111446`, `20261017113702`, `20261017145801`, `20261017210826`, `20261017215625` and `20261019163645`. Recording them does not replay their SQL and does not insert ledger rows. Provenance, statement hashes and isolation are in `docs/admin/dev-history-01.md`. COM-13A
(`20261014234000`), COM-13B (`20261015013000`), COM-14A
(`20261015140000`), PAY-ENV-01 (`20261015153000`) and PAY-ENV-04 (`20261015230000`) were applied **DEV-only**, with PAY-ENV-04 verified on 16 October 2026. Production (`cxwwekdzkkjjbiyofrov`) remains at canonical
`20261014170000 evidence_content_sha256_v1`; the AWS backup-approved head
remains SEC-08. None of these commercial or payment migrations, and none of the seven historical statements, has been applied to Production. Email confirmation challenge `20261023000158` `email_confirmation_challenge_v1` remains applied to DEV only and not to Production. The earlier owner-approved service agreements are DEV-applied as `20261022124813`, and the quotation-email migration is byte-identical to the canonical repository SQL. The repository filename was aligned to that ledger version and the SQL was not replayed. `20261021155147` `communication_access_preliminary_evidence_v1` remains applied to DEV only. The DEV mail claim `20261021132018` remains applied. E2E-04 `20261020210000`, E2E-03, Step 12A and E2E-02 remain applied. Do not replay `20261021214813` and do not apply it to Production.
DEV agreement PS-2026-10-14.2 is solicitor-approved and operative, with one authenticated approval record; Production approval remains separate. No paid acceptances have occurred and tax is UNCONFIRMED. DEV COM-14A has no approved countries
and no verified purchasing establishments; its seller VAT status is NOT_VAT_REGISTERED. Neither payment nor Customer Portal,
Guard or mail activation has occurred. PAY-ENV-01 is applied to DEV only,
not Production. DEV has eight enabled payment-lane isolation triggers,
but no configured live-payment lane row and no payment obligation/receipt/ledger rows.
DEV has four signed Stripe sandbox event receipts queued and unprocessed. The Admin and Customer develop Preview deployments hold branch-scoped sandbox keys and webhook secrets. Production has no live-payment credentials or active payments.

The SEC-08 migration did not mutate existing evidence rows. DEV has 4 uploaded
evidence versions, 2 customer-visible and 0 trusted hashes, so historical
DEV evidence remains unverified. Production had 0 evidence versions when SEC-08
was applied. `pendingMigrations()` is empty. `20261107120000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261107110000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106200000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106120000` and `20261106140000` are applied on DEV and must not be replayed. Do not apply either file to Production. `20261105130000_admin_commercial_begin_setup_v1.sql`, `20261105144256_admin_commercial_confirm_preferences_v1.sql`, `20261105172055_admin_commercial_confirm_ai_configuration_v1.sql`, `20261105180000_telloya_tier_catalogue_v1.sql`, `20261105190000_telloya_guard_addon_v1.sql`, `20261105200000_admin_commercial_record_number_allocation_v1.sql` and `20261106003939_admin_commercial_record_forwarding_instructions_v1.sql` were applied once to DEV under their canonical versions. Do not replay them. Do not apply them to Production. `20261106200000` is the DEV ledger head. `20261106140000` remains applied and must not be replayed. Do not apply `20261106140000` to Production. `20261106003939` remains applied and must not be replayed. Do not replay `20261104220000`. Do not apply `20261104220000` to Production. `20261104190000` is already applied on DEV and must not be replayed. Do not replay `20261104190000`. Do not apply `20261104190000` to Production. `20261103230000_customer_commercial_payment_verification_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261103230000` to Production. `20261103213000_customer_commercial_payment_preparation_v1.sql` was applied once to DEV and must not be replayed. Do not apply `20261103213000` to Production. `20261103200518_telloya_enquiry_phase_05a_02_validation.sql` was applied once to DEV and must not be replayed. Do not apply `20261103200518` to Production. `20261102110000_customer_invitation_dispatch_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261102110000` to Production. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` permit service-role execution only. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against `20261102110000` before a later merge. `20261101200000_customer_portal_products_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. `20261101190000_customer_invited_mailbox_otp_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. `20261101180000_admin_commercial_onboarding_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. `20261101170000_commercial_foundation_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101170000`. `20261031160000_customer_portal_idle_timeout_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000_customer_case_reference_subjects_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. `20261031120000_guided_pack_ready_dispatch_v1.sql` and `20261031140000_guided_customer_outcome_v1.sql` are already applied on DEV and must not be replayed or applied to Production. `20261030120000_guided_pack_stage_sync_v1.sql`, `20261030130000_guided_assessment_pack_basis_v1.sql` and `20261030200000_guided_payment_request_after_acceptance_v1.sql` are already applied on DEV and must not be replayed. Do not replay `20261030200000`. Both mail-dispatch statements were applied once to DEV and must not be replayed. They are not applied to Production. `20261028223000_admin_pack_mail_context_volatile_v1.sql` is applied to DEV only, not Production. Do not replay it. `20261028200000_admin_pack_draft_role_v1.sql` is applied to DEV only, not Production. Do not replay it. `20261021214813_gross_customer_price_v1.sql` is applied to DEV only, not Production. The repository filename was aligned to ledger version `20261021214813` and the SQL was not replayed. `20261021155147_communication_access_preliminary_evidence_v1.sql` is applied to DEV only, not Production. The repository filename was aligned to ledger version `20261021155147` and the SQL was not replayed. `20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql` is applied to DEV only, not Production, after exact source-to-ledger SQL verification; generated ledger version `20261020122920` was aligned to canonical `20261020210000`. Do not replay it. `20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql` remains applied to DEV only, not Production. E2E-02 `20261020120000` remains DEV-applied. The observed DEV head is `20261105120000 telloya_voice_persistence_v1`. `20261029010000` remains applied and must not be replayed. Do not replay `20261021214813_gross_customer_price_v1.sql`. Do not replay `20261021155147_communication_access_preliminary_evidence_v1.sql` or `20261021132018_dev_send_email_claim_v1.sql`. The seven DEV-HISTORY-01 statements were not replayed. `20261019183000_admin_journey_10b_record_outcome_v1.sql` is in the repository and applied to DEV only, not Production. PAY-ENV-04 was applied once and its generated ledger version was reconciled to canonical `20261015230000`. Applied SQL is immutable.
The separate historic three-foundation-entry DEV ledger discrepancy remains
tracked in GitHub issue #190; this DEV ledger is not asserted fully equivalent
to the repository chain until the provenance review is complete.

Scheduled backup `20261014T153911Z` passed the prior SEC-03 head, completed-marker,
manifest, RPO-gap and streamed archive checksum checks. The reviewed AWS
CloudFormation change set updated `ApprovedMigrationHead` to
`20261014170000_evidence_content_sha256_v1` without replacing the CodeBuild
project, Scheduler role or ENABLED three-hour schedule. Genuine scheduled backup
`20261014T213909Z` then passed the new SEC-08 head, S3 completed-marker,
manifest and independently streamed archive SHA-256 checks. No further AWS
parameter or database migration is required for this phase. Live new-evidence
hash acceptance and historical DEV backfill remain separate operational checks.

On 2026-10-04 the production project was built from empty. Its ledger then
matched the manifest from `20260915120000 core_data_foundation_v1` through
`20261004080853 customer_portal_messages_account_v1`. No development customer,
business, case or enquiry rows were copied.

### The ledger discrepancy, recorded rather than repaired

The repository chain begins with three migrations the remote ledger on
`profilerelaunch-dev` does not contain:

- `20260915120000_core_data_foundation_v1.sql`
- `20260915193000_case_intake_transaction_v1.sql`
- `20260916000000_relaunch_guard_data_foundation_v1.sql`

Supabase migration history on that project begins at
`20260917080553 single_admin_auth_v1`. The three migrations are present in the
live schema and absent from the ledger, so the Step 22A history validator
cannot be assumed to read `clean` against it.

None of them may be replayed, reapplied or renamed, no migration-history row
may be fabricated, and the live ledger must not be marked `clean` to silence
the finding. A foundation migration recreates tables and an additive one
re-runs its seed data, so a replay to close the gap would be destructive.

**OWNER DECISION REQUIRED.** Two strategies exist and neither is implemented
here.

**Strategy A — build production from the canonical repository chain.** This
strategy was chosen and executed on 2026-10-04. A new production Supabase
project was built from empty using all 37 canonical migrations in order.

The discrepancy then does not exist in production, because the three foundation
migrations are applied there normally. The history validator can read clean, so
the Step 22A fail-closed check stays meaningful instead of being permanently
degraded. The two legacy objects never exist, because no repository migration
creates them. And the rehearsal already proves this exact path: the recovery
harness rebuilds the whole chain from zero on every test run.

Against it: data in the development database is not carried over, and whether
that matters is a question about what that data is. A new project also needs
its own Auth configuration, its own Admin identity row and its own keys.

**Strategy B — promote the existing development project.** Keep
`profilerelaunch-dev` and treat it as production.

Existing data and the applied schema are preserved exactly, with no replay of
anything, and no new Auth configuration or key set is needed.

Against it: the ledger stays three migrations short of the repository chain, so
the validator cannot read clean unless the discrepancy is reconciled
deliberately. Both legacy objects remain and have to be decided individually.
And a database used for development carries whatever was done to it by hand,
which the repository cannot describe — so comparing the live schema against a
rebuild from the canonical chain becomes a prerequisite rather than a
formality.

Either way, Step 22B is a prerequisite: the restore path has to be rehearsed
against a real project before production depends on it.

### Legacy objects

`public.set_case_public_ref` and `public.rls_auto_enable` are created by no
file under `supabase/migrations`, and Step 1 created the hardened,
`search_path`-pinned `public.cases_assign_public_ref` that the repository
actually relies on.

`docs/admin/operator-sql/legacy-object-inspection.sql` reports whether each
object exists, which triggers and event triggers call it, what depends on it,
and what a removal statement would look like. It is read-only, it is not
imported by application code, it is not wired into any build, start, test or
deploy path, and the removal statement it prints carries no `CASCADE`. It is
standard PostgreSQL with no psql meta-command, so it runs unchanged in the
Supabase SQL Editor. A person pastes it in and reads the output. Do not run it
as a cutover step without reading what it returns first.
`apps/admin/lib/release/operator-sql.test.ts` holds the file to all of that.

Under the executed Strategy A build the question closes by construction and by
observation: neither object was created, and direct production inspection
confirmed both are absent.

## Smoke-test runbook

Three passes, in order. None of them is run from CI, none of them uses a real
customer record, and the OTP send is performed by a person.

### Pass 1 — non-mutating, no session

Run against the production domain before signing in. Nothing in this pass
writes.

1. Request every `/api/*` path with no session. Each must answer `401` with the
   standard refusal and nothing else.
2. Request every page path with no session. Each must redirect to `/login` with
   no query string carrying the attempted path.
3. Confirm the security headers on every response: `x-robots-tag` noindex,
   `cache-control` no-store, `x-frame-options` DENY, `referrer-policy`
   no-referrer, and a content security policy with `default-src 'self'` and
   `frame-ancestors 'none'`.
4. Request `/api/internal/jobs/run` without the scheduler secret. It must
   answer `503` with a disabled status rather than running work.
5. Request each provider webhook. Each must answer `503` while its capability
   is off.
6. Fetch `/robots.txt` and confirm it disallows everything.

`npm run smoke:admin` performs exactly this set against a local production
build, so the production pass is the same checks against the real domain.

### Pass 2 — authenticated, read-only

Performed by the operator after signing in once with a real one-time code.

1. Read the `Set-Cookie` header. The name must be `__Host-pr-admin`, with no
   `Domain` attribute, and the `Secure`, `HttpOnly` and `SameSite=Strict`
   attributes all present.
2. Open Settings → system configuration and record every capability state.
   Every one must read Disabled, Not configured or Manual mode.
3. Open each page: Today, search, activity, tasks, enquiries, cases, documents,
   records, commercial, money, communications, conversations, Guard and its
   checks and alerts, operations jobs, reports, settings, templates, privacy,
   complaints, incidents, security. Each must render.
4. Open the activity log and confirm the sign-in appears with its outcome and
   request id, and that no token material appears anywhere in the payload.
5. Read the deployment's runtime logs for the window and confirm no unhandled
   error.

Nothing in this pass changes a record.

### Pass 3 — controlled mutation

Performed against records created for the purpose, clearly labelled, and
cleaned up deliberately afterwards. Never against a real customer.

1. Submit one enquiry through the marketing site. Confirm it reaches the Admin
   queue.
2. Triage it and convert it to a case.
3. Create a client, a business and a location, and verify the relationships.
4. Request evidence and complete one upload. Confirm the browser receives a
   presigned POST and that no storage key appears in the response.
5. Confirm the uploaded version becomes reviewable only after a clean scan.
6. Approve a Guard schedule version, confirm the manual checks queue populates
   for the current Europe/London day, and record one manual observation.
7. Run one privacy export against the record created here.
8. Close the case and confirm `admin_audit_events` carries every step with its
   request id.
9. Confirm no message was sent, no payment was taken and nothing was deleted.

## Admin domain cutover

`admin.profilerelaunch.com`. No DNS record is changed from this repository, and
nothing below may be recorded as verified without an observation.

1. The Admin project is a separate Vercel project from the marketing site,
   building from this repository.
2. `admin.profilerelaunch.com` resolves to it. Record what the resolver
   returned, not what was requested.
3. TLS: inspect the served certificate's subject, issuer and expiry. Record all
   three.
4. `ADMIN_ORIGIN` matches the served origin exactly, including scheme.
5. The session cookie is host-only. There must be no `Domain=.profilerelaunch.com`
   anywhere: a domain-scoped cookie would be sent to the marketing site, which
   is a different trust boundary.
6. No redirect sends an Admin path to the marketing site or the reverse.
7. Every Admin response carries `x-robots-tag: noindex`, and `/robots.txt`
   disallows everything. The Admin workspace must never be indexed.
8. Confirm no analytics script loads anywhere in Admin.

## Auth and sign-in cutover

1. The Supabase project that becomes production has Auth email delivery
   configured, with a sender the Admin mailbox accepts.
2. The Auth rate limit permits the expected sign-in frequency.
3. Exactly one `admin_identity` row exists, for `admin@profilerelaunch.com`.
   **Do not create a second Admin identity.** The database refuses to delete,
   disable or rebind the one that exists.
4. One real sign-in is performed by the operator. Do not automate an OTP send,
   and never from CI.
5. The session cookie is checked as above.
6. Revocation is confirmed: revoke the session and verify the next request
   fails.
7. Leaked-password protection is enabled on the project. Admin auth is
   one-time-code only and no password exists for the Admin identity, so this
   protects no current flow — but it is a project-level setting that should be
   on, and it is an external Supabase setting that repository code cannot
   configure.

## Outgoing transactional mail activation

Separate from inbound, and separate again from the Auth OTP path. Not performed
in Step 24A.

**Prerequisites.** A verified sending domain in Resend with its DNS records in
place; the delivery webhook registered against the production Admin domain; at
least one approved template version; and a recorded decision to change the
scheduler, because the 300-second cadence ceiling means activation necessarily
moves the schedule away from `0 4 * * *` and that affects every other scheduled
handler.

**Test before anyone depends on it.** Queue and send one message to a mailbox
the operator controls. Confirm the delivery webhook advanced the communication
to its delivered state, and that a retry does not produce a second message.

**Enable.** Set the sender, the link secret and the delivery webhook secret;
change the schedule; then set `COMMUNICATIONS_SEND_ENABLED` and
`JOB_WORKER_ENABLED` and redeploy.

**Verify.** The message arrives. The communication reaches its delivered state
from a recorded provider event rather than from a timer.

**Stop and roll back.** Unset `COMMUNICATIONS_SEND_ENABLED` and redeploy. This
stops further sends. It does not recall a message the provider already
accepted, so read the outbox before unsetting rather than after.

## Inbound mail activation

Not performed in Step 24A.

**Prerequisites.** MX records for the inbound subdomain only. **The root
domain's MX records are not touched**: they carry the Google Workspace mailbox
that Admin sign-in codes are delivered to, and losing that record loses
sign-in. Receiving enabled in Resend with the inbound webhook registered. The
inbound bucket and role in place, with no static AWS credential configured.

**Test.** Send one message from an address the operator controls to the inbound
subdomain. Confirm it appears as a conversation with the correct direction,
then replay the same provider message id and confirm no second conversation is
created.

**Enable.** Set the inbound domain, the owned addresses, the inbound webhook
secret and the inbound bucket and role, then set
`COMMUNICATIONS_INBOUND_ENABLED` and redeploy.

**Verify.** The conversation appears, and an attachment is unavailable until
its scan is clean.

**Stop and roll back.** Unset `COMMUNICATIONS_INBOUND_ENABLED` and redeploy.
Mail already delivered stays where the provider put it; nothing new is
imported. If root-domain MX was modified at any point, restore it first.

## Stripe activation

Not performed in Step 24A. Code readiness and activation are separate things:
the payment code is complete and tested against the recorded provider boundary,
and that is not an argument for switching it on.

**Prerequisites.** The tax, VAT and terms decision recorded — this is an Owner
decision with accounting advice, and nothing in the repository should decide
it. Prices reviewed against that decision; the seeded catalogue prices are
explicitly tax-unconfirmed and imply no VAT registration. Separate sandbox and
live Stripe accounts, each with its own webhook. DEV stays on test-mode keys.
Production live mode also requires the merchant account, the backup head and
`STRIPE_LIVE_ACTIVATION`.

**Test.** Complete one payment end to end in the lane under test against a quote created
for the purpose, and confirm the webhook applies exactly once when replayed.

**Enable.** On Preview set `PAYMENTS_PROVIDER_MODE` to `stripe_test` with `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, then redeploy. Production additionally sets `PAYMENTS_PROVIDER_MODE` to `stripe_live` and `STRIPE_LIVE_ACTIVATION` to `enabled`. A secret alone does nothing.

**Verify.** The payment reconciles to the obligation, `invoice.paid` is what
grants paid entitlement, and a replayed webhook returns the first outcome.

**Stop and roll back.** Unset `PAYMENTS_PROVIDER_MODE` and redeploy. This stops
new charges. It does not reverse a charge already made, which has to be
refunded through Stripe.

## Guard

**Manual Guard is ready at launch.** An operator records an observation by
hand. That needs no provider, no automation flag and no Google API access.
`guard_check_observations.capture_method` accepts only `MANUAL`, and that is
unchanged here. The only prerequisite is an approved Guard schedule version: no
schedule means no obligations, which is correct behaviour rather than a fault.

**Guard automation is deferred.** Scheduled obligation generation, alert
maintenance and alert notification each have their own flag and all three are
unset. Alert notification additionally depends on the outgoing mail gate, so it
cannot send even if its own flag were set. Activation order, if it happens:
scheduled generation first, alone; alerts second; notifications only after
outgoing mail is activated and observed.

**Unresolved.** The production clock windows, the first-response target and
Guard capacity per operator per day are Owner decisions. Step 17 recorded the
windows as open and Step 20 ships no approved service hours, response targets
or retention policies. The system invents none of them, and a monitoring
promise with no approved clock behind it cannot be evidenced.

## Google

The manual workflow is supported and is what production uses. The manual
adapter resolves by two independent routes: the provider mode defaults to
manual, and no production code supplies a live transport.

API access is inactive and stays inactive. `googleLiveStack` is `null`, so a
deployment with every Google variable set still cannot begin an OAuth flow,
return an authorization URL or create a state row. Activation requires a token
exchange and a transport to be written and reviewed — a code change, not a
setting.

Missing Google API access is an external dependency on an approval from Google.
It is **not** an Admin application defect, and it is not required for initial
manual operation.

## Privacy

`PRIVACY_DELETION_ENABLED` is unset and stays unset. A deletion disposition
records the decision and removes nothing, and the privacy page says so rather
than offering an action that would not run. A legal hold blocks deletion in the
database independently of the flag.

Subject access export works and requires a sign-in from the last 30 minutes.

Retention periods per category are an Owner decision and none is approved.
Deletion is the one capability whose effect closing the gate cannot undo, which
is why it is activated last and why the preview is run against a test record
first.

## Owner decisions

Recorded in `apps/admin/lib/release/decisions.ts`. Each carries what the system
does today in the absence of an answer, what the answer unblocks, and — where
an older document suggested a figure — that figure marked as prior art rather
than as a decision.

Recovery objectives are no longer an open Owner decision. On 5 October 2026 the
launch targets were approved as **database RPO <=4 hours** and **core-service
RTO <=4 hours**, with a three-hour independent logical-backup cadence and
seven-day retention.

| ID | Area | Question |
| --- | --- | --- |
| `guard.check-windows` | Guard operations | What are the production Guard check windows, in Europe/London, including weekends and bank holidays? |
| `guard.capacity` | Guard operations | How many locations can one operator check manually in a day, and what happens when that number is exceeded? |
| `service.first-response` | Service commitments | What is the first-response target for an enquiry and for a case, and during which service hours? |
| `retention.periods` | Data retention | What is the retention period for each data category, and which categories are retained regardless of a deletion request? |
| `commercial.tax` | Commercial and legal | Is ProfileRelaunch VAT registered, do catalogue prices include tax, and which terms apply at the point of payment? |
| `database.production-topology` | Production database | Does production come from a new project built from the canonical migration chain (Strategy A), or from promoting the existing development project (Strategy B)? |
| `activation.order` | Activation order | In what order are the optional capabilities activated after Admin is in production, and who approves each one? |

One more is recorded separately because it follows from the architecture rather
than from a feature: ProfileRelaunch has exactly one Admin identity, so if that
identity cannot sign in, nobody can operate the system. The recovery path is
access to the `admin@profilerelaunch.com` mailbox. How that mailbox is
protected and recovered is an Owner decision, and creating a second identity is
not the answer — it would be a product and security change, and the schema
deliberately forbids it.

## Cutover sequence

Five phases, run in order, which do not overlap. The point of the phasing is
that when something misbehaves there is one recent change to look at and one
small thing to undo. **Do not combine these into a single event.**

### Phase 0 — decisions and external verification

Resolve everything that is a decision or an external account fact, while
nothing is live.

Record an answer to each Owner decision or an explicit deferral. Choose
Strategy A or B and record who chose it and when. In Vercel, compare Production
variable *names* against the contract — names and presence only. In Supabase,
enable leaked-password protection. In AWS, confirm the bucket and both roles
exist with public access blocked. Confirm DNS and TLS, recording what was
observed rather than what was requested.

Do not change DNS from the repository, do not set any enable flag, and do not
record an external setting as configured because this document says it should
be.

**Stop condition.** If an external fact cannot be observed, record it as
unverified and stop. An unobserved certificate or environment variable is
exactly what fails at the first real sign-in.

### Phase 1 — production database

Create or designate the production database by the recorded strategy. Under
Strategy A, apply the repository chain in order from empty. Under Strategy B,
apply nothing and instead compare the live schema against a rebuild from the
canonical chain. Read the migration head and compare it with the manifest head.
Run the legacy-object inspection and read the dependency output; decide, but
drop nothing yet. Run the Supabase linter.

Do not replay an applied migration, do not edit one, do not insert a
migration-history row, and do not drop a legacy object with `CASCADE`.

**Stop condition.** If the heads differ, stop before the domain points
anywhere. Establish which chain the database actually carries. Do not close the
gap by replaying.

### Phase 2 — Admin production access

Deploy the Admin project and assign the domain. Run smoke pass 1. Request a
one-time code and sign in by hand. Check the session cookie. Read every
capability state in Settings. Walk smoke pass 2.

Do not create a second Admin identity, do not enable a capability to make a
page look complete, and do not use a real customer record.

**Stop condition.** If any capability reads enabled, stop and establish whether
an effect was already produced — read the outbox, `communication_events`,
payments and privacy dispositions — before changing the configuration.
Unsetting the gate will not undo what was already sent, charged or deleted.

### Phase 3 — controlled first operations

Run smoke pass 3. Marketing intake must be enabled so the enquiry queue can
receive work.

**Stop condition.** A failure here is an application defect and is fixed
forward in a reviewed change. Do not disable a surface to get past it, and do
not roll the schema back: every migration is forward-only, so a rollback would
destroy data to work around something that is not a schema problem.

### Phase 4 — capability activation, one at a time

Activate exactly one capability, with no other change in the same deployment.
Verify it against a target the operator controls. Record the result, then wait
long enough to observe it in ordinary use before starting the next.

Each capability's own prerequisite, test, enable action, verification and
rollback are in `activationPlans` and summarised in the activation sections
above.

**Stop condition.** If a capability misbehaves, close its gate, redeploy and
confirm it reads disabled before investigating. Preserve the audit trail and
every provider event already received: a provider that accepted a request will
keep reporting on it, and discarding those events loses the record of what
actually happened.

## Stop conditions

| ID | Trigger | What stops |
| --- | --- | --- |
| `unauthenticated-success` | Any /api/* path answers something other than 401 without a session. | The whole cutover, before any capability is activated. |
| `unexpected-capability-enabled` | Settings reports a live capability as enabled when it was not activated. | Everything else, until it is established whether an effect was produced. |
| `migration-head-mismatch` | The production migration head does not match the manifest head. | Phase 1, before the domain points anywhere. |
| `second-admin-identity` | admin_identity contains more than one row. | The cutover, immediately. |
| `otp-not-delivered` | The one-time code does not arrive at the Admin address. | Phase 2, at sign-in. |
| `provider-effect-unexpected` | A provider reports an effect nobody asked for: a message sent, a charge made, an inbound message imported. | All activation work. |
| `application-defect-in-phase-3` | A controlled first operation fails with a runtime error or a wrong result. | Phase 3, and therefore Phase 4. |

The safe response is always the same shape: stop the activation, return the
gate to its previous value, confirm the capability reads disabled, preserve the
evidence and the audit trail, and only then diagnose. The ordered response for
each is in `stopConditions`.

A destructive database rollback is never the default. Every migration in the
chain is forward-only; rolling one back to recover from a forward change
destroys data to fix something a forward fix would address.

## Release record

Filled in by the person performing the cutover. Nothing is populated
automatically, because a field filled in by a tool that cannot observe
production would be a claim nobody made. "Observed" means the operator saw it
directly.

| Field | What it records | Kind |
| --- | --- | --- |
| Release identifier | A name for this cutover, unique and referenced by anything that follows it. | recorded |
| Git commit SHA | The exact commit the deployment was built from. | recorded |
| Deployment identifier | The platform's identifier for the deployment serving the domain. | observed |
| Admin domain | The domain served, and whether DNS and TLS were observed rather than requested. | observed |
| Migration head applied | The migration version the production database reports, and the manifest head it was compared with. | observed |
| Database verification | Row-level security, service-role-only execution and the linter result. | observed |
| Admin identity count | The number of rows in admin_identity. The expected value is 1. | observed |
| Environment contract check | Per variable, whether presence matched the contract. Presence only; never a value. | observed |
| Live capability gate states | What Settings → system configuration reported for each of the six capabilities. | observed |
| Smoke test results | Non-mutating, authenticated and controlled-mutation passes, each with its outcome. | observed |
| Runtime error check | What the deployment's runtime logs showed for the cutover window. | observed |
| Step 22B status | Whether the cloud recovery rehearsal has been performed. Outstanding withholds final sign-off. | observed |
| Exceptions accepted | Anything knowingly left unresolved, with who accepted it. | recorded |
| Owner decisions recorded | Which decisions were answered and which remain open. | recorded |
| Operator | Who performed the cutover. | recorded |
| Date and time | When, in Europe/London. | recorded |
| Outcome | Completed, completed with exceptions, or stopped. Stopped is a valid outcome. | recorded |
| Rollback notes | What was undone, how, and what the undo did not reverse. | recorded |

No secret value appears in a release record. Record presence, not content.

## Step 22B

**DEFERRED — CLOUD RECOVERY REHEARSAL REQUIRED BEFORE FINAL PRODUCTION
SIGN-OFF.**

Step 22A is complete: the chain rebuilds from zero and upgrades from the Step
10 checkpoint under test, and the rehearsal reports execution and verified
recovery as separate statuses so a correctly executed rehearsal can still read
`BLOCKED`.

Step 22B is the rehearsal against a real restored project, and it has not been
performed. Nothing in Step 24A performs it: no Supabase branch or project is
created, no restore or point-in-time recovery is run, and no AWS evidence
object is touched.

Admin code readiness can complete with Step 22B outstanding, and it has. Final
production sign-off cannot, and it has not been given. Noting that the
rehearsal is planned is not acceptance of it.

## Running the repository-safe check

```bash
npm run release:admin-check
```

It runs only local, repository-safe checks: the release suite, the migration
manifest and history suites, and a summary of the readiness model.

It does not contact a provider, send a one-time code, send email, call Stripe,
call Google, access an AWS object, change Supabase, change Vercel, or require a
production secret value. It can run in CI unchanged, and it reports external
readiness as information rather than deciding it, because it cannot observe
production.
