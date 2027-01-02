# Gate A hosted isolation verification (issue #672 / Batch 2C)

Observed 2026-12-28. This is read-only evidence against the matrix in
`docs/admin/environment-resource-matrix.md`. It does **not** execute Production
SQL, change hosted configuration, rotate credentials, activate live services,
or close #672.

PR #673 (source fail-closed) is already on `develop`. This note does not
duplicate that work. `isolation.infra-verification` stays `ACTION_REQUIRED`
until every mandatory hosted check below is PASS.

No secret values, API keys, or Vault contents are recorded here.

## Verdict

Batch 2C is **not complete**. Independent hosted observation of 28 December
2026 (PR #674 comment) plus operator CloudShell AWS dumps are recorded
below. 29 December issue #672 follow-up: Production Auth Site URL is now
`https://admin.profilerelaunch.com` (G-B3; Redirect URLs still empty);
Retell Production workspace `org_ac0HdsWQidq2UTNC` is provisioned empty and
unbound; PR #679 merged at `aa0466d5` with four Vercel Preview deployments
READY; Cloudflare zones are Active Free / DNS-only with no Production
Turnstile. Stripe live onboarding remains an explicit unresolved release
blocker. Resend key-to-environment identity, Retell credential binding and
Production credential ownership remain outstanding.
`isolation.infra-verification` stays `ACTION_REQUIRED`.

30 December issue #672 (dated observation, not a future guarantee):
replacement recovery `mwslcylayvqjiwdldwos` was not visible to the
DEV-scoped MCP credential. Readable Vercel develop-preview `SUPABASE_URL`
values were canonical DEV. Encrypted Production and generic-preview
bindings were not independently verified. Recovery dashboard Auth/Edge
controls were observed disabled after restore. Stripe live onboarding,
Retell credential binding and Production credential ownership remain
outstanding.

| ID | Component | Result | Why |
| --- | --- | --- | --- |
| vercel.apps | Vercel apps and hosts | PARTIAL | All four develop Preview projects point `SUPABASE_URL` at canonical DEV. Observed 30 Dec: readable develop-preview values did not name recovery `mwslcylayvqjiwdldwos`; Production/generic-preview URLs were encrypted. Stripe/AWS variable names are environment-scoped. `dev-hooks.profilerelaunch.com` is Admin develop. Telloya custom production domain is pending. |
| supabase.projects | Supabase projects | PARTIAL | Production is a separate org/project (`cxwwekdzkkjjbiyofrov`). Dedicated recovery org `ProfileRelaunch-Recovery` holds `mwslcylayvqjiwdldwos` and is not listed by the DEV MCP credential. Production Cron is not installed. Production Auth Site URL was `http://localhost:3000` on 28 December and was corrected to `https://admin.profilerelaunch.com` on 29 December (G-B3). Redirect URLs remain empty. Advisors: 0 errors / 0 warnings. |
| aws.evidence | Evidence S3 / IAM / OIDC | PASS | Independent review accepts operator CloudShell configuration evidence as PASS with residuals, not a live STS/object cross-access test. Residuals triaged in Gate B: scan-gating parity, DEV versioning, CORS `AllowedHeaders: *`. |
| aws.inbound-mail | Inbound mail storage | PASS | Source still returns null in every environment until a pinned inbound identity exists. No hosted inbound bucket was enabled. |
| stripe | Stripe keys, webhooks, cadence | PARTIAL | Separate sandbox `acct_1UGQgBBq7gpSHBmB` with test endpoint on `dev-hooks.profilerelaunch.com`. Live `acct_1UGQfzBfWVcp5azv` is still Activate Payments onboarding. Owner deferred live credential/webhook setup. Production webhook route remains 503 disabled. |
| resend | Email | PARTIAL | Sending domain `profilerelaunch.com` verified. Receiving disabled. DEV delivery webhook on `dev-hooks`. Independently named DEV keys exist. Key-to-environment identity and Production outbound webhook are not verified. |
| retell | Retell / telephony | PARTIAL | 29 December: dedicated Telloya Production workspace `org_ac0HdsWQidq2UTNC` exists (0 agents, 0 numbers, empty webhook, unbound default secret). DEV workspace `org_uHC8IrjtrZ0Xk4Dl` is unchanged. Production API key is not bound in Vercel. |
| workers.webhooks | Workers and webhooks | PARTIAL | Production Cron is not installed (matches uninstalled payment scheduler). DEV cadence 1800s. GitHub DEV payment workflow remains `workflow_dispatch` and disabled. |
| functionality | Shared product, env-specific config | PASS | One codebase. Hosted cadence and fail-closed gates match the documented intentional differences. Live Production activation stays off. |

## What this environment could and could not use

- Supabase MCP is authenticated to organisation `ProfileRelaunch-Dev` only.
  Visible projects: `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`),
  rollback `profilerelaunch-dev` (`rmzozuiamjcclvtgutgd`), inactive
  `ProfileRelaunch-Restore` (`mguynvowyhupycznwbyd`).
