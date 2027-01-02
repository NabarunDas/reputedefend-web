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
| `email.dev-mail-schedule` | Email — outgoing transactional | READY | Automatic DEV customer-mail recovery is not a GitHub Actions schedule. The database function checks for eligible queued mail and returns without an HTTP call when the count is zero. Canonical DEV independently verified on 2026-12-25 has pg_cron and pg_net enabled, with active job dev-mail-dispatch-recovery on */5 * * * *. The last five recorded executions between 19:55 and 20:15 UTC on 25 December succeeded. Develop Preview records DEV_MAIL_DISPATCH_SCHEDULE_INSTALLED=true, COMMUNICATIONS_SEND_ENABLED=true and JOB_PROVIDER_MODE=production. Successful cron execution does not prove delivery of every queued email. Queued communications present at apply time remain held in admin_private.dev_mail_legacy_hold. Newly generated eligible DEV mail uses the same pipeline as Production without a per-session activation row. Payment confirmations stay on the DEV payment-event worker. Production mail is unchanged and remains separately disabled. |
| `supabase.applied-head` | Supabase | READY | Canonical active Telloya DEV is profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam), independently verified on 2026-12-31, with 20270102160000 independently applied on 2027-01-02. All three Vercel develop Preview applications (telloya-marketing, profilerelaunch-admin, profilerelaunch-customer) point to it. profilerelaunch-dev (rmzozuiamjcclvtgutgd) is a legacy DEV project and is not the current target. The repository migration chain has 207 versions and ends at 20270102160000. appliedMigrationHead is 20270102160000. pendingMigrations() is empty. Hosted ledger is 208 entries / 207 applied. 20270102160000_customer_guard_subscription_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102160000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 208 entries comprising 207 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102131412 and aligned that single ledger row to canonical 20270102160000 without SQL replay. Merged file 63,165 bytes, SHA-256 4ee5b306bd482ef45407096285c143f96f03a957d78bfe9a1bdd9f3006d21e42, MD5 79314a05fe268ff3cd2dc24556370922. Git blob 6a310a466135b2436b717be6038c5da0b1d8eb1f. Independent hosted verification: exact body equality to reviewed SQL for all seven routines (public customer_portal_guard_command_v1, customer_guard_subscription_command_v1, customer_action_command_v1, guard_record_price_schedule_v1; private customer_guard_cached_current_v1, customer_guard_subscription_apply_v1, accept_guard_price_change_v1). All postgres-owned, empty search_path; public four SECURITY DEFINER and service_role EXECUTE only; private three invoker/no service_role EXECUTE; all seven no PUBLIC/anon/authenticated EXECUTE. Five read-only null-argument calls: portal NULL, OTP Guard and OTP action unavailable, schedule record invalid, cached helper unavailable, no provider fields. Whole-row counts and aggregate fingerprints pre/post identical for command receipts (11), provider operations (14), Guard subscriptions (0), Guard price offers (0), Guard recurring consents (0), payment attempts (1). Security advisor output did not mention any of the seven functions. No real provider calls, production access/write, authenticated hosted replay or E2E. Full-chain synthetic positive/negative coverage is CI evidence, not live Stripe or complete Gate B sign-off. Independently recorded: 111/111 STABLE invalid-session probes across 37 customer_portal functions (54 NULL + 6 exact unauthorized, 0 other responses; together with 51 earlier distinct probes). This is a precise record, not Gate B sign-off. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8307686466. Independently recorded invalid-session sweep: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8305440351. 20270102140000_customer_payment_retry_authority_current_v1.sql is applied once to canonical DEV. Never replay 20270102140000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 207 entries comprising 206 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102103934 and aligned that single ledger row to canonical 20270102140000 without SQL replay. Merged file 42,171 bytes, SHA-256 0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc, MD5 f32386e11a43fadb9784887439685446. Git blob 9b78ba7701791cb5a754613a5197cb504dd21ba8. Independent hosted verification: exact body equality to reviewed migration for all five routines (the three public portal RPCs, private payment apply and private cached-authority helper). All have empty search_path; public three SECURITY DEFINER and service_role execute only (no anon/authenticated execute); private two invoker/no anon/authenticated/service_role execute. Invalid-input reads refused (three public null results, helper unavailable). Payment command receipts 11, provider operations 14, attempts 1: counts and whole-row aggregate fingerprints unchanged pre/post. Security advisory output did not mention any of the five routines. No Stripe/provider calls, live authenticated replay, customer data modifications or Production access/write. Full-chain synthetic regression coverage remains repository evidence, not hosted E2E. Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8304968176. 20270102120000_customer_evidence_begin_receipt_current_v1.sql is applied once to canonical DEV. Never replay 20270102120000. Do not apply it to Production. Independently verified on 2027-01-02: hosted ledger 206 entries comprising 205 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102010325 and aligned that single ledger row to canonical 20270102120000 without SQL replay. Merged file 27,874 bytes, SHA-256 2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33, MD5 2116e905dd63095ebeffaa9d8b43464d. Hosted function bodies match merged SQL: helper 5,528 characters MD5 0f0f17b12e3cda3805d608a45fd72ca8; customer_evidence_begin_v1 6,332 characters MD5 f2e7287c12ecbeff7546de89c652d0ee; customer_evidence_begin_v2 6,630 characters MD5 fcc93dddcb4f62a1d25c48d8a29c43d1; customer_portal_evidence_begin_v1 6,270 characters MD5 ca9468fc10bf7cf6954b290c6ccc442e. All postgres-owned, empty search_path; public wrappers SECURITY DEFINER, service_role EXECUTE true, PUBLIC/anon/authenticated false; private helper SECURITY INVOKER and PUBLIC/anon/authenticated/service_role EXECUTE false. Independently evaluated the actual private current-authority helper on 4 historical stale successful begin receipts: 4/4 refused, 0 success, 0 storage authority returned. Helper-level state-check verification, not live authenticated HTTP replay. Pre/post full-row aggregate fingerprints identical for receipts (8), versions (6), documents (6), requests (4), document events (35). Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8295337112. 20270101200000_monitoring_preserve_customer_identity_v1.sql is applied once to canonical DEV. Never replay 20270101200000. Do not apply it to Production. This overlay does not enable MONITORING_PERSISTENCE_ENABLED. Production MONITORING_PERSISTENCE_ENABLED is UNVERIFIED (27 visible Vercel names; hidden Production entries possible; secrets not read). Do not enable monitoring persistence. Independently verified on 2027-01-02: hosted ledger 205 entries comprising 204 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270102000741 and aligned that single ledger row to canonical 20270101200000 without SQL replay. Merged file 15,669 bytes, SHA-256 9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8, MD5 6d1adf8bc9a08d969de8e75a0135a959. Hosted function body 10,474 characters, MD5 59251d878f2838db8ab92b5414788176. 20270101180000_sequence_function_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20270101180000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 204 entries comprising 203 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. Connector recorded 20270101174016 and aligned that single ledger row to canonical 20270101180000 without SQL replay. 20261231230000_telloya_customer_email_copy_draft_v1.sql is applied once to canonical DEV. Never replay 20261231230000. Do not apply it to Production. Independently verified on 2027-01-01: hosted ledger 203 entries comprising 202 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. All seven new catalogue templates from that file were later approved in DEV via the admin settings UI; 13 earlier catalogue rows were unchanged. 20261231120000_telloya_enquiry_review_historical_access_v1.sql is applied once to canonical DEV. Never replay 20261231120000. Do not apply it to Production. 20261230120000_public_table_privilege_hardening_v1.sql is applied once to canonical DEV. Never replay 20261230120000. Do not apply it to Production. Independently verified on 2026-12-31: hosted ledger 202 entries comprising 201 canonical migrations and one existing DEV-only infrastructure entry 20261223232003. All 149 application tables retain RLS. Effective unnecessary TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges are zero for anon, authenticated and service_role. Legitimate service_role SELECT/INSERT/UPDATE/DELETE permissions are unchanged. 20261228140000_customer_portal_evidence_message_status_v1.sql is applied once to canonical DEV. Never replay 20261228140000. Do not apply it to Production. Never replay 20261228120000. Do not apply it to Production. Never replay 20261227160000. Never replay 20261227140000. Never replay 20261227120000. 20261226220000 and 20261226230000 are recorded as applied to hosted canonical DEV. Do not replay them. Do not apply them to Production. Do not replay 20261226200000. Do not apply 20261226200000 to Production. Historical: the hosted canonical DEV ledger has 203 entries: 202 applied repository versions plus DEV-only infrastructure 20261223232003 dev_only_mail_scheduler_extensions. Do not add that extra entry to the production migration chain. Do not replay any applied file. Do not replay 20261226180000. Do not apply 20261226180000 to Production. Independently verified Production ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov) on 2026-12-28 records 42 migrations. Latest is production-specific 20261017114946 get_help_legacy_country_match_prod_v1, which is not in the repository chain and must be preserved. Previous canonical is the authorised historical baseline 20261014170000 evidence_content_sha256_v1. This Batch 2B change does not apply Production migrations. |
| `supabase.migration-ledger-discrepancy` | Supabase | READY | Strategy A was chosen and production was built from the canonical repository chain, so the historical DEV ledger discrepancy is not inherited by production. |
| `supabase.legacy-objects` | Supabase | READY | Production inspection confirms public.set_case_public_ref and public.rls_auto_enable are absent; neither is created by the canonical chain. |
| `supabase.rls-and-grants` | Supabase | READY | Every table carries row-level security, every function pins an empty search_path, and service_role is the only role that can execute an Admin RPC. |
| `supabase.leaked-password-protection` | Supabase | READY | Leaked-password protection is enabled on the Supabase project as a project-level hardening measure. |
| `supabase.recovery-rehearsal` | Supabase | ACTION_REQUIRED | A recovery rehearsal against a real restored project proves the database and its evidence objects can be recovered together. |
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
| `stripe.payment-scheduler` | Stripe | DEFERRED | Production payment reconciliation uses a dedicated pg_cron scheduler with the http extension in schema extensions, separate Vault credentials, a configurable 300-second default cadence, and its own activation latch. The repository prepares that configuration for Batch 2 and does not install or activate it in Production. DEV is verified first on a 1800-second default cadence using the same design. |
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
| `isolation.resource-identity` | Environment isolation | READY | DEV operations refuse Production project references, evidence buckets, evidence roles and Stripe live keys even when VERCEL_ENV, history kind or other labels claim canonical_dev, preview, development or are missing. |
| `isolation.provider-boundaries` | Environment isolation | READY | Stripe, Resend, Retell, AWS storage, Supabase, webhooks and scheduled workers have distinct DEV and Production resource identities, and a single incorrect environment label cannot cross that boundary. |
| `isolation.environment-matrix` | Environment isolation | READY | An environment resource matrix records DEV versus Production ownership for Vercel apps, Supabase, AWS, Stripe, Resend, Retell, webhooks and workers, including credential-scope findings and outstanding infrastructure verification. |
| `isolation.infra-verification` | Environment isolation | ACTION_REQUIRED | Independent review observes the hosted Vercel, Supabase, AWS, Stripe, Resend and Retell accounts and confirms the source pins, including negative cross-environment access tests that do not mutate Production. |
| `security.source-runtime-audit` | Security review | ACTION_REQUIRED | Gate B of issue #672 — source, dependency, runtime and infrastructure security review — is completed by independent review with pass/fail evidence. Code inspection alone does not pass the gate. |
| `ux.journey-audit` | UX review | ACTION_REQUIRED | Gate C — user journeys, UI consistency, accessibility, empty/error/loading states, desktop and mobile presentation, and functional completeness versus intended product behaviour — is completed by independent review with pass/fail evidence. Code inspection and this repository's remediations do not pass the gate. |

