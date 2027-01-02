# Production readiness gates (issue #672)

Source-only remaining-items register after PR #696. Machine-readable copy:
`apps/admin/lib/release/gate-register.ts`.

This document does **not** authorise hosted SQL, Production migrations,
provider activation, live-infrastructure changes, a merge to `main`, or
issue #697 marketing work. Do not repeat the completed database restore.

Code inspection does **not** pass Gate A, Gate B or Gate C. The three
readiness rows `isolation.infra-verification`, `security.source-runtime-audit`
and `ux.journey-audit` stay `ACTION_REQUIRED`.

Verdicts: **PASS** (recorded complete for that sub-item),
**ACTION_REQUIRED** (still needed for sign-off), **BLOCKED** (owner or
hosted decision before that live capability).

## Gate A — environment isolation

| ID | Title | Status | Class | Evidence |
| --- | --- | --- | --- | --- |
| `G-A-01` | Source isolation matrix and fail-closed workers | PASS | source | `lib/isolation/resources.ts`, `docs/admin/environment-resource-matrix.md`, DEV worker and payment-lane refusals. Isolation tests in CI. |
| `G-A-02` | Hosted isolation observation including encrypted Production bindings | ACTION_REQUIRED | hosted | `docs/admin/environment-isolation-verification.md`. Develop Preview `SUPABASE_URL` is canonical DEV. Encrypted Production/generic-preview Vercel bindings are not independently verified. Negative cross-environment access tests that do not mutate Production remain outstanding. |
| `G-A-03` | Resend key-to-environment identity | ACTION_REQUIRED | hosted | `CREDENTIAL_SCOPE_FINDINGS` `resend-shared-name`. Source cannot observe distinct Preview vs Production values. Independent 1 January 2027 read-only preflight named 6 Resend keys (no values), `profilerelaunch.com` eu-west-1, receiving disabled, tracking off, one DEV webhook at `dev-hooks.profilerelaunch.com` (query omitted). G-A-03 remains ACTION_REQUIRED. |

## Gate B — source, dependency, runtime and infrastructure security

