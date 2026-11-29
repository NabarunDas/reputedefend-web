# OPS-DEV-R2 — bootstrap `profilerelaunch-clean-dev`

Source-only. Cursor does not execute hosted migrations, set GitHub secrets, edit Vercel, or touch Production. Do not paste secrets into chat or into git.

## Projects

| Role | Name | Ref |
| --- | --- | --- |
| New empty DEV | `profilerelaunch-clean-dev` | `zxrpyhqjlkkyjphctiam` |
| Rollback snapshot (do not change) | `profilerelaunch-dev` | `rmzozuiamjcclvtgutgd` |
| Forbidden | Production | `cxwwekdzkkjjbiyofrov` |

Apply the **full 130** canonical files. Do not invent 127-row parity. Do not use Dashboard `apply_migration`.

## Official CLI (pinned `2.119.0`)

`supabase db push --help` on 2.119.0 lists `--db-url`, `--linked`, and `--project-ref`. OPS-DEV-R2 uses **validated `--db-url` only**. Do not mix `--project-ref` or `--linked` with `--db-url`.

```
supabase db push --include-all --skip-vault --dry-run --db-url "$CLEAN_DEV_SUPABASE_DB_URL" --yes
```

`--db-url` must parse as:

- host `db.zxrpyhqjlkkyjphctiam.supabase.co` port `5432`, user `postgres` (or `postgres.zxrpyhqjlkkyjphctiam`), database `postgres`, `sslmode=require` or `verify-full`
- or pooler `aws-0-eu-west-2.pooler.supabase.com` port `5432`/`6543`, user **exactly** `postgres.zxrpyhqjlkkyjphctiam`

A project ref in the password or query string is not accepted as the target.

## GitHub dispatch vs default branch

GitHub's Actions UI only lists `workflow_dispatch` workflows that exist on the **default branch**. Do **not** merge draft PRs #487/#507/#509 into Production to expose a button.

Until ChatGPT lands the tiny file `.github/workflows/ops-dev-r2-dispatch.yml` on `develop` (dispatcher only; it checkouts the operator SHA and never applies develop's migration tree):

1. Preferred: local operator commands below (secrets stay in your shell).
2. Optional: `gh workflow run ops-dev-r2-clean-deploy.yml --ref cursor/ops-dev-r2-clean-deploy-414e` with the same inputs, if that API is available to you.

Always pass `source_sha` = the 40-character commit that contains the 130 Telloya migrations. Never pass `develop` HEAD.

### GitHub environment (operator UI, no values in chat)

1. Repo **Settings → Environments → New environment** named `ops-dev-r2-clean-dev`.
2. Enable **Required reviewers** (owner/ChatGPT).
3. **Add secret** `CLEAN_DEV_SUPABASE_DB_URL` (Postgres URI). Optional: `CLEAN_DEV_SUPABASE_ACCESS_TOKEN` (not used by `--db-url --skip-vault`).
4. Do not store those values in issues, PR comments, or Cursor chat.

## Phases (workflow does not restore catalogue)

| Phase | Who | What |
| --- | --- | --- |
| `dry-run` | GitHub workflow or local CLI | URL parse, empty preflight (0 public tables, 0 migration rows, 0 Auth users), pinned CLI `--version`, **mandatory** `db push --dry-run` |
| `apply` | Separate dispatch after reviewing dry-run logs | Same preflight, dry-run again, then `db push` without `--dry-run`, then ledger postflight **130 / `20261128140000`** |
| `verify-ledger` | Read-only | 130 versions / head only |
| Admin bind | Owner | Real Auth confirmation, then `scripts/admin/bind-admin.sql` |
| Approved catalogue restore | Owner, **not** the workflow | PGlite-proven installer after bind. See below. |
| Catalogue verify | Owner | `product_catalogue('TELLOYA') = APPROVED`, body SHA `9e6df517…`, composite `3594efd8…`, 3 plans, 6 shared agreements, 5 prices |

`apply` requires `phase=apply`, `apply_migrations=true`, and `confirm_dry_run_reviewed=true`.

## Local dry-run (no socket)

```
node scripts/ops-dev-r2-clean-deploy.mjs --target=clean-dev --project-ref=zxrpyhqjlkkyjphctiam
```

URL check (stdin; does not print the URI):

```
printf '%s' "$CLEAN_DEV_SUPABASE_DB_URL" | node scripts/ops-dev-r2-url.mjs --stdin
```

## Approved configuration (phase after migrations + Admin bind)

The migration workflow **does not** restore Telloya or shared agreements. After a clean 130-row ledger, those rows are absent or still `SOLICITOR_REVIEW` until this phase.

Do **not** install `TELLOYA-OPS-DEV-R1-DISPOSABLE`.

Source of truth:

- `docs/ops/TELLOYA-REVIEW-2026-11-28-B.body.txt` — 9,986 UTF-8 bytes, SHA-256 `9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26`
- cancellation — 888 characters, SHA-256 `b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1`
- `version_ref` `TELLOYA-REVIEW-2026-11-28-B`
- composite `content_hash` `3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4`
- Owner approval of wording; not solicitor sign-off. New-environment `approved_by` is the bound Admin UUID.

`installApprovedTelloyaCatalogue` sets `public.product_catalogue` TELLOYA to **APPROVED** (not DRAFT). Shared six agreements are re-approved with **new-environment evidence** via existing RPCs. Historic solicitor/owner wording hashes stay in SQL; timestamps are not copied from old DEV.

Hosted restore is operator-run after Admin sign-in. Cursor/PGlite already proves the installer. Do not stamp approvals onto fake records.

Plans: Basic/Growth/Pro £49/£79/£120, 120/300/500 minutes, one LOCATION, Guard £9.99.

Shared prices: Guided Relaunch £99, Guided Review £59, Managed Relaunch £299, Managed Review £149, Guard £9.99. Seller VAT `NOT_VAT_REGISTERED`.

## Admin authentication

1. In the **new** project Auth UI, create `admin@profilerelaunch.com`.
2. Complete a real confirmation. Do not SQL-set `email_confirmed_at`. Do not copy password hashes.
3. Sign in once. Confirm Auth set `email_confirmed_at`.
4. Run `scripts/admin/bind-admin.sql` against clean DEV only.
5. Validate Admin OTP **before** any Vercel remap.

## Vercel Preview cutover / rollback

Preview only. Do not change Production. Keep Stripe/Resend/Retell flags off.

Cutover after migration + catalogue + Admin sign-in:

1. Record current Preview `SUPABASE_URL` / `SUPABASE_SECRET_KEY` (`https://rmzozuiamjcclvtgutgd.supabase.co`).
2. Set Preview-only URL to `https://zxrpyhqjlkkyjphctiam.supabase.co` and the new secret key.
3. Redeploy. Confirm zero customers/enquiries/cases and Admin sign-in.

Rollback: restore the recorded `rmzozuiamjcclvtgutgd` Preview variables and redeploy.

## Missing operator work (not this PR)

- Create GitHub environment + secrets + required reviewers
- Optionally land `ops-dev-r2-dispatch.yml` on the default branch (tiny PR, not #487)
- Dispatch dry-run, review logs, dispatch apply
- Auth user + bind-admin + hosted catalogue restore
- Hosted catalogue verify (real pgcrypto `3594efd8…`)
- Vercel Preview env edit