Nineteen items are `READY`, eight are `READY_DISABLED`, eleven are
`ACTION_REQUIRED`, two are `BLOCKED` and three are `DEFERRED` — the two mail
activations and Production payment-scheduler Batch 2, each deferred to its
own phase. Isolated Step 22B logical restore and archive-bound ACL review
are recorded; evidence-byte recovery, full-service RTO and cleanup remain
outstanding. Issue #672 Gate A hosted observation, Gate B security review
and Gate C UX review remain `ACTION_REQUIRED` and are not passed from this
repository.

Each item also carries evidence, the code action, the external action, whether
it blocks Admin production access, which capability activations it gates, how
it is verified and what to do when verification fails. Those fields live in
`apps/admin/lib/release/readiness.ts` rather than being duplicated here, so
there is one copy of each.

Issue #672 Gate A source safeguards live under `lib/isolation/` and in the
DEV workers, payment lanes, Retell lane, evidence/inbound storage, Auth
config and migration-history validator. The environment resource matrix,
credential-scope findings and outstanding hosted checks are in
`docs/admin/environment-resource-matrix.md`. Partial hosted results are in
`docs/admin/environment-isolation-verification.md`. Partial Gate B inventory is
in `docs/admin/gate-b-security-audit.md`. Gate C findings are in
`docs/admin/gate-c-ux-audit.md`. Remaining Gate A, B and C sub-items after
PR #696 are in `docs/admin/production-readiness-gates.md` (PASS, BLOCKED or
ACTION_REQUIRED with evidence class source, hosted or owner). Gate A hosted
observation, Gate B and Gate C remain `ACTION_REQUIRED`. This repository
does not execute Production SQL, change hosted configuration, rotate
credentials or activate live services. Do not repeat the completed database
restore. Do not start issue #697 from that register.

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
| `CUSTOMER_PORTAL_LINK` | marketing | FEATURE_GATE | non-secret | OPTIONAL | Marketing omits Customer login and the footer Customer portal link on production. Preview keeps its own DEV origin check and never substitutes the production portal. Telloya Customer Login uses Production only when VERCEL_ENV=production; TELLOYA_LAUNCHED cannot send Preview to Production. |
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
| `DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The DEV payment heartbeat expects a run every 1800 seconds. The Production payment scheduler stays uninstalled. |
| `DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED` | admin | FEATURE_GATE | non-secret | ABSENT | The DEV payment idle heartbeat reports LATE until a settlement webhook or a reviewed pg_cron install. Signed webhooks still drain immediately. The develop payment route still refuses work until its own worker gate is open. |
| `PAYMENT_EVENT_WORKER_ENABLED` | admin | FEATURE_GATE | non-secret | ABSENT | The Production payment event route refuses every request before it reads the queue. The scheduler is not installed and is not activated. |
| `PAYMENT_EVENT_WORKER_SECRET` | admin | PROVIDER_SECRET | secret | ABSENT | The Production payment event route refuses every request. The DEV payment route does not read this secret. |
| `PAYMENT_EVENT_WORKER_CADENCE_SECONDS` | admin | NON_SECRET_CONFIGURATION | non-secret | ABSENT | The Production payment heartbeat would expect a run every 300 seconds after Batch 2. The scheduler is not installed and is not activated. |
| `PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED` | admin | FEATURE_GATE | non-secret | ABSENT | The Production payment event route reports the scheduler uninstalled and does not process the queue. |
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
| `MONITORING_PERSISTENCE_ENABLED` | marketing | FEATURE_GATE | non-secret | OPTIONAL | The monitoring form reports itself temporarily unavailable. Production value is UNVERIFIED (27 visible Vercel names; hidden Production entries possible; secrets not read). Overlay 20270101200000 is applied once on canonical DEV. Do not enable monitoring persistence. |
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

`20261102110000_customer_invitation_dispatch_v1.sql` was applied once to DEV (`profilerelaunch-dev`) from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Do not replay it. Do not apply it to Production. Current verified canonical DEV (25 December 2026) is recorded in `docs/admin/telloya-canonical-dev-ledger.md` and is not this historical invitation-era ledger. Historical observation: the previously verified DEV ledger contained 96 entries and ended at `20261102110000`. The ledger before the commercial offer contained 98 entries and ended at `20261103120000`. The ledger before that contained 97 entries and ended at `20261102200000`. The previous DEV ledger contained 100 entries and ended at `20261103200518`. The ledger before that contained 99 entries and ended at `20261103140000`. The previous DEV ledger contained 101 entries and ended at `20261103213000`. The ledger before the payment settlement contained 102 entries and ended at `20261103230000`. The ledger before the setup handover contained 103 entries and ended at `20261104190000`. The previous DEV ledger contained 104 entries and ended at `20261104220000`. The previous DEV ledger contained 105 entries and ended at `20261105120000`. The previous DEV ledger contained 112 entries and ended at `20261106003939`. The previous DEV ledger contained 114 entries and ended at `20261106140000`. That historical DEV ledger then contained 115 entries and ended at `20261106200000`. The ledger statement is one statement of 53,986 characters. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` exist and permit service-role execution only.