| ID | Title | Status | Class | Evidence |
| --- | --- | --- | --- | --- |
| `G-B-01` | Production dependency audit | PASS | source | `npm audit --omit=dev --audit-level=high` is 0 vulnerabilities after scoped pins `cross-spawn@7=7.1.2` and `semver@7=7.8.6`. CI runs that production audit and a full-tree `npm audit --audit-level=high`. |
| `G-B-02` | Dependabot npm and GitHub Actions | PASS | source | `.github/dependabot.yml` weekly npm + github-actions. |
| `G-B-03` | Limited first-party SAST rules | PASS | source | Limited first-party rules: `eval`, `Function`, `document.write`, innerHTML assignment, and `dangerouslySetInnerHTML` that is not `serializeJsonLd`. `JSON.stringify` in a JSON-LD HTML sink is rejected. This is **not** CodeQL, Semgrep, or comprehensive SAST. |
| `G-B-04` | Limited first-party credential-shape scan | PASS | source | Limited credential-shape walk of first-party files. Matched text is never reported. This is **not** Gitleaks or GitHub Secret Protection. |
| `G-B-05` | CI/CD workflow and job permissions | PASS | source | Workflow-level and job-level permissions are validated. `contents` is `read` at workflow level. Job-level `write-all`, `read-all`, `contents: write`, extra keys, and unauthorized `id-token: write` are rejected. `id-token` write is only on `prod-db-backup.yml` and `prod-db-restore-rehearsal.yml`. `pull_request_target` is absent. checkout `persist-credentials` is `false`. |
| `G-B-06` | G-B15 overlay applied on canonical DEV | PASS | source | `20261230120000_public_table_privilege_hardening_v1.sql` applied once to `profilerelaunch-clean-dev`. Dated hosted-201 privilege-overlay checkpoint at that G-B15 apply. Current canonical DEV ledger is hosted 208 (207 applied + DEV-only `20261223232003`). `pendingMigrations()` is empty. Hosted 208 / 207 applied. Never replay `20270102160000`. Do not apply it to Production. Never replay `20270102140000`. Do not apply it to Production. 149 application tables retain RLS. Effective leftovers 0 for Data API roles. Never replay. This PASS is the dated overlay checkpoint, not a claim that the current hosted ledger is still 201. |
| `G-B-07` | Isolated logical restore and archive-bound ACL fidelity | PASS | hosted | Issue #672 30 Dec 2026: restore of `20261230T183912Z` SUCCESS in 41s, RPO 524s. Combined validate PASS for automatic checks, private invoker digest `177e7b3dde0d79a26d3d7382c59ff6cd`, archive-bound default ACL. Do not restore again. |
| `G-B-08` | G-B15 leftovers on hosted Production | ACTION_REQUIRED | hosted | Overlay is source-applied on DEV only. Production public-table `TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN` leftovers remain until an authorised apply. Historical `restore-acl-default-baseline.json` is unchanged. |
| `G-B-09` | Non-admin RPC and provider-inhibition review | ACTION_REQUIRED | hosted | Direct PUBLIC/anon/authenticated EXECUTE 0 on 30 Dec is a narrow dated check. Independently verified 1 Jan 2027 overlay apply of `20270101180000` on canonical DEV: low-privilege sequence access 4 -> 0; leftover postgres sequence defaults 2 -> 0; private PUBLIC EXECUTE 171 -> 0; nonempty SECURITY DEFINER search_paths 7 -> 0. All 10 explicit private service_role EXECUTE grants remain. `supabase_admin` public sequence/function defaults are unchanged (managed). Never replay. Do not apply to Production. Per-function RPC scope remains `REVIEW_REQUIRED`. Stripe/Retell/Resend recovery bindings remain `REVIEW_REQUIRED`. |
| `G-B-10` | Production Auth Redirect URLs and Turnstile hostnames | ACTION_REQUIRED | hosted | G-B3 Site URL is `https://admin.profilerelaunch.com`. Redirect URLs remain empty. Turnstile production hostnames must be present in Vercel at cutover (names only). |
| `G-B-11` | Production evidence IAM GetObject scan-gate (G-B5) | ACTION_REQUIRED | hosted | Application scan-boundary is READY in source. Source `infra/aws/prod-evidence.yaml` now splits `GetObjectTagging` from `GetObject` and denies `ProfileRelaunchProdAdminEvidence` and `ProfileRelaunchProdCustomerEvidence` byte reads on `cases/*` unless `GuardDutyMalwareScanStatus=NO_THREATS_FOUND`, including missing and GuardDuty failure tags. Hosted Production IAM is still the ungated CloudShell observation. DEV Admin hosted IAM already scan-gates `GetObject`. This is not hosted PASS. |
| `G-B-12` | Evidence-byte recovery and full-service RTO (G-B13) | ACTION_REQUIRED | hosted | Inventory `PASS_REFERENCE_ONLY`. `evidence_bytes_read` false. full-service RTO `NOT_VERIFIED`. Isolated DB restore is not core-service RTO. |
| `G-B-13` | Recovery project cleanup | ACTION_REQUIRED | owner | Replacement recovery `mwslcylayvqjiwdldwos` retained until separately approved cleanup. Not listed by DEV MCP. |
| `G-B-14` | Independent Gate B sign-off | ACTION_REQUIRED | owner | Issue #672: code inspection alone does not pass the gate. `security.source-runtime-audit` stays `ACTION_REQUIRED`. Source scans in this PR are not hosted sign-off. |
| `G-B-15` | Dev/build toolchain audit residuals (G-B9) | PASS | source | Full `npm audit` is 0 after version-scoped pins `vite@8=8.3.8`, `js-yaml@4=4.3.3`, `parse5@8=8.1.1`, `typescript-eslint@8` / `@typescript-eslint/*@8=8.73.0`, `minimatch@11=11.0.31`. Production `--omit=dev` remains 0. CI runs both the production audit and full-tree `npm audit --audit-level=high`. |
| `G-B-16` | Stripe live onboarding (G-B4) | BLOCKED | owner | Live `acct_1UGQfzBfWVcp5azv` is Activate Payments onboarding. Production webhook route is 503 disabled. `STRIPE_LIVE_ACTIVATION` absent. |
| `G-B-17` | Retell / telephony activation (G-B12) | BLOCKED | owner | Production workspace `org_ac0HdsWQidq2UTNC` exists empty and unbound. DEV workspace `org_uHC8IrjtrZ0Xk4Dl` unchanged. No live calls. |
| `G-B-18` | Comprehensive SAST product | PASS | source | Maintained Semgrep 1.190.0 (pinned wheel SHA-256) scans first-party JS/TS/React/Next and security-audit packs. Missing/invalid reports, JSON scanner errors even when exit status is 0, invalid severity, and ERROR/HIGH/CRITICAL findings fail closed. Confirmed GCM `authTagLength` is set. Localhost smoke HTTP fetches are individually ignored. Remaining WARNING findings are documented residuals. Not CodeQL / GitHub code scanning. |
| `G-B-19` | Gitleaks committed-tree and history scan | PASS | source | Maintained Gitleaks scans the working tree (`--no-git`) and git history. Archive SHA-256 is pinned. Missing/invalid reports, scanner errors, and findings fail closed. `--redact` is set. Reports are reduced to rule, file and line; secret values are never printed. Allowlist is verified fixtures only. |

