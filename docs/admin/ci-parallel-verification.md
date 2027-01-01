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

## Measured results

Baseline sequential `verify` on `ba9ce9b4` (run `53160863401` attempt 2): **15 minutes 38 seconds** wall-clock, 16 billed runner minutes. Independent sequential measurement: **15 minutes 43 seconds**.

Corrected parallel head `40a380ce` (run `53167607423`):

| Job | Duration | Billed minutes |
| --- | --- | ---: |
| Security verification | 1m 59s | 2 |
| Database and recovery verification | 32s | 1 |
| Core application verification | 3m 56s | 4 |
| Admin verification | 11m 28s | 12 |
| Customer verification | 1m 51s | 2 |
| Telloya verification | 1m 05s | 2 |
| Aggregate `verify` | 2s | 1 |
| **Wall-clock (run start → verify complete)** | **11m 36s** | **24** |

Wall-clock improved by **4 minutes 2 seconds** (26%) versus the 15m 38s sequential run. The 8–10 minute target was not met: Admin tests plus setup/build are the floor (admin `test:admin` was 9m 30s on this runner, versus ~7 minutes when it ran later in the sequential job). Runner minutes rose from 16 to 24 (~50% more hosted-runner time) because `npm ci` and PostgreSQL install run on more than one job. Coverage is unchanged. Durations are also written to the Actions job summary on each run.

## What is not changed

- No test is skipped, path-filtered, or marked `continue-on-error`.
- `apps/admin/lib/security/retell-gateway.browser.test.ts` is unchanged.
- Production and full `npm audit --audit-level=high` remain.
- Gitleaks still scans committed files and history (`fetch-depth: 0` on the security job).
- Gate statuses are not marked complete by this change.
