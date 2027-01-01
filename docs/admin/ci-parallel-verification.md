# CI verification pipeline

Change-aware, dependency-aware verification for `.github/workflows/admin-foundation.yml`. Coverage, Node 24, lockfile `npm ci`, audits, recovery tests, and the required `verify` check identity are unchanged. Isolated application changes skip unrelated application jobs. Uncertain or shared changes still run the complete suite.

## Branch protection

The GitHub token available to this change could not read branch-protection rules (`403`). Repository rulesets were empty. Existing check runs for this workflow are named `verify` (the job id). The aggregate job keeps that id, has no `name:` override, depends on every verification job including change detection, runs with `if: ${{ always() }}`, and fails unless every required job result is `success`. Jobs classified as unaffected must report `skipped`; any other skip, failure, cancellation, or missing classification fails `verify`.

No branch-protection setting is modified. Workflow-level `paths` / `paths-ignore` filters are not used, so required checks cannot disappear from pull requests.

Superseded pull-request runs share a `pr-{number}` concurrency group and may be cancelled. Non-PR verification, including every push to `main`, uses a unique `run-{run_id}` group so a later run cannot cancel a queued or pending production verification run. `cancel-in-progress` is true only for `pull_request`.

## Before and after durations

Independent measurement of the previous sequential `verify` job: **15 minutes 43 seconds**. Successful rerun of `ba9ce9b4` (Actions run `53160863401` attempt 2): **15 minutes 38 seconds**.

Phase 1 parallelisation, measured on pull request #714 (`47d1fdde`, Actions run `53176243758` attempt 1):

| Job | Duration |
| --- | --- |
| Admin verification | 10 minutes 1 second |
| Core application verification | 3 minutes 37 seconds |
| Security verification | 2 minutes 34 seconds |
| Customer verification | 1 minute 52 seconds |
| Telloya verification | 1 minute 2 seconds |
| Database and recovery verification | 42 seconds |
| verify | 3 seconds |
| **Wall-clock (critical path)** | **about 10 minutes 9 seconds** |

Phase 2 does not reduce a full-suite run below that wall-clock: Admin verification remains the critical path, and this pull request itself changes the workflow and classifier, so it must run the complete suite. Isolated later pull requests skip unaffected application jobs. The following remaining wall-clock figures are **estimates** from the Phase 1 job durations plus a short classifier job. They are not measurements of a real selective GitHub Actions run:

| Change class | Jobs still on the critical path | Approximate wall-clock |
| --- | --- | --- |
| Full suite / shared / `main` | Admin + change detection | ~10 minutes |
| Admin-only | Admin + change detection + security | ~10 minutes |
| Core-only | Core + security | ~4 minutes |
| Customer-only | Customer + security | ~3 minutes |
| Telloya-only | Security (Gitleaks, Semgrep, audits, ESLint) | ~3 minutes |
| Standalone documentation | Security + change detection | ~3 minutes |

Runner minutes fall when application jobs are skipped. A Telloya-only change avoids Admin (~10 min), Core (~4 min), Customer (~2 min) and Database (~1 min) runners. Actual selected jobs, skip reasons, per-job durations and estimated wall-clock are written to the Actions job summary on every run.

## Classification rules

`scripts/recovery/classify-ci-impact.py` diffs the pull request (or push) against its base, including renamed and deleted paths. It builds a file-level dependency closure from HEAD and the comparison base using `git ls-tree` and `git cat-file --batch` (static/dynamic/side-effect imports, re-exports, `@/` aliases). Isolation is allowed only for an audited presentational/copy prefix whose dependents can be proved. API routes, server actions, login/identity, offer acceptance, static assets, missing graphs, collection errors, unresolved local imports, and renamed or deleted files run the complete suite.

Always-on jobs: **Security verification** (Gitleaks, Semgrep, both `npm audit` commands, ESLint), **Change-impact verification**, and the aggregate **`verify`** check.

| Change | Result |
| --- | --- |
| Audited presentational copy under `apps/telloya/components` or listed Telloya copy routes | Telloya verification, plus any proved dependents |
| Audited presentational copy under `apps/admin/components` | Admin verification, plus any proved dependents |
| Audited presentational copy under `apps/customer/components` | Customer verification, plus any proved dependents |
| Root marketing `components/` or `styles/` | Core application verification, plus any proved dependents |
| Multiple isolated presentational applications | Those application jobs in parallel |
| `app/api/`, `route.ts`, `actions.ts`, `'use server'`, login, invite, offer acceptance, agreements | Full suite |
| Static assets under `public/` | Full suite |
| `lib/`, recovery, provider, webhook, auth, identity, security, payment, billing, telephony, or other sensitive/operational paths | Full suite |
| `supabase/`, `*.sql`, database-wide paths | Full suite |
| Root `package.json`, `package-lock.json`, shared build / TypeScript / ESLint / Vitest config | Full suite |
| `.github/**`, classifier, or aggregate scripts | Full suite |
| Renamed or deleted files, missing/unreliable graph, unresolved imports | Full suite |
| Pull request targeting `main`, push to `main`, `workflow_dispatch`, or `full_verification` | Full suite |
| Unknown / unclassified path | Full suite |
| Audited standalone documentation allowlist (`README.md`, `LICENSE`, `CHANGELOG.md`, and the other root legal/readme names) with no consumers | `docs_only`: security, change detection, and `verify` only |

Markdown is not treated as documentation-only by default. Readiness documents, migration manifests, operational contracts, SQL under `docs/`, computed/segmented documentation references, and files consumed by tests run the full suite.

Manual full verification: Actions **Run workflow** with `full_verification` (default true).

## Job mapping

| Original sequential step | Job |
| --- | --- |
| Validate GitHub workflow YAML and shell | Security verification |
| `test-gitleaks-wrapper.py`, `test-semgrep-wrapper.py` | Security verification |
| Gitleaks committed files and history | Security verification |
| Semgrep first-party SAST | Security verification |
| `npm ci`, production audit, full audit, ESLint | Security verification (ESLint also remains on Core) |
| Limited first-party SAST, credential-shape scan, workflow permissions | Security verification |
| Classifier and aggregate regression tests, `git diff --name-status` | Change-impact verification |
| `test-step-22b-post-restore.py`, `test-review-archive-acl.py` | Database and recovery verification |
| Install PostgreSQL, PostgreSQL 17, PostgREST, poppler | Database, core, and admin jobs; customer installs poppler only |
| Step 22B restore ACL fidelity | Database and recovery verification |
| Gate B G-B15 PostgreSQL 17 privilege hardening | Database and recovery verification |
| `npm run lint`, `npm test -- --maxWorkers=2`, typecheck, build, marketing smoke, pay-env-05 | Core application verification |
| `test:admin`, `build:admin`, `typecheck:admin`, `smoke:admin` | Admin verification |
| `test:customer`, `build:customer`, `typecheck:customer`, `smoke:customer` | Customer verification |
| `test:telloya`, `build:telloya`, `typecheck:telloya`, `smoke:telloya` | Telloya verification |
| Job conclusion used as the required status check | Aggregate `verify` |

## What is not changed

- No test is skipped inside a job that runs, path-filtered at workflow level, or marked `continue-on-error`.
- `apps/admin/lib/security/retell-gateway.browser.test.ts` is unchanged.
- Production and full `npm audit --audit-level=high` remain on every pull request.
- Gitleaks still scans committed files and history (`fetch-depth: 0` on the security and change-impact jobs).
- Release-readiness gates, Vercel, hosted databases, and branch protection are not modified by this change.