`CUSTOMER_INVITED_LOGIN_ENABLED` and `CUSTOMER_INVITATION_DISPATCH_ENABLED` stay disabled. Do not send a customer invitation. A later, separate approval is required before either flag changes. If that approval is given, verify invited login on the DEV Customer Portal before enabling invitation dispatch on the DEV Admin Portal. Keep `CUSTOMER_PRODUCTS_READ_ENABLED` and `CUSTOMER_PRODUCTS_HUB_ENABLED` unchanged.

Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against the applied `20261102110000` version before a later merge.

## Migration state

Current verified state (2026-12-25) is recorded in `docs/admin/telloya-canonical-dev-ledger.md` and `apps/admin/lib/recovery/canonical-dev.ts`. Canonical active DEV is `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). Hosted applied head is `20261226200000`. The repository chain has 193 versions and ends at `20261226220000`. `pendingMigrations()` contains `20261226220000_authorization_request_draft_v1.sql`. Do not apply it without owner approval. `20261226180000` is `appliedToDev: true`, `containsDataChange: false`, and `safeToReplay: false`. Do not replay `20261226180000`. Do not apply it to Production. `20261226010000` is `appliedToDev: true`, `containsDataChange: true` because it backfills `reserved_seconds` on existing reservation rows, and `safeToReplay: false`. Do not replay `20261226010000`. Do not apply it to Production. Hosted ledger count is 192 because of DEV-only infrastructure entry `20261223232003`. Independently verified remaining-seconds calculations after the apply: AI 100 used / 7,100 remaining; AI 181 used / 7,019 remaining; mobile routing 15 used / 59,985 remaining. Production remains the authorised historical baseline `20261014170000`; it was not independently queried on 2026-12-25. Historical observations below name earlier `profilerelaunch-dev` (`rmzozuiamjcclvtgutgd`) ledger heads and remain provenance only.

Historical observation: DEV (`rmzozuiamjcclvtgutgd`) previously had observed ledger head and repository applied-file head
`20261102110000 customer_invitation_dispatch_v1`. The historical DEV ledger contained 96 entries and ended there. The ledger before the commercial offer had 98 entries and ended at `20261103120000`. The ledger before that had 97 entries and ended at `20261102200000`. The previous DEV ledger had 100 entries and ended at `20261103200518`. The ledger before that had 99 entries and ended at `20261103140000`. The previous DEV ledger had 101 entries and ended at `20261103213000`. The ledger before the payment settlement had 102 entries and ended at `20261103230000`. The ledger before the setup handover had 103 entries and ended at `20261104190000`. The previous DEV ledger had 104 entries and ended at `20261104220000`. The previous DEV ledger had 105 entries and ended at `20261105120000`. The previous DEV ledger had 112 entries and ended at `20261106003939`. The previous DEV ledger had 114 entries and ended at `20261106140000`. That historical DEV ledger then had 115 entries and ended at `20261106200000`. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. The Admin invitation command, view and dispatch-claim functions permit service-role execution only. Do not replay `20261102110000`. Do not apply `20261102110000` to Production. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Production was not modified. `CUSTOMER_INVITED_LOGIN_ENABLED` and `CUSTOMER_INVITATION_DISPATCH_ENABLED` stay disabled. The previous head `20261101200000 customer_portal_products_v1` remains applied. The verified DEV ledger previously contained 95 entries and ended there. The ledger statement is one statement of 20,248 characters. SHA-256 `2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148`. `containsDataChange` is false. No customer, subscription, entitlement, provision, allocation or invitation rows were created. `public.customer_portal_products_v1(text)` is executable by `service_role` only. Anonymous and authenticated roles have no execute permission. Invalid Customer Portal sessions return no product information. `20261101200000 customer_portal_products_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. It was applied once from merged commit `bc0e60e5d37d7800cbbccd06e922e27ed75d328e`. Production was not modified. The previous head `20261101190000 customer_invited_mailbox_otp_v1` remains applied. The verified DEV ledger previously contained 94 entries and ended there. The ledger statement is one statement of 33,172 characters. SHA-256 `807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67`. `containsDataChange` is false. Existing contact verifications remain 4, all `ADMIN_RECORDED`. New `MAILBOX_OTP` records are 0. Invitations are 0. Commercial subscriptions are 0. Five new public invited OTP functions are service-role-only: `customer_portal_begin_invited_login_v1`, `customer_portal_confirm_invited_otp_sent_v1`, `customer_portal_begin_invited_resend_v1`, `customer_portal_attempt_invited_otp_v1` and `customer_portal_finish_invited_otp_v1`. `20261101190000 customer_invited_mailbox_otp_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. It was applied once from merged commit `4c251f9de7c73b8bd8334ddfd3a1c14da7cef982`. Production was not modified. The previous head `20261101180000 admin_commercial_onboarding_v1` remains applied. The verified DEV ledger previously contained 93 entries and ended there. The ledger statement is one statement of 45,724 characters. SHA-256 `8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494`. `containsDataChange` is false. No customer, invitation, subscription, or payment rows were created. Both new onboarding history tables have RLS enabled. The new Admin commands are service-role-only. `20261101180000 admin_commercial_onboarding_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. It was applied once from merged commit `63be6422bc8dd22fe1a2b678d7cb54d4ee6d9f6f`. Production was not modified. The previous head `20261101170000 commercial_foundation_v1` remains applied. The verified DEV ledger previously contained 92 entries and ended there. The ledger statement is one statement of 51,901 characters. SHA-256 `5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb`. `containsDataChange` is false. No customer, subscription, entitlement, or payment rows were created. All 15 commercial tables exist and have RLS enabled. `20261101170000 commercial_foundation_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101170000`. The previous head `20261031160000 customer_portal_idle_timeout_v1` remains applied. The verified DEV ledger previously contained 91 entries and ended there. SHA-256 `bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f`. `20261031160000 customer_portal_idle_timeout_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000 customer_case_reference_subjects_v1` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. Its SHA-256 is `a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1`. `20261031120000 guided_pack_ready_dispatch_v1` and `20261031140000 guided_customer_outcome_v1` are already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031120000` or `20261031140000`. `20261030120000 guided_pack_stage_sync_v1`, `20261030130000 guided_assessment_pack_basis_v1` and `20261030200000 guided_payment_request_after_acceptance_v1` are already applied on DEV and must not be replayed or applied to Production. Do not replay `20261030200000`. Shared develop mail dispatch `20261029010000 dev_mail_shared_dispatch_v1` remains applied. The reviewer aligned generated ledger version `20261029150239` to canonical `20261029010000` after verifying the 35,478-character source, SHA-256 `db1a0d28fb368c7f9c9d12970f83ed46065109a1c9147451e3e75cc835fa6e56`. It appears once. Do not replay it. It is not applied to Production. Develop mail dispatch `20261029000000` remains applied. The reviewer aligned generated ledger version `20261029150125` to canonical `20261029000000` after verifying the 20,338-character source, SHA-256 `9a510a79f57da4641176c3d1bec52a9d6d10f3880763924dc7c47057ecb89a2a`. It appears once. Do not replay it. It is not applied to Production. Context function volatility `20261028223000` remains applied. The reviewer aligned generated ledger version `20261028200606` to canonical `20261028223000` after verifying the 1,698-character source, SHA-256 `d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c`. It appears once. Do not replay it. It is not applied to Production. Draft document role `20261028200000` remains applied. The reviewer aligned generated ledger version `20261028185030` to canonical `20261028200000` after verifying the 23,704-character source, SHA-256 `75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368`. It appears once. Do not replay it. It is not applied to Production. Guided pack publication `20261028160000` remains applied and must not be replayed. `pendingMigrations()` is empty. `20261106200000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106120000` and `20261106140000` are applied on DEV and must not be replayed. Do not apply either file to Production. `20261105130000_admin_commercial_begin_setup_v1.sql`, `20261105144256_admin_commercial_confirm_preferences_v1.sql`, `20261105172055_admin_commercial_confirm_ai_configuration_v1.sql`, `20261105180000_telloya_tier_catalogue_v1.sql`, `20261105190000_telloya_guard_addon_v1.sql`, `20261105200000_admin_commercial_record_number_allocation_v1.sql` and `20261106003939_admin_commercial_record_forwarding_instructions_v1.sql` were applied once to DEV under their canonical versions. Do not replay them. Do not apply them to Production. `20261106200000` is the DEV ledger head. `20261106140000` remains applied and must not be replayed. Do not apply `20261106140000` to Production. `20261106003939` remains applied and must not be replayed. Do not replay `20261105120000`. Do not apply `20261105120000` to Production. `20261104220000` remains applied. Do not replay `20261104220000`. Do not apply `20261104220000` to Production. `20261104190000` is already applied on DEV and must not be replayed. Do not replay `20261104190000`. Do not apply `20261104190000` to Production. `20261102110000_customer_invitation_dispatch_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261102110000` to Production. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` permit service-role execution only. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against `20261102110000` before a later merge. `20261101200000_customer_portal_products_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. `20261101190000_customer_invited_mailbox_otp_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. `20261101180000_admin_commercial_onboarding_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. `20261031160000_customer_portal_idle_timeout_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000_customer_case_reference_subjects_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. `20261031120000_guided_pack_ready_dispatch_v1.sql` and `20261031140000_guided_customer_outcome_v1.sql` are already applied on DEV and must not be replayed or applied to Production. The pack-ready file does not send mail or change stored case rows by itself. The outcome file does not send mail, close a case, change a payment, or edit a stored outcome. Both mail-dispatch statements were applied once to DEV and must not be replayed. They are not applied to Production. Production and AWS ApprovedMigrationHead remain `20261014170000`. Earlier recorded head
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
DEV has four signed Stripe sandbox event receipts queued and unprocessed. The Admin and Customer develop Preview deployments hold branch-scoped sandbox keys and webhook secrets. Production has no live-payment credentials or active payments. Independent 29 December 2026 read-only observation on canonical DEV (`zxrpyhqjlkkyjphctiam`): three unprocessed test-mode `customer.subscription.created` receipts remain queued (`evt_1UiIW8Bq7gpSHBmBZRUYL8mv`, `evt_1UpBJpBq7gpSHBmBMUFFYiaI`, `evt_1UqGmABq7gpSHBmBOrdBz0SB`). `admin_private.dev_stripe_event_family_v1` classifies them as `guard`. They are not settlement events and are not Managed Review success-fee receipts. Do not replay them. This change does not claim, promote, or apply those events.

