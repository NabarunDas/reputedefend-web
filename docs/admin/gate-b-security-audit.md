# Gate B source, runtime and infrastructure security audit (issue #672 / Batch 2D)

Observed 2026-12-28. Source-only review plus read-only hosted notes already
recorded in Gate A (`docs/admin/environment-isolation-verification.md` on
PR #674). This batch does **not** execute Production SQL, change hosted
configuration, rotate credentials, activate Stripe Live, send mail, place
calls, or close #672.

`security.source-runtime-audit` stays `ACTION_REQUIRED`. Code inspection
alone does not pass the gate. Independent review and owner sign-off are
still required.

No secret values are recorded here.

## Verdict

Gate B is **not complete**. This document is the findings register, version
inventory and proposed remediation list. Critical/high production-runtime
dependency pins in this PR are source-only. Hosted Auth URL cutover is observed complete (G-B3, 29 December 2026).
Isolated restore and archive-bound ACL review are recorded on issue #672.
G-B13 evidence-byte recovery and full-service RTO, hosted G-B15 leftover
table privileges (source overlay prepared, not applied), Stripe live
onboarding, Retell credential binding and residual AWS controls remain
outstanding.

| Area | Result | Why |
| --- | --- | --- |
| Versions / support | PASS with residuals | Node 24 (CI and this environment) is the even-numbered LTS line. Next 16 / React 19 are current majors; no security-driven major upgrade is proposed. |
| Dependencies / lockfile | PASS with residuals | Production `npm audit --omit=dev --audit-level=high` is 0 after version-scoped `cross-spawn@7` and `semver@7` pins. Full-tree `npm audit --audit-level=high` is 0 after version-scoped `vite@8`, `js-yaml@4`, `parse5@8`, `typescript-eslint@8` and `minimatch@11` pins. CI runs both audits. Residual: do not blanket-pin those packages; 6.x `semver` stays on patched 6.3.2. |
| Auth / OTP / sessions / CAPTCHA / RLS | PARTIAL | OTP-only Admin, `__Host-` cookies, Turnstile, RLS-on / grants-revoked pattern are in source. Production Auth Site URL is `https://admin.profilerelaunch.com` as of 29 December 2026 (G-B3). Redirect URLs remain empty. |
| API / webhooks / payments / uploads / secrets | PASS with residuals | Stripe signature + livemode checks, evidence scan-boundary in application code, static AWS keys fail closed. Source Production evidence template now scan-gates application-role GetObject; hosted Production IAM is still ungated until a separately approved change set. |
| CI/CD / IaC | PASS with residuals | Workflows are `contents: read` (backup/restore add `id-token: write`). Job-level escalation is rejected. checkout `persist-credentials` is `false`. `pull_request_target` is absent. Dependabot, production `npm audit --omit=dev --audit-level=high`, full-tree `npm audit --audit-level=high`, limited first-party SAST rules, maintained Semgrep (pinned wheel, fail-closed high/critical and JSON scanner errors), and Gitleaks (tree + history, redacted) run in CI. Residual: GitHub Code Scanning / CodeQL is not enabled. |
| AWS residuals / advisors / DR | PARTIAL | Gate A AWS isolation is PASS with residuals (triaged below). Production advisors 0 errors / 0 warnings. Step 22B isolated logical restore and archive-bound ACL review executed (issue #672); evidence-byte recovery, full-service RTO and hosted Production G-B15 remain outstanding. Overlay `20261230120000` is applied once to canonical DEV. Never replay it. Production leftovers remain until an authorised apply. |
| Recurring checks | PASS with residuals | Isolation, RLS, limited first-party SAST rules, limited credential-shape scanning, maintained Semgrep (G-B-18), Gitleaks (committed tree and history, secret values never printed), production `npm audit --omit=dev --audit-level=high`, full-tree `npm audit --audit-level=high` (dev/build included), Dependabot, and workflow **and job** permission checks run in CI. Limited first-party rules are not comprehensive SAST. Semgrep is not CodeQL or GitHub code scanning. Gitleaks is not GitHub Secret Protection. None of these is Gate B sign-off. |

## Method

- Source and lockfile inspection on `develop` at the Gate B branch point.
- `npm audit` (production-only and full) on this environment’s Node 24.22.1 /
  npm 11.19.1.
- Read-only reuse of Gate A hosted observations (operator CloudShell +
  independent dashboards, 28 December 2026). No live STS, object Get/Put,
  charges, mail or calls.
- Existing unit/database tests for OTP, webhooks, cookies, isolation and
  RLS were treated as evidence of intended controls, not as a passed gate.

## Version inventory

| Component | Deployed / pinned | Notes | Action |
| --- | --- | --- | --- |
| Node.js | 24.22.1 locally; GitHub Actions `node-version: "24"` | Even-numbered line; LTS as of October 2025. Do not jump to an odd Current major for this release. | Keep 24.x. Record Vercel’s actual function runtime at cutover. |
| npm | 11.19.1 (lockfile v3) | CI uses `npm ci`. | Keep. |
| Next.js | 16.4.6 | Latest 16.x at audit time 16.5.3. No security advisory reviewed that forces 16.5 in this batch. | Stay on 16.x; take a patch only if an advisory lands. |
| React / react-dom | 19.3.1 | Matches latest 19.3.1 at audit time. | Keep. |
| TypeScript | 6.0.3 | Dev/build only. | Keep. |
| stripe | 22.6.2 | Server SDK. | Keep unless Stripe publishes a security pin. |
| @supabase/supabase-js | 2.118.0 | | Keep. |
| Postgres (canonical DEV) | 17.12.0.002 (Gate A) | Production version not re-queried in this batch. | Confirm Production Postgres minor at cutover. |
| Vercel | Hosted Next runtimes | Not a container image in this repo. | Confirm Node 24 on all four Production projects at cutover. |
| AWS / Asterisk | Out of this lockfile | Telephony hosts were not in Gate A. | Retell/Asterisk remain BLOCKED for isolation and Gate B. |

Justified exception: do not take Next 16.4.6 → 16.5.3 or Vite 7 → 8 as part of
this batch. Prefer stable supported lines over drive-by majors.

## Findings register

Severity: **Critical** / **High** / **Medium** / **Low**. Status is proposed
in this PR unless marked external.

### G-B1 — Production transitive `cross-spawn` (Windows command injection)

- **Severity:** Critical (advisory) / **operational High→Low** on Linux
  Vercel/GitHub runners.
- **Evidence:** `npm audit --omit=dev`. Path: `@vercel/oidc` → `@vercel/cli-exec`
  → `execa` → `cross-spawn@7.0.6`. Advisory range `7.0.0 – 7.1.0`.
- **Impact:** Windows batch spawn injection. Production surfaces here are
  Linux.
- **Remediation:** Version-scoped override `"cross-spawn@7": "7.1.2"` (patched
  7.x, not major 8). `npm why` shows only 7.x requesters: `execa@5.1.1`
  (`^7.0.3`, production via `@vercel/oidc`) and `eslint@9.39.5` (`^7.0.6`,
  dev). No 6.x or 8.x consumers. CI `npm audit --omit=dev --audit-level=high`.
- **Owner:** engineering. **Deadline:** this PR.

### G-B2 — Production transitive `semver` ReDoS

- **Severity:** Medium.
- **Evidence:** `npm audit --omit=dev`. Path: `next` → `sharp` → `semver@7.8.5`
  (advisory through 7.8.5).
- **Remediation:** Version-scoped override `"semver@7": "7.8.6"`. Do **not**
  blanket-pin `"semver"` to 7.x: that replaced patched `semver@6.3.1` consumers.
- **`npm ls semver --all` / `npm why semver` (after `npm ci`, Node 24 /
  npm 11):**
  - 7.x (pinned 7.8.6): `sharp@0.35.5` (`^7.8.5`, production via `next`);
    `@typescript-eslint/typescript-estree@8.72.1` (`^7.7.3`, dev);
    `is-bun-module@2.0.0` (`^7.7.1`, dev).
  - 6.x (resolved 6.3.2, the current patched 6.x line for `^6.3.1`):
    `@babel/core`, `@babel/helper-compilation-targets`,
    `eslint-plugin-import`, `eslint-plugin-react`, `node-exports-info`
    (all dev).
- **Audit (this environment, after scoped pins):** production
  `npm audit --omit=dev --audit-level=high` — 0 vulnerabilities, exit 0.
  Full `npm audit` — 0 vulnerabilities after version-scoped toolchain pins
  (G-B9 / G-B-15).
- **Owner:** engineering. **Deadline:** this PR.

### G-B3 — Production Auth Site URL was `http://localhost:3000`

- **Severity:** High (pre-cutover configuration gap). **Hosted-fixed**
  29 December 2026: Site URL is `https://admin.profilerelaunch.com`.
  Redirect URLs remain empty. Gate B is still not complete.
- **Evidence:** Independent Gate A observation on
  `ProfileRelaunch-prod` (`cxwwekdzkkjjbiyofrov`) on 28 December 2026:
  Site URL `http://localhost:3000`, Redirect URLs empty. Issue #672
  follow-up on 29 December 2026: Site URL saved and verified as
  `https://admin.profilerelaunch.com`. Redirect URLs still empty.
- **Source-confirmed OTP:** Admin `apps/admin/app/auth/[action]/route.ts`
  and Customer portal `signInWithOtp` both send an 8-digit email OTP with
  `{ shouldCreateUser: false }` and **no** `emailRedirectTo`. Verify is
  `verifyOtp({ type: "email" })`. First-party code has no Auth redirect
  callback route. OTP completion is not shown from source to depend on
  Redirect URLs.
- **Impact:** Localhost Site URL on the Production project is still a
  hosted hygiene / redirect-confusion residual (Auth email templates and
  any future magic-link or redirect flow would inherit it). It is **not**
  asserted here as an intrinsic OTP blocker.
- **Proposed hosted change (do not apply in this batch):**
  - Site URL: `https://admin.profilerelaunch.com` (Production Admin origin
    already used as the Auth request origin in source).
  - Redirect URLs: leave empty until a first-party callback is added and
    reviewed. Do not add `/**` wildcards, Customer origins, `localhost`,
    or Preview `*.vercel.app` to Production Auth without a source-confirmed
    callback.
  - DEV Auth stays on `zxrpyhqjlkkyjphctiam`.
- **Owner:** operator / independent reviewer. **Deadline:** before first
  Production Admin sign-in (`email.auth-otp`).

### G-B4 — Stripe live onboarding deferred

- **Severity:** High as a **release blocker**, not as an active live-mode
  leak.
- **Evidence:** Sandbox `acct_1UGQgBBq7gpSHBmB` test endpoint on
  `dev-hooks.profilerelaunch.com`. Live `acct_1UGQfzBfWVcp5azv` is Activate
  Payments onboarding. Production webhook route is 503 disabled. Owner
  deferred live credentials.
- **Remediation:** Keep `STRIPE_LIVE_ACTIVATION` absent. Complete live
  onboarding only in a separately approved production-preparation change.
- **Owner:** owner. **Deadline:** final production preparation.

### G-B5 — Production evidence IAM GetObject is not scan-gated

- **Severity:** Medium (defense in depth). Application scan-boundary is
  READY in source.
- **Evidence:** Gate A CloudShell (dated hosted observation): DEV Admin IAM
  and bucket policy require
  `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`. Hosted Production roles
  allow `GetObject` on `cases/*` with no tag condition. Source review is
  not a new live IAM observation.
- **Source 2 January 2027:** `infra/aws/prod-evidence.yaml` now splits
  `GetObjectTagging` from `GetObject`, allows byte reads only when
  `s3:ExistingObjectTag/GuardDutyMalwareScanStatus = NO_THREATS_FOUND`,
  and adds application-role bucket denies for missing and non-clean tags
  plus GuardDuty tag spoofing. GuardDuty scanner, HTTPS deny, OIDC trust
  and upload `PutObject` stay. This is not hosted PASS.
- **Remediation:** Separately approved CloudFormation change set after
  read-only IAM policy simulation before and after. Do not apply hosted
  IAM from the source PR. Application still refuses review until a clean
  scan is recorded.
- **Owner:** engineering / AWS operator. **Deadline:** before evidence is
  accepted on Production, or accept as residual with owner sign-off.

### G-B6 — DEV evidence versioning unset

- **Severity:** Low (DEV durability, not a cross-environment leak).
- **Remediation:** Enable versioning on `profilerelaunch-evidence-dev-01` in
  a later hosted change. Not this PR.

### G-B7 — CORS `AllowedHeaders: *`

- **Severity:** Low. Hosted-confirmed on both evidence buckets. Production
  origins are exact hosts.
- **Remediation:** Optionally tighten to `Content-Type`, `Authorization` and
  upload headers actually used. Residual until then.

### G-B8 — DEV GuardDuty has no object-prefix filter; DEV Customer GetObject is ungated

- **Severity:** Low / Medium. Whole-bucket DEV scan is broader, not a leak.
  DEV Customer IAM can `GetObject` without a clean tag (bucket deny is Admin
  only).
- **Remediation:** Record; align Customer DEV with Admin scan-gate if DEV
  customer downloads are enabled. Production Customer matches the template.

### G-B9 — Dev/build audit findings (Vite RCE, parse5, minimatch, typescript-eslint)

- **Severity:** Previously critical/high/moderate on the full tree; **not in
  the production `npm audit --omit=dev` tree**. Patched in source.
- **Evidence:** Version-scoped overrides `vite@8=8.3.8`, `js-yaml@4=4.3.3`,
  `parse5@8=8.1.1`, `typescript-eslint@8` and `@typescript-eslint/*@8=8.73.0`,
  `minimatch@11=11.0.31`. Full `npm audit` and production `--omit=dev` are
  both 0. `minimatch@3` (eslint) is unchanged.
- **Impact:** Toolchain only. CI and Vercel production builds do not serve
  a Vite dev server.
- **Remediation:** Applied. Residual: do not expose `vitest`/`vite` to the
  network; do not blanket-pin `vite` or `minimatch`. CI runs both
  `npm audit --omit=dev --audit-level=high` and full-tree
  `npm audit --audit-level=high`.

### G-B10 — Production Security Advisor informational RLS-without-policy

- **Severity:** Low / informational (142 suggestions, 0 errors, 0 warnings).
- **Evidence:** Independent observation. Initial visible category: RLS
  enabled with no policy on `admin_private` tables.
- **Impact:** Intended pattern in this codebase: RLS on, grants revoked,
  `SECURITY DEFINER` RPCs executable by `service_role` only. A missing
  policy with no grants is fail-closed for `anon`/`authenticated`.
- **Remediation:** Gate B review of the full 142 rows at cutover. Do **not**
  add client-facing policies automatically.

### G-B11 — No Dependabot / no production audit job (before this PR)

- **Severity:** Medium (process).
- **Remediation:** `.github/dependabot.yml` (weekly npm + Actions),
  production `npm audit --omit=dev --audit-level=high`, and full-tree
  `npm audit --audit-level=high` run on the verify job.

### G-B12 — Retell / telephony and Production credential ownership unverified

- **Severity:** High as an open Gate A/B item, not a demonstrated leak.
- **Remediation:** Independent observation of workspaces, numbers, signing
  keys, and Production service-role **ownership** (not values). No live
  calls. 29 December: Production workspace `org_ac0HdsWQidq2UTNC` exists
  empty and unbound; DEV workspace `org_uHC8IrjtrZ0Xk4Dl` unchanged.

### G-B13 — Step 22B isolated restore executed; evidence bytes and RTO outstanding

- **Severity:** Medium for launch RPO/RTO proof, not an active vuln.
- **Evidence:** Issue #672 (30 Dec 2026). Isolated restore of
  `20261230T183912Z` to `mwslcylayvqjiwdldwos` SUCCESS in 41s, RPO 524s.
  Combined validate PASS for automatic checks, private invoker digest
  `177e7b3dde0d79a26d3d7382c59ff6cd`, and archive-bound default ACL fidelity
  (`review_mode=verified_archive`). Inventory `PASS_REFERENCE_ONLY`; evidence
  bytes `NOT_VERIFIED`; full-service RTO `NOT_VERIFIED`.
  `supabase.recovery-rehearsal` is ACTION_REQUIRED. Backups exist
  (three-hour AWS-native path, seven-day retention, separate backup bucket
  observed in Gate A).
- **Remediation:** Do not restore again. Do not claim recovered-state PASS
  or core-service RTO from the 41-second database duration. Cleanup needs
  separate owner approval. Historical inactive
  `mguynvowyhupycznwbyd` is not an approved target. Not this PR.

### G-B14 — DEV Auth leaked-password protection disabled

- **Severity:** Low. Admin is OTP-only; passwords are not a login path.
- **Evidence:** Gate A DEV advisor. Production leaked-password protection
  was previously recorded enabled (2026-10-05).
- **Remediation:** Enable on canonical DEV when convenient. Not a Production
  stop.

### G-B-09 follow-up — leftover sequence and private-function ACLs (1 Jan 2027)

- **Severity:** Defence-in-depth. Excess DB privilege on four postgres-owned
  public sequences, leftover postgres sequence UPDATE defaults, PUBLIC EXECUTE
  on admin_private helpers that lack schema USAGE, and six public SECURITY
  DEFINER functions with pinned but non-empty search_path. Not evidence of REST
  exposure, payment-record access, exploitation or a Production issue.
- **Evidence:** Read-only catalog on canonical DEV
  `profilerelaunch-clean-dev`. Sequences:
  `guard_check_obligation_events_id_seq`, `payment_ledger_id_seq`,
  `provider_connection_events_id_seq` (USAGE/SELECT/UPDATE for anon and
  authenticated) and `paid_service_agreement_events_id_seq` (UPDATE only).
  postgres public sequence default ACL still granted UPDATE to anon,
  authenticated and service_role. supabase_admin public sequence default ACL
  still grants USAGE/SELECT/UPDATE to those roles. 171 of 864 admin_private
  functions retained PUBLIC EXECUTE (5 SECURITY DEFINER trigger helpers);
  anon/authenticated/service_role lack admin_private USAGE.
- **Remediation (source overlay, applied on DEV):** Additive overlay
  `20270101180000_sequence_function_privilege_hardening_v1.sql` revokes
  leftover anon/authenticated sequence privileges, postgres sequence
  USAGE/SELECT/UPDATE defaults (including the UPDATE gap left by
  `20261004223358`), and unnecessary admin_private PUBLIC EXECUTE, and pins
  the reviewed non-empty search_paths to empty with
  `extensions.gen_random_bytes` fully qualified. Existing service_role object
  grants and postgres owner rights are preserved. Sequences are not reset.
  The overlay is `appliedToDev: true` after the independently verified 1 Jan
  2027 DEV apply. Never replay it. Do **not** apply it to Production.
- **Managed residuals not changed:** `supabase_admin` default privileges on
  schemas `public`, `graphql`, `graphql_public`, `cron`, `extensions` and
  `realtime`, including public sequence USAGE/SELECT/UPDATE and function
  EXECUTE for anon/authenticated/service_role. Auth, storage and other
  Supabase-managed roles/schemas are unchanged. Per-function public RPC scope
  and provider inhibition remain `REVIEW_REQUIRED`.
- **Hosted status:** Applied once on canonical DEV. Connector recorded
  `20270101174016` and aligned that ledger row to canonical `20270101180000`
  without SQL replay. Hosted ledger 204 = 203 applied canonical + DEV-only
  `20261223232003`. Production unchanged. Gate counts unchanged. G-B-09 remains
  ACTION_REQUIRED for remaining RPC scope and provider-inhibition review.
  Evidence: https://github.com/NabarunDas/reputedefend-web/issues/672#issuecomment-8287017639.
- **Owner:** engineering.

### G-B15 — Production public-table leftovers (TRUNCATE / REFERENCES / TRIGGER / MAINTAIN)

- **Severity:** Outstanding Production residual. Do **not** assume Medium from
  the default-ACL snapshot. Default leftovers and existing-table effective
  privileges are separate questions.
- **Evidence:** Independent 30 December 2026 `pg_default_acl` snapshot used as
  `scripts/recovery/restore-acl-default-baseline.json`. Overlay
  `20261004223358_data_api_default_privileges_hardening_v1` revoked
  SELECT/INSERT/UPDATE/DELETE (tables), EXECUTE (functions) and USAGE/SELECT
  (sequences) from `anon` / `authenticated` / `service_role`. It did **not**
  revoke table `TRUNCATE`, `REFERENCES`, `TRIGGER` or `MAINTAIN`. Those four
  privileges remain on the live postgres/public table default ACL for the
  three Data API roles (12 leftover entries) and are required for archive
  replay to match Production. Direct object DML (`SELECT`/`INSERT`/`UPDATE`/
  `DELETE`) for those roles remains 0. Existing-table
  `TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN` are live-scored as
  `public_table_anon_or_authenticated_non_dml` and are **not** zero-required;
  the count is reported, not treated as restore failure. Issue #672 combined
  validate recorded recovery-catalog count 0; that is **not** independent live
  Production proof. Direct PUBLIC/anon/authenticated EXECUTE counters 0 on
  30 Dec is a **narrow dated check**, not a complete RPC review, and is
  separate from this leftover finding.
- **Impact:** Future `postgres`-created public tables inherit TRUNCATE /
  REFERENCES / TRIGGER / MAINTAIN for Data API roles until a later overlay
  revokes them. TRUNCATE is table-level and is not stopped by RLS. Existing
  tables may already hold those privileges independently of the default
  snapshot. This is not a restore defect.
- **Remediation (source, this PR):** Additive overlay
  `20261230120000_public_table_privilege_hardening_v1.sql` revokes leftover
  `TRUNCATE` / `REFERENCES` / `TRIGGER` / `MAINTAIN` on postgres-owned public
  application tables and on future `FOR ROLE postgres` table defaults (schema
  `public` and global), from `PUBLIC`, `anon`, `authenticated` and
  `service_role`. Extension-managed tables are out of scope. The overlay
  fails closed if a Data API role still holds those leftovers effectively,
  including via PUBLIC or by inheriting them from another role; it does
  **not** rewrite unrelated role memberships. It does **not** revoke
  `SELECT`/`INSERT`/`UPDATE`/`DELETE`, including legitimate `service_role`
  DML. `supabase_admin` default privileges and Supabase-managed roles/schemas
  are reviewed separately and are **not** modified. The overlay is
  `appliedToDev: true` after an independently verified canonical DEV apply.
  Never replay it. Do **not** apply it to Production from this source-only
  change. Independently verified on DEV: 149 application tables retain RLS;
  effective unnecessary privileges are zero for anon, authenticated and
  service_role; legitimate service_role DML is unchanged. Historical
  `scripts/recovery/restore-acl-default-baseline.json` is pinned by SHA-256
  `36b2f67812d0cd7fc0b9f5bd99d8ce38b40c0ea56417afd15452d8840fe6951f` and is
  unchanged. Effective inherited grants, PUBLIC/global default ACLs and
  extension exclusion are covered by the PG17 and PGlite regressions;
  per-function RPC scope remains `REVIEW_REQUIRED`. Stripe/Retell/Resend
  recovery bindings, encrypted Vercel Production/generic-preview URLs,
  evidence bytes and RTO remain separate REVIEW_REQUIRED / NOT_VERIFIED
  items.
- **Hosted status:** Applied once on canonical DEV (`profilerelaunch-clean-dev`).
  Hosted ledger 201 entries (200 canonical + 1 DEV-only). Outstanding on
  Production until an authorised apply. Do **not** replay the overlay. Do
  **not** GRANT/REVOKE on hosted databases from this PR. Do not restore
  again to clear it.
- **Owner:** engineering.

## Authentication, sessions, CAPTCHA, tenant isolation

Source controls (keep):

- Single Admin identity; OTP-only; no password login.
- Production cookies `__Host-pr-admin` / `__Host-pr-portal` / `__Host-pr-action`:
  httpOnly, Secure, SameSite=strict, path `/`, hash stored server-side.
- Challenge, attempt and finish RPCs are throttled and bound to the Admin
  email (`apps/admin/lib/auth/database.test.ts`).
- Turnstile is wired (`lib/security/turnstile.ts`) with dummy-key refusal
  and hostname allowlists.
- Customer action secrets live in the URL fragment, hashed at rest, OTP
  still required.
- DEV operations refuse Production Supabase, evidence buckets/roles and
  live Stripe keys even when labels claim Preview.

Gaps: G-B3 (Auth URLs), Turnstile production hostname lists must be present
in Vercel at cutover (names only; values not inspected in Gate A).

## API, webhooks, payments, uploads, logging

- Stripe webhook: disabled when payments are off; 64 KiB cap; signature via
  `Stripe.webhooks.constructEvent`; livemode must match lane; unsigned or
  replayed events are tested.
- Evidence: private bucket, 10 MB cap, GuardDuty tagging, application
  refuses review until clean; static AWS keys disable storage.
- `apps/admin/lib/release/secrets.test.ts` fails CI on credential-shaped
  text in release artifacts.
- JSON-LD `dangerouslySetInnerHTML` uses `serializeJsonLd` of first-party
  schema objects, not request bodies. Plain `JSON.stringify` is rejected.

Do not log webhook signatures, OTP codes, or presigned URLs. Existing tests
assert customer UI does not echo Stripe IDs or portal cookie names.

## CI/CD and deployment permissions

| Workflow | Trigger | Permissions |
| --- | --- | --- |
| `admin-foundation.yml` | pull_request; push `main` | `contents: read` |
| DEV payment / mail workers | `workflow_dispatch` only | `contents: read` |
| Production DB backup | `workflow_dispatch` | `contents: read`, `id-token: write` |
| Production restore rehearsal | `workflow_dispatch` | `contents: read`, `id-token: write` |

Default GITHUB_TOKEN is not granted `contents: write`. Backup/restore OIDC
is appropriate. Confirm the backup role cannot write evidence buckets
(Gate A backup bucket is a distinct name).

## Prioritised remediation

1. **Source (landed):** pin `cross-spawn@7` to 7.1.2 and `semver@7` to
   7.8.6 (leave patched 6.x `semver` in place); version-scoped toolchain
   pins; production and full-tree `npm audit --audit-level=high` in CI;
   Dependabot; Semgrep; Gitleaks. Keep both gates `ACTION_REQUIRED`.
2. **Before Production Admin sign-in:** apply the Auth URL allowlist on
   `cxwwekdzkkjjbiyofrov` (G-B3). Confirm Turnstile hostnames.
3. **Before live payments:** Stripe live onboarding + Production webhook on
   `admin.profilerelaunch.com` (G-B4). Do not attach live endpoints to
   Preview or `dev-hooks`.
4. **Before Production evidence acceptance:** apply the source G-B5 IAM
   scan-gate with a separately approved change set, or accept the hosted
   application-layer residual in writing. Do not apply AWS from the
   source PR.
5. **Before launch RTO claim:** evidence-byte recovery and full-service RTO
   (G-B13). Isolated logical restore is recorded; do not restore again.
6. **Before telephony activation:** Retell segregation (G-B12).
7. **Outstanding Production security:** G-B15 leftover
   TRUNCATE/REFERENCES/TRIGGER/MAINTAIN. Overlay `20261230120000` is
   applied once to canonical DEV. Never replay it. Hosted Production is
   unchanged. Historical backup ACL evidence is unchanged. Not an
   authorised Production apply.
8. **Later / residual:** DEV versioning, CORS headers, DEV Customer
   scan-gate, DEV leaked-password advisor, Vite/jsdom toolchain.

Do not mark Gate B passed from this PR. Independent review must confirm
hosted Auth URLs, Stripe live (when authorised), Retell, Vercel Node
runtime, and the remaining advisor rows.
