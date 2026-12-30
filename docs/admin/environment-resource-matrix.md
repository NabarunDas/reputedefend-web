# Environment resource matrix (Batch 2C / issue #672 Gate A)

Source-only isolation record. This document does not apply Production SQL,
change hosted configuration, rotate credentials, or activate live services.
Independent review must observe the hosted accounts; code inspection does not
pass Gate A infrastructure verification or Gate B.

The tables below are checked against `lib/isolation/resources.ts`.

## DEV versus Production resources

| ID | Surface | Resource | DEV | Production | Isolation | Outstanding hosted verification |
| --- | --- | --- | --- | --- | --- | --- |
| vercel.apps | Vercel | reputedefend-web (ProfileRelaunch marketing), telloya-marketing, profilerelaunch-admin, profilerelaunch-customer | Each of the four Vercel projects has a develop Preview environment configuration on team clientcove, pointing at canonical DEV | The same four Vercel projects have Production environment configurations on main: profilerelaunch.com, admin.profilerelaunch.com, customer.profilerelaunch.com, telloya.com | DEV and Production are environment configurations on the same four Vercel projects, not separate projects per environment. Preview hostnames cannot satisfy Production origin pins | Confirm Production and Preview variable sets on all four apps, OIDC environment:production vs preview, and no shared Production secrets on develop Preview |
| supabase.projects | Supabase | Auth, database, service-role key | profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam); rollback DEV rmzozuiamjcclvtgutgd is not the develop target | ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov) | DEV operations refuse the Production project ref even when VERCEL_ENV or history kind claims DEV | Confirm develop Preview SUPABASE_URL hostnames, Auth site URLs, and that Production service-role keys are absent from Preview |
| aws.evidence | AWS S3 / IAM / OIDC | Evidence bucket and assumed roles | profilerelaunch-evidence-dev-01 with ProfileRelaunchAdminEvidenceDevRole / ProfileRelaunchCustomerEvidenceReadPolicyRole in account 337909767363, Preview OIDC | profilerelaunch-evidence-prod-euw2-337909767363 with ProfileRelaunchProdAdminEvidence / ProfileRelaunchProdCustomerEvidence in the same account, environment:production OIDC | DEV and Production share AWS account 337909767363. Isolation is the exact role ARN and bucket pair, not the account ID. Cross-environment combinations and copied role names in another account are refused. Static AWS keys disable storage | Confirm public-access block, encryption, backup isolation, and that Preview OIDC cannot assume Production roles |
| aws.inbound-mail | AWS inbound mail | AWS_INBOUND_MAIL_BUCKET / AWS_INBOUND_MAIL_ROLE_ARN | Preview returns null; no DEV inbound bucket is pinned | ABSENT at cutover; no canonical Production inbound bucket name in source | inboundStorageConfig() is null in every environment until a pinned inbound bucket and role exist. The Production evidence bucket cannot be reused as inbound | If inbound is later enabled, pin a Production-only bucket and role, then re-run negative cross-environment access tests |
| stripe | Stripe | Keys, webhooks, livemode | stripe_test, sk_test_/rk_test_, develop Preview webhook, DEV payment worker 1800s | stripe_live only with STRIPE_LIVE_ACTIVATION, sk_live_/rk_live_, Production webhook; scheduler uninstalled | Live keys never construct a client on Preview or unlabeled local; Production project/bucket mismatch disables payments | Confirm sandbox vs live accounts, webhook URLs, and that Preview cannot emit live events |
| resend | Resend / email | API key, send/inbound webhooks, sending domain | Develop Preview may send DEV mail; DEV mail worker 300s; Auth OTP is the project's own mail | Outgoing and inbound mail READY_DISABLED; Auth OTP is a separate path | Production worker cannot run on Preview; DEV mail worker refuses Production Supabase/evidence | Confirm sending domains, webhook endpoints, and that Production Resend secrets are not on develop Preview |
| retell | Retell / telephony | TELLOYA_RETELL_DEV_API_KEY vs TELLOYA_RETELL_PRODUCTION_API_KEY | commercialProviderLane() is dev only when VERCEL_ENV is preview/development and the Supabase URL is a known DEV project | production lane only when VERCEL_ENV is production and the Supabase URL is the Production project | A valid environment label alone never selects a Retell lane. Missing, malformed and unknown Supabase URLs return null | Confirm separate Retell workspaces/agents/numbers and that Preview cannot sign Production webhooks |
| workers.webhooks | Scheduled workers and webhooks | Admin jobs, DEV payment/mail workers, Stripe/Resend/Retell webhooks | DEV workers require develop Preview + DEV project + DEV bucket; GitHub Actions is workflow_dispatch only | jobWorkerConfig requires VERCEL_ENV=production and the Production Supabase project; live capability flags ABSENT; no vercel.json crons | DEV workers refuse Production resources before they trust VERCEL_ENV. Production worker, outgoing mail and inbound mail require Production resource identity, not the label alone | Confirm no Production cron, no Production pg_cron payment/mail jobs, and webhook 503 while gates are off |

## Credential-scope findings