The SEC-08 migration did not mutate existing evidence rows. DEV has 4 uploaded
evidence versions, 2 customer-visible and 0 trusted hashes, so historical
DEV evidence remains unverified. Production had 0 evidence versions when SEC-08
was applied. `pendingMigrations()` is empty. `20261107120000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261107110000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106200000` was applied once to DEV. Do not replay it. Do not apply it to Production. `20261106120000` and `20261106140000` are applied on DEV and must not be replayed. Do not apply either file to Production. `20261105130000_admin_commercial_begin_setup_v1.sql`, `20261105144256_admin_commercial_confirm_preferences_v1.sql`, `20261105172055_admin_commercial_confirm_ai_configuration_v1.sql`, `20261105180000_telloya_tier_catalogue_v1.sql`, `20261105190000_telloya_guard_addon_v1.sql`, `20261105200000_admin_commercial_record_number_allocation_v1.sql` and `20261106003939_admin_commercial_record_forwarding_instructions_v1.sql` were applied once to DEV under their canonical versions. Do not replay them. Do not apply them to Production. `20261106200000` is the DEV ledger head. `20261106140000` remains applied and must not be replayed. Do not apply `20261106140000` to Production. `20261106003939` remains applied and must not be replayed. Do not replay `20261104220000`. Do not apply `20261104220000` to Production. `20261104190000` is already applied on DEV and must not be replayed. Do not replay `20261104190000`. Do not apply `20261104190000` to Production. `20261103230000_customer_commercial_payment_verification_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261103230000` to Production. `20261103213000_customer_commercial_payment_preparation_v1.sql` was applied once to DEV and must not be replayed. Do not apply `20261103213000` to Production. `20261103200518_telloya_enquiry_phase_05a_02_validation.sql` was applied once to DEV and must not be replayed. Do not apply `20261103200518` to Production. `20261102110000_customer_invitation_dispatch_v1.sql` is already applied on DEV and must not be replayed. Do not apply `20261102110000` to Production. The ledger statement is one statement of 53,986 characters. The repository file SHA-256 is `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f`. `containsDataChange` is true because the file inserts one communication template catalogue row and updates it to APPROVED outside a function body. That catalogue row is not a customer, payment, subscription, invitation, communication, or session record. Exactly one APPROVED invitation template exists. Invitations, commercial subscriptions and product entitlements are zero. `public.admin_customer_invitation_command_v1`, `public.admin_customer_invitation_view_v1` and `public.dev_mail_dispatch_claim_invitation_v1` permit service-role execution only. It was applied once from merged commit `ae7d7e29a1fb879356b4e9974eb59978ced620c2`. Telloya marketing and enquiry pull request #398 stays separate. Any migration it adds must be reconciled against `20261102110000` before a later merge. `20261101200000_customer_portal_products_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101200000`. Do not apply `20261101200000` to Production. `20261101190000_customer_invited_mailbox_otp_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101190000`. Do not apply `20261101190000` to Production. `20261101180000_admin_commercial_onboarding_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101180000`. `20261101170000_commercial_foundation_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261101170000`. `20261031160000_customer_portal_idle_timeout_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031160000`. The idle-timeout statement initialises existing session rows with `last_activity_at = authenticated_at`. That UPDATE is DML outside a function body, so `containsDataChange` is true. It does not change customer, case, payment, message, or quotation rows. `20261031150000_customer_case_reference_subjects_v1.sql` is already applied on DEV and must not be replayed or applied to Production. Do not replay `20261031150000`. `20261031120000_guided_pack_ready_dispatch_v1.sql` and `20261031140000_guided_customer_outcome_v1.sql` are already applied on DEV and must not be replayed or applied to Production. `20261030120000_guided_pack_stage_sync_v1.sql`, `20261030130000_guided_assessment_pack_basis_v1.sql` and `20261030200000_guided_payment_request_after_acceptance_v1.sql` are already applied on DEV and must not be replayed. Do not replay `20261030200000`. Both mail-dispatch statements were applied once to DEV and must not be replayed. They are not applied to Production. `20261028223000_admin_pack_mail_context_volatile_v1.sql` is applied to DEV only, not Production. Do not replay it. `20261028200000_admin_pack_draft_role_v1.sql` is applied to DEV only, not Production. Do not replay it. `20261021214813_gross_customer_price_v1.sql` is applied to DEV only, not Production. The repository filename was aligned to ledger version `20261021214813` and the SQL was not replayed. `20261021155147_communication_access_preliminary_evidence_v1.sql` is applied to DEV only, not Production. The repository filename was aligned to ledger version `20261021155147` and the SQL was not replayed. `20261020210000_admin_journey_e2e_04_customer_outcome_v1.sql` is applied to DEV only, not Production, after exact source-to-ledger SQL verification; generated ledger version `20261020122920` was aligned to canonical `20261020210000`. Do not replay it. `20261020150000_admin_journey_e2e_03_success_fee_guard_v1.sql` remains applied to DEV only, not Production. E2E-02 `20261020120000` remains DEV-applied. The observed DEV head is `20261105120000 telloya_voice_persistence_v1`. `20261029010000` remains applied and must not be replayed. Do not replay `20261021214813_gross_customer_price_v1.sql`. Do not replay `20261021155147_communication_access_preliminary_evidence_v1.sql` or `20261021132018_dev_send_email_claim_v1.sql`. The seven DEV-HISTORY-01 statements were not replayed. `20261019183000_admin_journey_10b_record_outcome_v1.sql` is in the repository and applied to DEV only, not Production. PAY-ENV-04 was applied once and its generated ledger version was reconciled to canonical `20261015230000`. Applied SQL is immutable.
The separate historic three-foundation-entry ledger discrepancy on
`profilerelaunch-dev` remains tracked in GitHub issue #190. Current canonical
DEV (`zxrpyhqjlkkyjphctiam`) includes all 192 repository versions, including
those three foundation files; the extra hosted row is DEV-only infrastructure
`20261223232003`, not a missing foundation migration.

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