## Gate C — UX, UI and functionality

| ID | Title | Status | Class | Evidence |
| --- | --- | --- | --- | --- |
| `G-C-01` | Source UX remediations | PASS | source | `docs/admin/gate-c-ux-audit.md` remediations after #676: fail-closed copy, CaseFlow Progress case, Transcript status, Managed Review isolated fixture. Accessibility unit tests in CI. |
| `G-C-02` | Signed-in browser acceptance walks | ACTION_REQUIRED | hosted | `gate-c-ux-audit.md` Independent review still required. Unit tests are not a signed-in walk. Independently verified DEV apply of `20261231230000` is recorded (`appliedToDev` true; hosted ledger 203 = 202 applied + DEV-only `20261223232003`; pending empty). Later the same day, independently verified DEV apply of `20270101180000` is recorded (`appliedToDev` true; hosted ledger 204 = 203 applied + DEV-only `20261223232003`; pending empty). Never replay `20270101180000`. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of `20270101200000` is recorded (`appliedToDev` true; hosted ledger 205 = 204 applied + DEV-only `20261223232003`; pending empty). Never replay `20270101200000`. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of `20270102120000` is recorded (`appliedToDev` true; hosted ledger 206 = 205 applied + DEV-only `20261223232003`; pending empty). Never replay `20270102120000`. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of `20270102140000` is recorded (`appliedToDev` true; hosted ledger 207 = 206 applied + DEV-only `20261223232003`; pending empty). Never replay `20270102140000`. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of `20270102160000` is recorded (`appliedToDev` true; hosted ledger 208 = 207 applied + DEV-only `20261223232003`; pending empty). Never replay `20270102160000`. Do not apply it to Production. Historical enquiry review on the ABC Plumbing DEV fixture is PASS (2027-01-01), not entire G-C-02. 1 January 2027 pending UX copy consolidation is source-only, including unavailable≠draft, request-only cancellation, and unauthorised additional minutes without inferring plan exclusion from a missing rate. Later the same day, hosted desktop keyboard walk on Willowbrook `VC-26-F6HQ9S` recorded skip-to-content and product-switch PASS and an account-menu focus defect; submitted questionnaire was locked read-only. Source follow-up for account-menu keyboard and submitted locked copy is in `gate-c-ux-audit.md`; draft/save/restore/expiry, live active/overage, and remaining hosted UX walks stay open. Independent 1 January 2027 Hawthorn Electrical sandbox payment plus questionnaire draft (`VC-27-J6X4VW` / `TY-27-M94RBB`, Stripe sandbox `acct_1UGQgBBq7gpSHBmB` livemode=false GBP 4900, billing ACTIVE financial only, questionnaire DRAFT v3) is recorded in `gate-c-ux-audit.md`. Hosted Hawthorn draft restore/conflict (comment `8283511766`) is genuine hosted save/restore, not a hosted 401/network/device walk and not entire G-C-02. Follow-up local injected 401/offline/delayed persist and synthetic 320/390/768/1024/1440 + CSS 200% + reduced-motion recheck are recorded in `gate-c-ux-audit.md`. Hosted true 401, network, device and AT remain outstanding. Remaining signed-in walks still outstanding. Source-only 2 January 2027 questionnaire expiry uses the last-saved-only fallback: a genuine questionnaire 401 fail-closes to /login?ended=security with no in-memory resume, popup retry, or unsaved-draft promise. Previously saved answers remain on the server. Unsaved edits are not kept. This is not a hosted PASS. |
| `G-C-03` | Assistive-technology and device pass | ACTION_REQUIRED | hosted | Automated a11y exists. VoiceOver/NVDA unrun. Hosted desktop keyboard walk 1 January 2027 recorded skip-to-content and product-switch PASS and an account-menu focus defect (source follow-up in `gate-c-ux-audit.md`). Local CSS 200%/reduced-motion recheck is synthetic, not a hosted device or screen-reader pass. Device/200% zoom and real screen reader remain unverified. Signed-in device pass outstanding. Telloya receipt PDFs remain untagged (accessibility residual; no new tagging dependency). |
| `G-C-04` | Independent Gate C sign-off | ACTION_REQUIRED | owner | `ux.journey-audit` stays `ACTION_REQUIRED`. Code inspection is not Gate C sign-off. |
| `G-C-05` | Public enquiry enablement (G-C-T1) | BLOCKED | owner | `TELLOYA_ENQUIRY_ENABLED` is not true. API returns 503. Page tells visitors to email. Intentional. |
| `G-C-06` | Legal publication / `TELLOYA_LAUNCHED` (G-C-T2) | BLOCKED | owner | `isSitePublic` requires production + `TELLOYA_LAUNCHED` + legal-ready text. Site stays `noindex`. |

