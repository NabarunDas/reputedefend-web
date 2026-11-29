# OPS-DEV-R2 — land the tiny dispatcher on the default branch

GitHub's Actions UI only lists `workflow_dispatch` workflows that exist on the **default branch** (`main`). Do **not** merge draft PRs #487, #507 or #509 into Production or default just to expose a run button.

## Safe path

1. Open a **separate, tiny** PR against `main` that contains **only** `.github/workflows/ops-dev-r2-dispatch.yml` (copy from PR #509).
2. That workflow checkouts the operator-supplied `source_sha` (a 40-char commit from #509 that has the 130 Telloya migrations) and runs `scripts/ops-dev-r2-hosted.sh` **from that SHA**.
3. It never uses `main`/`develop` migration trees. Missing Telloya migrations on default-branch HEAD are therefore irrelevant.
4. Required reviewers stay on GitHub environment `ops-dev-r2-clean-dev`.

## Until that tiny PR lands

- Local: `node scripts/ops-dev-r2-clean-deploy.mjs` (no socket) then operator-owned `scripts/ops-dev-r2-hosted.sh` with secrets in the shell only.
- Optional: `gh workflow run ops-dev-r2-clean-deploy.yml --ref cursor/ops-dev-r2-clean-deploy-414e` with the same inputs.

Always pass `source_sha` = the reviewed #509 tip. Never pass default-branch HEAD as the migration source.