## Independent 1 January 2027 Vercel and Stripe preflight

Issue #672 comment `8281974251`. This is a names-and-presence observation. It does **not** pass `vercel.environment-contract`, attach `telloya.com`, enable `TELLOYA_LAUNCHED`, or change production.

Custom-domain prerequisites still outstanding:

- Admin Production host `admin.profilerelaunch.com` is assigned.
- Customer Production host `customer.profilerelaunch.com` is assigned.
- ProfileRelaunch marketing Production hosts `profilerelaunch.com` and `www.profilerelaunch.com` are assigned.
- Telloya marketing has no `telloya.com` custom-domain and no Production deployments.

Production environment contract gaps still outstanding (`decrypt=false`, `hiddenProductionEnvCount=0`):

- `TELLOYA_LAUNCHED` is false.
- Admin `ADMIN_AUTH_ENABLED` is true; `ADMIN_ORIGIN` and `CRON_SECRET` were not listed in that observation.
- Turnstile hostname variables were not listed.
- Node 24.x is Vercel project configuration, not a verified runtime.

Sandbox payment proof, not live activation: Stripe `acct_1UGQgBBq7gpSHBmB` `livemode=false`, Hawthorn Electrical GBP 4900 paid. Canonical DEV `VC-27-J6X4VW` billing ACTIVE is financial only. Zero live answering.

