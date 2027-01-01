# Parallel verification pipeline

Performance-only change to `.github/workflows/admin-foundation.yml`. Coverage, Node 24, lockfile `npm ci`, audits, recovery tests, and the required `verify` check identity are unchanged.

## Branch protection

The GitHub token available to this change could not read branch-protection rules (`403`). Repository rulesets were empty. Existing check runs for this workflow are named `verify` (the job id). The aggregate job keeps that id, has no `name:` override, depends on every mandatory job, runs with `if: ${{ always() }}`, and fails unless every needed job result is `success`.

No branch-protection setting is modified. If an administrator later requires the new parallel job names as well as `verify`, that is optional and not needed for the current `verify` identity.

Superseded pull-request runs share a `pr-{number}` concurrency group and may be cancelled. Non-PR verification, including every push to `main`, uses a unique `run-{run_id}` group so a later run cannot cancel a queued or pending production verification run. `cancel-in-progress` is true only for `pull_request`.

## Before and after mapping

Independent measurement of the previous sequential `verify` job: **15 minutes 43 seconds**. Successful rerun of `ba9ce9b4` (Actions run `53160863401` attempt 2): **15 minutes 38 seconds**.

| Original sequential step | Parallel job |
| --- | --- |
| Validate GitHub workflow YAML and shell | Security verification |
| `test-gitleaks-wrapper.py`, `test-semgrep-wrapper.py` | Security verification |
| Gitleaks committed files and history | Security verification |
| Semgrep first-party SAST | Security verification |
| `npm ci`, production audit, full audit | Security verification |
| Limited first-party SAST, credential-shape scan, workflow permissions | Security verification |
| `test-step-22b-post-restore.py`, `test-review-archive-acl.py` | Database and recovery verification |
| Install PostgreSQL, PostgreSQL 17, PostgREST, poppler | Database, core, and admin jobs; customer installs poppler only |
| Step 22B restore ACL fidelity | Database and recovery verification |
| Gate B G-B15 PostgreSQL 17 privilege hardening | Database and recovery verification |
| `npm run lint`, `npm test -- --maxWorkers=2`, typecheck, build, marketing smoke, pay-env-05 | Core application verification |
| `test:admin`, `build:admin`, `typecheck:admin`, `smoke:admin` | Admin verification |
| `test:customer`, `build:customer`, `typecheck:customer`, `smoke:customer` | Customer verification |
| `test:telloya`, `build:telloya`, `typecheck:telloya`, `smoke:telloya` | Telloya verification |
| Job conclusion used as the required status check | Aggregate `verify` |

Estimated wall-clock after parallelisation, from the sequential step timings: about **9 minutes**, dominated by Admin tests (~7 minutes) plus setup. Estimated runner minutes rise modestly (five `npm ci` installs and three PostgreSQL installs instead of one), which is extra hosted-runner time in exchange for shorter pull-request waits. Actual durations are written to the Actions job summary on each run.

## What is not changed

- No test is skipped, path-filtered, or marked `continue-on-error`.
- `apps/admin/lib/security/retell-gateway.browser.test.ts` is unchanged.
- Production and full `npm audit --audit-level=high` remain.
- Gitleaks still scans committed files and history (`fetch-depth: 0` on the security job).
- Gate statuses are not marked complete by this change.