| ID | Subject | Finding | Disposition |
| --- | --- | --- | --- |
| shared-aws-account | AWS account 337909767363 | DEV and Production evidence share this account, with independent IAM roles and S3 buckets. A role in this account is not Production unless it is an approved Production evidence role ARN. | documented_intentional |
| static-aws-keys | AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN | Presence disables evidence and inbound storage instead of being used. Intended. | documented_intentional |
| test-only-aws-role | AWS_ROLE_ARN / AWS_WEB_IDENTITY_TOKEN_FILE | TEST_ONLY leftovers from an operator script. Must stay absent in Production and Preview. | documented_intentional |
| retell-dual-keys | TELLOYA_RETELL_DEV_API_KEY and TELLOYA_RETELL_PRODUCTION_API_KEY | Admin may hold both names. Lane selection must follow resource identity, not VERCEL_ENV alone. Production key must be Production-only in Vercel. | source_fail_closed |
| resend-shared-name | RESEND_API_KEY | Marketing and Admin share the variable name. Distinct Preview vs Production values must be verified in Vercel; source cannot observe the account. | infra_verification_required |
| inbound-bucket-unpinned | AWS_INBOUND_MAIL_BUCKET | No canonical inbound bucket or role is pinned. inboundStorageConfig() returns null in every environment, including unlabeled local, until those identities are verified. | source_fail_closed |
| dev-mail-provider-mode | JOB_PROVIDER_MODE=production on develop Preview | Intentional DEV mail exception. jobWorkerConfig still requires VERCEL_ENV=production and the Production Supabase project before the Production worker can run. | documented_intentional |
| github-dispatch-from-main | DEV payment/mail GitHub workflows | workflow_dispatch may run from main or develop, but the request still targets the develop Admin preview secret and the worker gate refuses other hosts. | documented_intentional |
| oidc-environment-claim | Vercel OIDC sub environment:production | Production evidence roles trust environment:production only. Preview OIDC must not assume those roles. Source records the template; AWS must be observed. | infra_verification_required |
| cors-wildcard-headers | Production evidence CORS AllowedHeaders * | infra/aws/prod-evidence.yaml allows any request header on the Production origins. Not changed in this source-only batch; record as residual IAM/S3 review. | infra_verification_required |

## Hosted verification (2026-12-28)

Read-only results are in `docs/admin/environment-isolation-verification.md`.
Batch 2C is **not complete**. Independent observation of 28 December 2026
records develop Preview `SUPABASE_URL` on canonical DEV, sandbox Stripe on
`dev-hooks`, and Production Cron not installed. 29 December: Production Auth
Site URL is `https://admin.profilerelaunch.com`; Retell Production workspace
`org_ac0HdsWQidq2UTNC` is provisioned empty/unbound; PR #679 merged at
`aa0466d5` with four Preview deployments READY; Cloudflare zones Active Free
/ DNS-only. Observed 30 December: recovery `mwslcylayvqjiwdldwos` was not
listed by the DEV MCP credential; readable develop-preview URLs were
canonical DEV.
Stripe live onboarding is deferred. AWS evidence isolation is PASS with
residuals triaged in Gate B.

## Outstanding infrastructure verification

Do not mark `isolation.infra-verification` READY from this repository.
Independent review accepts operator CloudShell AWS configuration evidence as
PASS with residuals (not a live STS/object cross-access test). Vercel names,
Stripe sandbox vs live accounts, Resend domain, Production Auth/Cron and
advisors were observed on 2026-12-28. Stripe live onboarding, Retell, Resend
key identity and Production credential ownership remain.

- Vercel Production vs Preview variable presence (names only) for all four apps, including that Production Retell, Stripe live, and Resend secrets are absent from develop Preview
- Supabase Auth URLs, service-role key ownership, and advisors on ProfileRelaunch-prod versus profilerelaunch-clean-dev
- AWS IAM: Preview OIDC cannot AssumeRoleWithWebIdentity on ProfileRelaunchProdAdminEvidence or ProfileRelaunchProdCustomerEvidence
- AWS S3: public-access block, encryption, versioning, and backup/restore isolation for the Production evidence bucket
- Stripe: separate sandbox and live accounts, webhook endpoints, and no live event delivery to Preview
- Resend: sending domain, delivery/inbound webhooks, and that Production Resend secrets are not on develop Preview
- Retell: separate workspaces, agents, numbers, and webhook signing keys. 29 December: Production workspace `org_ac0HdsWQidq2UTNC` exists empty and unbound; DEV workspace `org_uHC8IrjtrZ0Xk4Dl` unchanged. Preview still must not sign Production webhooks.
- Telephony routing hosts: DEV cannot affect live number routing
- Scheduled workers: no Production vercel.json cron, no Production pg_cron payment/mail jobs, GitHub Actions remain workflow_dispatch
- Negative cross-environment access tests in isolated DEV only: Production mutation is out of scope for this batch

## Intentional DEV versus Production differences

One product codebase. Independently deployed components. Documented differences:

- DEV payment idle wake defaults to 1800 seconds; Production payment scheduler remains uninstalled and `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED` is false.
- DEV mail recovery is five minutes on canonical DEV; Production outgoing mail stays off on the daily cadence.
- Canonical DEV may contain hosted ledger row `20261223232003`; Production may contain `20261017114946`. Neither is copied onto the other chain.

## Gate B

Issue #672 Gate B (runtime, dependency and infrastructure security review) stays
`ACTION_REQUIRED`. Isolation tests going green does not pass it. Findings,
version inventory and proposed remediations are in
`docs/admin/gate-b-security-audit.md`. Code inspection alone does not pass the
gate.