`vercel.environment-contract` stays `ACTION_REQUIRED`.

## Step 22B

**ACTION_REQUIRED — ISOLATED LOGICAL RESTORE RECORDED; EVIDENCE BYTES AND
FULL-SERVICE RTO STILL WITHHOLD FINAL PRODUCTION SIGN-OFF.**

Step 22A is complete: the chain rebuilds from zero and upgrades from the Step
10 checkpoint under test, and the rehearsal reports execution and verified
recovery as separate statuses so a correctly executed rehearsal can still read
`BLOCKED` or `REVIEW_REQUIRED`.

Issue #672 (30 December 2026) records isolated logical restore SUCCESS of
backup `20261230T183912Z` to `mwslcylayvqjiwdldwos` (41s, RPO 524s) and
archive-bound ACL fidelity PASS. Inventory is reference-only. Evidence
bytes and full-service RTO are not verified. Cleanup is not approved.
Nothing in Step 24A performs a further restore: no Production project is
created or overwritten, and no AWS evidence object is read.

The operational record is `docs/admin/step-22b-recovery-rehearsal.md` and
`docs/admin/step-22b-operator-runbook.md`. Hosted restore stays disabled.
Existing restore project `mguynvowyhupycznwbyd` is INACTIVE and is not an
approved Step 22B target; matching its ref does not re-enable it.
Permanently deleted `wuruhkqptsrovzjrygkq` is refused. Canonical DEV and
rollback DEV must not be restore targets. The Production release candidate
(`docs/admin/production-release-candidate.md`) is an internally constructed
in-memory PGlite rehearsal against the overlay-equivalent baseline, not
Step 22B and not a hosted apply. Current restore eligibility is the
42-row overlay ledger, not repository HEAD. Do not restore again.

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