- `get_project` / `execute_sql` against Production
  `cxwwekdzkkjjbiyofrov` returned permission denied. That is isolation of this
  credential, not a Production health check.
- AWS CLI 1.46.3 is installed. `aws sts get-caller-identity` returned
  `Unable to locate credentials`. No `~/.aws` profile, instance role, or
  `AWS_*` environment variables were present. GitHub Actions secrets and
  variables were not listable (`403`). An operator later ran read-only
  `aws` commands in CloudShell as account `337909767363` and pasted the
  JSON (no secret keys) into this record.
- No Vercel, Stripe, Resend or Retell tokens were present.
- Independent hosted observation of 28 December 2026 (PR #674 comment) used
  signed-in dashboards only. No production writes, credentials or tokens were
  copied. AWS CloudShell dumps are accepted as configuration evidence.

## vercel.apps

**PARTIAL** (independent observation 2026-12-28)

Observed from this environment:

- GitHub deployment environments exist for Preview and Production of
  `reputedefend-web`, `profilerelaunch-admin` and `profilerelaunch-customer`.
  `telloya-marketing` has no GitHub environment row.
- `https://profilerelaunch.com/` → 200
- `https://admin.profilerelaunch.com/login` → 200
- `https://customer.profilerelaunch.com/` → 200
- `https://profilerelaunch-admin.vercel.app/login` redirects to
  `https://admin.profilerelaunch.com/login`
- Develop Admin and Customer preview hosts resolve and redirect unauthenticated
  browsers to Vercel SSO. That is deployment protection, not an open Preview.
- `apps/admin/vercel.json` and `apps/customer/vercel.json` have no `crons`.

Independent dashboard observation (names only; values not inspected):

- All four develop Preview projects have branch-scoped `SUPABASE_URL` pointing
  at canonical DEV `zxrpyhqjlkkyjphctiam`.
- Admin and Customer develop `PAYMENTS_PROVIDER_MODE=stripe_test`. Stripe
  key/webhook variable **names** are develop Preview-scoped. No Production
  Stripe key/webhook variable names were observed on those projects.
- Admin and Customer DEV and Production AWS variable names are separately
  scoped. Do not infer credential identity from names alone.
- `dev-hooks.profilerelaunch.com` is verified and pinned to Admin develop.
- `admin.profilerelaunch.com` is verified Production (no branch).
- Telloya marketing has only `telloya-marketing.vercel.app` attached in the
  observed Vercel inventory. Custom production domain is pending.

Do not infer that Preview secrets equal Production secrets from names.

## supabase.projects

**PARTIAL**

Canonical DEV `profilerelaunch-clean-dev`:

- Status `ACTIVE_HEALTHY`, region `eu-west-2`, API URL
  `https://zxrpyhqjlkkyjphctiam.supabase.co`, Postgres 17.12.0.002.
- `schema_migrations` count **200**, latest version **20261228140000**. Matches
  the Batch 2B ledger recorded in readiness at that date.
- Independently verified 31 December 2026: `schema_migrations` count **201**,
  latest version **20261230120000** (200 canonical + 1 DEV-only). Overlay
  `20261230120000_public_table_privilege_hardening_v1.sql` is applied once.
  Never replay it. Production remains unchanged.
- DEV-only row `20261223232003` is present. Production overlay
  `20261017114946` is **absent**.
- Installed extensions used by isolation: `pg_cron` 1.6.4, `http` 1.6 in
  `extensions`, `pg_net` 0.20.4, `supabase_vault` 0.3.2.
- `cron.job` (2 rows, both active):
  - `dev-payment-event-recovery` schedule `*/30 * * * *` →
    `SELECT public.dev_payment_event_recovery_v1()`
  - `dev-mail-dispatch-recovery` schedule `*/5 * * * *` (identity-gated via
    `telloya_dev_database_identity_ok_v1()`)
- No cron job name contains `prod` or `production`.
- `admin_private.dev_payment_event_schedule_config.cadence_seconds` = **1800**
  (30 minutes).
- Vault secret **names** only: `dev_mail_dispatch_bearer`,
  `dev_mail_dispatch_bypass`, `dev_mail_dispatch_url`,
  `dev_payment_event_bearer`, `dev_payment_event_bypass`,
  `dev_payment_event_url`. No Production-prefixed names.
- Functions present: `dev_payment_event_recovery_v1`,
  `telloya_dev_database_identity_ok_v1`. Functions **absent**:
  `production_payment_event_recovery_v1`,
  `production_payment_event_reschedule_v1`.

Rollback DEV `profilerelaunch-dev` has mail recovery jobs only
(`dev-mail-dispatch-recovery`, `dev-mail-pack-retry-recovery`). It does not
host the canonical DEV payment idle wake. That matches “rollback is not the
develop target”.

Negative tests:

- Production project metadata and SQL are refused from this credential.

Independent dashboard observation of Production `cxwwekdzkkjjbiyofrov`
(separate organisation, `PRODUCTION` branch; no configuration updates):

- Auth URL Configuration: Site URL `http://localhost:3000`, Redirect URLs
  empty. This is a pre-cutover hygiene gap. First-party Admin and Customer
  OTP send an 8-digit email code with no `emailRedirectTo` and have no
  Auth callback route, so Redirect URLs are not asserted as an OTP
  requirement. Proposed unapplied Site URL:
  `https://admin.profilerelaunch.com`. Leave Production Redirect URLs empty
  until a source-confirmed callback exists. Do not add `localhost`,
  Preview `*.vercel.app`, Customer origins, or `/**` wildcards to the
  Production project. DEV Auth stays on `zxrpyhqjlkkyjphctiam`.
- Cron integration / Jobs: “Cron is not installed”. Consistent with
  `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED=false` and uninstalled Production
  payment scheduler. Install only during a separately approved cutover.
- Security Advisor: 0 errors, 0 warnings, 142 informational suggestions.
  Visible initial category includes RLS enabled with no policy on
  `admin_private` tables. Review findings and grants in Gate B; do not add
  client-facing policies automatically.
- Health Advisor: 0 errors, 0 warnings.

Residual (not an isolation leak; belongs with Gate B): canonical DEV Auth
advisor `auth_leaked_password_protection` is disabled.

Still outstanding: Production service-role key ownership (values not copied).

## aws.evidence

**PASS** with residuals (operator CloudShell configuration evidence, accepted
by independent review on 2026-12-28). Not a live STS or object cross-access
test. Scan-gating parity, DEV versioning and CORS `AllowedHeaders: *` are
triaged in Gate B.

Observer identity was account root `arn:aws:iam::337909767363:root`. That is
the person running CloudShell, not an application role.

DEV and Production share AWS account `337909767363`. Isolation is the exact
role ARN and bucket pair. Hosted identities match the source pins:

| Lane | Bucket | Admin role | Customer role |
| --- | --- | --- | --- |
| DEV | `profilerelaunch-evidence-dev-01` | `ProfileRelaunchAdminEvidenceDevRole` | `ProfileRelaunchCustomerEvidenceReadPolicyRole` |
| PROD | `profilerelaunch-evidence-prod-euw2-337909767363` | `ProfileRelaunchProdAdminEvidence` | `ProfileRelaunchProdCustomerEvidence` |

Buckets:

| Check | DEV | Production |
| --- | --- | --- |
| Public-access block (all four flags) | true | true |
| Default encryption | AES256; SSE-C blocked | AES256; SSE-C blocked |
| Versioning | unset (empty `get-bucket-versioning`) | Enabled |
| Last application use of Admin/Customer roles | 2026-12-27, `eu-west-2` | never (`RoleLastUsed` empty) |
| Bucket policy | HTTPS deny; Admin GetObject denied unless `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`; Admin cannot change object tags on `cases/*` | Hosted 28 Dec 2026 CloudShell: HTTPS deny only (`DenyInsecureTransport`). Source `infra/aws/prod-evidence.yaml` now also denies application-role `GetObject` unless `NO_THREATS_FOUND` (including a missing tag) and denies application GuardDuty tag mutation/spoofing. That source policy is not hosted until a separately approved change set. |
| CORS origins | `https://profilerelaunch-admin-*.vercel.app`, `https://profilerelaunch-customer-*.vercel.app` | `https://admin.profilerelaunch.com`, `https://customer.profilerelaunch.com` |
| CORS methods / headers | GET, POST, HEAD; `AllowedHeaders: *`; MaxAge 300 | GET, HEAD, POST; `AllowedHeaders: *`; MaxAge 300 |
| Inline IAM policy names | `ProfileRelaunchAdminEvidenceDevRolePolicy`, `ProfileRelaunchCustomerEvidenceReadPolicyRolePolicy` | `ProductionEvidenceAdminAccess`, `ProductionEvidenceCustomerAccess` |
| Attached managed policies | none | none |
| IAM object prefix | `cases/*` on the DEV bucket only | `cases/*` on the Production bucket only |
| GuardDuty malware plan | `20d05a4512d2075e4513` ACTIVE on this bucket; tagging on; empty object-prefix list (whole bucket) | `14d088b56063c8d68c3c` ACTIVE on this bucket; tagging on; prefix `cases/`; role `ProfileRelaunchProdEvidenceGuardDuty`; stack `profilerelaunch-prod-evidence` |

OIDC provider `oidc.vercel.com/clientcove` exists, audience
`https://vercel.com/clientcove`. Trust conditions (StringEquals on `sub`):

| Role | Allowed `sub` |
| --- | --- |
| `ProfileRelaunchAdminEvidenceDevRole` | `owner:clientcove:project:profilerelaunch-admin:environment:preview` |
| `ProfileRelaunchCustomerEvidenceReadPolicyRole` | `owner:clientcove:project:profilerelaunch-customer:environment:preview` |
| `ProfileRelaunchProdAdminEvidence` | `owner:clientcove:project:profilerelaunch-admin:environment:production` |
| `ProfileRelaunchProdCustomerEvidence` | `owner:clientcove:project:profilerelaunch-customer:environment:production` |

Negative isolation from these trust policies, without mutating objects:

- A Vercel **Preview** OIDC token cannot assume either Production evidence
  role (`environment:production` is required).
- A Vercel **Production** OIDC token cannot assume either DEV evidence role
  (`environment:preview` is required).
- Admin and Customer roles are further pinned to distinct Vercel projects.

CORS isolation from this dump, without mutating objects:

- Production CORS allows only `admin.profilerelaunch.com` and
  `customer.profilerelaunch.com`. Preview `*.vercel.app` origins are absent.
- DEV CORS allows only Admin/Customer Preview `*.vercel.app` patterns.
  Production hosts are absent.
- `cors-wildcard-headers` is hosted-confirmed: both buckets allow `*`.
  That remains a residual, not a DEV/PROD leak.

Bucket-policy isolation:

- Hosted Production policy remains HTTPS only (dated CloudShell). Source
  `infra/aws/prod-evidence.yaml` now adds application-role scan-gate and
  tag-lock denies on `cases/*`. Do not treat the source template as live.
- DEV adds scan-gate and tag-lock denies for the Admin role on `cases/*`.
  Application scan-boundary (`aws.evidence-scan-boundary`) is already READY
  in source. DEV Customer GetObject remains ungated (G-B8); this source PR
  does not invent a DEV stack or change live DEV policies.

IAM permission documents (inline only):

| Role | Allows on `cases/*` | Scan condition | Other bucket |
| --- | --- | --- | --- |
| DEV Admin | `PutObject`, `GetObjectTagging`, `GetObject` | `GetObject` requires `GuardDutyMalwareScanStatus=NO_THREATS_FOUND` | none |
| DEV Customer | `PutObject`, `GetObject`, `GetObjectTagging` | none | none |
| Production Admin | `PutObject`, `GetObject`, `GetObjectTagging` | Hosted: none. Source template: `GetObject` requires `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`; `GetObjectTagging` stays unconditional. | none |
| Production Customer | `PutObject`, `GetObject`, `GetObjectTagging` | Hosted: none. Source template matches Admin scan-gate. DEV Customer remains ungated (G-B8); this source PR does not change live DEV IAM. | none |

No role allows `ListBucket`, `DeleteObject`, or any action on the other
environment’s evidence bucket. Cross-environment object access is denied by
resource ARN even if OIDC were mis-assumed.

Backup bucket `profilerelaunch-prod-db-backups-euw2-20261005` exists, is
distinct from both evidence buckets, has all four public-access-block flags
true, and uses AES256 with SSE-C blocked.

GuardDuty malware-protection plans (both ACTIVE, tagging ENABLED):

| Plan | Bucket | Prefix | Role |
| --- | --- | --- | --- |
| `20d05a4512d2075e4513` | `profilerelaunch-evidence-dev-01` | none (whole bucket) | `service-role/GuardDutyS3MalwareScanRole-d27fb470-5fc4-4d64-88f2-746b6c811745` |
| `14d088b56063c8d68c3c` | `profilerelaunch-evidence-prod-euw2-337909767363` | `cases/` | `ProfileRelaunchProdEvidenceGuardDuty` |

Neither plan protects the other environment’s bucket. Production matches
`infra/aws/prod-evidence.yaml`. DEV scans the whole bucket rather than
`cases/` only; that is broader DEV coverage, not a cross-environment leak.

Residuals:

- DEV evidence bucket versioning is unset. Production versioning is Enabled.
  This is a DEV durability gap, not a cross-environment leak.
- `cors-wildcard-headers` (`AllowedHeaders: *`) is hosted-confirmed.
- Production (and DEV Customer) IAM `GetObject` is not scan-gated. DEV Admin
  is. Application scan-boundary stays the Production control.
- DEV GuardDuty has an empty object-prefix list.

No S3 Put/Delete and no IAM Update were run.

## aws.inbound-mail

**PASS** (fail-closed / unpinned)

`PINNED_INBOUND_MAIL_BUCKET` and `PINNED_INBOUND_MAIL_ROLE_ARN` remain null.
`inboundStorageConfig()` stays closed. No hosted inbound bucket was enabled
in this pass. If inbound is later enabled, pin a Production-only bucket and
role, then re-run negative tests.

## stripe

**PARTIAL**

Source (already on `develop` via #673):

- Preview / unlabeled local refuse `sk_live_` / `rk_live_`.
- Live mode also requires `STRIPE_LIVE_ACTIVATION=enabled` and
  `VERCEL_ENV=production`.
- DEV payment worker refuses live keys, live activation, and any non-test
  secret.

Hosted from this environment:

- `POST https://admin.profilerelaunch.com/api/webhooks/stripe` with a dummy
  JSON body and invalid `Stripe-Signature` returned **503**
  `{"status":"disabled"}`. Production is not constructing a Stripe client or
  accepting events. This is not a live charge.
- Canonical DEV idle wake is **1800 seconds** / `*/30 * * * *` (30 minutes).
- Production default cadence in source is **300 seconds** / `*/5 * * * *`
  (5 minutes), with `PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED = false` and
  `idleScheduler: "uninstalled"`. The 5-minute Production schedule is prepared,
  not running.

Independent dashboard observation (no secrets, no activation):

- Sandbox: ProfileRelaunch sandbox `acct_1UGQgBBq7gpSHBmB` has one enabled
  test-mode endpoint `we_1UQqYeBq7gpSHBmBrkw0PLXq` at
  `https://dev-hooks.profilerelaunch.com/api/webhooks/stripe` (query
  parameters omitted).
- Live: separate ProfileRelaunch account `acct_1UGQfzBfWVcp5azv` was observed
  via dashboard account switch and routes to Activate Payments onboarding.
  No live webhook inventory. No payment activation.
- Owner agreed to defer live onboarding and credential/webhook configuration
  until final production preparation. This remains an explicit unresolved
  release blocker. DEV remains available.

Do not send live events. Do not complete Stripe live onboarding from this
batch.

## resend

**PARTIAL** (independent observation 2026-12-28)

Source still refuses Production mail on Preview and keeps Production outgoing
mail `READY_DISABLED`.

Independent dashboard observation:

- Sending domain `profilerelaunch.com` is verified.
- Receiving is disabled.
- Six named keys, including independently named DEV keys for ProfileRelaunch
  and Telloya. No secret values recorded.
- One enabled delivery webhook at
  `dev-hooks.profilerelaunch.com/api/webhooks/resend` (query omitted).
- Preview/Production environment variables are separately scoped where
  configured.

Still outstanding: actual key-to-environment identity and live
outbound/Production webhook setup. No unsolicited mail was sent.

## retell

**PARTIAL** hosted as of 29 December 2026. Owner provisioned dedicated
Telloya Production workspace `org_ac0HdsWQidq2UTNC` (0 agents, 0 numbers,
empty workspace webhook, automatically provisioned default Secret Key with
Allowed IPs unrestricted; value not copied). DEV workspace
`org_uHC8IrjtrZ0Xk4Dl` and its agents, keys, numbers and
`dev-hooks.profilerelaunch.com` webhooks were not changed. Production
`TELLOYA_RETELL_PRODUCTION_API_KEY` remains absent from Vercel. Source
`commercialProviderLane()` still requires a known Supabase URL, not
`VERCEL_ENV` alone. Credential binding, key-scope validation, Production
agents/numbers and AWS telephony routing remain outstanding.

## Cloudflare (29 December 2026, read-only)

`profilerelaunch.com`, `profilerelaunch.co.uk`, `telloya.com` and
`telloya.co.uk` are Active / Free. ProfileRelaunch .com has 14 DNS records,
all DNS-only (not proxied; do not assume Cloudflare WAF). SSL/TLS Full,
DNSSEC not enabled. DMARC `p=none`. Telloya custom production domain is
absent (telloya-marketing has only the vercel.app domain). Turnstile
inventory: four Managed DEV widgets, no Production widgets. No Cloudflare
changes were made in that pass.

## workers.webhooks

**PARTIAL**

- GitHub workflow `DEV payment event worker` is `workflow_dispatch` only and
  **disabled_manually**.
- Production backup workflow is also `workflow_dispatch` (no schedule).
- Production Admin `POST /api/internal/jobs/payment-events` and
  `POST /api/internal/jobs/dev-payment-events` without a bearer returned **401**
  `Staff sign-in is required.`
- Canonical DEV has no Production-named pg_cron jobs.

Independent observation: Production Cron integration / Jobs says “Cron is
not installed”. Consistent with disabled Production payment scheduling.

## Equivalent functionality

**PASS** for the isolation contract: one product codebase, independently
deployed components, differences only through environment-specific
configuration (cadence, project URL, evidence role/bucket, payment mode,
mail gates). Live Production billing, mail, telephony and Guard stay off.

This pass did not run a customer journey on Production.

## Negative isolation tests performed

Non-destructive only:

| Test | Result |
| --- | --- |
| Production Supabase metadata/SQL from the DEV organisation credential | Denied |
| Production Stripe webhook with invalid signature | 503 disabled |
| Production payment and DEV-payment worker routes without auth | 401 |
| Unauthenticated develop Preview Admin/Customer | Vercel SSO |
| Source suite `lib/isolation/resources.test.ts` and Admin isolation tests | Already green on #673 |
| Production evidence role trust is `environment:production` only | Observed in `get-role` dumps; Preview `sub` cannot match |
| DEV evidence role trust is `environment:preview` only | Observed in `get-role` dumps; Production `sub` cannot match |
| Production CORS origins are Production hosts only | Observed; Preview `*.vercel.app` absent |
| DEV CORS origins are Preview hosts only | Observed; Production hosts absent |
| DEV IAM resources are the DEV evidence `cases/*` prefix only | Observed in `get-role-policy` |
| Production IAM resources are the Production evidence `cases/*` prefix only | Observed in `get-role-policy` |
| Backup bucket is a distinct name with public-access block and AES256 | Observed |
| GuardDuty plan `20d05a4512d2075e4513` protects only the DEV evidence bucket | Observed ACTIVE |
| GuardDuty plan `14d088b56063c8d68c3c` protects only the Production evidence `cases/` prefix | Observed ACTIVE |
| Sandbox Stripe endpoint is `dev-hooks.profilerelaunch.com`, not Production Admin | Observed; query omitted |

Not performed (would need Vercel OIDC tokens, or would mutate):

- Live `AssumeRoleWithWebIdentity` from Preview onto Production evidence roles
- Object Get/Put across evidence buckets
- Live Stripe events, unsolicited mail, or telephone calls

## Remaining configuration changes

None authorised from this pass. Do not create AWS resources, rotate keys, or
change Vercel/Stripe/Resend/Retell settings here.

DEV evidence versioning is unset. That is a DEV durability residual, not a
cross-environment leak, and this pass does not enable it.

AWS residuals (scan-gating parity, DEV versioning, CORS `AllowedHeaders: *`)
and Production Auth advisor informational findings are triaged in Gate B.
Do not enable Stripe live or Production Cron from this pass. Auth Site URL
cutover was observed complete on 29 December 2026; Redirect URLs stay empty.

Complete the remaining BLOCKED and PARTIAL rows above. Then, and only then,
reconsider `isolation.infra-verification`. Gate B
(`security.source-runtime-audit`) is a separate gate.

## Independent 1 January 2027 read-only preflight

Issue #672 comment `8281974251`. Names and presence only. No secret values, webhook query credentials, rotation, restore, agent setup, or production change.

- Stripe sandbox `acct_1UGQgBBq7gpSHBmB` `livemode=false`. Hawthorn Electrical invoice paid GBP 4900. Live Stripe remains Activate Payments onboarding. Production webhook route stays 503 disabled.
- Canonical DEV `VC-27-J6X4VW` / `TY-27-M94RBB`: billing ACTIVE (financial only), agreement `TELLOYA-REVIEW-2026-12-20-C` at 13:11:28 UTC, 120 minutes, no Guard / Managed Business Number / overage, questionnaire DRAFT v3 saved 13:14:02 UTC. Zero live activation.
- Resend: 6 named keys (no values). Sending domain `profilerelaunch.com`, region eu-west-1, receiving disabled, tracking off. One DEV webhook at `dev-hooks.profilerelaunch.com` (query omitted). G-A-03 remains `ACTION_REQUIRED`.
- Vercel: Node 24.x is project configuration, not observed runtime. Admin custom domain `admin.profilerelaunch.com`. Customer custom domain `customer.profilerelaunch.com`. Legacy marketing `profilerelaunch.com` + `www`. Telloya marketing has **no** `telloya.com` custom-domain and **no** Production deployments. The other three latest READY Production deploys target `main` SHA `c6d80d3771d97e6c37928d57ea6d7f56445ba6fd`; later `main` SHA `8e6626fd` was canceled.
- Production env observation (`decrypt=false`, `hiddenProductionEnvCount=0`): `TELLOYA_LAUNCHED` is false; Admin `ADMIN_AUTH_ENABLED` is true, but `ADMIN_ORIGIN` and `CRON_SECRET` are not listed; Turnstile names are not listed. `vercel.environment-contract` stays `ACTION_REQUIRED`.

Counts stay **12 PASS / 12 ACTION_REQUIRED / 4 BLOCKED**. Do not mark a sub-gate PASS from this note. Do not add another agent or configuration workflow. Do not repeat restore. Do not alter production.

## Checks requiring manual access

1. AWS CloudShell dumps are complete and accepted as configuration evidence.
2. Stripe live onboarding, live webhook inventory and live credentials —
   deferred by owner until final production preparation.
3. Production Auth Site URL is `https://admin.profilerelaunch.com` as of
   29 December 2026. Redirect URLs remain empty. Do not add Redirect URLs
   without a source-confirmed callback.
4. Resend key-to-environment identity and Production outbound webhook.
5. Retell Production workspace is provisioned empty; bind keys, agents,
   numbers and AWS telephony routing only in a separately approved step.
6. Cloudflare Telloya DNS, Production Turnstile, DNSSEC and WAF/proxy
   architecture. Do not blindly proxy Vercel or change mail records.
7. Production service-role key ownership — without copying secret values.
8. Telloya custom production domain.
