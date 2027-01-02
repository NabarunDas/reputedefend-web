/**
 * Remaining Gate A / B / C register for issue #672.
 *
 * Status is PASS, BLOCKED or ACTION_REQUIRED. Code inspection never closes
 * a hosted or owner item. This module does not authorise Production SQL,
 * provider activation, or a merge to main.
 */

export type GateId = "A" | "B" | "C"
export type GateVerdict = "PASS" | "BLOCKED" | "ACTION_REQUIRED"
export type GateEvidenceClass = "source" | "hosted" | "owner"

export type GateRegisterItem = {
  id: string
  gate: GateId
  title: string
  status: GateVerdict
  evidenceClass: GateEvidenceClass
  evidence: string
  nextAction: string
}

export const GATE_REGISTER: readonly GateRegisterItem[] = [
  {
    id: "G-A-01",
    gate: "A",
    title: "Source isolation matrix and fail-closed workers",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "lib/isolation/resources.ts, docs/admin/environment-resource-matrix.md, DEV worker and payment-lane refusals. Isolation tests in CI.",
    nextAction: "Keep source fail-closed. Do not treat this as hosted Gate A sign-off.",
  },
  {
    id: "G-A-02",
    gate: "A",
    title: "Hosted isolation observation including encrypted Production bindings",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "docs/admin/environment-isolation-verification.md. Develop Preview SUPABASE_URL is canonical DEV. Encrypted Production/generic-preview Vercel bindings are not independently verified. Negative cross-environment access tests that do not mutate Production remain outstanding.",
    nextAction: "Independent reviewer observes Vercel/Supabase/AWS/Stripe/Resend/Retell names only. No secret output.",
  },
  {
    id: "G-A-03",
    gate: "A",
    title: "Resend key-to-environment identity",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence: "CREDENTIAL_SCOPE_FINDINGS resend-shared-name. Source cannot observe distinct Preview vs Production values. Independent 1 January 2027 read-only preflight named 6 Resend keys (no values), profilerelaunch.com eu-west-1, receiving disabled, tracking off, one DEV webhook at dev-hooks.profilerelaunch.com (query omitted). G-A-03 remains ACTION_REQUIRED.",
    nextAction: "Confirm Production Resend secrets are absent from develop Preview.",
  },
  {
    id: "G-B-01",
    gate: "B",
    title: "Production dependency audit",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "npm audit --omit=dev --audit-level=high is 0 vulnerabilities after scoped pins cross-spawn@7=7.1.2 and semver@7=7.8.6. CI runs that production audit and a full-tree npm audit --audit-level=high covering dev/build.",
    nextAction: "Keep the production audit in CI. Do not blanket-pin semver or cross-spawn.",
  },
  {
    id: "G-B-02",
    gate: "B",
    title: "Dependabot npm and GitHub Actions",
    status: "PASS",
    evidenceClass: "source",
    evidence: ".github/dependabot.yml weekly npm + github-actions.",
    nextAction: "Review Dependabot PRs. Do not auto-merge majors.",
  },
  {
    id: "G-B-03",
    gate: "B",
    title: "Limited first-party SAST rules",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "Limited first-party rules in apps/admin/lib/release/source-security.ts: eval, Function, document.write, innerHTML assignment, and dangerouslySetInnerHTML that is not serializeJsonLd. JSON.stringify in a JSON-LD HTML sink is rejected. This is not CodeQL, Semgrep, or any comprehensive SAST product.",
    nextAction: "Keep the rules limited. Comprehensive SAST remains G-B-18. This is not Gate B sign-off.",
  },
  {
    id: "G-B-04",
    gate: "B",
    title: "Limited first-party credential-shape scan",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "scanRepositorySecrets() is a limited credential-shape walk of first-party files. Matched text is never reported. This is not Gitleaks, GitHub Secret Protection, or comprehensive secret scanning.",
    nextAction: "Keep test fixtures out of the production tree. History and committed-tree coverage is G-B-19 Gitleaks.",
  },
  {
    id: "G-B-05",
    gate: "B",
    title: "CI/CD workflow and job permissions",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "Workflow-level and job-level permissions are validated. contents is read at workflow level. Job-level write-all, read-all, contents: write, extra keys, and unauthorized id-token: write are rejected. id-token write is only on prod-db-backup.yml and prod-db-restore-rehearsal.yml. pull_request_target is absent. checkout persist-credentials is false.",
    nextAction: "Do not add contents: write, write-all, or pull_request_target. Confirm the backup role cannot write evidence buckets (hosted).",
  },
  {
    id: "G-B-06",
    gate: "B",
    title: "G-B15 overlay applied on canonical DEV",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "20261230120000_public_table_privilege_hardening_v1.sql applied once to profilerelaunch-clean-dev. Dated hosted-201 privilege-overlay checkpoint at that G-B15 apply. Current canonical DEV ledger is hosted 208 (207 applied + DEV-only 20261223232003). pendingMigrations() is empty. Hosted 208 / 207 applied. Never replay 20270102160000. Do not apply it to Production. Never replay 20270102140000. Do not apply it to Production. 149 application tables retain RLS. Effective leftovers 0 for Data API roles. Never replay. This PASS is the dated overlay checkpoint, not a claim that the current hosted ledger is still 201.",
    nextAction: "Do not replay. Do not apply to Production from this register.",
  },
  {
    id: "G-B-07",
    gate: "B",
    title: "Isolated logical restore and archive-bound ACL fidelity",
    status: "PASS",
    evidenceClass: "hosted",
    evidence:
      "Issue #672 30 Dec 2026: restore of 20261230T183912Z SUCCESS in 41s, RPO 524s. Combined validate PASS for automatic checks, private invoker digest 177e7b3dde0d79a26d3d7382c59ff6cd, archive-bound default ACL. Do not restore again.",
    nextAction: "Do not repeat the restore. Cleanup needs separate owner approval.",
  },
  {
    id: "G-B-08",
    gate: "B",
    title: "G-B15 leftovers on hosted Production",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "Overlay is source-applied on DEV only. Production public-table TRUNCATE/REFERENCES/TRIGGER/MAINTAIN leftovers remain until an authorised apply. Historical restore-acl-default-baseline.json is unchanged.",
    nextAction: "Authorised Production apply is a separate change. Not this PR. Not a restore.",
  },
  {
    id: "G-B-09",
    gate: "B",
    title: "Non-admin RPC and provider-inhibition review",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "Direct PUBLIC/anon/authenticated EXECUTE 0 on 30 Dec is a narrow dated check. Independently verified 1 Jan 2027 overlay apply of 20270101180000 on canonical DEV (issue comment 8287017639): low-privilege sequence access 4 -> 0; leftover postgres sequence defaults 2 -> 0; private PUBLIC EXECUTE 171 -> 0; nonempty SECURITY DEFINER search_paths 7 -> 0. All 10 explicit private service_role EXECUTE grants remain. supabase_admin public sequence and function default privileges are unchanged (managed). Never replay 20270101180000. Do not apply it to Production. Per-function RPC scope remains REVIEW_REQUIRED. Stripe/Retell/Resend recovery bindings remain REVIEW_REQUIRED.",
    nextAction: "Independent non-admin RPC scope and provider-inhibition review. Do not replay 20270101180000. Do not apply it to Production.",
  },
  {
    id: "G-B-10",
    gate: "B",
    title: "Production Auth Redirect URLs and Turnstile hostnames",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "G-B3 Site URL is https://admin.profilerelaunch.com. Redirect URLs remain empty. Turnstile production hostnames must be present in Vercel at cutover (names only).",
    nextAction: "Confirm before first Production Admin sign-in. Do not add wildcard Redirect URLs.",
  },
  {
    id: "G-B-11",
    gate: "B",
    title: "Production evidence IAM GetObject scan-gate (G-B5)",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "Application scan-boundary is READY in source. Source infra/aws/prod-evidence.yaml now splits GetObjectTagging from GetObject and denies ProfileRelaunchProdAdminEvidence and ProfileRelaunchProdCustomerEvidence byte reads on cases/* unless GuardDutyMalwareScanStatus=NO_THREATS_FOUND, including missing and GuardDuty failure tags. Hosted Production IAM is still the ungated CloudShell observation. DEV Admin hosted IAM already scan-gates GetObject. This is not hosted PASS.",
    nextAction: "Run read-only IAM policy simulation before and after a separately approved CloudFormation change set. Do not apply AWS from this PR. Do not mark hosted PASS until the live policy is verified.",
  },
  {
    id: "G-B-12",
    gate: "B",
    title: "Evidence-byte recovery and full-service RTO (G-B13)",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence:
      "Inventory PASS_REFERENCE_ONLY. evidence_bytes_read false. full-service RTO NOT_VERIFIED. Isolated DB restore is not core-service RTO.",
    nextAction: "Do not restore again. Do not claim recovered-state PASS from the 41-second database duration.",
  },
  {
    id: "G-B-13",
    gate: "B",
    title: "Recovery project cleanup",
    status: "ACTION_REQUIRED",
    evidenceClass: "owner",
    evidence: "Replacement recovery mwslcylayvqjiwdldwos retained until separately approved cleanup. Not listed by DEV MCP.",
    nextAction: "Owner-approved cleanup only. Do not delete from this PR.",
  },
  {
    id: "G-B-14",
    gate: "B",
    title: "Independent Gate B sign-off",
    status: "ACTION_REQUIRED",
    evidenceClass: "owner",
    evidence:
      "Issue #672: code inspection alone does not pass the gate. security.source-runtime-audit stays ACTION_REQUIRED. Source scans in this PR are not hosted sign-off.",
    nextAction: "Independent reviewer + owner sign-off before production DB changes or live activation.",
  },
  {
    id: "G-B-15",
    gate: "B",
    title: "Dev/build toolchain audit residuals (G-B9)",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "Full npm audit is 0 after version-scoped pins: vite@8=8.3.8, js-yaml@4=4.3.3, parse5@8=8.1.1, typescript-eslint@8 and @typescript-eslint/*@8=8.73.0, minimatch@11=11.0.31. Production --omit=dev remains 0. CI runs both npm audit --omit=dev --audit-level=high and npm audit --audit-level=high on the full tree.",
    nextAction: "Keep version-scoped pins. Do not blanket-pin vite, minimatch, or typescript-eslint. Do not expose vitest/vite to the network.",
  },
  {
    id: "G-B-16",
    gate: "B",
    title: "Stripe live onboarding (G-B4)",
    status: "BLOCKED",
    evidenceClass: "owner",
    evidence:
      "Live acct_1UGQfzBfWVcp5azv is Activate Payments onboarding. Production webhook route is 503 disabled. STRIPE_LIVE_ACTIVATION absent.",
    nextAction: "Owner-approved production-preparation change. Do not attach live endpoints to Preview or dev-hooks.",
  },
  {
    id: "G-B-17",
    gate: "B",
    title: "Retell / telephony activation (G-B12)",
    status: "BLOCKED",
    evidenceClass: "owner",
    evidence:
      "Production workspace org_ac0HdsWQidq2UTNC exists empty and unbound. DEV workspace org_uHC8IrjtrZ0Xk4Dl unchanged. No live calls.",
    nextAction: "Independent workspace/number/signing-key observation before telephony activation. No live calls from this PR.",
  },
  {
    id: "G-B-18",
    gate: "B",
    title: "Comprehensive SAST product",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "scripts/recovery/run-semgrep.sh runs maintained Semgrep 1.190.0 against first-party JS/TS/React/Next and security-audit packs. The manylinux wheel SHA-256 is pinned. Reports are fail-closed: missing/invalid reports, JSON scanner errors even when the process exits 0, invalid severity, scanner process errors, or ERROR/HIGH/CRITICAL findings fail CI. Matched snippets are never printed. Confirmed GCM authTagLength is set on AES-256-GCM token crypto. Localhost-only smoke HTTP fetches are individually ignored. Remaining WARNING findings are documented residuals, not production HTTP or untagged GCM. This is not CodeQL or GitHub code scanning and not Gate B sign-off. Limited first-party rules (G-B-03) stay in CI.",
    nextAction: "Keep Semgrep in CI. Do not treat this as GitHub Code Scanning or Gate B sign-off.",
  },
  {
    id: "G-B-19",
    gate: "B",
    title: "Gitleaks committed-tree and history scan",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "scripts/recovery/run-gitleaks.sh runs maintained Gitleaks against the working tree (--no-git) and git history. The archive SHA-256 is pinned. Reports are fail-closed: missing, invalid, scanner errors, or findings fail CI. --redact is set. Reports are reduced to rule, file and line; secret values are never printed. Temporary reports are deleted. Allowlist is verified fixtures only, not *.test.*. CI after fetch-depth 0.",
    nextAction: "Keep Gitleaks in CI. This is not GitHub Secret Protection and not Gate B sign-off.",
  },
  {
    id: "G-C-01",
    gate: "C",
    title: "Source UX remediations",
    status: "PASS",
    evidenceClass: "source",
    evidence:
      "docs/admin/gate-c-ux-audit.md remediations after #676: fail-closed copy, CaseFlow Progress case, Transcript status, Managed Review isolated fixture. Accessibility unit tests in CI.",
    nextAction: "Do not treat this as Gate C sign-off.",
  },
  {
    id: "G-C-02",
    gate: "C",
    title: "Signed-in browser acceptance walks",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence: "gate-c-ux-audit.md Independent review still required. Unit tests are not a signed-in walk. Independently verified DEV apply of 20261231230000 is recorded (appliedToDev true; hosted ledger 203 = 202 applied + DEV-only 20261223232003; pending empty). Later the same day, independently verified DEV apply of 20270101180000 is recorded (appliedToDev true; hosted ledger 204 = 203 applied + DEV-only 20261223232003; pending empty). Never replay 20270101180000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270101200000 is recorded (appliedToDev true; hosted ledger 205 = 204 applied + DEV-only 20261223232003; pending empty). Never replay 20270101200000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102120000 is recorded (appliedToDev true; hosted ledger 206 = 205 applied + DEV-only 20261223232003). Never replay 20270102120000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102140000 is recorded (appliedToDev true; hosted ledger 207 = 206 applied + DEV-only 20261223232003; pending empty). Never replay 20270102140000. Do not apply it to Production. Independently verified 2 January 2027 DEV apply of 20270102160000 is recorded (appliedToDev true; hosted ledger 208 = 207 applied + DEV-only 20261223232003; pending empty). Never replay 20270102160000. Do not apply it to Production. Historical enquiry review on the ABC Plumbing DEV fixture is PASS (2027-01-01), not entire G-C-02. 1 January 2027 pending UX copy consolidation is source-only, including unavailable≠draft, request-only cancellation, and unauthorised additional minutes without inferring plan exclusion from a missing rate. Later the same day, hosted desktop keyboard walk on Willowbrook VC-26-F6HQ9S recorded skip-to-content and product-switch PASS and an account-menu focus defect; submitted questionnaire was locked read-only. Source follow-up for account-menu keyboard and submitted locked copy is in gate-c-ux-audit.md; G-C-02 remains PARTIAL. Independent 1 January 2027 Hawthorn Electrical sandbox payment plus questionnaire draft (VC-27-J6X4VW / TY-27-M94RBB, Stripe sandbox acct_1UGQgBBq7gpSHBmB livemode=false GBP 4900, billing ACTIVE financial only, questionnaire DRAFT v3) is recorded in gate-c-ux-audit.md. Hosted Hawthorn draft restore/conflict (comment 8283511766) is genuine hosted save/restore, not a hosted 401/network/device walk and not entire G-C-02. Follow-up local injected 401/offline/delayed persist and synthetic 320/390/768/1024/1440 + CSS 200% + reduced-motion recheck are recorded in gate-c-ux-audit.md. Hosted true 401, network, device and AT remain outstanding. Remaining signed-in walks still outstanding. Source-only 2 January 2027 questionnaire expiry uses the last-saved-only fallback: a genuine questionnaire 401 fail-closes to /login?ended=security with no in-memory resume, popup retry, or unsaved-draft promise. Previously saved answers remain on the server. Unsaved edits are not kept. This is not a hosted PASS.",
    nextAction: "Walk Admin, Customer and Telloya on develop Preview. Do not enable enquiry, Stripe live or live answering.",
  },
  {
    id: "G-C-03",
    gate: "C",
    title: "Assistive-technology and device pass",
    status: "ACTION_REQUIRED",
    evidenceClass: "hosted",
    evidence: "Automated a11y exists. VoiceOver/NVDA unrun. Hosted desktop keyboard walk 1 January 2027 recorded skip-to-content and product-switch PASS and an account-menu focus defect (source follow-up in gate-c-ux-audit.md). Local CSS 200%/reduced-motion recheck is synthetic, not a hosted device or screen-reader pass. Device/200% zoom and real screen reader remain unverified. Signed-in device pass outstanding. Telloya receipt PDFs remain untagged (accessibility residual; no new tagging dependency).",
    nextAction: "Independent AT and ≤480px/≤900px device pass.",
  },
  {
    id: "G-C-04",
    gate: "C",
    title: "Independent Gate C sign-off",
    status: "ACTION_REQUIRED",
    evidenceClass: "owner",
    evidence: "ux.journey-audit stays ACTION_REQUIRED. Code inspection is not Gate C sign-off.",
    nextAction: "Independent reviewer records residual risk. Do not mark READY from this PR.",
  },
  {
    id: "G-C-05",
    gate: "C",
    title: "Public enquiry enablement (G-C-T1)",
    status: "BLOCKED",
    evidenceClass: "owner",
    evidence: "TELLOYA_ENQUIRY_ENABLED is not true. API returns 503. Page tells visitors to email. Intentional.",
    nextAction: "Owner enablement after DEV delivery tests. Issue #697 marketing changes are out of this gate PR.",
  },
  {
    id: "G-C-06",
    gate: "C",
    title: "Legal publication / TELLOYA_LAUNCHED (G-C-T2)",
    status: "BLOCKED",
    evidenceClass: "owner",
    evidence: "isSitePublic requires production + TELLOYA_LAUNCHED + legal-ready text. Site stays noindex.",
    nextAction: "Legal sign-off then a production rebuild. Do not flip from this PR.",
  },
] as const

export function gateRegisterByStatus(status: GateVerdict): GateRegisterItem[] {
  return GATE_REGISTER.filter(item => item.status === status)
}

export function hostedOrOwnerItems(): GateRegisterItem[] {
  return GATE_REGISTER.filter(item => item.evidenceClass === "hosted" || item.evidenceClass === "owner")
}