## Tasks that need hosted access or owner decisions

Do not execute these from this repository change:

- Encrypted Production/generic-preview Vercel binding observation (G-A-02).
- Resend Production vs Preview secret presence, names only (G-A-03).
- Authorised Production apply of G-B15 (G-B-08). Not a restore.
- Non-admin RPC / provider-inhibition review (G-B-09).
- Auth Redirect URLs and Turnstile hostnames at cutover (G-B-10).
- Production evidence IAM scan-gate hosted apply or written residual acceptance (G-B-11). Source template is ready. Do not apply AWS from the source PR.
- Evidence-byte recovery and full-service RTO (G-B-12). Do not restore again.
- Recovery-project cleanup (G-B-13).
- Independent Gate B and Gate C sign-off (G-B-14, G-C-04).
- Stripe live onboarding (G-B-16).
- Retell / telephony activation (G-B-17).
- Public enquiry enablement (G-C-05).
- Legal publication (G-C-06).
- Signed-in browser and AT/device passes (G-C-02, G-C-03).

Do not start issue #697 marketing changes from this register.

Limited first-party SAST (G-B-03) and the credential-shape walk (G-B-04) are not
comprehensive SAST or secret scanning. Semgrep (G-B-18) is the maintained SAST
product in CI; it is still not CodeQL, GitHub code scanning, or Gate B sign-off.
Gitleaks (G-B-19) covers committed files and history; it is still not GitHub
Secret Protection or Gate B sign-off.

Remaining Semgrep WARNING residuals (not ERROR/HIGH/CRITICAL): script-tag
unknown-value matches in test fixtures (`receive.test.ts`, `messages-view.test.tsx`,
`telloya-test-notice.test.ts`); dynamic `urllib` in Asterisk routing helpers
(`telloya_routing/client.py`, `register_retell.py`). Those helpers are not the
production web runtime.

## Counts

12 PASS, 12 ACTION_REQUIRED, 4 BLOCKED. Overall Gate A/B/C remain unpassed.
